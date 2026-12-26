import { execute, type Ticket } from '../../../../shared/application/execution'
import { firstSave, type Save, type Company } from '../../../../shared/domain/office/model'
import { handoff, settle, type Store } from '../../../../shared/application/dispatch'
import { employee, profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { activeRef } from '../../../../shared/contracts/runtime/references'
import { beginEmployeeTurn } from '../../../../shared/domain/office/sessions'
import { hasLocalService } from '../../../infrastructure/transport/http'
import { localTurns } from './localSessions'
import { offlineModel } from '../../employees/application/pi'
export * from '../../../../shared/application/dispatch'

// Only an isolated, in-memory fixture can run before a company is admitted
// to a hosted workspace. No company name or serialized flag grants this mode.
export class ReviewExampleStore implements Store {
  private state = firstSave()
  read = () => this.state
  notify = () => {}
  save = (next: Save) => {
    if (
      next.active !== this.state.active ||
      next.companies.length !== 1 ||
      next.companies[0].id !== this.state.active
    )
      throw Error('审阅示例只能写入自己的临时公司。')
    this.state = next
  }
}

export function send(
  store: Store,
  save: Save,
  ticket: Ticket,
  running: Map<string, AbortController>,
  key: string,
) {
  if (ticket.engine === 'model' && store.canWrite?.() === false)
    throw Error('当前页面无法安全写入，请先检查本地存档。')
  const example = store instanceof ReviewExampleStore
  if (example) {
    if (
      ticket.engine !== 'extract' ||
      (ticket.kind !== 'article' && ticket.kind !== 'revision') ||
      ticket.scope.company !== store.read().active
    )
      throw Error('审阅示例只允许本公司本地写稿和返工。')
  } else if (store.submit) {
    store.submit(save, ticket)
    return Promise.resolve()
  } else if (hasLocalService()) throw Error('员工后台未连接，请刷新页面后重试。')
  // An enqueued task must see exactly the material approved at submission.
  const job = structuredClone(ticket)
  const controller = new AbortController()
  const saveDraft = (next: Save) => {
    try {
      const result: unknown = store.save(next)
      if (result === false) throw Error('当前页面无法写入，已停止执行。')
    } catch (error) {
      controller.abort()
      throw error
    }
  }
  saveDraft(save)
  running.set(key, controller)
  function patch(fn: (c: Company) => string | void) {
    if (controller.signal.aborted) return
    const state = store.read()
    const index = state.companies.findIndex((x) => x.id === job.scope.company)
    const current = state.companies[index]
    if (!current || !activeRef(current, job)) return
    const next = { ...state, companies: [...state.companies] }
    const c = (next.companies[index] = structuredClone(current))
    const note = fn(c)
    saveDraft(next)
    if (note) store.notify(c.name + ' · ' + note)
  }
  return execute(job, controller.signal, {
    turn: (owner, kind, run) =>
      localTurns.run(job.scope.company, owner, controller.signal, async () => {
        if (job.engine === 'model' && kind !== 'cover' && store.canWrite?.() === false)
          throw Error('当前页面无法安全写入，请先检查本地存档。')
        let started = false
        patch((c) => {
          if (job.profile && owner === job.scope.owner) {
            const current = profileOf(employee(c, owner))
            validateAccess(current, kind, job.engine)
            if (
              (job.engine === 'model' &&
                (current.model !== job.profile.model || current.system !== job.profile.system)) ||
              current.tools.join('|') !== job.profile.tools.join('|')
            )
              throw Error('排队期间员工设置已变化，请重新授权。')
          }
          if (kind === 'cover' && job.kind === 'article') {
            const project = c.projects?.find((p) => p.id === job.target)
            if (project?.stage !== 'designing' || project.tasks?.designer.owner !== owner)
              throw Error('正文交接已失效。')
          }
          beginEmployeeTurn(c, owner, kind)
          started = true
        })
        if (!started) throw Error('本次授权已失效。')
        return run()
      }),
    generate: example ? undefined : offlineModel,
    step:
      job.kind !== 'private'
        ? undefined
        : (phase) =>
            patch((c) => {
              const t = c.tasks.find((x) => x.id === job.target)
              if (t?.state === 'doing' && t.work?.attempt === job.id) {
                t.work.step = phase
                t.work.trace.push(phase)
              }
            }),
    checkpoint: (w) =>
      patch((c) => {
        const p = c.projects?.find((x) => x.id === job.target && x.attempt === job.id)
        if (p && p.stage === 'writing') handoff(c, p, w)
      }),
  })
    .then((result) => patch((c) => settle(c, job, Date.now(), result)))
    .catch((err) =>
      patch((c) =>
        settle(c, job, Date.now(), undefined, String(err.message || '执行失败').slice(0, 440)),
      ),
    )
    .finally(() => {
      controller.abort()
      if (running.get(key) === controller) running.delete(key)
    })
}
