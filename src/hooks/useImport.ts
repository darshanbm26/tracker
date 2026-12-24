// Import from template (docs/ARCHITECTURE.md, Section 11; task T8.3).
// Choose a CSV file, check it, show a preview, and import only after an
// explicit confirmation.
//
// - The chosen file is read once, read-only, straight from the picker's
//   content:// URI with no cache copy, and bounded by the 4 MiB limit
//   (the T8.2 reader, src/lib/backupRead.ts). Providers that only offer an
//   unbounded stream are refused with advice to download the file first.
//   Nothing ever writes, moves or deletes the chosen file.
// - Nothing is written before the confirmation. The checked file is kept in
//   memory only while its preview is shown, and is discarded on cancel, on
//   leaving the screen (a relock unmounts it too), or when the app leaves
//   the foreground after the file was chosen (the picker itself backgrounds
//   the app, so that step is allowed).
// - The option to decode Tracker's protective apostrophes rebuilds the
//   preview from the same text.
// - Import runs only from the preview, once, while the screen is mounted,
//   the app is in the foreground and the run is current. The repository
//   rebuilds the plan inside its transaction; if anything changed, nothing
//   is written and a fresh preview is shown for a new confirmation.
// - Nothing from the file (rows, notes, totals, names, paths, URIs) or any
//   native error is logged.

import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode } from 'expo-file-system';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { listCategories } from '../db/repositories/categories';
import {
  importTransactions,
  type ImportResult,
} from '../db/repositories/import';
import { RepositoryError } from '../db/repositories/shared';
import { listTransactions } from '../db/repositories/transactions';
import { decodeUtf8Strict } from '../lib/backupCrypto';
import { readBounded, type BoundedReadResult } from '../lib/backupRead';
import {
  decodeImportText,
  fileErrorMessage,
  MAX_IMPORT_BYTES,
  planImport,
  readImportFile,
  type FileError,
  type ImportFile,
  type ImportPlan,
} from '../lib/csvImport';

export type ImportNotice =
  | 'unreadable'
  | 'download_first'
  | 'too_large'
  | 'stopped'
  | 'changed'
  | 'load_failed'
  | 'import_failed';

export const IMPORT_MESSAGES: Record<ImportNotice, string> = {
  unreadable: 'Couldn’t read that file.',
  download_first:
    'Tracker can’t read this file directly from where it’s stored. Download it to your phone first, then choose it from Downloads.',
  too_large: 'That file is larger than the 4 MB import limit.',
  stopped:
    'Import stopped because Tracker left the screen. Nothing was imported.',
  changed:
    'Your Tracker data changed since the preview, so nothing was imported. Check the updated preview.',
  load_failed:
    'Couldn’t check the file against your data. Nothing was imported.',
  import_failed: 'Couldn’t import. Nothing was imported.',
};

export type ImportPhase =
  'idle' | 'picking' | 'reading' | 'preview' | 'importing' | 'done';

export type ImportPreview = {
  plan: ImportPlan;
  // When the preview was prepared, for relative dates.
  now: number;
};

