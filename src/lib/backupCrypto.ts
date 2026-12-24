// The encrypted backup file (docs/ARCHITECTURE.md, Sections 5 and 10; task
// T8.2). Pure: no React, no database, no native modules. Random bytes are
// passed in by the caller (expo-crypto in the app).
//
// File layout (all integers big-endian):
//   0   6  magic "TRKBAK" (ASCII)
//   6   2  envelope version (1)
//   8   1  key derivation function (1 = scrypt)
//   9   1  log2 of the scrypt cost N
//   10  1  scrypt block size r
//   11  1  scrypt parallelism p
//   12 16  salt (random, per backup)
//   28 12  nonce (random, per backup)
//   40  …  AES-256-GCM ciphertext, then its 16-byte tag
// The whole 40-byte header is the associated data, so changing any header
// byte makes decryption fail.
//
// Key: scrypt(passphrase as UTF-8, salt, N, r, p) → 32 bytes. Only the one
// parameter set below is accepted; a file naming any other is refused
// before any key derivation runs, so a hostile file can't ask for more
// memory or time. The set is provisional (owner decision T8.2 D5): N = 2^16
// (64 MiB) is below the stronger N = 2^17 target and is to be confirmed on
// the owner's phone. Files made with a provisional set must not be relied
// on if the set changes before release.
//
// A wrong passphrase and a damaged file both fail the GCM tag check; they
// can't be told apart.

import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

export const BACKUP_MAGIC = [0x54, 0x52, 0x4b, 0x42, 0x41, 0x4b] as const;
export const ENVELOPE_VERSION = 1;
export const KDF_SCRYPT = 1;
export const SCRYPT_LOG_N = 16;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
export const SALT_BYTES = 16;
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
export const KEY_BYTES = 32;
export const HEADER_BYTES = 40;

// The largest backup file, created or restored (owner decision T8.2 D7).
export const MAX_BACKUP_BYTES = 16 * 1024 * 1024;

// scrypt's working memory for the accepted set: 128 · r · (N + p + 1)
// bytes (about 64 MiB). Passed as the library's limit, so it can't use more.
export const SCRYPT_MAXMEM =
  128 * SCRYPT_R * (2 ** SCRYPT_LOG_N + SCRYPT_P + 1);

export const PASSPHRASE_MIN = 12;
export const PASSPHRASE_MAX = 1024;

// ---------------------------------------------------------------------------
// Strict UTF-8.
// ---------------------------------------------------------------------------

// UTF-8 bytes of `text`, or null if it contains an unpaired surrogate (which
// UTF-8 can't represent; nothing is replaced).
export function encodeUtf8(text: string): Uint8Array | null {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return null;
      }
      code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return null;
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(out);
}

// Decodes UTF-8, or returns null for any malformed input: invalid or
// truncated sequences, overlong forms, surrogates and values above U+10FFFF.
// A leading byte-order mark is kept as U+FEFF (not skipped).
export function decodeUtf8Strict(bytes: Uint8Array): string | null {
  const units = new Uint16Array(bytes.length);
  let n = 0;
  let i = 0;
  const cont = (at: number) =>
    at < bytes.length && (bytes[at] & 0xc0) === 0x80 ? bytes[at] & 0x3f : -1;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      units[n++] = b;
      i += 1;
      continue;
    }
    let code: number;
    if (b >= 0xc2 && b <= 0xdf) {
      const c1 = cont(i + 1);
      if (c1 < 0) return null;
      code = ((b & 0x1f) << 6) | c1;
      i += 2;
    } else if (b >= 0xe0 && b <= 0xef) {
      const c1 = cont(i + 1);
      const c2 = cont(i + 2);
      if (c1 < 0 || c2 < 0) return null;
      code = ((b & 0x0f) << 12) | (c1 << 6) | c2;
      if (code < 0x800 || (code >= 0xd800 && code <= 0xdfff)) return null;
      i += 3;
    } else if (b >= 0xf0 && b <= 0xf4) {
      const c1 = cont(i + 1);
      const c2 = cont(i + 2);
      const c3 = cont(i + 3);
      if (c1 < 0 || c2 < 0 || c3 < 0) return null;
      code = ((b & 0x07) << 18) | (c1 << 12) | (c2 << 6) | c3;
      if (code < 0x10000 || code > 0x10ffff) return null;
      i += 4;
    } else {
      return null;
    }
    if (code >= 0x10000) {
      code -= 0x10000;
      units[n++] = 0xd800 + (code >> 10);
      units[n++] = 0xdc00 + (code & 0x3ff);
    } else {
      units[n++] = code;
    }
  }
  let text = '';
  const CHUNK = 8192;
  for (let start = 0; start < n; start += CHUNK) {
    text += String.fromCharCode(
      ...units.subarray(start, Math.min(start + CHUNK, n)),
    );
  }
  return text;
}

