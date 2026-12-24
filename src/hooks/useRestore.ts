// Restore (docs/ARCHITECTURE.md, Section 10; task T8.2). Choose a file,
// check its envelope, unlock it with the passphrase, validate everything,
// show what will be replaced, and replace the data only after an explicit
// confirmation.
//
// - The picked file is never trusted by its name or type. It is read once,
//   read-only, straight from the picker's content:// URI, with no cache
//   copy. (In Expo Go on Android the picker's cache copy couldn't be read;
//   the suspected cause is Expo Go's scoped file access. Reading the
//   original also leaves no copies behind.) The read is bounded by the
//   16 MiB limit (src/lib/backupRead.ts); providers that only offer an
//   unbounded stream are refused with advice to download the file first.
//   Nothing ever deletes or writes the chosen file.
// - The decrypted payload is kept in memory only, and is discarded when
//   the run is cancelled, fails, or the app leaves the foreground after the
//   file was chosen (the picker itself backgrounds the app, so that step is
//   allowed). Leaving the screen, or a relock, unmounts it and discards
//   everything.
// - Replace data runs only from the confirmation, once, while the screen is
//   mounted, the app is in the foreground and the run is current. The app
//   lock gate only shows this screen while unlocked, and anything prepared
//   is discarded on leaving the foreground, so a confirmation always comes
//   from the same unlocked foreground session (owner decision T8.2 D11).
// - After a restore: the pending delete-undo is ended, and Go to Home
//   clears the navigation stack; every tab reloads its data on focus.

import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode } from 'expo-file-system';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { countCurrentData, replaceAllData } from '../db/repositories/backup';
import {
  validateBackupText,
  type BackupCounts,
  type BackupPayload,
  type BackupSummary,
} from '../lib/backup';
import {
  decodeUtf8Strict,
  decryptBackup,
  DerivationCancelled,
  encodeUtf8,
  MAX_BACKUP_BYTES,
  parseEnvelope,
  type Envelope,
} from '../lib/backupCrypto';
import { readBounded, type BoundedReadResult } from '../lib/backupRead';
import { endUndo } from './useDeleteUndo';

export type RestoreNotice =
  | 'unreadable'
  | 'download_first'
  | 'too_large'
  | 'not_backup'
  | 'unsupported'
  | 'wrong_passphrase'
  | 'invalid'
  | 'stopped'
  | 'replace_failed';

export const RESTORE_MESSAGES: Record<RestoreNotice, string> = {
  unreadable: 'Couldn’t read that file.',
  download_first:
    'Tracker can’t read this file directly from where it’s stored. Download it to your phone first, then choose it from Downloads.',
  too_large: 'That file is larger than the 16 MB backup limit.',
  not_backup: 'That file isn’t a Tracker backup, or it’s incomplete.',
  unsupported:
    'This backup was made by a version of Tracker this app can’t read.',
  wrong_passphrase: 'Wrong passphrase, or the file is damaged.',
  invalid:
    'This backup can’t be restored: its data didn’t pass the checks. Nothing was changed.',
  stopped:
    'Restore stopped because Tracker left the screen. Nothing was changed.',
  replace_failed: 'Couldn’t restore. Your data wasn’t changed.',
};

export const REPLACE_WARNING =
  'Restoring replaces all Tracker data on this phone with this backup. Your current transactions, categories, lending and budgets will be deleted and replaced. This can’t be undone.';

export const KEPT_SETTINGS =
  'App lock, onboarding and the last backup time stay as they are on this phone; they aren’t taken from the backup.';

export type RestorePhase =
  | 'idle'
  | 'picking'
  | 'passphrase'
  | 'deriving'
  | 'confirm'
  | 'replacing'
  | 'done';

export type RestorePreview = {
  backup: BackupSummary;
  current: BackupCounts;
  // When the preview was prepared, for relative dates.
  now: number;
};

