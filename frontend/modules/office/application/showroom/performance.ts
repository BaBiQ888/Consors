import { clamp, smooth } from '../photo/surface'

import type { Cue } from './prosody'
export const expressions = ['自然', '微笑', '专注', '惊讶'] as const
export type Expression = (typeof expressions)[number]
export type Mouth = { cue?: Cue; open: number; round: number; wide: number }
export type Direction = {
  expression?: Expression
  mouth?: Mouth
  blink?: number
  aligned?: boolean
  listen?: number
}
export type Acting = Mouth & {
  nod: number
  tilt: number
  reach: number
  spread: number
  blink: number
  brow: number
  smile: number
  talk: number
}
export const silence: Mouth = { open: 0, round: 0, wide: 0 }
export const demoLine = '大家好，今天一起看看新的办公室。'

// Text-only conversations have no sound clock. Segment punctuation into
// rests and approximate articulated beats without synthesizing any speech.
export function script(text: string) {
  const segments: { start: number; end: number; syllable: string }[] = []
  let duration = 0
  for (const syllable of Array.from(text.slice(0, 400))) {
    const stop = /[，。！？；、,.!?:;…\s]/.test(syllable)
    const length = stop
      ? /\s/.test(syllable)
        ? 0.085
        : 0.32
      : /[a-z0-9]/i.test(syllable)
        ? 0.092
        : 0.218
    segments.push({ start: duration, end: duration + length, syllable: stop ? '' : syllable })
    duration += length
  }
  function sample(time: number) {
    const segment = segments.find((s) => time >= s.start && time < s.end)
    if (!segment?.syllable) return silence
    const { start, end, syllable } = segment
    const phase = (time - start) / (end - start)
    const sealed = /[bpm闭不办别明每吧吗们把马妈爸]/i.test(syllable)
    const wide = /[ei一七你意起的今天新里笑谢请]/i.test(syllable)
    const round = /[ouw我五好会务做说用同过出和中工]/i.test(syllable)
    const peak = wide ? 0.41 : round ? 0.64 : /[a大开家看啊]/i.test(syllable) ? 0.97 : 0.71
    const pulse = smooth((phase - (sealed ? 0.24 : -0.12)) / 0.35) * smooth((1.11 - phase) / 0.45)
    return { open: pulse * peak, wide: wide ? pulse : 0, round: round ? pulse : 0 }
  }
  return { duration, sample, atIndex: (i: number) => segments[i]?.start ?? duration }
}

const demo = script(demoLine)
export function rehearsal(time: number, seat: number, count: number) {
  const period = demo.duration + 0.46
  const local = (time % (period * Math.max(1, count))) - seat * period
  return local >= 0 && local < demo.duration ? demo.sample(local) : undefined
}

// Rapid closure followed by a gentler reopening. A per-actor phase keeps
// people with the same outfit from blinking together around a table.
export function blinkAt(t: number, seed: number) {
  const period = 14.7 + 0.18 * (seed % 7)
  const clock = (t + seed * 1.831) % period
  const blink = (dt: number) => smooth(dt / 0.075) * (1 - smooth((dt - 0.101) / 0.148))
  return Math.max(
    blink(clock - 1.45),
    blink(clock - 5.69),
    blink(clock - 6.01) * 0.76,
    blink(clock - 10.28),
  )
}

export class Performance {
  readonly state: Acting = {
    ...silence,
    blink: 0,
    brow: 0,
    smile: 0,
    talk: 0,
    nod: 0,
    tilt: 0,
    reach: 0,
    spread: 0,
  }
  private manual = -1
  private start = -1
  constructor(private seed: number) {}
  step(
    time: number,
    dt: number,
    still: boolean,
    working: boolean,
    discussing: boolean,
    direction: Direction,
  ) {
    const p = this.state
    if (still) {
      Object.assign(p, silence, {
        blink: 0,
        brow: 0,
        smile: 0,
        talk: 0,
        nod: 0,
        tilt: 0,
        reach: 0,
        spread: 0,
      })
      return p
    }
    if (direction.blink && direction.blink !== this.manual) {
      this.manual = direction.blink
      this.start = time
    }
    const { mouth, expression } = direction
    const approach = (from: number, to: number, rate: number) =>
      from + (to - from) * (1 - Math.exp(-dt * rate))
    const gesture = mouth?.cue
    const face = !expression || expression === '自然' ? gesture : undefined
    p.tilt = approach(p.tilt, gesture?.tilt ?? 0, 8)
    p.nod = approach(p.nod, gesture?.nod ?? 0, 14)
    p.reach = approach(p.reach, gesture?.reach ?? 0, 10)
    p.spread = approach(p.spread, gesture?.spread ?? 0, 8)
    const spontaneous = blinkAt(time, this.seed)
    p.blink =
      this.start >= 0 && time - this.start < 0.46
        ? blinkAt(1.45 + (time - this.start) * 0.64, 0)
        : spontaneous
    const expressive = expression === '微笑',
      alert = expression === '惊讶'
    const focus = expression === '专注' || (working && (!expression || expression === '自然'))
    p.brow = approach(
      p.brow,
      face
        ? face.brow
        : alert
          ? 1
          : focus
            ? -0.53
            : mouth
              ? 0.15 + 0.28 * mouth.open
              : discussing
                ? 0.105 * Math.sin(time * 3)
                : 0.046 * Math.sin(time * 1.6),
      9,
    )
    p.smile = approach(
      p.smile,
      face
        ? face.smile
        : expressive
          ? 1
          : focus
            ? -0.38
            : alert
              ? -0.19
              : discussing
                ? 0.19
                : 0.08 * Math.sin(time * 1.38),
      8,
    )
    p.talk = approach(p.talk, mouth ? 1 : 0, 18)
    if (direction.aligned && mouth) {
      p.open = mouth.open
      p.round = mouth.round
      p.wide = mouth.wide
      return p
    }
    p.open = approach(p.open, mouth?.open ?? (alert ? 0.59 : 0), 36)
    p.round = approach(p.round, mouth?.round ?? (alert ? 0.55 : 0), 27)
    p.wide = approach(p.wide, mouth?.wide ?? 0, 26)
    return p
  }
}
