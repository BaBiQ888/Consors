import { openWorkCommands } from './open-work.mjs'
import { acceptDelivery } from '../domain/delivery-review.mjs'
import { checkEntryStop, readEntry } from './entry.mjs'
import { wakeCommand } from './wake-queue.mjs'
import { memoryCommand } from './memory-commands.mjs'
import { experienceCommand } from './experience-commands.mjs'
import { spaceOf } from './sessions.mjs'
import { check, code, text, admit, pruneRoster, restrictedRoots } from '../domain/orders.mjs'
import { hash, ended, sessionOf, sessionCapacity, rootOf, find, event } from '../domain/turns.mjs'

// Mutations commit synchronously. Scripted receipts may queue before reading
// any work orders. Previewing an already chosen snapshot can await I/O.
export function workOrders(options) {
  return employeeCommands(options).request
}

export function employeeCommands({
  store, sessions, runtime, snapshot, policy, available, readStatus, restrictSchedules,
}) {
  // One digest, one short receipt per service. Replays in a delivery burst
  // need only the indexed revision. A cache miss always uses the journal.
  let lastEvidence
  function persist(key, state, schedule = true) {
    check(
      Buffer.byteLength(JSON.stringify(state)) < 12 * 1024 * 1024,
      '本机记录较多，请先清除已完成的旧工作单。',
    )
    store.write(key, state)
    if (schedule) runtime.kick(key)
  }
  async function request(raw) {
    check(available(), '员工后台暂不可用，请检查本机服务。')
    const submitting = ['submit', 'continue', 'rework'].includes(raw?.op)
    const d = submitting || raw?.op === 'restrict' ? structuredClone(raw) : raw
    check(typeof d?.client === 'string' && /^[0-9a-f]{48}$/.test(d.client) && code(d.company))
    const key = JSON.stringify([d.client, d.company])
    if (d.op === 'workStatus') return readStatus(key, d)
    if (d.op === 'entry') return readEntry(store, key, d)
    const space = spaceOf(key)
    if (['memory', 'memoryIndex', 'saveMemory', 'forgetMemory'].includes(d.op))
      return memoryCommand({ store, runtime, key, space, d })
    if (['experience', 'remember', 'forget'].includes(d.op))
      return experienceCommand({ store, runtime, key, space, d })
    const revision = store.revision?.(key)
    if (d.op === 'read' && revision && d.ifRevision === revision)
      return { unchanged: true, revision }
    if (
      d.op === 'read' &&
      d.sessionChanges === true &&
      revision &&
      typeof d.ifRevision === 'string' &&
      d.ifRevision.length < 192 &&
      d.ifRevision.slice(0, d.ifRevision.lastIndexOf('.')) ===
        revision.slice(0, revision.lastIndexOf('.'))
    )
      return { sessionsOnly: true, sessions: store.sessionStore.list(space), revision }
    if (d.op === 'sessions') {
      const owners = d.owners
      check(
        owners === undefined ||
          (Array.isArray(owners) && owners.length <= sessionCapacity && owners.every(code)),
      )
      const list = store.sessionStore.list(space, owners && [...new Set(owners)])
      return { sessions: list, revision }
    }
    if (d.op === 'record') {
      check(sessions && d.kind === 'reply' && code(d.owner) && text(d.id, 256))
      const session = await sessions.record({ space, owner: d.owner, kind: d.kind, id: d.id })
      return { session }
    }
    async function render(state, version) {
      const result = await snapshot(state, key)
      if (version) result.revision = version
      return result
    }
    const signature = d.op === 'wake' && d.mode === 'evidence' && revision
      ? hash(d) : undefined
    if (signature && lastEvidence?.signature === signature && lastEvidence.revision === revision)
      return { ...lastEvidence.ack, duplicate: true }
    const s = store.read(key) ?? {
      company: d.company,
      sessions: [],
      employees: [],
      grants: [],
      tasks: [],
    }

    if (d.op === 'read') return render(s, revision)
    if (d.op === 'wake') {
      const ack = wakeCommand(s, d)
      if (!ack.duplicate) {
        if (d.mode === 'cancel') runtime.stop(key, d.id)
        else persist(key, s)
      }
      if (signature)
        lastEvidence = { signature, revision: ack.duplicate ? revision : store.revision(key), ack: { ...ack } }
      return ack
    }
    if (d.op === 'acceptDelivery') {
      if (acceptDelivery(s.tasks, key, d)) persist(key, s, false)
      return { accepted: true, id: d.id, deliveryVersion: d.deliveryVersion }
    }
    if (submitting) {
      const removed = code(d.id) && store.wasRemoved?.(key, d.id)
      const canRecall = ({ owner, session, id }) => store.experience?.get(space, owner, session, id)
      function canReadMemory({ owner, session, revision }) {
        const index = store.memory?.index(space, owner, session)
        return index?.revision === revision && index.titles.length > 0
      }
      if (admit(s, d, { ...policy, canRecall, canReadMemory, key }, removed)) persist(key, s)
      // The board refresh uses its own revision. Do not preview unrelated
      // approvals or serialize every order just to acknowledge acceptance.
      if (d.op === 'rework') return { accepted: true, id: d.id, reworkOf: d.reworkOf }
      if (d.op === 'continue') return { accepted: true, id: d.id, continuedFrom: d.continuedFrom }
      if (d.origin?.version) return { accepted: true, id: d.id }
    } else if (d.op === 'preference') {
      const ses = sessionOf(s, d.owner)
      check(ses && ses.id === d.session && d.approved === true && text(d.text, 400, true))
      check(
        !sessions?.busy(space, d.owner) &&
          !s.tasks.some((t) => !ended(t) && t.team.includes(d.owner)),
        '请在本人的所有工作单结束后调整偏好。',
      )
      check((ses.preference || '') === d.previous, '偏好已被另一个窗口更改，请刷新。')
      ses.preference = d.text.trim()
      ses.updated = Math.max(ses.updated, Date.now())
      if (store.sessionStore) {
        store.sessionStore.updatePreference(space, ses)
        return render(s, store.revision(key))
      }
      persist(key, s)
    } else if (d.op === 'restrict') {
      runtime.stopMany(key, restrictedRoots(s, d))
      restrictSchedules?.(space, d.people)
    } else {
      const task = find(s, d.id)
      check(task, '此工作单已不存在。')
      if (d.op === 'stop') {
        if (d.origin !== undefined) checkEntryStop(task, d)
        runtime.stop(key, task.id)
        if (d.origin !== undefined) return { accepted: true, id: task.id }
      } else if (d.op === 'confirm') {
        check(
          task.phase === 'approval' && task.pending?.id === d.call && typeof d.allow === 'boolean',
          '工具确认已过期。',
        )
        runtime.confirm(key, task.id, d.call, d.allow)
      } else if (d.op === 'revoke') {
        const root = rootOf(s, task)
        check(root && !ended(root) && root.grants.some((g) => g.id === d.grant), '此授权已结束。')
        runtime.stopMany(key, [root.id], (state) => {
          const target = find(state, root.id)
          target.grants = target.grants.filter((g) => g.id !== d.grant)
          event(target, 'revoke', '已撤回本单工具授权。')
        })
      } else if (d.op === 'resolve') {
        check(
          task.phase === 'uncertain' &&
            typeof d.call === 'string' &&
            !!d.call &&
            task.pending?.id === d.call &&
            d.approved === true,
          '请先核对待确认回执。',
        )
        runtime.stopMany(key, [task.id], (state) => {
          const target = find(state, task.id)
          target.phase = 'stopped'
          target.result = '已人工核对并结束，未自动重发。'
          event(target, 'resolved', target.result, { call: d.call })
          delete target.pending
        })
      } else if (d.op === 'remove') {
        check(
          !task.parent &&
            d.approved === true &&
            s.tasks.filter((t) => t.root === task.id).every(ended),
          '只能清除已结束且无待核对回执的工作单。',
        )
        s.tasks = s.tasks.filter((t) => t.root !== task.id)
        pruneRoster(s)
        // The repository persists only new IDs in the same transaction.
        // In-memory adapters retain their previous inline list.
        s.removed = [...(s.removed || []), task.id]
        store.write(key, s)
      } else check(false, '不支持的操作。')
    }
    return render(store.read(key) ?? s, store.revision?.(key))
  }

  return { request, openWork: openWorkCommands({ store, available, runtime, policy, persist }) }
}
