import { smooth, clamp } from '../photo/surface'

const styles = {
  陈述: { slope: -0.012, gain: 1, brow: 0.14, smile: 0.08, tilt: 0, reach: 0.55, spread: 0.15 },
  询问: { slope: 0.056, gain: 1, brow: 0.66, smile: 0.13, tilt: -0.1, reach: 0.8, spread: 0.55 },
  欣喜: {
    slope: -0.025,
    gain: 1.07,
    brow: 0.36,
    smile: 0.92,
    tilt: 0.04,
    reach: 0.9,
    spread: 0.92,
  },
  提醒: { slope: -0.038, gain: 1.02, brow: -0.46, smile: -0.3, tilt: 0, reach: 0.56, spread: 0 },
  强调: { slope: -0.049, gain: 1.12, brow: -0.18, smile: -0.11, tilt: 0, reach: 1, spread: 0.26 },
  安抚: {
    slope: -0.018,
    gain: 0.89,
    brow: 0.19,
    smile: 0.39,
    tilt: 0.066,
    reach: 0.35,
    spread: 0.32,
  },
}
export type Mood = keyof typeof styles
export function moodFor(input: unknown): Mood {
  return typeof input === 'string' && Object.hasOwn(styles, input) ? (input as Mood) : '陈述'
}

// A slight continuous rise or fall across the phrase. Mapping both endpoints
// to themselves preserves the PCM length. Invert the same curve for the
// lip track so pitch movement cannot accumulate audio/animation drift.
export function contour(out: Float32Array, mood: Mood) {
  const { slope, gain } = styles[mood]
  const raw = out.slice()
  const length = raw.length
  for (let i = 0; i < length; i++) {
    const t = i / length,
      x = i * (1 + slope * (t - 1)),
      j = Math.floor(x)
    const v = raw[j] + ((raw[j + 1] ?? 0) - raw[j]) * (x - j)
    const accent = mood === '强调' ? 1 + 0.07 * Math.sin(Math.PI * 2 * t) : 1
    out[i] = Math.max(-1, Math.min(1, v * gain * accent))
  }
  const k = 1 - slope
  return (offset: number) =>
    Math.round((2 * offset) / (k + Math.sqrt(k * k + (4 * slope * offset) / length)))
}

// The final waveform already includes any timbre conversion and intonation.
// Observe 5 ms power windows once per clip, never on the render thread.
const step = 120
export function acoustics(wave: Float32Array, mood: Mood) {
  const rms = new Float32Array(Math.ceil(wave.length / step))
  let peak = 0
  for (let i = 0; i < rms.length; i++) {
    let sum = 0
    for (let j = i * step; j < (i + 1) * step; j++) sum += (wave[j] ?? 0) ** 2
    rms[i] = Math.sqrt(sum / step)
    peak = Math.max(peak, rms[i])
  }
  const power = (i: number) => rms[i] ?? 0
  const floor = Math.max(0.002, peak * 0.016)
  function edge(at: number, dir: number) {
    if (!dir) return at
    let best = at,
      score = Math.max(0.004, peak * 0.06)
    const frame = Math.round(at / step)
    for (let i = frame - 2; i <= frame + 2; i++) {
      const offset = i * step
      if (Math.abs(offset - at) > 240) continue
      const change = (dir * (power(i) + power(i + 1) - power(i - 1) - power(i - 2))) / 2
      const weight = change * (1 - Math.abs(offset - at) / 800)
      if (weight > score) {
        score = weight
        best = offset
      }
    }
    return best
  }
  // Space gesture peaks at least 430 ms apart so hands follow stressed
  // syllables, not glottal pulses or every phoneme.
  const beats: number[] = []
  for (let i = 0; i < rms.length; i++) {
    if (power(i) < Math.max(floor, peak * 0.39)) continue
    const last = beats.at(-1)
    if (last === undefined || i - last >= 86) beats.push(i)
    else if (power(i) > power(last) && i - last < 40) beats[beats.length - 1] = i
  }
  function frame(sample: number) {
    const i = Math.floor(sample / step)
    let total = 0
    for (let j = -3; j <= 3; j++) total += power(i + j) * (4 - Math.abs(j))
    const energy = total / 16
    const gate = smooth((energy - floor) / Math.max(floor * 3, 0.005))
    const level = clamp(energy / Math.max(0.03, peak * 0.53))
    let beat = 0
    for (const index of beats) {
      const distance = i - index
      const weight = smooth(1 - Math.abs(distance) / (distance < 0 ? 33 : 51))
      beat = Math.max(beat, weight * (0.58 + (0.42 * power(index)) / Math.max(0.01, peak)))
    }
    const envelope = smooth(sample / 3600) * smooth((wave.length - sample) / 4200)
    const style = styles[mood]
    const body = envelope * (0.26 + 0.74 * beat)
    const lift = mood === '询问' ? smooth((sample / wave.length) * 2 - 1) : 0
    return {
      gate,
      level,
      cue: {
        brow: envelope * (style.brow + 0.17 * beat + 0.15 * lift),
        smile: envelope * style.smile,
        tilt: style.tilt * envelope * (0.55 + 0.45 * beat),
        nod: (mood === '提醒' || mood === '强调' ? 0.132 : 0.078) * beat - 0.085 * lift * envelope,
        reach: style.reach * body,
        spread: style.spread * body,
      },
    }
  }
  return { edge, frame }
}
export type Cue = ReturnType<ReturnType<typeof acoustics>['frame']>['cue']
