import { record } from '../../../../shared/contracts/agent-runtime.ts'
import { kokoro } from './kokoro.ts'
import { SpeechService } from './service.ts'

const local = new SpeechService(kokoro)
export function speech(data: unknown, signal: AbortSignal, service = local) {
  if (
    !record(data) ||
    Object.keys(data).length !== 2 ||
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
    AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  )
}
