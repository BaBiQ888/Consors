// A missing confirmation is deliberately different from an explicit refusal.
// A refused message may be retried. An uncertain one remains blocked.
export type DeliveryState = 'unknown' | 'refused' | 'sent'
export type Reservation =
  | { duplicate: 'sent' | 'unknown' }
  | { finish(state: DeliveryState): void }
export interface DeliveryRepository {
  reserve(id: string): Reservation
}

type Acknowledge = (state: DeliveryState) => void
type Submit = (acknowledge: Acknowledge) => Promise<void>

const uncertain = '平台未确认是否受理。请先核对外部记录，系统已拦截相同内容的重发。'

// The callback is scoped to this reservation, never exposed to a browser.
// A transport can report twice, reject after reporting or ignore cancellation.
export async function sendOnce(
  repository: DeliveryRepository,
  id: string,
  signal: AbortSignal,
  submit: Submit,
) {
  if (signal.aborted) throw Error('本次操作已取消。')
  const reservation = repository.reserve(id)
  if ('duplicate' in reservation) {
    throw Error(reservation.duplicate === 'sent' ? '平台已受理过相同内容，未重复发送。' : uncertain)
  }
  const accepted = reservation
  const result = await new Promise<DeliveryState>((resolve) => {
    let done = false
    const abort = () => acknowledge('unknown')
    function acknowledge(state: DeliveryState) {
      if (done) return
      done = true
      signal.removeEventListener('abort', abort)
      try {
        accepted.finish(state)
        resolve(state)
      } catch {
        resolve('unknown')
      }
    }
    signal.addEventListener('abort', abort, { once: true })
    try {
      void submit(acknowledge).then(abort, abort)
    } catch {
      abort()
    }
  })
  if (result === 'unknown') throw Error(uncertain)
  if (result === 'refused') throw Error('平台明确拒绝了请求，请检查授权和目标后重新核对。')
  return { accepted: true, receipt: id.slice(0, 12) }
}
