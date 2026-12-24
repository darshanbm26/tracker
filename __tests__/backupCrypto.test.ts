/// <reference types="jest" />

// T8.2: the encrypted backup envelope (src/lib/backupCrypto.ts). The key
// derivation runs for real (scrypt N = 2^16), so each round trip takes a few
// hundred milliseconds. All passphrases and contents are fictional.

import { gcm } from '@noble/ciphers/aes.js';
import { scrypt } from '@noble/hashes/scrypt.js';

import {
  BACKUP_MAGIC,
  checkNewPassphrase,
  decodeUtf8Strict,
  decryptBackup,
  DerivationCancelled,
  encodeUtf8,
  encryptBackup,
  HEADER_BYTES,
  MAX_BACKUP_BYTES,
  NONCE_BYTES,
  parseEnvelope,
  SALT_BYTES,
  SCRYPT_LOG_N,
  SCRYPT_MAXMEM,
  SCRYPT_P,
  SCRYPT_R,
  TAG_BYTES,
  type Envelope,
} from '../src/lib/backupCrypto';

jest.setTimeout(60_000);

const PASS = 'correct horse battery staple';
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const utf8 = (text: string) => {
  const bytes = encodeUtf8(text);
  if (bytes === null) throw new Error('test text is not valid UTF-16');
  return bytes;
};
// The platform CSPRNG (expo-crypto in the app).
const nodeRandom = async (count: number) =>
  crypto.getRandomValues(new Uint8Array(count));

function parsed(file: Uint8Array): Envelope {
  const result = parseEnvelope(file);
  if (!result.ok) throw new Error(`envelope refused: ${result.error}`);
  return result.envelope;
}

async function seal(plaintext: string, passphrase = PASS) {
  return encryptBackup(utf8(plaintext), utf8(passphrase), nodeRandom);
}

describe('AES-256-GCM known answers (McGrew and Viega test cases)', () => {
  it('case 13: empty plaintext', () => {
    const out = gcm(new Uint8Array(32), new Uint8Array(12)).encrypt(
      new Uint8Array(0),
    );
    expect(hex(out)).toBe('530f8afbc74536b9a963b4f1c4cb738b');
  });

  it('case 14: one zero block', () => {
    const out = gcm(new Uint8Array(32), new Uint8Array(12)).encrypt(
      new Uint8Array(16),
    );
    expect(hex(out)).toBe(
      'cea7403d4d606b6e074ec5d3baf39d18' + 'd0d1c8a799996bf0265b98b5d48ab919',
    );
  });

  it('case 16: associated data and a partial final block', () => {
    const key = fromHex(
      'feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308',
    );
    const out = gcm(
      key,
      fromHex('cafebabefacedbaddecaf888'),
      fromHex('feedfacedeadbeeffeedfacedeadbeefabaddad2'),
    ).encrypt(
      fromHex(
        'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72' +
          '1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39',
      ),
    );
    expect(hex(out)).toBe(
      '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa' +
        '8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662' +
        '76fc6ece0f4e1768cddf8853bb2d551b',
    );
  });
});

// Made once with Node's OpenSSL scrypt and AES-256-GCM (an independent
// implementation), for the passphrase PASS, the salt 00..0f, the nonce
// f0..fb and the plaintext below.
const REFERENCE = {
  plaintext: '{"fictional":"ಊಟ ₹120"}',
  salt: '000102030405060708090a0b0c0d0e0f',
  nonce: 'f0f1f2f3f4f5f6f7f8f9fafb',
  key: 'd5ad1942d9f1d281e19f8f318fc7ce439fa2135020b010a580f810c8a041451c',
  file:
    '54524b42414b000101100801000102030405060708090a0b0c0d0e0f' +
    'f0f1f2f3f4f5f6f7f8f9fafb' +
    '857b472b9f2296169e9aac27aa88df1a3e932b3fee105a1b6f73b2889d67267c' +
    '0c818cc632af72c4748463713f',
};