export function useImport() {
  const [phase, setPhaseState] = useState<ImportPhase>('idle');
  const [decodeGuard, setDecodeGuardState] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [notice, setNotice] = useState<ImportNotice | null>(null);
  const [fileError, setFileError] = useState<FileError | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const phaseRef = useRef<ImportPhase>('idle');
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);
  const decodeGuardRef = useRef(false);
  const textRef = useRef<string | null>(null);
  const fileRef = useRef<ImportFile | null>(null);
  const planRef = useRef<ImportPlan | null>(null);

  const setPhase = useCallback((next: ImportPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const discard = useCallback(() => {
    textRef.current = null;
    fileRef.current = null;
    planRef.current = null;
  }, []);

  // Drops everything prepared and returns to the start.
  const reset = useCallback(
    (next: ImportNotice | null, error: FileError | null = null) => {
      tokenRef.current += 1;
      discard();
      setPreview(null);
      setPhase('idle');
      setNotice(next);
      setFileError(error);
    },
    [discard, setPhase],
  );

  useEffect(() => {
    mountedRef.current = true;
    const subscription = AppState.addEventListener('change', (next) => {
      const current = phaseRef.current;
      if (
        next !== 'active' &&
        (current === 'reading' || current === 'preview')
      ) {
        reset('stopped');
      }
    });
    return () => {
      mountedRef.current = false;
      tokenRef.current += 1;
      discard();
      subscription.remove();
    };
  }, [discard, reset]);

  // Checks the kept text with the current option and the current data, and
  // shows the preview. Synchronous.
  const prepare = useCallback(
    (next: ImportNotice | null) => {
      const text = textRef.current;
      if (text === null) {
        reset(null);
        return;
      }
      const read = readImportFile(text, {
        decodeGuard: decodeGuardRef.current,
      });
      if (!read.ok) {
        reset(null, read.error);
        return;
      }
      const now = Date.now();
      let plan: ImportPlan;
      try {
        plan = planImport(read.file, listCategories(), listTransactions(), now);
      } catch {
        reset('load_failed');
        return;
      }
      fileRef.current = read.file;
      planRef.current = plan;
      setPreview({ plan, now });
      setFileError(null);
      setNotice(next);
      setPhase('preview');
    },
    [reset, setPhase],
  );

  const choose = useCallback(async () => {
    if (phaseRef.current !== 'idle') {
      return;
    }
    const token = ++tokenRef.current;
    const live = () => mountedRef.current && tokenRef.current === token;
    setPhase('picking');
    setNotice(null);
    setFileError(null);
    let picked: DocumentPicker.DocumentPickerResult;
    try {
      // No cache copy: the original content:// URI is read directly.
      picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: false,
        multiple: false,
      });
    } catch {
      if (live()) reset('unreadable');
      return;
    }
    if (!live()) {
      return;
    }
    if (picked.canceled || picked.assets.length !== 1) {
      reset(null);
      return;
    }
    const uri = picked.assets[0].uri;
    setPhase('reading');
    // The provider's size metadata isn't trusted; the bound comes from the
    // opened descriptor itself (src/lib/backupRead.ts).
    let read: BoundedReadResult;
    try {
      read = await readBounded(
        () => new File(uri).open(FileMode.ReadOnly),
        MAX_IMPORT_BYTES,
        () => !live(),
      );
    } catch {
      // readBounded doesn't throw; this keeps the screen out of "reading"
      // whatever happens.
      read = { ok: false, error: 'unreadable' };
    }
    if (!live()) {
      if (read.ok) read.bytes.fill(0);
      return;
    }
    if (!read.ok) {
      reset(
        read.error === 'too_large'
          ? 'too_large'
          : read.error === 'not_seekable'
            ? 'download_first'
            : 'unreadable',
      );
      return;
    }
    const decoded = decodeImportText(read.bytes, decodeUtf8Strict);
    read.bytes.fill(0);
    if (!decoded.ok) {
      reset(null, decoded.error);
      return;
    }
    textRef.current = decoded.text;
    prepare(null);
  }, [prepare, reset, setPhase]);

  // Before choosing a file, or on the preview (which is rebuilt).
  const setDecodeGuard = useCallback(
    (value: boolean) => {
      const current = phaseRef.current;
      if (current !== 'idle' && current !== 'preview') {
        return;
      }
      decodeGuardRef.current = value;
      setDecodeGuardState(value);
      if (current === 'preview') {
        prepare(null);
      }
    },
    [prepare],
  );

  // The write: only from the preview, once.
  const confirm = useCallback(() => {
    const file = fileRef.current;
    const plan = planRef.current;
    if (
      phaseRef.current !== 'preview' ||
      file === null ||
      plan === null ||
      plan.errors.length > 0 ||
      plan.transactions.length === 0 ||
      !mountedRef.current ||
      AppState.currentState !== 'active'
    ) {
      return;
    }
    setPhase('importing');
    let imported: ImportResult;
    try {
      imported = importTransactions(file, plan.fingerprint, Date.now());
    } catch (error) {
      // The transaction rolled back: nothing was written.
      if (error instanceof RepositoryError && error.field === 'plan') {
        prepare('changed');
      } else {
        reset('import_failed');
      }
      return;
    }
    // Committed.
    tokenRef.current += 1;
    discard();
    setPreview(null);
    setNotice(null);
    setResult(imported);
    setPhase('done');
  }, [discard, prepare, reset, setPhase]);

  const cancel = useCallback(() => {
    if (phaseRef.current === 'preview') {
      reset(null);
    }
  }, [reset]);

  const goHome = useCallback(() => {
    if (phaseRef.current !== 'done') {
      return;
    }
    router.dismissAll();
    router.navigate('/');
  }, []);

  return {
    phase,
    decodeGuard,
    setDecodeGuard,
    preview,
    result,
    message:
      fileError !== null
        ? fileErrorMessage(fileError)
        : notice === null
          ? null
          : IMPORT_MESSAGES[notice],
    choose,
    confirm,
    cancel,
    goHome,
  };
}
