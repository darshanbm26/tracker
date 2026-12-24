// Backup now (docs/ARCHITECTURE.md, Section 10; task T8.2). Reads one
// snapshot of all tables, checks that it would restore, encrypts it with a
// key derived from the passphrase, writes only the encrypted bytes to a
// private cache folder of its own and opens the share sheet.
//
// - The passphrase is kept in screen state only while typed; it is cleared
//   when a backup finishes or stops and when the app leaves the
//   foreground. It is never stored or logged.
// - Each run has a token. Leaving the screen or the foreground before the
//   share sheet opens stops the run (the key derivation stops at its next
//   progress step) and removes any file it wrote.
// - last_backup_at records that a complete encrypted file was created and
//   its size checked (owner decision T8.2 D9), never that it was saved
//   anywhere. Failing to record it is reported separately.
// - Folders are named with a random UUID and hold one file named
//   tracker-backup-YYYYMMDD.trkbak, so same-day backups never overwrite
//   each other (D4). Cleanup is best effort and age-based, as for exports.

import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { readBackupTables } from '../db/repositories/backup';
import { listAppSettings, saveLastBackupAt } from '../db/repositories/settings';
import {
  backupFileName,
  buildPayload,
  serializePayload,
  staleBackupFolders,
  validateBackupText,
} from '../lib/backup';
import {
  checkNewPassphrase,
  DerivationCancelled,
  encodeUtf8,
  encryptBackup,
  MAX_BACKUP_BYTES,
  type PassphraseError,
} from '../lib/backupCrypto';

const BACKUP_FOLDER = 'tracker-backups';

// Folders whose file is in an open share sheet or still being written.
const inUse = new Set<string>();

function backupsRoot(): Directory {
  return new Directory(Paths.cache, BACKUP_FOLDER);
}

function removeQuietly(entry: File | Directory): void {
  try {
    if (entry.exists) {
      entry.delete();
    }
  } catch {
    // Best effort: Android may clear the cache later.
  }
}

// Removes Tracker's own backup folders older than the retention time.
function removeStaleBackups(now: number): void {
  try {
    const root = backupsRoot();
    if (!root.exists) {
      return;
    }
    const folders = root
      .list()
      .filter((item): item is Directory => item instanceof Directory);
    const described = folders.map((folder) => ({
      name: folder.name,
      files: folder.list().map((item) => ({
        name: item.name,
        modifiedAt: item instanceof File ? item.modificationTime : null,
      })),
    }));
    const stale = new Set(staleBackupFolders(described, now, inUse));
    for (const folder of folders) {
      if (stale.has(folder.name)) {
        removeQuietly(folder);
      }
    }
  } catch {
    // Best effort.
  }
}

export type BackupNotice =
  | 'too_large'
  | 'not_restorable'
  | 'read_failed'
  | 'unavailable'
  | 'write_failed'
  | 'stopped'
  | 'closed'
  | 'share_failed';

export const BACKUP_MESSAGES: Record<BackupNotice, string> = {
  too_large:
    'Couldn’t back up: your data is larger than the 16 MB backup limit. Nothing was written.',
  not_restorable:
    'Couldn’t back up: your data didn’t pass the checks a restore needs. Nothing was written.',
  read_failed: 'Couldn’t read your data. Nothing was written.',
  unavailable: 'Sharing isn’t available on this device. Nothing was written.',
  write_failed: 'Couldn’t create the backup file. Nothing was shared.',
  stopped:
    'Backup stopped because Tracker left the screen. Nothing was shared.',
  closed:
    'The encrypted backup file was created and the share sheet closed. Tracker can’t confirm it was saved anywhere.',
  share_failed:
    'The encrypted backup file was created, but the share sheet couldn’t open, so it wasn’t saved anywhere else.',
};

export const PASSPHRASE_MESSAGES: Record<PassphraseError, string> = {
  too_short: 'Use at least 12 characters.',
  too_long: 'Use at most 1,024 characters.',
  malformed: 'This passphrase contains characters that can’t be used.',
};

export const RECORD_FAILED = 'Tracker couldn’t record the time of this backup.';

export type BackupPhase =
  'idle' | 'deriving' | 'encrypting' | 'writing' | 'sharing';