describe('interoperability with an independent implementation (OpenSSL)', () => {
  it('derives the same scrypt key', () => {
    const key = scrypt(utf8(PASS), fromHex(REFERENCE.salt), {
      N: 2 ** SCRYPT_LOG_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      dkLen: 32,
    });
    expect(hex(key)).toBe(REFERENCE.key);
  });

  it('decrypts the file OpenSSL made', async () => {
    const result = await decryptBackup(
      parsed(fromHex(REFERENCE.file)),
      utf8(PASS),
    );
    expect(result.ok && decodeUtf8Strict(result.plaintext)).toBe(
      REFERENCE.plaintext,
    );
  });

  it('writes byte-for-byte the same file for the same salt and nonce', async () => {
    const given = [fromHex(REFERENCE.salt), fromHex(REFERENCE.nonce)];
    const file = await encryptBackup(
      utf8(REFERENCE.plaintext),
      utf8(PASS),
      async () => given.shift() ?? new Uint8Array(0),
    );
    expect(hex(file)).toBe(REFERENCE.file);
    expect(file.length).toBe(
      HEADER_BYTES + utf8(REFERENCE.plaintext).length + TAG_BYTES,
    );
  });
});

describe('encryptBackup and decryptBackup', () => {
  it('round-trips, with the exact header and size', async () => {
    const text = '{"rows":["ಕನ್ನಡ","😀"]}';
    const file = await seal(text);
    expect([...file.subarray(0, 12)]).toEqual([
      ...BACKUP_MAGIC,
      0,
      1,
      1,
      SCRYPT_LOG_N,
      SCRYPT_R,
      SCRYPT_P,
    ]);
    expect(file.length).toBe(HEADER_BYTES + utf8(text).length + TAG_BYTES);
    const result = await decryptBackup(parsed(file), utf8(PASS));
    expect(result.ok && decodeUtf8Strict(result.plaintext)).toBe(text);
  });

  it('uses a fresh salt and nonce each time', async () => {
    const one = await seal('same');
    const two = await seal('same');
    expect(hex(one.subarray(12, 40))).not.toBe(hex(two.subarray(12, 40)));
    expect(hex(one)).not.toBe(hex(two));
  });

  it('takes the salt and nonce from the random source, in that order', async () => {
    const asked: number[] = [];
    const random = async (count: number) => {
      asked.push(count);
      return new Uint8Array(count).fill(asked.length);
    };
    const file = await encryptBackup(utf8('x'), utf8(PASS), random);
    expect(asked).toEqual([SALT_BYTES, NONCE_BYTES]);
    expect([...file.subarray(12, 28)]).toEqual(new Array(16).fill(1));
    expect([...file.subarray(28, 40)]).toEqual(new Array(12).fill(2));
  });

  it('refuses a random source that returns the wrong length', async () => {
    const short = async (count: number) => new Uint8Array(count - 1);
    await expect(encryptBackup(utf8('x'), utf8(PASS), short)).rejects.toThrow(
      'wrong length',
    );
  });

  it('clears the passphrase bytes it was given', async () => {
    const passphrase = utf8(PASS);
    const file = await encryptBackup(utf8('x'), passphrase, nodeRandom);
    expect(passphrase.every((b) => b === 0)).toBe(true);
    const again = utf8(PASS);
    await decryptBackup(parsed(file), again);
    expect(again.every((b) => b === 0)).toBe(true);
  });

  it('refuses a wrong passphrase with the combined message', async () => {
    const file = await seal('secret');
    expect(await decryptBackup(parsed(file), utf8(PASS + '!'))).toEqual({
      ok: false,
      error: 'wrong_passphrase_or_damaged',
    });
  });

  it('treats the passphrase as exact bytes: no trimming or normalization', async () => {
    const composed = 'caf\u00e9 au lait 1234';
    const decomposed = 'cafe\u0301 au lait 1234';
    const file = await seal('x', composed);
    expect((await decryptBackup(parsed(file), utf8(decomposed))).ok).toBe(
      false,
    );
    expect((await decryptBackup(parsed(file), utf8(composed + ' '))).ok).toBe(
      false,
    );
    expect((await decryptBackup(parsed(file), utf8(composed))).ok).toBe(true);
  });

  it.each([
    ['salt', 12],
    ['nonce', 30],
    ['ciphertext', HEADER_BYTES + 1],
    ['tag', -1],
  ])('detects a changed %s byte', async (_part, at) => {
    const file = await seal('fictional data');
    const index = at < 0 ? file.length + at : at;
    file[index] ^= 0x01;
    expect((await decryptBackup(parsed(file), utf8(PASS))).ok).toBe(false);
  });

  it('detects a header byte changed in the parsed envelope (associated data)', async () => {
    const file = await seal('fictional data');
    const envelope = parsed(file);
    envelope.header[7] ^= 0x02;
    expect((await decryptBackup(envelope, utf8(PASS))).ok).toBe(false);
  });

  it('detects a file cut short by one byte', async () => {
    const file = await seal('fictional data');
    expect(
      (await decryptBackup(parsed(file.slice(0, -1)), utf8(PASS))).ok,
    ).toBe(false);
  });
});

