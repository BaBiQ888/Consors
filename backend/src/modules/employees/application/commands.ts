import type { Experience, Memory, WorkState } from '../domain/types.ts'
import type { CommandServices, EmployeeCommand, EmployeeHarnessPort } from './ports.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { openWorkCommands } from './open-work.ts'
import { acceptDelivery } from '../domain/delivery-review.ts'
import { readDeskScreens } from './desk-screens.ts'
import { checkEntryStop, readEntry } from './entry.ts'
import { deviceWork, type CardVersions } from './device-work.ts'
import { entryFeedback } from './entry-feedback.ts'
import { wakeCommand } from './wake-queue.ts'
import { memoryCommand } from './memory-commands.ts'
import { experienceCommand } from './experience-commands.ts'
import { readSessions, recordReply, changePreference } from './session-commands.ts'
import { spaceOf } from './sessions.ts'
import { check, code, admit, pruneRoster, restrictedRoots } from '../domain/orders.ts'
import { hash, ended, rootOf, find, event } from '../domain/turns.ts'

// Mutations commit synchronously. Scripted receipts may queue before reading
// any work orders. Previewing an already chosen snapshot can await I/O.
export function workOrders(options: CommandServices) {
  return employeeCommands(options).request
}

function command(value: unknown): value is EmployeeCommand {
  return record(value) && typeof value.op === 'string' && typeof value.client === 'string' &&
    /^[0-9a-f]{48}$/.test(value.client) && code(value.company)
}

export class EmployeeCommandService implements EmployeeHarnessPort {
  readonly openWork: ReturnType<typeof openWorkCommands>

  readonly #services: CommandServices
  readonly #deviceVersions: CardVersions = new Map()

