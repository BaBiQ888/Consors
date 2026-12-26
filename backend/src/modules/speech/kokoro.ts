import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { transcribe } from './mandarin.ts'
import type { Synthesizer } from './service.ts'
export const base = new URL('../../../../scripts/speech/', import.meta.url)
export const files = new URL('node_modules/.voices/', base)
const names = [
  'zf_xiaobei',
  'zm_yunjian',
  'zf_xiaoni',
  'zm_yunxi',
  'zf_xiaoxiao',
  'zm_yunxia',
  'zf_xiaoyi',
  'zm_yunyang',
]
const vocab: Record<string, number> = {
  ':': 2,
  ';': 1,
  ',': 3,
  '.': 4,
  '!': 5,
  '?': 6,
  ' ': 16,
  a: 43,
  e: 47,
  f: 48,
  i: 51,
  j: 52,
  k: 53,
  l: 54,
  m: 55,
  n: 56,
  o: 57,
  p: 58,
  s: 61,
  t: 62,
  u: 63,
  w: 65,
  x: 66,
  y: 67,
  ŋ: 112,
  ɑ: 69,
  ɔ: 76,
  ɕ: 77,
  ə: 83,
  ɚ: 85,
  ɛ: 86,
  ɥ: 99,
  ɨ: 101,
  ɻ: 126,
  ʂ: 130,
  ʊ: 135,
  ɤ: 140,
  ʰ: 162,
  '↓': 169,
  '→': 171,
  '↗': 172,
  '↘': 173,
  ʦ: 20,
  ʨ: 21,
  'ꭧ': 23,
}
export function tokenIds(phones: string[]) {
  return BigInt64Array.from(phones, (p) => {
    if (!p) return 0n
    const id = vocab[p]
    if (!Number.isInteger(id)) throw Error('不支持的发音符号。')
    return BigInt(id!)
  })
}
const clock = '/encoder/Gather_output_0'

// For this immutable ONNX export, Gather is the per-token duration vector fed to
// CumSum. Promote its existing GraphProto.value_info (13) to output (12) in RAM.
// Both fields carry the same ValueInfoProto. Never patch an unknown graph.
export function exposeDurations(bytes: Buffer) {
  if (
    createHash('sha256').update(bytes).digest('hex') !==
    'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'
  )
    throw Error('语音模型不匹配。')
  const pos = bytes.lastIndexOf(clock) - 4
  if (pos < 0 || bytes.readUInt32BE(pos) !== 0x6a2e0a18) throw Error('音素对齐不可用。')
  bytes[pos] = 0x62
  return bytes
}
export interface Runtime {
  Tensor: new (
    type: 'int64' | 'float32',
    values: BigInt64Array | Float32Array,
    dims: number[],
  ) => unknown
  InferenceSession: {
    create: (
      b: Uint8Array,
      opts: { intraOpNumThreads: number; interOpNumThreads: number },
    ) => Promise<{
      run: (args: Record<string, unknown>) => Promise<Record<string, { data: unknown }>>
    }>
  }
}

export async function kokoro(): Promise<Synthesizer> {
  const load = createRequire(new URL('package.json', base))
  const ort: Runtime = load('onnxruntime-node')
  const { pinyin }: { pinyin: (s: string, o: { toneType: 'num'; type: 'array' }) => string[] } =
    load('pinyin-pro')
  const graph = exposeDurations(await readFile(new URL('voice.onnx', files)))
  const session = await ort.InferenceSession.create(graph, {
    intraOpNumThreads: 3,
    interOpNumThreads: 1,
  })
  return async (text, voice, speed) => {
    const line = transcribe(text, (s) => pinyin(s, { toneType: 'num', type: 'array' }))
    if (!line || line.length > 500) throw Error('台词不适用。')
    const phones = ['', ...line, '']
    const ids = tokenIds(phones)
    const speaker = await readFile(new URL(names[voice] + '.bin', files))
    if (speaker.length !== 510 * 1024) throw Error('缺少音色。')
    const style = new Float32Array(
      speaker.buffer,
      speaker.byteOffset + (line.length - 1) * 1024,
      256,
    )
    const result = await session.run({
      input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
      style: new ort.Tensor('float32', style, [1, 256]),
      speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
    })
    const ticks = result[clock]?.data,
      samples = result.waveform?.data
    if (!(ticks instanceof BigInt64Array) || !(samples instanceof Float32Array))
      throw Error('合成数据错误。')
    return { samples, phones, ticks: Array.from(ticks, Number) }
  }
}
