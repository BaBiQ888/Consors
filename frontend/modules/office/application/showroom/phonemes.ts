import { silence, type Mouth } from './performance'
import { acoustics, type Mood } from './prosody'
import { smooth } from '../photo/surface'

export const voices = [
  '小贝 · 女声',
  '云健 · 男声',
  '小妮 · 女声',
  '云希 · 男声',
  '晓晓 · 女声',
  '云夏 · 男声',
  '小伊 · 女声',
  '云扬 · 男声',
]
export function voiceFor(look: number, voice?: number) {
  return voice ?? Math.abs(look) % voices.length
}

type Phone = { symbol: string; start: number; end: number; pose: Mouth; label: string }
const closed = { pose: silence, label: '停顿' }
function target(symbol: string) {
  const mouth = (label: string, open: number, round: number, wide: number) => ({
    pose: { open, round, wide },
    label,
  })
  if (/[mpb]/.test(symbol)) return mouth('闭唇', 0, 0, 0)
  if (symbol === 'f') return mouth('唇齿', 0.13, 0, 0.45)
  if (/[aɑ]/.test(symbol)) return mouth('开口', 0.97, 0, 0.13)
  if (/[yɥuʊw]/.test(symbol)) return mouth('撮唇', 0.31, 0.96, 0)
  if (/[oɔ]/.test(symbol)) return mouth('圆唇', 0.65, 0.89, 0)
  if (/[ijɨ]/.test(symbol)) return mouth('展唇', 0.27, 0, 0.94)
  if (/[eɛ]/.test(symbol)) return mouth('半开', 0.52, 0, 0.5)
  if (/[ɤɚə]/.test(symbol)) return mouth('半开', 0.58, 0.12, 0)
  if (/[ʂꭧɻ]/.test(symbol)) return mouth('卷舌', 0.27, 0.37, 0.04)
  if (/[ɕʦʨs]/.test(symbol)) return mouth('齿音', 0.155, 0, 0.58)
  if (/[tnl]/.test(symbol)) return mouth('舌尖', 0.225, 0, 0.29)
  if (/[xkŋ]/.test(symbol)) return mouth('舌根', 0.32, 0.08, 0.09)
  return closed
}

// Tone and aspiration extend the preceding articulation. Without audio
// this is the unmodified decoder clock, also used for compatibility checks.
export function alignment(
  phones: string[],
  ticks: number[],
  length: number,
  audio?: { wave: Float32Array; mood: Mood; offset: (i: number) => number },
) {
  if (
    !Array.isArray(phones) ||
    !Array.isArray(ticks) ||
    phones.length !== ticks.length ||
    phones.length < 3 ||
    phones.length > 512
  )
    throw Error('音素序列无效')
  const sequence: Phone[] = []
  let cursor = 0
  for (const [i, symbol] of phones.entries()) {
    const frames = ticks[i]
    if (
      typeof symbol !== 'string' ||
      symbol.length > 1 ||
      !Number.isSafeInteger(frames) ||
      frames < 1
    )
      throw Error('音素时长无效')
    const start = cursor
    cursor += frames * 600
    const prev = sequence.at(-1)
    if (prev && /[→↗↓↘ʰ]/.test(symbol)) {
      prev.end = cursor
      if (symbol === 'ʰ') prev.symbol += symbol
    } else sequence.push({ symbol, start, end: cursor, ...target(symbol) })
  }
  if (cursor !== length || length > 960000) throw Error('音频长度不符')
  const sound = audio && acoustics(audio.wave, audio.mood)
  if (audio && sound) {
    if (audio.wave.length !== length) throw Error('音频长度不符')
    for (let i = 1; i < sequence.length; i++) {
      const left = sequence[i - 1],
        right = sequence[i]
      const jump = right.pose.open - left.pose.open
      const expected = audio.offset(right.start)
      const boundary = sound.edge(expected, Math.abs(jump) > 0.18 ? Math.sign(jump) : 0)
      left.end = right.start = boundary
    }
  }
  function poseAt(sample: number) {
    const i = sequence.findIndex((p) => sample >= p.start && sample < p.end)
    const current = sequence[i]
    if (!current) return { ...closed, symbol: '' }
    const next = sequence[i + 1]
    if (!next || current.label === '闭唇' || current.label === '停顿') return current
    const mix = smooth(
      1 - (current.end - sample) / Math.min(720, (current.end - current.start) * 0.48),
    )
    if (!mix) return current
    const blend = (k: 'open' | 'round' | 'wide') =>
      current.pose[k] + (next.pose[k] - current.pose[k]) * mix
    return { ...current, pose: { open: blend('open'), round: blend('round'), wide: blend('wide') } }
  }
  function at(sample: number) {
    const phone = poseAt(sample)
    if (!sound || sample < 0 || sample >= length) return phone
    const { gate, level, cue } = sound.frame(sample)
    const { open, round, wide } = phone.pose
    const pose: Mouth = {
      open: open * gate * (0.72 + 0.28 * level),
      wide: wide * gate,
      round: round * gate,
      cue,
    }
    return { ...phone, pose }
  }
  return { at, sequence }
}

export function phrases(text: string) {
  const parts: string[] = []
  let line = ''
  for (const c of text.trim().slice(0, 400)) {
    if (line.length + c.length > 36 || (/[a-zA-Z0-9]/.test(c) && line.length >= 14)) {
      parts.push(line)
      line = ''
    }
    line += c
    if (/[。！？!?；;\n]/.test(c) || (line.length >= 14 && /[，,、；;]/.test(c))) {
      parts.push(line)
      line = ''
    }
  }
  if (line.trim()) parts.push(line)
  return parts.filter((part) => /[\p{Script=Han}a-zA-Z0-9]/u.test(part))
}