describe('parseEnvelope', () => {
  function headerWith(changes: Record<number, number>, length = 80) {
    const bytes = new Uint8Array(Math.max(length, HEADER_BYTES));
    bytes.set(BACKUP_MAGIC, 0);
    bytes.set([0, 1, 1, SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P], 6);
    for (const [at, value] of Object.entries(changes)) {
      bytes[Number(at)] = value;
    }
    return bytes.slice(0, length);
  }

  it('accepts the one supported layout and splits it', () => {
    const bytes = headerWith({ 12: 7, 28: 9, 40: 5 });
    const result = parseEnvelope(bytes);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.envelope.header.length).toBe(HEADER_BYTES);
      expect(result.envelope.salt[0]).toBe(7);
      expect(result.envelope.nonce[0]).toBe(9);
      expect(result.envelope.sealed[0]).toBe(5);
      expect(result.envelope.sealed.length).toBe(40);
    }
  });

  it.each([
    ['empty', new Uint8Array(0)],
    ['wrong magic', headerWith({ 0: 0x58 })],
    ['a CSV file', utf8('date,type,amount_rupees\r\n')],
    ['header only, no tag', headerWith({}, HEADER_BYTES + TAG_BYTES - 1)],
  ])('refuses %s as not a backup', (_name, bytes) => {
    expect(parseEnvelope(bytes)).toEqual({ ok: false, error: 'not_backup' });
  });

  it.each([
    ['envelope version 2', { 7: 2 }],
    ['envelope version 256', { 6: 1, 7: 0 }],
    ['another key derivation', { 8: 2 }],
    ['N = 2^15', { 9: 15 }],
    ['N = 2^17', { 9: 17 }],
    ['N = 2^30', { 9: 30 }],
    ['r = 16', { 10: 16 }],
    ['p = 2', { 11: 2 }],
  ])('refuses %s before any key derivation', (_name, changes) => {
    expect(parseEnvelope(headerWith(changes))).toEqual({
      ok: false,
      error: 'unsupported',
    });
  });

  it('refuses a truncated header naming the right magic', () => {
    expect(parseEnvelope(headerWith({}, 7))).toEqual({
      ok: false,
      error: 'unsupported',
    });
    expect(parseEnvelope(headerWith({}, 10))).toEqual({
      ok: false,
      error: 'unsupported',
    });
  });

  it('refuses anything above 16 MiB, and accepts exactly 16 MiB', () => {
    expect(parseEnvelope(headerWith({}, MAX_BACKUP_BYTES + 1))).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(parseEnvelope(headerWith({}, MAX_BACKUP_BYTES)).ok).toBe(true);
  });

  it('bounds scrypt memory to the accepted set', () => {
    expect(SCRYPT_MAXMEM).toBe(128 * 8 * (65536 + 2));
  });
});