  constructor(services: CommandServices) {
    this.#services = services
    const { store, available, runtime, policy } = services
    this.openWork = openWorkCommands({ store, available, runtime, policy, persist: this.#persist })
  }

  // One digest, one short receipt per service. Replays in a delivery burst
  // need only the indexed revision. A cache miss always uses the journal.
  #lastEvidence?: { signature: string; revision: string | undefined; ack: ReturnType<typeof wakeCommand> }
  readonly #persist = (key: string, state: WorkState, schedule = true) => {
    const { store, runtime } = this.#services
    check(
      Buffer.byteLength(JSON.stringify(state)) < 12 * 1024 * 1024,
      '本机记录较多，请先清除已完成的旧工作单。',
    )
    store.write(key, state)
    if (schedule) runtime.kick(key)
  }
  readonly request = async (raw: unknown) => {
    const { store, sessions, runtime, snapshot, policy, available, readStatus, restrictSchedules } = this.#services
    check(available(), '员工后台暂不可用，请检查本机服务。')
    check(command(raw))
    const submitting = ['submit', 'continue', 'rework'].includes(raw.op)
    const d = submitting || raw.op === 'restrict' ? structuredClone(raw) : raw
    const key = JSON.stringify([d.client, d.company])
    if (['deviceCandidates', 'deviceCheck', 'deviceCard', 'deviceConfirm', 'deviceEvidence'].includes(d.op))
      return deviceWork(this.#services, this.#persist, this.#deviceVersions, key, d)
    if (d.op === 'deskScreens') return readDeskScreens(store, key, d)
    if (d.op === 'workStatus') return readStatus(key, d)
    if (d.op === 'entry') return readEntry(store, key, d)
    if (d.op === 'entryWait' || d.op === 'entryEvidence')
      return entryFeedback({ store, persist: this.#persist }, key, d)
    const space = spaceOf(key)
    if (d.op === 'knowledgeAdmin') {
      const operator = this.#services.knowledgeAdmin
      check(operator, '管理员尚未启用知识库管理。')
      return operator(d.credential, d.input, { space, company: d.company },
        () => store.sessionStore.list(space).map(({ owner, id }) => ({ owner, session: id })))
    }
    if (['memory', 'memoryIndex', 'saveMemory', 'forgetMemory'].includes(d.op))
      return memoryCommand({ store, runtime, key, space, d })
    if (['experience', 'remember', 'forget'].includes(d.op))
      return experienceCommand({ store, runtime, key, space, d })
    const revision = store.revision?.(key)
    if (d.op === 'read' || d.op === 'sessions') {
      const summary = readSessions(store.sessionStore, space, revision, d)
      if (summary) return summary
    }
    if (d.op === 'record') return recordReply(sessions, space, d)
    async function render(state: WorkState, version?: string) {
      const result = await snapshot(state, key)
      if (version) Object.assign(result, { revision: version })
      return result
    }
    const signature = d.op === 'wake' && d.mode === 'evidence' && revision
      ? hash(d) : undefined
    const lastEvidence = this.#lastEvidence
    if (signature && lastEvidence?.signature === signature && lastEvidence.revision === revision)
      return { ...lastEvidence.ack, duplicate: true }
    const s: WorkState = store.read(key) ?? {
      company: d.company,
      sessions: [],
      employees: [],
      grants: [],
      tasks: [],
    }

    if (d.op === 'read') return render(s, revision)
    if (d.op === 'companyOrders') {
      // Operator index only. The assistant must verify a versioned entry
      // separately before it can present a delivery for review.
      const orders = s.tasks.filter(t => !t.parent && !t.openVersion)
        .map(({ id, owner, team, phase, review, origin, updated, continuedBy, reworkOf }) => ({
          id, owner, team, phase, review: review?.decision, origin, updated, continuedBy, reworkOf,
        })).sort((a, b) => b.updated - a.updated)
      return { version: 1, orders }
    }
    if (d.op === 'entryPending') {
      const root = s.tasks.find((row) => row.id === d.id)
      check(root)
      checkEntryStop(root, d)
      const tasks = s.tasks.filter((row) => row.root === root.id)
      const target = tasks.find((row) => row.phase === 'uncertain') ??
        tasks.find((row) => row.phase === 'approval')
      check(target?.pending, '待处理操作已变化，请刷新进度。')
      // Preview only this tree, using the same tool and destination checks as the desk.
      const view = await snapshot({ ...s, tasks }, key)
      const job = view.tasks.find((row) => row.id === target.id)
      check(job?.pending)
      return { root: root.id, id: job.id, owner: job.owner, phase: job.phase, pending: job.pending }
    }
    if (d.op === 'wake') {
      const ack = wakeCommand(s, d)
      if (!ack.duplicate) {
        if (d.mode === 'cancel') runtime.stop(key, ack.id)
        else this.#persist(key, s)
      }
      if (signature)
        this.#lastEvidence = { signature, revision: ack.duplicate ? revision : store.revision(key), ack: { ...ack } }
      return ack
    }
    if (d.op === 'acceptDelivery') {
      if (acceptDelivery(s.tasks, key, d)) this.#persist(key, s, false)
      return { accepted: true, id: d.id, deliveryVersion: d.deliveryVersion }
    }
    if (submitting) {
      const removed = code(d.id) && store.wasRemoved?.(key, d.id)
      const canRecall = ({ owner, session, id }: Experience) => store.experience?.get(space, owner, session, id)
      function canReadMemory({ owner, session, revision }: Memory) {
        const index = store.memory?.index(space, owner, session)
        return index?.revision === revision && index.titles.length > 0
      }
      if (admit(s, d, { ...policy, canRecall, canReadMemory, key }, removed)) this.#persist(key, s)
      // The board refresh uses its own revision. Do not preview unrelated
      // approvals or serialize every order just to acknowledge acceptance.
      if (d.op === 'rework') return { accepted: true, id: d.id, reworkOf: d.reworkOf }
      if (d.op === 'continue') return { accepted: true, id: d.id, continuedFrom: d.continuedFrom }
      if (record(d.origin) && d.origin.version) return { accepted: true, id: d.id }
    } else if (d.op === 'preference') {
      const ses = changePreference(s.sessions, d, (owner) =>
        sessions?.busy(space, owner) || s.tasks.some((t) => !ended(t) && t.team.includes(owner)),
      )
      if (store.sessionStore) {
        store.sessionStore.updatePreference(space, ses)
        return render(s, store.revision(key))
      }
      this.#persist(key, s)
    } else if (d.op === 'restrict') {
      runtime.stopMany(key, restrictedRoots(s, d))
      if (restrictSchedules) {
        check(Array.isArray(d.people))
        // Only well-formed owner fingerprints can retain a scheduled approval.
        const people = d.people.filter((p: unknown): p is { id: string; hash: string } =>
          record(p) && typeof p.id === 'string' && typeof p.hash === 'string')
        restrictSchedules(space, people)
      }
      if (d.receiptOnly === true) return { restricted: true }
    } else {
      const task = find(s, typeof d.id === 'string' ? d.id : undefined)
      check(task, '此工作单已不存在。')
      const atEntry = (d.op === 'confirm' || d.op === 'resolve') && d.origin !== undefined
      if (atEntry) {
        const root = rootOf(s, task)
        check(root && d.root === root.id)
        checkEntryStop(root, { op: d.op, client: d.client, company: d.company, id: root.id, origin: d.origin })
      }
      if (d.op === 'stop') {
        if (d.origin !== undefined) checkEntryStop(task, d)
        runtime.stop(key, task.id)
        if (d.origin !== undefined) return { accepted: true, id: task.id }
      } else if (d.op === 'confirm') {
        check(
          task.phase === 'approval' && typeof d.call === 'string' && task.pending?.id === d.call && typeof d.allow === 'boolean',
          '工具确认已过期。',
        )
        runtime.confirm(key, task.id, d.call, d.allow)
      } else if (d.op === 'revoke') {
        const root = rootOf(s, task)
        check(root && !ended(root) && root.grants?.some((g) => g.id === d.grant), '此授权已结束。')
        runtime.stopMany(key, [root.id], (state) => {
          const target = find(state, root.id)
          check(target?.grants)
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
        const call = d.call
        runtime.stopMany(key, [task.id], (state) => {
          const target = find(state, task.id)
          check(target)
          target.phase = 'stopped'
          target.result = '已人工核对并结束，未自动重发。'
          event(target, 'resolved', target.result, { call })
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
      if (atEntry) return { accepted: true, id: task.id, call: d.call }
    }
    return render(store.read(key) ?? s, store.revision?.(key))
  }
}

export function employeeCommands(services: CommandServices) {
  const { request, openWork } = new EmployeeCommandService(services)
  return { request, openWork }
}