// ---------------------------------------------------------------------------
// Passphrases (owner decision T8.2 D6): 12–1,024 code points for a new
// backup; no trimming, no normalization; malformed text is refused.
// ---------------------------------------------------------------------------

export type PassphraseError = 'too_short' | 'too_long' | 'malformed';

export function checkNewPassphrase(passphrase: string): PassphraseError | null {
  const bytes = encodeUtf8(passphrase);
  if (bytes === null) {
    return 'malformed';
  }
  bytes.fill(0);
  const length = Array.from(passphrase).length;
  if (length < PASSPHRASE_MIN) {
    return 'too_short';
  }
  return length > PASSPHRASE_MAX ? 'too_long' : null;
}

// ---------------------------------------------------------------------------
// The envelope.
// ---------------------------------------------------------------------------

function header(salt: Uint8Array, nonce: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEADER_BYTES);
  out.set(BACKUP_MAGIC, 0);
  out[6] = ENVELOPE_VERSION >> 8;
  out[7] = ENVELOPE_VERSION & 0xff;
  out[8] = KDF_SCRYPT;
  out[9] = SCRYPT_LOG_N;
  out[10] = SCRYPT_R;
  out[11] = SCRYPT_P;
  out.set(salt, 12);
  out.set(nonce, 28);
  return out;
}

export type Envelope = {
  header: Uint8Array;
  salt: Uint8Array;
  nonce: Uint8Array;
  // Ciphertext followed by the tag.
  sealed: Uint8Array;
};

export type EnvelopeError = 'too_large' | 'not_backup' | 'unsupported';

// Checks the outer file without a passphrase: size, magic, version and the
// exact key derivation parameters.
export function parseEnvelope(
  bytes: Uint8Array,
): { ok: true; envelope: Envelope } | { ok: false; error: EnvelopeError } {
  if (bytes.length > MAX_BACKUP_BYTES) {
    return { ok: false, error: 'too_large' };
  }
  if (
    bytes.length < BACKUP_MAGIC.length ||
    BACKUP_MAGIC.some((value, index) => bytes[index] !== value)
  ) {
    return { ok: false, error: 'not_backup' };
  }
  if (bytes.length < 8 || ((bytes[6] << 8) | bytes[7]) !== ENVELOPE_VERSION) {
    return { ok: false, error: 'unsupported' };
  }
  if (
    bytes.length < 12 ||
    bytes[8] !== KDF_SCRYPT ||
    bytes[9] !== SCRYPT_LOG_N ||
    bytes[10] !== SCRYPT_R ||
    bytes[11] !== SCRYPT_P
  ) {
    return { ok: false, error: 'unsupported' };
  }
  if (bytes.length < HEADER_BYTES + TAG_BYTES) {
    return { ok: false, error: 'not_backup' };
  }
  return {
    ok: true,
    envelope: {
      header: bytes.slice(0, HEADER_BYTES),
      salt: bytes.slice(12, 28),
      nonce: bytes.slice(28, 40),
      sealed: bytes.slice(HEADER_BYTES),
    },
  };
}

