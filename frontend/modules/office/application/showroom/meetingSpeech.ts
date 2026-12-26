import type { Company } from '../../../../../shared/domain/office/model'
import { meeting } from '../../../../../shared/domain/collaboration/project'
import { script } from './performance'

// Only the last new contribution in a visible meeting can take the floor.
// Do not replay minutes on load, resume a cancelled turn, or assign CEO text
// to the next employee. Timing is presentation state, never a business event.
export class MeetingSpeech {
  private seen = new Map<string, number>()
  private turn?: { room: string; by: string; line: ReturnType<typeof script>; elapsed: number }
  sync(c: Company, reset: boolean) {
    if (reset) this.turn = undefined
    const counts = new Map<string, number>()
    const note = (room: string, n: number, by: string | undefined, text: string | undefined) => {
      counts.set(room, n)
      if (!reset && n > (this.seen.get(room) ?? 0)) {
        this.turn = by && text ? { room, by, line: script(text), elapsed: 0 } : undefined
      }
    }
    for (const m of c.m16?.meetings ?? []) {
      if (!m.issues.some((i) => !i.resolution)) continue
      const key = 'agenda/' + m.id
      let count = 0
      let latest
      for (let i = 0; i < m.issues.length; i++) {
        const posts = m.issues[i].posts
        const k = key + '/' + i
        if (posts.length > (this.seen.get(k) ?? 0)) latest = posts.at(-1)
        counts.set(k, posts.length)
        count += posts.length
      }
      note(key, count, latest?.by, latest?.text)
    }
    for (const p of c.projects ?? []) {
      if (!meeting(p) || !p.posts?.length) continue
      const last = p.posts.at(-1)
      note(
        'project/' + p.id,
        p.posts.length,
        last && last.by !== 'CEO' ? p.members[last.by]?.id : undefined,
        last?.text,
      )
    }
    this.seen = counts
    if (this.turn && !counts.has(this.turn.room)) this.turn = undefined
  }
  step(
    dt: number,
    room: string | undefined,
    attendees: string[],
    arrived: (id: string) => boolean,
    still: boolean,
  ) {
    const turn = this.turn
    if (!turn) return
    if (
      still ||
      turn.room !== room ||
      !attendees.includes(turn.by) ||
      turn.elapsed >= turn.line.duration
    ) {
      this.turn = undefined
      return
    }
    if (!arrived(turn.by)) return
    const mouth = turn.line.sample(turn.elapsed)
    turn.elapsed += dt
    return { by: turn.by, mouth }
  }
}
