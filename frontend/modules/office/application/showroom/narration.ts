import { record } from '../../../../../shared/contracts/agent-runtime'
import { post } from '../../../../infrastructure/transport/http'
import { boundedJson } from '../../../../../shared/contracts/bytes'
import { silence } from './performance'
import { alignment, phrases } from './phonemes'
import type { Playback } from './voice'

export type Meter = { phone: string; label: string; progress: number }
export type Clip = { buffer: AudioBuffer; track: ReturnType<typeof alignment>; text: string }
export async function synthesize(
  ctx: AudioContext,
  text: string,
  voice: number,
  signal: AbortSignal,
): Promise<Clip> {
  const response = await post('speech', { text, voice }, signal, '需要本机语音服务。')
  if (!response.ok) throw Error('本机语音服务不可用')
  const data = await boundedJson(response, 2800000, signal)
  if (
    !record(data) ||
    data.rate !== 24000 ||
    typeof data.pcm !== 'string' ||
    !Array.isArray(data.phones) ||
    !Array.isArray(data.ticks)
  )
    throw Error('音频格式不符')
  const raw = atob(data.pcm)
  const track = alignment(data.phones, data.ticks, raw.length / 2)
  const buffer = ctx.createBuffer(1, raw.length / 2, 24000)
  const out = buffer.getChannelData(0)
  for (let i = 0; i < out.length; i++) {
    const n = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)
    out[i] = ((n << 16) >> 16) / 32768
  }
  return { track, buffer, text }
}

// One utterance owns at most two buffers. Inference for the next phrase can
// overlap playback, but never advances the face while waiting on the service.
export function narrate(
  text: string,
  voice: number,
  done: (error?: string) => void,
  shared?: AudioContext,
  notify?: (m: Meter) => void,
  prepared?: Promise<Clip | undefined>,
  cancelPrepared?: () => void,
): Playback & { caption: () => string } {
  const lines = phrases(text)
  if (!lines.length) throw Error('请填写中文台词。')
  const ctx = shared ?? new AudioContext()
  const controller = new AbortController()
  let ended = false,
    source: AudioBufferSourceNode | undefined,
    clip: Clip | undefined,
    start = 0
  let loaded: Clip | undefined,
    index = 0,
    loading = false,
    failed = false,
    last = -1
  const abort = () => {
    if (!ended) done('语音暂不可用，请检查本机服务或使用系统朗读。')
  }
  const next = () => {
    if (ended || source) return
    if (!loaded) {
      if (failed) abort()
      else if (index === lines.length && !loading) done()
      return
    }
    clip = loaded
    loaded = undefined
    const node = ctx.createBufferSource()
    source = node
    node.buffer = clip.buffer
    node.connect(ctx.destination)
    node.onended = () => {
      node.disconnect()
      if (ended) return
      source = undefined
      clip = undefined
      next()
    }
    start = ctx.currentTime + 0.045
    node.start(start)
    fetchNext()
  }
  function fetchNext() {
    if (ended || index >= lines.length || loading || loaded) return
    loading = true
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(35000)])
    const requested = lines[index++]
    const request =
      index === 1 && prepared
        ? prepared.then((clip) => clip ?? synthesize(ctx, requested, voice, signal))
        : synthesize(ctx, requested, voice, signal)
    request
      .then((chunk) => {
        if (ended) return
        loaded = chunk
        loading = false
        next()
      })
      .catch(() => {
        failed = true
        loading = false
        if (!source) abort()
      })
  }
  void ctx.resume().catch(abort)
  fetchNext()
  return {
    caption: () => clip?.text ?? '',
    sample() {
      if (!clip || !source || ended) return silence
      const current = ctx.getOutputTimestamp?.().contextTime ?? ctx.currentTime
      const sample = Math.floor((current - start) * 24000)
      const frame = clip.track.at(sample)
      if (notify && current - last >= 0.04) {
        last = current
        notify({
          phone: frame.symbol.trim(),
          label: frame.label,
          progress:
            (index -
              1 -
              Number(loading || !!loaded) +
              Math.max(0, Math.min(1, sample / clip.buffer.length))) /
            lines.length,
        })
      }
      return frame.pose
    },
    pause(p) {
      if (!shared && !ended) void (p ? ctx.suspend() : ctx.resume()).catch(abort)
    },
    dispose() {
      if (ended) return
      ended = true
      controller.abort()
      cancelPrepared?.()
      if (source) {
        source.onended = null
        source.stop()
        source.disconnect()
      }
      source = undefined
      clip = loaded = undefined
      if (!shared) void ctx.close().catch(() => {})
    },
  }
}