export function useBackup() {
  const [passphrase, setPassphraseState] = useState('');
  const [confirmation, setConfirmationState] = useState('');
  const [phase, setPhaseState] = useState<BackupPhase>('idle');
  const [percent, setPercent] = useState(0);
  const [notice, setNotice] = useState<BackupNotice | null>(null);
  const [recordFailed, setRecordFailed] = useState(false);
  const phaseRef = useRef<BackupPhase>('idle');
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);

  const setPhase = useCallback((next: BackupPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const clearSecrets = useCallback(() => {
    setPassphraseState('');
    setConfirmationState('');
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    removeStaleBackups(Date.now());
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        return;
      }
      clearSecrets();
      const current = phaseRef.current;
      if (current !== 'idle' && current !== 'sharing') {
        tokenRef.current += 1;
        phaseRef.current = 'idle';
        setPhaseState('idle');
        setNotice('stopped');
      }
    });
    return () => {
      mountedRef.current = false;
      tokenRef.current += 1;
      subscription.remove();
    };
  }, [clearSecrets]);

  const idle = phase === 'idle';
  const passphraseError =
    passphrase === '' ? null : checkNewPassphrase(passphrase);
  const mismatch = confirmation !== '' && confirmation !== passphrase;
  const canCreate =
    idle &&
    passphrase !== '' &&
    passphraseError === null &&
    confirmation === passphrase;

  const setPassphrase = useCallback((value: string) => {
    if (phaseRef.current === 'idle') {
      setPassphraseState(value);
    }
  }, []);
  const setConfirmation = useCallback((value: string) => {
    if (phaseRef.current === 'idle') {
      setConfirmationState(value);
    }
  }, []);

  const create = useCallback(async () => {
    if (!canCreate || phaseRef.current !== 'idle') {
      return;
    }
    const token = ++tokenRef.current;
    const live = () => mountedRef.current && tokenRef.current === token;
    const finish = (result: BackupNotice) => {
      if (live()) {
        setPhase('idle');
        setNotice(result);
      }
      clearSecrets();
    };
    setPhase('deriving');
    setNotice(null);
    setRecordFailed(false);
    setPercent(0);

    // One snapshot; checked as a restore would check it.
    const createdAt = Date.now();
    let plaintext: Uint8Array | null;
    try {
      const text = serializePayload(
        buildPayload(readBackupTables(), createdAt),
      );
      if (!validateBackupText(text).ok) {
        finish('not_restorable');
        return;
      }
      plaintext = encodeUtf8(text);
    } catch {
      finish('read_failed');
      return;
    }
    if (plaintext === null) {
      finish('not_restorable');
      return;
    }
    if (plaintext.length + 56 > MAX_BACKUP_BYTES) {
      plaintext.fill(0);
      finish('too_large');
      return;
    }
    const secret = encodeUtf8(passphrase);
    if (secret === null) {
      plaintext.fill(0);
      finish('stopped');
      return;
    }

    let bytes: Uint8Array;
    let shown = 0;
    try {
      bytes = await encryptBackup(
        plaintext,
        secret,
        Crypto.getRandomBytesAsync,
        {
          cancelled: () => !live(),
          onProgress: (fraction) => {
            const next = Math.floor(fraction * 100);
            if (next !== shown && live()) {
              shown = next;
              setPercent(next);
              if (next === 100) {
                setPhase('encrypting');
              }
            }
          },
        },
      );
    } catch (error) {
      if (!(error instanceof DerivationCancelled)) {
        finish('write_failed');
      }
      return;
    } finally {
      plaintext.fill(0);
    }
    if (!live()) {
      return;
    }

    let available = false;
    try {
      available = await Sharing.isAvailableAsync();
    } catch {
      available = false;
    }
    if (!live()) {
      return;
    }
    if (!available) {
      finish('unavailable');
      return;
    }

    setPhase('writing');
    removeStaleBackups(Date.now());
    const folderName = Crypto.randomUUID();
    inUse.add(folderName);
    const folder = new Directory(backupsRoot(), folderName);
    try {
      let file: File;
      try {
        folder.create({ intermediates: true });
        file = new File(folder, backupFileName(createdAt));
        file.create();
        await file.write(bytes);
      } catch {
        removeQuietly(folder);
        finish('write_failed');
        return;
      }
      // The complete file, or nothing.
      const written = new File(folder, backupFileName(createdAt));
      if (!written.exists || written.size !== bytes.length) {
        removeQuietly(folder);
        finish('write_failed');
        return;
      }
      if (!live() || AppState.currentState !== 'active') {
        removeQuietly(folder);
        finish('stopped');
        return;
      }
      try {
        saveLastBackupAt(createdAt);
      } catch {
        setRecordFailed(true);
      }
      clearSecrets();

      setPhase('sharing');
      try {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/octet-stream',
          dialogTitle: 'Save Tracker backup',
        });
        finish('closed');
      } catch {
        finish('share_failed');
      }
    } finally {
      inUse.delete(folderName);
    }
  }, [canCreate, passphrase, clearSecrets, setPhase]);

  return {
    passphrase,
    setPassphrase,
    confirmation,
    setConfirmation,
    passphraseMessage:
      passphraseError === null ? null : PASSPHRASE_MESSAGES[passphraseError],
    mismatch,
    canCreate,
    phase,
    percent,
    message: notice === null ? null : BACKUP_MESSAGES[notice],
    recordFailed,
    create,
  };
}

// When the last complete encrypted backup file was created (read on
// focus, with the time it was read), or null.
export function useLastBackupAt(): { at: number; now: number } | null {
  const [value, setValue] = useState<{ at: number; now: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      try {
        const row = listAppSettings().find(
          (setting) => setting.key === 'last_backup_at',
        );
        setValue(
          row === undefined ? null : { at: Number(row.value), now: Date.now() },
        );
      } catch {
        setValue(null);
      }
    }, []),
  );
  return value;
}
