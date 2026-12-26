import { record } from '../../../../shared/contracts/agent-runtime'
import { boundedJson } from '../../../../shared/contracts/bytes'
import { post } from '../../../infrastructure/transport/http'
import { desktopClient } from '../../../infrastructure/transport/desktop'
import { validTone, type Tone } from './voiceStore'

export function localVoiceHost() {
  return !!desktopClient || (typeof location !== 'undefined' && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))
}

export function encodeReference(buffer: AudioBuffer) {
  const { length, numberOfChannels: channels, sampleRate } = buffer
  if (
    sampleRate !== 22050 ||
    channels < 1 ||
    channels > 2 ||
    length < 4 * sampleRate ||
    length > 15 * sampleRate
  )
    throw Error('请选择 4–15 秒的单声道或立体声录音。')
  const left = buffer.getChannelData(0),
    right = buffer.getChannelData(channels - 1)
  const bytes = new Uint8Array(length * 2)
  const view = new DataView(bytes.buffer)
  let peak = 0,
    energy = 0,
    clipped = 0
  for (let i = 0; i < length; i++) {
    const sample = (left[i] + right[i]) / 2
    view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true)
    peak = Math.max(peak, Math.abs(sample))
    energy += sample * sample
    if (Math.abs(sample) > 0.995) clipped++
  }
  if (clipped > length * 0.01) throw Error('录音出现削波，请降低录音音量后重试。')
  if (!(energy / length > 0.003 ** 2) || peak < 0.01)
    throw Error('录音太安静，请靠近麦克风正常说话。')
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

export async function importVoice(
  file: File,
  consent: boolean,
  signal: AbortSignal,
): Promise<Tone> {
  if (!consent || !localVoiceHost()) throw Error('请在本机确认录音授权。')
  if (!file.size || file.size > 8 * 1024 * 1024) throw Error('请选择 8 MB 以内的短录音。')
  const ctx = new OfflineAudioContext(1, 1, 22050)
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw Error('无法解码录音，请换用 WAV 或 MP3。')
  })
  signal.throwIfAborted()
  const pcm = encodeReference(buffer)
  const response = await post(
    'speech',
    { op: 'extract', consent, pcm },
    signal,
    '需要本机语音服务。',
  )
  if (!response.ok) throw Error('提取失败，请检查本机音色资源，并使用至少两秒清晰说话的单人录音。')
  const result = await boundedJson(response, 2048, signal)
  if (!record(result) || !validTone(result.embedding)) throw Error('音色特征不可用。')
  signal.throwIfAborted()
  return { id: crypto.randomUUID().replaceAll('-', ''), embedding: result.embedding }
}
