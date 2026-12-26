import { record } from '../../../../../shared/contracts/agent-runtime'
import { boundedJson } from '../../../../../shared/contracts/bytes'
import { post } from '../../../../infrastructure/transport/http'
import { localVoiceHost } from '../voiceImport'
import { block, SpeechGate } from './gate'

type Events = {
  start: () => void
  level: (n: number) => void
  transcript: (text: string, final: boolean) => void
  error: (message: string) => void
  playing: () => boolean
}
function pcm16(samples: Float32Array) {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (const [i, v] of samples.entries())
    view.setInt16(i * 2, Math.round(Math.min(1, Math.max(-1, v)) * 32767), true)
  let out = ''
  for (let i = 0; i < bytes.length; i += 4096)
    out += String.fromCharCode(...bytes.subarray(i, i + 4096))
  return btoa(out)
}
class Utterance {
  readonly key = crypto.randomUUID().replaceAll('-', '')
  private part = 0
  private backlog = 0
  private queue = Promise.resolve()
  private controller = new AbortController()
  private complete = false
  constructor(private events: Events) {}
  append(samples: Float32Array, final: boolean) {
    if (++this.backlog > 32) {
      this.events.error('语音识别积压，请稍后重试。')
      return
    }
    const part = this.part++
    this.queue = this.queue
      .then(async () => {
        const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(12000)])
        signal.throwIfAborted()
        const response = await post(
          'speech',
          { op: 'listen', stream: this.key, part, pcm: pcm16(samples), final },
          signal,
          '需要本机服务。',
        )
        if (!response.ok) throw Error('无法识别。')
        const data = await boundedJson(response, 4096, signal)
        signal.throwIfAborted()
        if (
          !record(data) ||
          data.final !== final ||
          data.part !== part ||
          typeof data.text !== 'string' ||
          data.text.length > 400
        )
          throw Error('语音识别结果无效。')
        this.complete = final
        this.backlog--
        this.events.transcript(data.text, final)
      })
      .catch(() => {
        if (!this.controller.signal.aborted)
          this.events.error('本机识别中断，请检查语音资源后重新打开麦克风。')
      })
  }
  close() {
    this.controller.abort()
    if (!this.complete && this.part)
      void post('speech', { op: 'release', stream: this.key }, AbortSignal.timeout(1800), '').catch(
        () => {},
      )
  }
}

export class Microphone {
  private disposed = false
  private warm = new AbortController()
  private ctx?: AudioContext
  private device?: MediaStream
  private processor?: ScriptProcessorNode
  private input?: MediaStreamAudioSourceNode
  private turn?: Utterance
  private idle?: ReturnType<typeof setTimeout>
  private gate = new SpeechGate({
    begin: () => {
      this.turn?.close()
      this.turn = new Utterance(this.events)
      this.watch()
      this.events.start()
    },
    push: (wave, final) => this.turn?.append(wave, final),
    limit: () => this.events.error('这段话超过 23 秒，已停止且未发送。请分几句说。'),
  })
  constructor(private events: Events) {}
  private watch() {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.events.error('两分钟未说话，麦克风已关闭。'), 120000)
  }
  async open() {
    if (!localVoiceHost() || !navigator.mediaDevices?.getUserMedia || !window.AudioContext)
      throw Error('请在支持麦克风的本机浏览器打开。')
    const ctx = (this.ctx = new AudioContext({ sampleRate: 16000 }))
    void ctx.resume().catch(() => {})
    const signal = AbortSignal.any([this.warm.signal, AbortSignal.timeout(12000)])
    void post('speech', { op: 'prepareListening' }, signal, '')
      .then(async (response) => {
        if (!response.ok) throw Error()
        await response.text()
      })
      .catch(() => {
        if (!this.disposed) this.events.error('无法启动识别，请检查本机语音资源后重试。')
      })
    const device = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: {
        channelCount: 1,
        noiseSuppression: true,
        autoGainControl: true,
        echoCancellation: true,
      },
    })
    if (this.disposed) {
      device.getTracks().forEach((t) => t.stop())
      return false
    }
    this.device = device
    const track = device.getAudioTracks()[0]
    if (!track || track.readyState !== 'live' || ctx.sampleRate !== 16000)
      throw Error('麦克风不可用，请检查输入设备。')
    track.onended = () => this.events.error('麦克风已断开。')
    if (ctx.state !== 'running') await ctx.resume()
    if (this.disposed) return false
    this.input = ctx.createMediaStreamSource(device)
    // The single-file page prohibits external worklet scripts. Process short
    // blocks locally and leave the node's output silent (no mic monitoring).
    const processor = (this.processor = ctx.createScriptProcessor(block, 1, 1))
    processor.onaudioprocess = (e) => {
      if (this.disposed) return
      const level = this.gate.accept(e.inputBuffer.getChannelData(0), this.events.playing())
      this.events.level(level)
    }
    this.input.connect(processor)
    processor.connect(ctx.destination)
    this.watch()
    return true
  }
  finish() {
    this.gate.finish()
  }
  close() {
    if (this.disposed) return
    this.disposed = true
    this.warm.abort()
    clearTimeout(this.idle)
    this.turn?.close()
    this.turn = undefined
    this.gate.reset()
    if (this.processor) this.processor.onaudioprocess = null
    this.input?.disconnect()
    this.processor?.disconnect()
    this.device?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
    if (this.ctx) void this.ctx.close().catch(() => {})
  }
}
