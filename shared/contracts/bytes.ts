// The first chunk is usually the whole payload. On fragmented input grow one
// bounded buffer rather than retaining a JS object per byte until JSON.parse.
export async function readBounded(stream: ReadableStream<Uint8Array> | null, limit: number, signal?: AbortSignal) {
  if (!stream) return new Uint8Array(0)
  const reader = stream.getReader()
  const cancel = () => void reader.cancel().catch(() => {})
  let bytes: Uint8Array = new Uint8Array(0)
  let size = 0
  let done = false
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    signal?.throwIfAborted()
    for (;;) {
      const part = await reader.read()
      signal?.throwIfAborted()
      if (part.done) {
        done = true
        return bytes.subarray(0, size)
      }
      const chunk = part.value
      if (!ArrayBuffer.isView(chunk) || chunk.BYTES_PER_ELEMENT !== 1) throw Error('无效的字节流。')
      if (!chunk.byteLength) continue
      const next = size + chunk.byteLength
      if (next > limit) return null
      if (!size && chunk.buffer.byteLength <= limit) {
        bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      } else {
        if (next > bytes.length) {
          const grown = new Uint8Array(Math.min(limit, Math.max(next, 4096, bytes.length * 2)))
          grown.set(bytes.subarray(0, size))
          bytes = grown
        }
        bytes.set(chunk, size)
      }
      size = next
    }
  } finally {
    if (!done) cancel()
    reader.releaseLock()
    signal?.removeEventListener('abort', cancel)
  }
}

// JSON.parse may inflate even small inputs into very large numbers of arrays
// and objects. Count structural characters outside escaped strings first.
// A snapshot's raw string is validated separately by the storage service.
export function parseBounded(bytes: Uint8Array): unknown {
  const text = new TextDecoder().decode(bytes)
  let quoted = false
  let depth = 0
  let containers = 0
  let separators = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted && ch === '\\') i++
    else if (ch === '"') quoted = !quoted
    else if (!quoted) {
      if (ch === '[' || ch === '{') {
        if (++depth > 128 || ++containers > 100000) throw Error('数据结构过大。')
      } else if (ch === ']' || ch === '}') depth--
      else if (ch === ',' && ++separators > 400000) throw Error('数据条目过多。')
    }
  }
  try {
    return JSON.parse(text)
  } catch {
    throw Error('服务数据格式不正确。')
  }
}

export function discard(response: Pick<Response, 'body'>) {
  void response.body?.cancel().catch(() => {})
}

export async function boundedJson(response: Response, limit: number, signal?: AbortSignal) {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    discard(response)
    throw Error('服务响应缺失或超限。')
  }
  const bytes = await readBounded(response.body, limit, signal)
  if (bytes === null) throw Error('服务响应超限。')
  return parseBounded(bytes)
}
