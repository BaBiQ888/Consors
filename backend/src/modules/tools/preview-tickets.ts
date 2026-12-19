import { randomBytes } from 'node:crypto'

// Each service owns an independent set. Store only a digest of the approved
// request, never credentials, request bodies or browser state.
export class PreviewTickets {
  readonly #pending = new Map<string, { binding: string; expires: number }>()
  readonly #limit: number
  readonly #fullMessage: string

  constructor(limit: number, fullMessage: string) {
    this.#limit = limit
    this.#fullMessage = fullMessage
  }

  expire(now: number) {
    for (const [nonce, ticket] of this.#pending) {
      if (ticket.expires <= now) this.release(nonce)
    }
  }

  issue(binding: string, now: number) {
    if (this.#pending.size >= this.#limit) throw Error(this.#fullMessage)
    const nonce = randomBytes(24).toString('hex')
    const expires = now + 120000
    this.#pending.set(nonce, { binding, expires })
    return { nonce, expires }
  }

  // App delivery and embedding previews are spent even on a mismatched attempt.
  take(nonce: unknown) {
    if (typeof nonce !== 'string') return
    const ticket = this.#pending.get(nonce)
    this.release(nonce)
    return ticket?.binding
  }

  // A mismatched tool call cannot revoke a different owner's approval.
  consumeMatching(nonce: unknown, binding: string) {
    if (typeof nonce !== 'string' || this.#pending.get(nonce)?.binding !== binding) return false
    this.release(nonce)
    return true
  }

  release(nonce: string) {
    this.#pending.delete(nonce)
  }
}
