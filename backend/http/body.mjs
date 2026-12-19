import { readBounded as readBytes } from '../../shared/contracts/bytes.mjs'

// Stripe verifies the exact original bytes. This Buffer is a view, not a copy.
export async function readBounded(stream, limit, signal) {
  const bytes = await readBytes(stream, limit, signal)
  return bytes && Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
