import { phrases } from './phonemes'
import { synthesize, type Clip, narrate } from './narration'

type Snapshot = { enabled: boolean; name: string; line: string; error: string }
const idle: Snapshot = { enabled: false, name: '', line: '', error: '' }

// The user activates a single audio output for the visible office. No consent,
// captions or media survive company changes or a suspended page.
export class RoomSound {
  private ctx?: AudioContext
  private warm?: {
    text: string
    voice: number
    voiceprint?: string
    controller: AbortController
    clip: Promise<Clip | undefined>
  }
  session = 0
  prepare(text: string, voice: number, voiceprint?: string) {
    if (
      !this.ctx ||
      (this.warm?.text === text && this.warm.voice === voice && this.warm.voiceprint === voiceprint)
    )
      return
    this.discard()
    const first = phrases(text)[0]
    if (!first) return
    const controller = new AbortController()
    const clip = synthesize(
      this.ctx,
      first,
      voice,
      AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]),
      voiceprint,
    ).catch(() => undefined)
    this.warm = { text, voice, voiceprint, controller, clip }
  }
  private discard() {
    this.warm?.controller.abort()
    this.warm = undefined
  }
  private player?: ReturnType<typeof narrate>
  private state = idle
  private listeners = new Set<() => void>()
  readonly read = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private update(next: Snapshot) {
    this.state = next
    this.listeners.forEach((f) => f())
  }
  enable() {
    if (this.ctx) return
    try {
      const ctx = (this.ctx = new AudioContext())
      this.update({ ...idle, enabled: true })
      void ctx.resume().catch(() => {
        if (ctx === this.ctx) this.disable('请重新开启声音。')
      })
    } catch {
      this.disable('此设备无法播放会议语音。')
    }
  }
  disable(error = '') {
    this.session++
    this.stop()
    const ctx = this.ctx
    this.ctx = undefined
    if (ctx) void ctx.close().catch(() => {})
    this.update({ ...idle, error })
  }
  interrupt() {
    this.session++
    this.stop()
  }
  stop(preserve = false) {
    if (!preserve) this.discard()
    this.player?.dispose()
    this.player = undefined
    if (this.state.name) this.update({ ...idle, enabled: !!this.ctx })
  }
  speak(name: string, text: string, voice: number, voiceprint?: string) {
    if (!this.ctx) return
    const ready =
      this.warm?.voice === voice && this.warm.text === text && this.warm.voiceprint === voiceprint
        ? this.warm
        : undefined
    if (ready) this.warm = undefined
    this.stop()
    try {
      const player = narrate(
        text,
        voice,
        (error) => {
          if (player !== this.player) return
          if (error)
            this.disable(
              voiceprint
                ? '请检查本机克隆音色，已切回无声动画。'
                : '语音暂不可用，已切回无声动画。',
            )
          else this.stop(true)
        },
        this.ctx,
        undefined,
        ready?.clip,
        () => ready?.controller.abort(),
        voiceprint,
      )
      this.player = player
      this.update({ ...idle, enabled: true, name, line: '正在合成…' })
      return player
    } catch {
      this.disable('语音暂不可用，已切回无声动画。')
    }
  }
  caption(player: ReturnType<typeof narrate>) {
    if (player !== this.player) return false
    const line = player.caption() || '正在合成…'
    if (line !== this.state.line) this.update({ ...this.state, line })
    return true
  }
}
export const roomSound = new RoomSound()
