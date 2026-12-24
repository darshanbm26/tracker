/// <reference types="jest" />

// T8.2 Android restore correction: the bounded read of a chosen backup
// (src/lib/backupRead.ts). The fake handle copies the native behaviour of
// expo-file-system's FileSystemFileHandle.read: it allocates
// min(length, size − position) bytes, pads a short read with zeros, and
// moves the position only by the bytes actually read. A pipe has no
// position, and reading it throws. All data is fictional.

import { readBounded, type BoundedReadHandle } from '../src/lib/backupRead';

const MAX = 1000;

type FakeOptions = {
  data: Uint8Array;
  // The descriptor's size, if different from the data (a file that shrank
  // or grew while being read).
  size?: number | null;
  pipe?: boolean;
  readThrows?: boolean;
  closeThrows?: boolean;
  // Bytes appended after the first read (the file grows).
  growBy?: number;
};

function fake(options: FakeOptions) {
  const log = { reads: [] as number[], allocated: [] as number[], closed: 0 };
  let data = options.data;
  let position = 0;
  const handle: BoundedReadHandle = {
    get size() {
      if (options.size !== undefined) return options.size;
      return options.pipe ? null : data.length;
    },
    get offset() {
      return options.pipe ? null : position;
    },
    async readBytes(length: number) {
      log.reads.push(length);
      if (options.pipe || options.readThrows) throw new Error('native');
      const size = options.size ?? data.length;
      const amount = Math.max(0, Math.min(length, size - position));
      log.allocated.push(amount);
      const buffer = new Uint8Array(amount);
      const chunk = data.subarray(position, position + amount);
      buffer.set(chunk);
      position += chunk.length;
      if (options.growBy && log.reads.length === 1) {
        const grown = new Uint8Array(data.length + options.growBy);
        grown.set(data);
        data = grown;
        options.size = grown.length;
      }
      return buffer;
    },
    close() {
      log.closed++;
      if (options.closeThrows) throw new Error('close');
    },
  };
  return { handle, log };
}

const bytesOf = (n: number) =>
  Uint8Array.from({ length: n }, (_, i) => i % 251);

