import { delivery } from './delivery.ts'
import { reference } from './spectrum.ts'

export interface Converter {
  extract(wave: Float32Array): Promise<string>
  convert(samples: Float32Array, target: Float32Array, signal: AbortSignal): Promise<Float32Array>
}
export type Synthesizer = (
  text: string,
  voice: number,
  speed: number,
) => Promise<{ samples: Float32Array; phones: string[]; ticks: number[] }>
// The acoustic decoder produces 600 samples per 25 ms alignment frame.
// Reject drift or a partial decode instead of stretching a guessed timeline.
export function encode({ samples, phones, ticks }: Awaited<ReturnType<Synthesizer>>) {
  if (
    !samples.length ||
    samples.length > 24_000 * 40 ||
    phones.length !== ticks.length ||
    ticks.some((t) => !Number.isSafeInteger(t) || t < 1) ||
    ticks.reduce((sum, n) => sum + n, 0) * 600 !== samples.length
  )
    throw Error('声画时间轴不一致。')
  const bytes = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]!
    if (!Number.isFinite(sample)) throw Error('语音数据无效。')
    bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), i * 2)
  }
  return { rate: 24000, pcm: bytes.toString('base64'), phones, ticks }
}
export class SpeechService {
  private pending = 0
  private queue: Promise<void> = Promise.resolve()
  private engine?: Promise<Synthesizer>
  private converter?: Promise<Converter>
  constructor(
    private create: () => Promise<Synthesizer>,
    private load?: () => Promise<Converter>,
  ) {}
  private model() {
    if (!this.load) throw Error('缺少本机音色资源。')
    return (this.converter ??= this.load().catch(() => {
      this.converter = undefined
      throw Error('缺少本机音色资源。')
    }))
  }
  extract(pcm: string, signal: AbortSignal) {
    return this.enqueue(signal, async () => {
      const wave = reference(pcm)
      const model = await this.model()
      signal.throwIfAborted()
      return { embedding: await model.extract(wave) }
    })
  }
  render(text: string, voice: number, signal: AbortSignal, target?: Float32Array) {
    return this.enqueue(signal, async () => {
      this.engine ??= this.create().catch(() => {
        this.engine = undefined
        throw Error('本机语音模型不可用，请检查语音资源。')
      })
      const run = await this.engine
      signal.throwIfAborted()
      const { mood, speed } = delivery(text)
      const result = await run(text, voice, speed).catch(() => {
        throw Error('语音合成失败，请换用简短的中文台词。')
      })
      signal.throwIfAborted()
      if (target) {
        const model = await this.model()
        signal.throwIfAborted()
        const samples = await model.convert(result.samples, target, signal)
        return { ...encode({ ...result, samples }), mood }
      }
      return { ...encode(result), mood }
    })
  }
  private async enqueue<T>(signal: AbortSignal, work: () => Promise<T>) {
    signal.throwIfAborted()
    if (this.pending >= 4) throw Error('本机语音繁忙，请稍后再试。')
    this.pending++
    const job = this.queue.then(async () => {
      signal.throwIfAborted()
      const output = await work()
      signal.throwIfAborted()
      return output
    })
    this.queue = job.then(
      () => {},
      () => {},
    )
    try {
      return await job
    } finally {
      this.pending--
    }
  }
}