// ---------------------------------------------------------------------------
// Key derivation: one at a time.
// ---------------------------------------------------------------------------

// Thrown out of a derivation the caller cancelled.
export class DerivationCancelled extends Error {
  constructor() {
    super('key derivation cancelled');
    this.name = 'DerivationCancelled';
  }
}

export type Progress = {
  // 0 to 1.
  onProgress?: (fraction: number) => void;
  // Checked during the derivation; returning true stops it (the library
  // stops at its next progress step and clears its working memory).
  cancelled?: () => boolean;
};

// Derivations run one after another across the app, so two 64 MiB work
// areas are never allocated at once, including just after a cancel.
let queue: Promise<unknown> = Promise.resolve();

async function deriveKey(
  passphrase: Uint8Array,
  salt: Uint8Array,
  progress: Progress,
): Promise<Uint8Array> {
  const run = queue.then(() => {
    if (progress.cancelled?.() === true) {
      throw new DerivationCancelled();
    }
    return scryptAsync(passphrase, salt, {
      N: 2 ** SCRYPT_LOG_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      dkLen: KEY_BYTES,
      maxmem: SCRYPT_MAXMEM,
      onProgress: (fraction) => {
        if (progress.cancelled?.() === true) {
          throw new DerivationCancelled();
        }
        progress.onProgress?.(fraction);
      },
    });
  });
  queue = run.catch(() => undefined);
  return run;
}

// ---------------------------------------------------------------------------
// Encrypt and decrypt.
// ---------------------------------------------------------------------------

export type RandomBytes = (count: number) => Promise<Uint8Array>;

async function randomOf(random: RandomBytes, count: number) {
  const bytes = await random(count);
  if (!(bytes instanceof Uint8Array) || bytes.length !== count) {
    throw new Error('random source returned the wrong length');
  }
  return bytes;
}

// The complete .trkbak file for `plaintext`. The passphrase bytes and the
// derived key are cleared afterwards; the caller clears the plaintext.
export async function encryptBackup(
  plaintext: Uint8Array,
  passphrase: Uint8Array,
  random: RandomBytes,
  progress: Progress = {},
): Promise<Uint8Array> {
  const salt = await randomOf(random, SALT_BYTES);
  const nonce = await randomOf(random, NONCE_BYTES);
  let key: Uint8Array | null = null;
  try {
    key = await deriveKey(passphrase, salt, progress);
    if (progress.cancelled?.() === true) {
      throw new DerivationCancelled();
    }
    const head = header(salt, nonce);
    const sealed = gcm(key, nonce, head).encrypt(plaintext);
    const file = new Uint8Array(HEADER_BYTES + sealed.length);
    file.set(head, 0);
    file.set(sealed, HEADER_BYTES);
    sealed.fill(0);
    return file;
  } finally {
    key?.fill(0);
    passphrase.fill(0);
  }
}

export type DecryptResult =
  | { ok: true; plaintext: Uint8Array }
  | { ok: false; error: 'wrong_passphrase_or_damaged' };

// Decrypts a parsed envelope. Clears the passphrase bytes and the key.
export async function decryptBackup(
  envelope: Envelope,
  passphrase: Uint8Array,
  progress: Progress = {},
): Promise<DecryptResult> {
  let key: Uint8Array | null = null;
  try {
    key = await deriveKey(passphrase, envelope.salt, progress);
    if (progress.cancelled?.() === true) {
      throw new DerivationCancelled();
    }
    try {
      return {
        ok: true,
        plaintext: gcm(key, envelope.nonce, envelope.header).decrypt(
          envelope.sealed,
        ),
      };
    } catch {
      return { ok: false, error: 'wrong_passphrase_or_damaged' };
    }
  } finally {
    key?.fill(0);
    passphrase.fill(0);
  }
}