describe('cancellation and one derivation at a time', () => {
  it('a cancel before the start never derives', async () => {
    const progress: number[] = [];
    await expect(
      encryptBackup(utf8('x'), utf8(PASS), nodeRandom, {
        onProgress: (f) => progress.push(f),
        cancelled: () => true,
      }),
    ).rejects.toBeInstanceOf(DerivationCancelled);
    expect(progress).toEqual([]);
  });

  it('a cancel during the derivation stops it early', async () => {
    const progress: number[] = [];
    await expect(
      encryptBackup(utf8('x'), utf8(PASS), nodeRandom, {
        onProgress: (f) => progress.push(f),
        cancelled: () => progress.length >= 2,
      }),
    ).rejects.toBeInstanceOf(DerivationCancelled);
    expect(progress.length).toBe(2);
    expect(Math.max(...progress)).toBeLessThan(1);
  });

  it('a cancelled derivation does not block the next one', async () => {
    await expect(
      seal('x').then(() =>
        encryptBackup(utf8('x'), utf8(PASS), nodeRandom, {
          cancelled: () => true,
        }),
      ),
    ).rejects.toBeInstanceOf(DerivationCancelled);
    const file = await seal('after cancel');
    expect((await decryptBackup(parsed(file), utf8(PASS))).ok).toBe(true);
  });

  it('runs two derivations one after the other, never together', async () => {
    const events: string[] = [];
    const watch = (name: string) => ({
      onProgress: () => {
        events.push(name);
      },
    });
    const one = encryptBackup(utf8('a'), utf8(PASS), nodeRandom, watch('a'));
    const two = encryptBackup(utf8('b'), utf8(PASS), nodeRandom, watch('b'));
    await Promise.all([one, two]);
    expect(events.includes('a') && events.includes('b')).toBe(true);
    expect(events.indexOf('b')).toBeGreaterThan(events.lastIndexOf('a'));
  });

  it('reports rising progress that ends at 1', async () => {
    const seen: number[] = [];
    await encryptBackup(utf8('x'), utf8(PASS), nodeRandom, {
      onProgress: (f) => seen.push(f),
    });
    expect(seen.length).toBeGreaterThan(2);
    expect(seen[0]).toBeGreaterThanOrEqual(0);
    expect(seen[0]).toBeLessThan(0.01);
    expect(seen[seen.length - 1]).toBe(1);
    expect(seen.every((f, i) => i === 0 || f >= seen[i - 1])).toBe(true);
  });
});

describe('strict UTF-8', () => {
  it('encodes like the platform for valid text', () => {
    for (const text of ['', 'abc', 'ಊಟ', '₹', '😀', '\u0000', '\uFEFFx']) {
      expect(hex(utf8(text))).toBe(hex(new TextEncoder().encode(text)));
      expect(decodeUtf8Strict(utf8(text))).toBe(text);
    }
  });

  it('refuses unpaired surrogates when encoding', () => {
    expect(encodeUtf8('\uD800')).toBeNull();
    expect(encodeUtf8('a\uDC00b')).toBeNull();
    expect(encodeUtf8('\uD83D\uD83D')).toBeNull();
  });

  it.each([
    ['a lone continuation byte', '80'],
    ['a truncated two-byte form', 'c3'],
    ['a truncated three-byte form', 'e0b2'],
    ['overlong slash (2 bytes)', 'c0af'],
    ['overlong (3 bytes)', 'e080af'],
    ['overlong (4 bytes)', 'f08080af'],
    ['an encoded surrogate', 'eda080'],
    ['above U+10FFFF', 'f4908080'],
    ['an invalid lead byte', 'ff'],
    ['a bad continuation', 'e0b241'],
  ])('refuses %s when decoding', (_name, bytes) => {
    expect(decodeUtf8Strict(fromHex(bytes))).toBeNull();
  });

  it('keeps a leading byte-order mark as U+FEFF', () => {
    expect(decodeUtf8Strict(fromHex('efbbbf61'))).toBe('\uFEFFa');
  });

  it('decodes long text across its internal chunks', () => {
    const text = 'ಕ'.repeat(20_000) + '😀'.repeat(5000);
    expect(decodeUtf8Strict(utf8(text))).toBe(text);
  });
});

describe('checkNewPassphrase', () => {
  it('counts code points, not UTF-16 units', () => {
    expect(checkNewPassphrase('a'.repeat(11))).toBe('too_short');
    expect(checkNewPassphrase('a'.repeat(12))).toBeNull();
    expect(checkNewPassphrase('😀'.repeat(11))).toBe('too_short');
    expect(checkNewPassphrase('😀'.repeat(12))).toBeNull();
    expect(checkNewPassphrase('a'.repeat(1024))).toBeNull();
    expect(checkNewPassphrase('a'.repeat(1025))).toBe('too_long');
    expect(checkNewPassphrase('😀'.repeat(1024))).toBeNull();
  });

  it('does not trim: spaces count', () => {
    expect(checkNewPassphrase('          ab')).toBeNull();
    expect(checkNewPassphrase(' '.repeat(12))).toBeNull();
  });

  it('refuses malformed text', () => {
    expect(checkNewPassphrase('long enough \uD800 text')).toBe('malformed');
  });
});
