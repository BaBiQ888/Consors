import { readBounded as readBytes } from '../../../shared/contracts/bytes.ts'

// Stripe verifies the exact original bytes. This Buffer is a view, not a copy.
export async function readBounded(stream: ReadableStream<Uint8Array> | null, limit: number, signal?: AbortSignal) {
  const bytes = await readBytes(stream, limit, signal)
  return bytes && Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
