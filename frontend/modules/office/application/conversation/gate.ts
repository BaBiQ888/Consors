// 16 kHz, 64 ms blocks. Keep 256 ms of local pre-roll so consonants
// before a voiced vowel survive. No packets are emitted for idle silence.
export const block = 1024
export type Segment = {
  begin(): void
  push(samples: Float32Array, final: boolean): void
  limit(): void
}
export class SpeechGate {
  private noise = 0.002
  private pre: Float32Array[] = []
  private packets: Float32Array[] = []
  private onset = 0
  private quiet = 0
  private duration = 0
  private talking = false
  constructor(private output: Segment) {}
  get active() {
    return this.talking
  }
  accept(wave: Float32Array, playing: boolean) {
    if (wave.length !== block) throw Error('音频采样长度不匹配。')
    let energy = 0,
      crossings = 0
    for (let i = 0; i < block; i++) {
      energy += wave[i] ** 2
      if (i && wave[i] > 0 !== wave[i - 1] > 0) crossings++
    }
    const level = Math.sqrt(energy / block)
    const threshold = Math.max(playing ? 0.021 : 0.009, this.noise * 3.1)
    if (!this.talking) {
      this.pre.push(wave.slice())
      if (this.pre.length > 5) this.pre.shift()
      if (level > threshold && crossings > 3 && crossings < 460) this.onset++
      else {
        this.onset = 0
        this.noise += 0.08 * (Math.min(level, 0.015) - this.noise)
      }
      if (this.onset >= (playing ? 3 : 2)) {
        this.talking = true
        this.output.begin()
        this.packets = this.pre
        this.pre = []
      }
    } else {
      this.packets.push(wave.slice())
      this.quiet = level < Math.max(0.005, this.noise * 1.9) ? this.quiet + 1 : 0
    }
    if (this.talking) {
      this.duration++
      if (this.duration >= 365) {
        this.reset()
        this.output.limit()
      } else if (this.quiet >= 10) this.finish()
      else if (this.packets.length >= 4) this.emit(false)
    }
    return Math.min(1, level * 9)
  }
  finish() {
    if (this.talking) this.emit(true)
    this.reset()
  }
  reset() {
    this.onset = this.quiet = this.duration = 0
    this.talking = false
    this.pre = []
    this.packets = []
  }
  private emit(final: boolean) {
    const wave = new Float32Array(block * this.packets.length)
    this.packets.forEach((p, index) => wave.set(p, index * block))
    this.packets = []
    this.output.push(wave, final)
  }
}

// Suppress a clear loopback of the employee's own playback. Hardware echo
// cancellation is requested as well. Ambiguous repeats need user review.
export function resemblesPlayback(text: string, played: string) {
  const clean = (s: string) => s.replace(/[^\p{Letter}\p{Number}]/gu, '').toLowerCase()
  const source = clean(played),
    heard = clean(text)
  if (!source || !heard) return false
  if (source.includes(heard)) return true
  if (heard.length < 5) return false
  let matches = 0
  for (let i = 1; i < heard.length; i++) if (source.includes(heard.slice(i - 1, i + 1))) matches++
  return matches / (heard.length - 1) > 0.7
}