describe('readBounded', () => {
  it('reads a seekable file exactly, then checks the end, then closes', async () => {
    const { handle, log } = fake({ data: bytesOf(600) });
    const result = await readBounded(() => handle, MAX);
    expect(result.ok).toBe(true);
    if (result.ok) expect([...result.bytes]).toEqual([...bytesOf(600)]);
    expect(log.reads).toEqual([600, 1]);
    expect(log.closed).toBe(1);
  });

  it('accepts exactly the limit', async () => {
    const { handle } = fake({ data: bytesOf(MAX) });
    const result = await readBounded(() => handle, MAX);
    expect(result.ok && result.bytes.length).toBe(MAX);
  });

  it('refuses a larger descriptor before reading anything', async () => {
    const { handle, log } = fake({ data: bytesOf(MAX + 1) });
    expect(await readBounded(() => handle, MAX)).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(log.reads).toEqual([]);
    expect(log.closed).toBe(1);
  });

  it('never allocates more than the limit, whatever the descriptor says', async () => {
    const { handle, log } = fake({ data: bytesOf(MAX + 500), size: MAX });
    const result = await readBounded(() => handle, MAX);
    expect(Math.max(...log.allocated)).toBeLessThanOrEqual(MAX);
    // The read is bounded by the descriptor, never by the data behind it.
    expect(result.ok && result.bytes.length).toBe(MAX);
  });

  it('detects a short read (zero-padded natively, position not moved)', async () => {
    const { handle } = fake({ data: bytesOf(400), size: 600 });
    expect(await readBounded(() => handle, MAX)).toEqual({
      ok: false,
      error: 'unreadable',
    });
  });

  it('detects a file that grows while it is read', async () => {
    const { handle } = fake({ data: bytesOf(300), growBy: 10 });
    expect(await readBounded(() => handle, MAX)).toEqual({
      ok: false,
      error: 'unreadable',
    });
  });

  it('refuses a pipe (no position) without an unbounded read', async () => {
    const { handle, log } = fake({ data: bytesOf(300), pipe: true });
    expect(await readBounded(() => handle, MAX)).toEqual({
      ok: false,
      error: 'not_seekable',
    });
    expect(log.reads).toEqual([]);
    expect(log.closed).toBe(1);
  });

  it('refuses a pipe that reports size 0 (no position)', async () => {
    const { handle, log } = fake({ data: bytesOf(300), pipe: true, size: 0 });
    expect(await readBounded(() => handle, MAX)).toMatchObject({
      ok: false,
      error: 'not_seekable',
    });
    expect(log.reads).toEqual([]);
  });

  it('refuses an unknown descriptor size', async () => {
    const { handle, log } = fake({ data: bytesOf(300), size: null });
    expect(await readBounded(() => handle, MAX)).toMatchObject({
      ok: false,
      error: 'not_seekable',
    });
    expect(log.reads).toEqual([]);
  });

  it('refuses when the metadata itself throws', async () => {
    const handle: BoundedReadHandle = {
      get size(): number | null {
        throw new Error('native');
      },
      offset: 0,
      readBytes: async () => new Uint8Array(0),
      close: jest.fn(),
    };
    expect(await readBounded(() => handle, MAX)).toMatchObject({
      error: 'not_seekable',
    });
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it('reports a failure to open, with nothing to close', async () => {
    expect(
      await readBounded(() => {
        throw new Error('native: private path here');
      }, MAX),
    ).toEqual({ ok: false, error: 'unreadable' });
  });

  it('reports a read failure and still closes', async () => {
    const { handle, log } = fake({ data: bytesOf(300), readThrows: true });
    expect(await readBounded(() => handle, MAX)).toEqual({
      ok: false,
      error: 'unreadable',
    });
    expect(log.closed).toBe(1);
  });

  it('returns the bytes even if closing fails', async () => {
    const { handle } = fake({ data: bytesOf(50), closeThrows: true });
    const result = await readBounded(() => handle, MAX);
    expect(result.ok && result.bytes.length).toBe(50);
  });

  it('reads an empty file as empty (the envelope check refuses it)', async () => {
    const { handle } = fake({ data: new Uint8Array(0) });
    const result = await readBounded(() => handle, MAX);
    expect(result.ok && result.bytes.length).toBe(0);
  });

  it('refuses a descriptor that does not start at 0', async () => {
    const { handle } = fake({ data: bytesOf(10) });
    await handle.readBytes(3);
    expect(await readBounded(() => handle, MAX)).toMatchObject({
      error: 'unreadable',
    });
  });

  it('stops when cancelled before the read, and closes', async () => {
    const { handle, log } = fake({ data: bytesOf(300) });
    expect(
      await readBounded(
        () => handle,
        MAX,
        () => true,
      ),
    ).toEqual({ ok: false, error: 'cancelled' });
    expect(log.reads).toEqual([]);
    expect(log.closed).toBe(1);
  });

  it('discards and clears the bytes when cancelled during the read', async () => {
    let calls = 0;
    const { handle, log } = fake({ data: bytesOf(300) });
    const realRead = handle.readBytes.bind(handle);
    let kept: Uint8Array | null = null;
    handle.readBytes = async (n) => {
      const out = await realRead(n);
      if (n === 300) kept = out;
      return out;
    };
    const result = await readBounded(
      () => handle,
      MAX,
      () => ++calls > 1,
    );
    expect(result).toEqual({ ok: false, error: 'cancelled' });
    expect(kept !== null && (kept as Uint8Array).every((b) => b === 0)).toBe(
      true,
    );
    expect(log.closed).toBe(1);
  });

  it('turns a native error after the read into a result', async () => {
    const { handle, log } = fake({ data: bytesOf(20) });
    let reads = 0;
    const base = handle.readBytes.bind(handle);
    const broken: BoundedReadHandle = {
      get size() {
        return handle.size;
      },
      get offset(): number | null {
        if (reads > 0) throw new Error('native');
        return handle.offset;
      },
      readBytes: async (n) => {
        reads++;
        return base(n);
      },
      close: () => handle.close(),
    };
    expect(await readBounded(() => broken, MAX)).toEqual({
      ok: false,
      error: 'unreadable',
    });
    expect(log.closed).toBe(1);
  });
});
