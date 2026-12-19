import { validWorkOrigin } from '../../../../shared/contracts/work-status'
import { record } from '../../../../shared/contracts/agent-runtime'
import { callHarness, supportsEntryFeedback } from '../../platform/application/workspace'
import type { EntryItem } from './entryClient'

const identifier = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s)
const invalid = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u
export const validEvidence = (text: string) => !!text.trim() && text.length <= 1200 && !invalid.test(text)
const mismatch = '等待项已变化，请刷新进度后重新核对。'

// A source card can describe a colleague's wait. Do not open that employee's
// question here or infer a subscription token from the summary.
export function canReadWait(item: EntryItem) {
  return supportsEntryFeedback() && validWorkOrigin(item.origin) && !!item.origin.version &&
    item.open && !item.attention && item.phase === 'listening' &&
    item.wake?.kind === 'evidence' && item.wake.owner === item.owner &&
    !item.wake.received && item.wake.expires > Date.now()
}

export async function readWait(company: string, item: EntryItem, signal: AbortSignal) {
  if (!canReadWait(item)) throw Error(mismatch)
  const life = AbortSignal.any([signal, AbortSignal.timeout(10000)])
  const value: unknown = await callHarness(company, {
    op: 'entryWait', id: item.id, origin: item.origin,
  }, life)
  life.throwIfAborted()
  if (!record(value) || Object.keys(value).length !== 7 ||
    value.id !== item.id || value.owner !== item.owner || !identifier(value.version) ||
    typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) ||
    value.revision < 0 || value.revision >= Number.MAX_SAFE_INTEGER ||
    typeof value.reason !== 'string' || !value.reason.trim() || value.reason.length > 240 ||
    invalid.test(value.reason) || !item.wake || value.expires !== item.wake.expires ||
    value.expires <= Date.now() || value.quiet !== item.wake.quiet) throw Error(mismatch)
  return {
    version: value.version, revision: value.revision, reason: value.reason,
    expires: value.expires, quiet: value.quiet,
  }
}

export type EntryWait = Awaited<ReturnType<typeof readWait>>

export async function sendEvidence(
  company: string, item: EntryItem, wait: EntryWait, eventId: string, draft: string, signal: AbortSignal,
) {
  if (!canReadWait(item) || item.wake?.expires !== wait.expires || item.wake.quiet !== wait.quiet ||
      !validEvidence(draft) || !identifier(eventId)) throw Error(mismatch)
  const life = AbortSignal.any([signal, AbortSignal.timeout(10000)])
  const { version, revision } = wait
  const ack: unknown = await callHarness(company, {
    op: 'entryEvidence', id: item.id, origin: item.origin, version, revision,
    approved: true, eventId, text: draft.trim(),
  }, life)
  life.throwIfAborted()
  if (!record(ack) || ack.id !== item.id || ack.mode !== 'evidence' ||
    ack.accepted !== true || ack.version !== version || ack.revision !== revision + 1 ||
    typeof ack.duplicate !== 'boolean') throw Error(mismatch)
  return ack.duplicate
}
