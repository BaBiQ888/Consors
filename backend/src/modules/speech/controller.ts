import { record } from '../../../../shared/contracts/agent-runtime.ts'
import { kokoro } from './kokoro.ts'
import { SpeechService } from './service.ts'

import { openvoice, decodeTone } from './openvoice.ts'
import { Recognition } from './recognition.ts'
import { zipformer } from './zipformer.ts'
const microphone = new Recognition(zipformer)
const local = new SpeechService(kokoro, openvoice)
export function speech(
  data: unknown,
  signal: AbortSignal,
  service = local,
  recognition = microphone,
) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30000)])
  if (record(data) && data.op === 'prepareListening' && Object.keys(data).length === 1) {
    deadline.throwIfAborted()
    return recognition.prepare().then(() => ({ ready: true }))
  }
  if (record(data) && (data.op === 'listen' || data.op === 'release')) {
    const { stream, part, pcm, final } = data
    if (typeof stream !== 'string' || !/^[a-f0-9]{32}$/.test(stream)) throw Error('语音会话无效。')
    if (data.op === 'release' && Object.keys(data).length === 2) {
      recognition.close(stream)
      return Promise.resolve({ closed: true })
    }
    if (
      data.op !== 'listen' ||
      Object.keys(data).length !== 5 ||
      typeof part !== 'number' ||
      !Number.isSafeInteger(part) ||
      part < 0 ||
      part >= 128 ||
      typeof pcm !== 'string' ||
      pcm.length > 21848 ||
      typeof final !== 'boolean'
    )
      throw Error('请检查语音分段。')
    return recognition.listen({ stream, part, pcm, final }, deadline)
  }
  if (record(data) && data.op === 'extract') {
    if (
      Object.keys(data).length !== 3 ||
      data.consent !== true ||
      typeof data.pcm !== 'string' ||
      data.pcm.length > 882000
    )
      throw Error('请先确认本人录音授权并检查音频。')
    return service.extract(data.pcm, deadline)
  }
  const custom = record(data) && Object.hasOwn(data, 'embedding')
  if (
    !record(data) ||
    Object.keys(data).length !== (custom ? 3 : 2) ||
    typeof data.text !== 'string' ||
    !data.text.trim() ||
    data.text.length > 48 ||
    typeof data.voice !== 'number' ||
    !Number.isInteger(data.voice) ||
    data.voice < 0 ||
    data.voice >= 8
  )
    throw Error('请检查台词与音色。')
  return service.render(
    data.text,
    data.voice,
    deadline,
    custom ? decodeTone(data.embedding) : undefined,
  )
}
