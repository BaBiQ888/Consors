import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { base, files, type Runtime } from './kokoro.ts'
import { bins, spectrum, level, resample } from './spectrum.ts'
import type { Converter } from './service.ts'

function validated(value: unknown) {
  if (
    !(value instanceof Float32Array) ||
    value.length !== 256 ||
    !value.every((n) => Number.isFinite(n) && Math.abs(n) <= 16) ||
    !value.some((n) => n !== 0)
  )
    throw Error('音色特征无效。')
  return value
}

export function decodeTone(value: unknown) {
  if (typeof value !== 'string' || value.length !== 1368) throw Error('音色特征无效。')
  const b = Buffer.from(value, 'base64')
  if (b.length !== 1024 || b.toString('base64') !== value) throw Error('音色特征无效。')
  return validated(Float32Array.from({ length: 256 }, (_, i) => b.readFloatLE(i * 4)))
}

export async function openvoice(): Promise<Converter> {
  const ort: Runtime = createRequire(new URL('package.json', base))('onnxruntime-node')
  const session = async (name: string, hash: string) => {
    const bytes = await readFile(new URL(name + '.onnx', files))
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('音色模型不匹配。')
    return ort.InferenceSession.create(bytes, { intraOpNumThreads: 3, interOpNumThreads: 1 })
  }
  const encoder = await session(
    'tone_extract',
    'e91c2cb696e199d2519ed8b62ca6e3c8e42cb99ca13955dd6e188051486e681c',
  )
  const converter = await session(
    'tone_color',
    '896195b84b0cb87a828bb8cab06577e9c024356bc9727b1a8f4174154bc0affa',
  )
  const tensor = (data: Float32Array, ...dims: number[]) => new ort.Tensor('float32', data, dims)
  async function embed({ features, frames }: ReturnType<typeof spectrum>) {
    const result = await encoder.run({ input: tensor(features, 1, frames, bins) })
    return validated(result.tone_embedding?.data)
  }
  return {
    async extract(wave) {
      const vector = await embed(spectrum(wave))
      const bytes = Buffer.alloc(1024)
      vector.forEach((n, i) => bytes.writeFloatLE(n, 4 * i))
      return bytes.toString('base64')
    },
    async convert(samples, destination, signal) {
      // Complete the last hop with zeros. Do not stretch the decoder clock.
      const length = Math.ceil((samples.length * 22050) / 24000 / 256) * 256
      const input = spectrum(resample(samples, 24000, 22050, length))
      const { features, frames } = input
      const src = await embed(input)
      signal.throwIfAborted()
      const bands = new Float32Array(features.length)
      for (let j = 0; j < frames; j++)
        for (let i = 0; i < bins; i++) bands[i * frames + j] = features[j * bins + i]!
      const output = await converter.run({
        audio: tensor(bands, 1, bins, frames),
        audio_length: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
        src_tone: tensor(src, 1, 256, 1),
        dest_tone: tensor(destination, 1, 256, 1),
        tau: tensor(Float32Array.of(0.3), 1),
      })
      const wave = output.converted_audio?.data
      if (!(wave instanceof Float32Array) || wave.length !== length)
        throw Error('音色转换长度不符。')
      const { peak, rms } = level(wave)
      if (!(rms > 1e-5)) throw Error('音色转换无效。')
      const gain = Math.min(0.96 / peak, level(samples).rms / rms)
      return resample(wave, 22050, 24000, samples.length).map((v) => v * gain)
    },
  }
}
