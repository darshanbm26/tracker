// Reading a chosen backup file with a hard size bound (task T8.2, Android
// restore correction). Pure: the file is reached only through the small
// handle interface below, which the app implements with expo-file-system's
// `File.open()` on the picker's original content:// URI (read-only).
//
// Why this shape (owner decision, T8.2 restore correction):
// - The only installed API that reads a bounded number of bytes from a
//   content:// URI is the file handle's `readBytes(length)`. Natively it
//   allocates min(length, size − position) bytes, where `size` is the size
//   of the opened descriptor itself (fstat), not the provider's metadata.
// - That handle needs a seekable descriptor. Providers that hand out a pipe
//   (no position) can only be read whole, unbounded, so they're refused
//   instead, with advice to download the file and choose it from Downloads.
// - Natively, a short read returns a buffer padded with zeros to the
//   requested length, but the position only moves by the bytes actually
//   read. So after reading, the position must equal the size, and one more
//   read must return nothing; otherwise the file changed or couldn't be
//   read completely.
// - Nothing here can delete or write: the interface has no such methods.
// - It never throws: every native failure becomes a result.

export type BoundedReadHandle = {
  // Size of the opened descriptor, or null if it can't be determined.
  readonly size: number | null;
  // Current position, or null if the descriptor isn't seekable (a pipe).
  readonly offset: number | null;
  readBytes(length: number): Promise<Uint8Array>;
  close(): void;
};

export type BoundedReadError =
  // Larger than the limit: nothing was read.
  | 'too_large'
  // The provider gives no seekable descriptor, so no bounded read exists.
  | 'not_seekable'
  // Opening or reading failed, or the file changed while being read.
  | 'unreadable'
  // The caller stopped wanting the result; any bytes read were cleared.
  | 'cancelled';

export type BoundedReadResult =
  { ok: true; bytes: Uint8Array } | { ok: false; error: BoundedReadError };

const isLength = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

// Reads the whole file, at most `max` bytes, or explains why not. The
// handle is always closed. `cancelled` is checked between steps; a native
// read already started can't be interrupted, but its result is discarded.
export async function readBounded(
  open: () => BoundedReadHandle,
  max: number,
  cancelled: () => boolean = () => false,
): Promise<BoundedReadResult> {
  let handle: BoundedReadHandle;
  try {
    handle = open();
  } catch {
    return { ok: false, error: 'unreadable' };
  }
  let bytes: Uint8Array | null = null;
  try {
    let size: number | null;
    let start: number | null;
    try {
      size = handle.size;
      start = handle.offset;
    } catch {
      return { ok: false, error: 'not_seekable' };
    }
    if (!isLength(start) || !isLength(size)) {
      return { ok: false, error: 'not_seekable' };
    }
    if (start !== 0) {
      return { ok: false, error: 'unreadable' };
    }
    if (size > max) {
      return { ok: false, error: 'too_large' };
    }
    if (cancelled()) {
      return { ok: false, error: 'cancelled' };
    }
    let extra: Uint8Array;
    let end: number | null;
    try {
      bytes = await handle.readBytes(size);
      end = handle.offset;
      // A complete read: exactly `size` bytes, and the position moved by
      // all of them (a short read is zero-padded natively but doesn't
      // move it).
      if (bytes.length !== size || end !== size) {
        return { ok: false, error: 'unreadable' };
      }
      extra = await handle.readBytes(1);
    } catch {
      return { ok: false, error: 'unreadable' };
    }
    if (extra.length !== 0) {
      // The file grew while it was read.
      return { ok: false, error: 'unreadable' };
    }
    if (cancelled()) {
      return { ok: false, error: 'cancelled' };
    }
    const result = bytes;
    bytes = null;
    return { ok: true, bytes: result };
  } finally {
    bytes?.fill(0);
    try {
      handle.close();
    } catch {
      // Closing is best effort; the result stands.
    }
  }
}
