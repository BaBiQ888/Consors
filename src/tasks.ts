import { reserved } from './project'
import { addTask, log, uid, type Company, type Task, type Save } from './model'
import { grant, missing, validateSource, type Material, type Work } from './work'
import { gateway, runPi } from './pi'
import type { Assignment } from './Delivery'

type Access = { read: () => Save; save: (s: Save) => void; notify: (s: string) => void }
const key = (company: string, task: string) => company + '|' + task
export class WorkQueue {
  private running = new Map<string, AbortController>()
  private waiting = new Map<string, Material>()
  pending(company: string, id: string) {
    return this.waiting.get(key(company, id))
  }
  start(store: Access, a: Assignment, retry?: string) {
    validateSource(a.source)
    const s = structuredClone(store.read())
    const team = s.companies.find((v) => v.id === s.active)!
    const staff = team.staff.find((y) => y.id === a.owner)
    if (!staff) throw Error('当前员工已变更')
    const label = a.engine === 'model' ? gateway()?.model : '本地摘录'
    if (!label) throw Error('没有连接模型服务')
    if (!a.prompt || a.prompt.length > 1200) throw Error('请填写 1 到 1200 字的工作要求')
    if (
      reserved(team, a.owner) ||
      team.tasks.some((y) => y.owner === a.owner && ['doing', 'paused'].includes(y.state))
    )
      throw Error('该员工已有任务')
    const now = Date.now(),
      title = a.prompt.split('\n')[0].slice(0, 80)
    const id = retry || addTask(team, a.owner, title, now)
    const t = team.tasks.find((o) => o.id === id)
    if (
      !t ||
      t.owner !== a.owner ||
      (retry && (!t.work || !['blocked', 'stopped', 'failed'].includes(t.state)))
    )
      throw Error('任务已改变，请重新选择')
    if (retry && t.state !== 'blocked') t.round++
    const taskKey = key(team.id, id)
    const scope = { company: team.id, owner: t.owner, task: id, source: a.source.id }
    const work: Work = {
      engine: a.engine,
      prompt: a.prompt,
      name: label,
      sourceName: a.source.name,
      sourceSize: a.source.text.length,
      attempt: uid(),
      step: '授权检查',
      trace: [],
    }
    Object.assign(t, { title, work, started: now, state: a.authorized ? 'doing' : 'blocked' })
    this.waiting.delete(taskKey)
    if (!a.authorized) {
      work.step = '等待授权'
      work.message = '还没有读取资料。你可以补充授权，也可以取消。'
      work.trace.push('未授权，未交给员工')
      this.waiting.set(taskKey, { ...a.source })
      log(team, staff.name + ' 的任务等待授权')
      store.save(s)
      return id
    }
    const permission = grant(scope, a.source)
    const controller = new AbortController()
    this.running.set(taskKey, controller)
    work.trace.push('已授权本次读取')
    log(team, staff.name + ' 接收了「' + title + '」')
    store.save(s)
    // Reload the latest save before each event. Switching companies or
    // opening another project never changes the destination of an in-flight run.
    function patch(fn: (c: Company, t: Task, w: Work) => void) {
      const next = structuredClone(store.read()),
        company = next.companies.find((y) => y.id === scope.company)
      const target = company?.tasks.find((y) => y.id === id && y.owner === scope.owner)
      if (!company || !target || target.state !== 'doing' || target.work?.attempt !== work.attempt)
        return false
      fn(company, target, target.work)
      store.save(next)
      return true
    }
    runPi({
      scope,
      grant: permission,
      engine: a.engine,
      prompt: work.prompt,
      role: staff.role,
      name: label,
      signal: controller.signal,
      step(phase) {
        patch((_c, _t, w) => {
          w.step = phase
          w.trace.push(phase)
        })
      },
    })
      .then((result) => {
        if (
          patch((c, job, w) => {
            job.state = 'review'
            w.step = '等待验收'
            w.body = result.body
            w.finished = Date.now()
            w.usage = result.usage
            w.trace.push('已提交 Markdown')
            log(c, staff.name + ' 提交了「' + job.title + '」')
          })
        )
          store.notify(team.name + ' · ' + staff.name + ' 已提交文件')
      })
      .catch((err) => {
        const reason = String(err.message || '执行失败').slice(0, 440)
        patch((c, job, w) => {
          const blocked = reason === missing
          job.state = blocked ? 'blocked' : 'failed'
          w.step = blocked ? '等待授权' : '执行失败'
          w.message = reason
          w.finished = Date.now()
          log(c, staff.name + ' 的任务' + w.step)
        })
      })
      .finally(() => {
        permission.revoke()
        if (this.running.get(taskKey) === controller) this.running.delete(taskKey)
      })
    return id
  }
  stop(c: Company, t: Task) {
    if (!t.work || !['doing', 'blocked', 'failed'].includes(t.state)) throw Error('任务已结束')
    const taskKey = key(c.id, t.id)
    this.running.get(taskKey)?.abort()
    this.running.delete(taskKey)
    this.waiting.delete(taskKey)
    t.state = 'stopped'
    t.work.finished = Date.now()
    t.work.step = '已停止'
    t.work.message = '任务已停止，本次授权失效。'
    log(c, '已停止「' + t.title + '」')
  }
  clear() {
    for (const controller of this.running.values()) controller.abort()
    this.running.clear()
    this.waiting.clear()
  }
}