export function useRestore() {
  const [phase, setPhaseState] = useState<RestorePhase>('idle');
  const [passphrase, setPassphraseState] = useState('');
  const [percent, setPercent] = useState(0);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [notice, setNotice] = useState<RestoreNotice | null>(null);
  const phaseRef = useRef<RestorePhase>('idle');
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);
  const envelopeRef = useRef<Envelope | null>(null);
  const payloadRef = useRef<BackupPayload | null>(null);

  const setPhase = useCallback((next: RestorePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  // Drops everything prepared and returns to the start.
  const reset = useCallback(
    (result: RestoreNotice | null) => {
      tokenRef.current += 1;
      envelopeRef.current = null;
      payloadRef.current = null;
      setPassphraseState('');
      setPreview(null);
      setPercent(0);
      setPhase('idle');
      setNotice(result);
    },
    [setPhase],
  );

  useEffect(() => {
    mountedRef.current = true;
    const subscription = AppState.addEventListener('change', (next) => {
      const current = phaseRef.current;
      if (
        next !== 'active' &&
        (current === 'passphrase' ||
          current === 'deriving' ||
          current === 'confirm')
      ) {
        reset('stopped');
      }
    });
    return () => {
      mountedRef.current = false;
      tokenRef.current += 1;
      envelopeRef.current = null;
      payloadRef.current = null;
      subscription.remove();
    };
  }, [reset]);

  const choose = useCallback(async () => {
    if (phaseRef.current !== 'idle') {
      return;
    }
    const token = ++tokenRef.current;
    const live = () => mountedRef.current && tokenRef.current === token;
    setPhase('picking');
    setNotice(null);
    let result: DocumentPicker.DocumentPickerResult;
    try {
      // No cache copy: the original content:// URI is read directly.
      result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: false,
        multiple: false,
      });
    } catch {
      if (live()) reset('unreadable');
      return;
    }
    if (result.canceled || result.assets.length !== 1) {
      if (live()) reset(null);
      return;
    }
    const uri = result.assets[0].uri;
    // The provider's size metadata isn't trusted either way; the bound comes
    // from the opened descriptor itself (src/lib/backupRead.ts).
    let read: BoundedReadResult;
    try {
      read = await readBounded(
        () => new File(uri).open(FileMode.ReadOnly),
        MAX_BACKUP_BYTES,
        () => !live(),
      );
    } catch {
      // readBounded doesn't throw; this keeps the screen out of "picking"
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
    const parsed = parseEnvelope(read.bytes);
    read.bytes.fill(0);
    if (!parsed.ok) {
      reset(parsed.error);
      return;
    }
    envelopeRef.current = parsed.envelope;
    setPhase('passphrase');
  }, [reset, setPhase]);

  const setPassphrase = useCallback((value: string) => {
    if (phaseRef.current === 'passphrase') {
      setPassphraseState(value);
    }
  }, []);

  const unlock = useCallback(async () => {
    const envelope = envelopeRef.current;
    if (phaseRef.current !== 'passphrase' || envelope === null) {
      return;
    }
    const secret = encodeUtf8(passphrase);
    setPassphraseState('');
    if (secret === null || secret.length === 0) {
      secret?.fill(0);
      setNotice('wrong_passphrase');
      return;
    }
    const token = ++tokenRef.current;
    const live = () => mountedRef.current && tokenRef.current === token;
    setPhase('deriving');
    setNotice(null);
    setPercent(0);
    let shown = 0;
    let plaintext: Uint8Array;
    try {
      const result = await decryptBackup(envelope, secret, {
        cancelled: () => !live(),
        onProgress: (fraction) => {
          const next = Math.floor(fraction * 100);
          if (next !== shown && live()) {
            shown = next;
            setPercent(next);
          }
        },
      });
      if (!live()) {
        if (result.ok) result.plaintext.fill(0);
        return;
      }
      if (!result.ok) {
        // The file stays chosen; the passphrase can be typed again.
        setPhase('passphrase');
        setNotice('wrong_passphrase');
        return;
      }
      plaintext = result.plaintext;
    } catch (error) {
      if (!(error instanceof DerivationCancelled) && live()) {
        reset('invalid');
      }
      return;
    }
    const text = decodeUtf8Strict(plaintext);
    plaintext.fill(0);
    const validated = text === null ? null : validateBackupText(text);
    if (validated === null || !validated.ok) {
      reset('invalid');
      return;
    }
    let current: BackupCounts;
    try {
      current = countCurrentData();
    } catch {
      reset('replace_failed');
      return;
    }
    envelopeRef.current = null;
    payloadRef.current = validated.payload;
    setPreview({ backup: validated.summary, current, now: Date.now() });
    setPhase('confirm');
  }, [passphrase, reset, setPhase]);

  // The destructive step: only from the confirmation, once.
  const replace = useCallback(() => {
    const payload = payloadRef.current;
    if (
      phaseRef.current !== 'confirm' ||
      payload === null ||
      !mountedRef.current ||
      AppState.currentState !== 'active'
    ) {
      return;
    }
    setPhase('replacing');
    payloadRef.current = null;
    try {
      replaceAllData(payload);
    } catch {
      reset('replace_failed');
      return;
    }
    endUndo();
    tokenRef.current += 1;
    setPassphraseState('');
    setPhase('done');
  }, [reset, setPhase]);

  const cancel = useCallback(() => {
    const current = phaseRef.current;
    if (
      current !== 'replacing' &&
      current !== 'done' &&
      current !== 'picking'
    ) {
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
    passphrase,
    setPassphrase,
    percent,
    preview,
    message: notice === null ? null : RESTORE_MESSAGES[notice],
    choose,
    unlock,
    replace,
    cancel,
    goHome,
  };
}
