import { cloudPost, currentSession } from './cloud'
import { callHarness } from './workspace'

export type Link = { id: string; handle: string; expires: number }
export type Candidate = { id: string; binding: string; goal: string; owner: string }
export type DeviceCard = {
  revision: string
  state: string
  label: string
  step: string
  reason: string
  next: string
  progress: string
  owner: string
  goal: string
  result: string
  updated: number
  quiet: boolean
  wait?: { reason: string; expires: number; quiet: boolean }
  approval?: {
    id: string
    owner: string
    name: string
    args: object
    destination?: { origin: string; label: string; tool: string }
    error?: string
  }
}
export type Draft = { handle: string; revision: string; text: string; reason: string }

export function sameWait(draft: Draft, handle: string, card: DeviceCard) {
  return !!card.wait && draft.handle === handle && draft.revision === card.revision
}
export function shouldAnnounce(enabled: boolean, previous: DeviceCard, card: DeviceCard) {
  return enabled && previous.revision !== card.revision && !card.quiet && !card.wait?.quiet
}

export function deviceClient(company: string, session: string, signal: AbortSignal) {
  function active() {
    signal.throwIfAborted()
    if (currentSession()?.session !== session) throw Error('登录已变化，请重新核对。')
  }
  async function remote<T>(command: object) {
    active()
    const reply = await cloudPost<T>({ ...command, session, action: 'deviceWork' }, signal)
    active()
    return reply
  }
  return {
    async sources(): Promise<Candidate[]> {
      active()
      const reply = await callHarness(company, { op: 'deviceCandidates' }, signal)
      active()
      return reply.items
    },
    async share({ id, binding }: Candidate) {
      active()
      await callHarness(company, { op: 'deviceShare', session, approved: true, id, binding }, signal)
      active()
    },
    list: () => remote<{ items: Link[] }>({ op: 'list' }),
    revoke: (handle: string) => remote({ op: 'revoke', handle, approved: true }),
    card: (handle: string, ifRevision?: string) =>
      remote<DeviceCard | { unchanged: true }>({ op: 'card', handle, ifRevision }),
    confirm: (handle: string, revision: string, call: string, allow: boolean) =>
      remote({ op: 'confirm', handle, revision, call, allow, approved: true }),
    evidence: ({ handle, text, revision }: Draft) =>
      remote({ op: 'evidence', handle, revision, text, approved: true, eventId: crypto.randomUUID() }),
  }
}
