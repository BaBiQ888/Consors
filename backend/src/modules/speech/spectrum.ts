// OpenVoice V2 uses a linear magnitude spectrum, not mel bands. Both models
// consume the same features with different strides. Keep FFT tables immutable.
const size = 1024,
  hop = 256,
  pad = (size - hop) / 2
export const bins = size / 2 + 1
const table = Array.from({ length: size }, (_, i) => {
  let j = i,
    reversed = 0
  for (let n = size; n > 1; n >>= 1) {
    reversed = 2 * reversed + (j & 1)
    j >>= 1
  }
  const angle = (-2 * Math.PI * i) / size
  return {
    reversed,
    cos: Math.cos(angle),
    sin: Math.sin(angle),
    window: 0.5 - 0.5 * Math.cos(angle),
  }
})

export function spectrum(wave: Float32Array) {
  if (wave.length < size) throw Error('片段过短。')
  const frames = Math.floor(wave.length / hop)
  const features = new Float32Array(frames * bins)
  const real = new Float64Array(size),
    imag = new Float64Array(size)
  for (let frame = 0; frame < frames; frame++) {
    imag.fill(0)
    for (let i = 0; i < size; i++) {
      const { reversed, window } = table[i]!
      const x = Math.abs(frame * hop + i - pad)
      real[reversed] = wave[x < wave.length ? x : 2 * wave.length - 2 - x]! * window
    }
    for (let width = 2; width <= size; width *= 2) {
      for (let start = 0; start < size; start += width) {
        for (let j = 0; j < width / 2; j++) {
          const left = start + j,
            right = left + width / 2
          const { cos, sin } = table[(j * size) / width]!
          const a = cos * real[right]! - sin * imag[right]!
          const b = sin * real[right]! + cos * imag[right]!
          real[right] = real[left]! - a
          imag[right] = imag[left]! - b
          real[left] = real[left]! + a
          imag[left] = imag[left]! + b
        }
      }
    }
    for (let i = 0; i < bins; i++)
      features[frame * bins + i] = Math.sqrt(real[i]! ** 2 + imag[i]! ** 2 + 1e-6)
  }
  return { frames, features }
}

// Sample on the original time axis. Rounding belongs only at the tail.
export function resample(input: Float32Array, source: number, target: number, length: number) {
  const wave = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const x = (i * source) / target,
      j = Math.floor(x)
    wave[i] = (input[j] ?? 0) * (1 - x + j) + (input[j + 1] ?? 0) * (x - j)
  }
  return wave
}

export function level(wave: Float32Array) {
  let peak = 0,
    energy = 0
  for (const v of wave) {
    peak = Math.max(peak, Math.abs(v))
    energy += v * v
  }
  return { peak, rms: Math.sqrt(energy / wave.length) }
}
export function reference(pcm: string) {
  const bytes = Buffer.from(pcm, 'base64')
  if (
    bytes.length < 22050 * 8 ||
    bytes.length > 22050 * 30 ||
    bytes.length % 2 ||
    bytes.toString('base64') !== pcm
  )
    throw Error('录音应为 4–15 秒。')
  const wave = new Float32Array(bytes.length / 2)
  let clipped = 0
  for (let i = 0; i < wave.length; i++) {
    const v = bytes.readInt16LE(2 * i) / 32768
    wave[i] = v
    if (Math.abs(v) > 0.995) clipped++
  }
  const { peak, rms } = level(wave)
  let voiced = 0,
    first = wave.length,
    last = 0
  const threshold = Math.max(0.006, rms * 0.33)
  for (let i = 0; i + 441 <= wave.length; i += 441) {
    const block = wave.subarray(i, i + 441)
    const power = level(block).rms
    if (power < threshold) continue
    let crossings = 0
    for (let j = 1; j < block.length; j++) if (block[j]! > 0 !== block[j - 1]! > 0) crossings++
    if (crossings >= 2 && crossings < 100) voiced++
    first = Math.min(first, i)
    last = i + 441
  }
  if (voiced < 100 || clipped > wave.length * 0.01 || rms < 0.003 || peak < rms * 1.65)
    throw Error('请使用音量适中、至少两秒清晰说话的单人录音。')
  const clip = wave.slice(Math.max(0, first - 2205), last + 2205)
  return clip.map((v) => v * Math.min(0.95 / peak, 0.1 / rms))
}
