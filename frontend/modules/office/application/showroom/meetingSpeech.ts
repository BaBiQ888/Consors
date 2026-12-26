import type { Company } from '../../../../../shared/domain/office/model'
import { meeting } from '../../../../../shared/domain/collaboration/project'
import { focus } from '../conversation/focus'
import { script } from './performance'
import { voiceFor } from './phonemes'
import { roomSound, type RoomSound } from './roomSound'

type Turn = {
  room: string
  by: string
  text: string
  name: string
  voice: number
  voiceprint?: string
  audible: boolean
  session: number
}
const examples = [
  '欢迎大家来参加今天的例会！',
  '下午一起核对预算，可以吗？',
  '请注意交付时间和延期风险。',
  '辛苦了，我们明天再碰面。',
]

// Only newly observed posts enter this bounded presentation queue. Rehearsals
// never create business events. A CEO interruption ends playback immediately.
export class MeetingSpeech {
  private seen = new Map<string, number>()
  private queue: Turn[] = []
  private turn?: Turn & {
    line: ReturnType<typeof script>
    elapsed: number
    player?: ReturnType<RoomSound['speak']>
  }
  constructor(private audio: RoomSound = roomSound) {}
  get active() {
    return !!this.turn || !!this.queue.length
  }
  clear() {
    if (this.turn?.player) this.audio.stop()
    this.turn = undefined
    this.queue = []
  }
  private add(c: Company, room: string, by?: string, text?: string) {
    if (!by) {
      this.clear()
      return
    }
    if (!text?.trim()) return
    const employee = c.staff?.find((s) => s.id === by)
    const audible = this.audio.read().enabled
    if (!audible) this.clear()
    if (this.queue.length >= 12) this.queue.shift()
    this.queue.push({
      room,
      by,
      text: text.slice(0, 400),
      name: employee?.name ?? '',
      voiceprint: employee?.appearance?.voiceprint,
      voice: voiceFor(employee?.look ?? 0, employee?.appearance?.voice),
      audible,
      session: this.audio.session,
    })
  }
  briefing(c: Company, by: string, line: string) {
    if (this.audio.read().enabled) this.add(c, 'brief', by, line)
  }
  demo(c: Company, ids: string[]) {
    this.clear()
    if (this.audio.read().enabled)
      ids.slice(0, 4).forEach((id, i) => this.add(c, 'demo', id, examples[i]))
  }
  sync(c: Company, reset: boolean) {
    if (reset) this.clear()
    const counts = new Map<string, number>()
    for (const m of c.m16?.meetings ?? []) {
      if (!m.issues.some((i) => !i.resolution)) continue
      const room = 'agenda/' + m.id
      counts.set(room, 1)
      for (const [i, issue] of m.issues.entries()) {
        const key = room + '/' + i
        counts.set(key, issue.posts.length)
        if (reset || issue.resolution) continue
        for (const p of issue.posts.slice(this.seen.get(key) ?? 0))
          this.add(c, room, p.mode === 'ceo' ? undefined : p.by, p.text)
      }
    }
    for (const p of c.projects ?? []) {
      if (!meeting(p) || !p.posts?.length) continue
      const room = 'project/' + p.id
      counts.set(room, p.posts.length)
      if (!reset)
        for (const post of p.posts.slice(this.seen.get(room) ?? 0))
          this.add(c, room, post.by === 'CEO' ? undefined : p.members[post.by]?.id, post.text)
    }
    this.seen = counts
    if (
      this.turn &&
      this.turn.room !== 'demo' &&
      this.turn.room !== 'brief' &&
      !counts.has(this.turn.room)
    )
      this.clear()
    this.queue = this.queue.filter(
      (t) => t.room === 'demo' || t.room === 'brief' || counts.has(t.room),
    )
  }
  step(
    dt: number,
    room: string | undefined,
    attendees: string[],
    arrived: (id: string) => boolean,
    still: boolean,
  ) {
    const call = focus()
    if (still || !room || (call && (call.room !== room || call.hearing))) {
      this.clear()
      return
    }
    const eligible = (t: Turn) =>
      t.session === this.audio.session && t.room === room && attendees.includes(t.by)
    if (this.turn && !eligible(this.turn)) {
      if (this.turn.player) this.audio.stop()
      this.turn = undefined
    }
    if (!this.turn) {
      this.queue = this.queue.filter(eligible)
      const next = this.queue.shift()
      if (!next) return
      this.turn = { ...next, line: script(next.text), elapsed: 0 }
    }
    const t = this.turn
    if (!arrived(t.by)) {
      if (t.player) this.clear()
      return
    }
    if (t.audible && !t.player) {
      t.audible = false
      if (this.audio.read().enabled && t.session === this.audio.session)
        t.player = this.audio.speak(t.name, t.text, t.voice, t.voiceprint)
    }
    if (t.player) {
      if (!this.audio.caption(t.player)) {
        this.turn = undefined
        return
      }
      if (!t.player.caption()) return
      const next = this.queue[0]
      if (
        next &&
        next.audible &&
        eligible(next) &&
        next.session === this.audio.session &&
        arrived(next.by)
      )
        this.audio.prepare(next.text, next.voice, next.voiceprint)
      return { by: t.by, mouth: t.player.sample(), aligned: true }
    }
    if (t.elapsed >= t.line.duration) {
      this.turn = undefined
      return
    }
    const mouth = t.line.sample(t.elapsed)
    t.elapsed += dt
    return { by: t.by, mouth, aligned: false }
  }
}
