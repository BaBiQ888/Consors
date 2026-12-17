import { unpack } from './audit'
import { reserved } from './project'
import { addTask, log, uid, type Company, type Task } from './model'
import { validateSource, type Material, type Work } from './work'
import { gateway } from './pi'
import type { Assignment } from './Delivery'

import { send, type Store } from './dispatch'
const key = (company: string, task: string) => company + '|' + task
export class WorkQueue {
  private running = new Map<string, AbortController>()
  private waiting = new Map<string, Material>()
  pending(company: string, id: string) {
    return this.waiting.get(key(company, id))
  }
  start(store: Store, a: Assignment, retry?: string) {
    validateSource(a.source)
    const s = structuredClone(store.read())
    const team = s.companies.find((v) => v.id === s.active)!
    const staff = team.staff.find((y) => y.id === a.owner)
    if (!staff) throw Error('当前员工已变更')
    const label = a.engine === 'model' ? gateway()?.model : a.audit ? '本地核查' : '本地摘录'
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
    if (retry && (t.state !== 'blocked' || t.work?.step === '待补资料')) t.round++
    const taskKey = key(team.id, id)
    const scope = { company: team.id, owner: t.owner, task: id, source: a.source.id }
    const work: Work = {
      audit: a.audit,
      engine: a.engine,
      prompt: a.prompt,
      name: label,
      sourceName: a.source.name,
      sourceSize: a.audit
        ? unpack(a.source).reduce((size, doc) => size + doc.text.length, 0)
        : a.source.text.length,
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
    work.trace.push('已授权本次读取')
    log(team, staff.name + ' 接收了「' + title + '」')
    void send(
      store,
      s,
      {
        id: work.attempt,
        kind: a.audit ? 'audit' : 'private',
        target: id,
        scope,
        source: a.source,
        engine: a.engine,
        prompt: work.prompt,
        role: staff.role,
        name: label,
      },
      this.running,
      taskKey,
    )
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
