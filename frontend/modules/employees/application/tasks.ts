import { confirmDelegation } from '../../../../shared/domain/employees/supervision'
import { infer } from '../../../../shared/domain/employees/plan'
import { profileOf, validateAccess, toolNames } from '../../../../shared/domain/employees/agent'
import {
  occupiedBy,
  participants,
  validPlan,
  member,
  sameMember,
  styleOf,
  methods,
  styleInstruction,
} from '../../../../shared/domain/office/people'
import { unpack } from '../../../../shared/domain/knowledge/audit'
import { reserved } from '../../../../shared/domain/collaboration/project'
import { addTask, log, uid, type Company, type Task } from '../../../../shared/domain/office/model'
import { validateSource, type Material, type Work } from '../../../../shared/domain/platform/work'
import { gateway } from './pi'
import type { Assignment } from './assignment'

import { send, type Store } from '../../platform/application/dispatch'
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
    if (a.auto && (a.audit || a.plan)) throw Error('请确认自主处理方式')
    const d = a.delegation
    if (d !== undefined) {
      if (!a.authorized || a.auto || a.plan || a.audit || a.prompt.length > 600 || !a.prompt.trim())
        throw Error('请确认托管目标和资料授权')
      confirmDelegation(team, d, a.owner)
      if (a.engine === 'extract' && !infer(a.prompt).length)
        throw Error('请在目标中写明要点、行动、风险或标题')
      if (a.engine === 'model' && !store.submit) throw Error('请通过本机值班服务使用主管模型')
    }
    const kind = d ? 'delegate' : a.auto ? 'agent' : a.audit ? 'audit' : a.plan ? 'mission' : 'private'
    const profile = profileOf(staff)
    validateAccess(profile, kind, a.engine)
    if (a.plan !== undefined) {
      if (a.engine !== 'extract' || a.audit || !a.authorized || !validPlan(a.plan, a.owner))
        throw Error('请确认团队分工与本次授权')
      for (const m of participants(a.plan)) {
        const person = team.staff.find((v) => v.id === m.id)
        if (!person || !sameMember(member(person), m)) throw Error('成员档案已变化，请重新确认分工')
        if (reserved(team, m.id) || team.tasks.some((t) => occupiedBy(t, m.id)))
          throw Error(m.name + ' 已有任务，请重新安排')
      }
    }
    const label =
      d && a.engine === 'extract'
        ? '本地主管托管'
        : a.plan
          ? '本地团队简报'
          : a.engine === 'model'
            ? gateway(staff)?.model
            : a.auto
              ? '本地自主处理'
              : a.audit
                ? '本地核查'
                : '本地摘录'
    if (!label) throw Error('没有连接模型服务')
    if (!a.prompt || a.prompt.length > 1200) throw Error('请填写 1 到 1200 字的工作要求')
    if (reserved(team, a.owner) || team.tasks.some((y) => occupiedBy(y, a.owner)))
      throw Error('该员工已有任务')
    const withStyle = !d && a.shareStyle && !a.audit && a.engine === 'model' && a.authorized
    const instruction = withStyle ? a.prompt + '\n' + styleInstruction(staff) : a.prompt
    if (instruction.length > 1200) throw Error('附上风格说明后超过 1,200 字，请缩短要求')
    const now = Date.now(),
      title = a.prompt.split('\n')[0].slice(0, 80)
    const id = retry || addTask(team, a.owner, title, now)
    const t = team.tasks.find((o) => o.id === id)
    if (
      !t ||
      (t.owner !== a.owner && !a.plan && !d) ||
      (retry && (!!d !== !!t.work?.delegation || (!d && !!a.plan !== !!t.work?.plan))) ||
      (retry && (!t.work || !['blocked', 'stopped', 'failed'].includes(t.state)))
    )
      throw Error('任务已改变，请重新选择')
    if (retry && (t.state !== 'blocked' || t.work?.step === '待补资料')) t.round++
    t.owner = a.owner
    const taskKey = key(team.id, id)
    const scope = { company: team.id, owner: t.owner, task: id, source: a.source.id }
    const work: Work = {
      auto: a.auto ? { tools: toolNames(profile, a.engine) } : undefined,
      delegation: d,
      plan: a.plan,
      style:
        !d && !a.plan && !a.audit && (a.engine === 'extract' || withStyle) ? styleOf(staff) : undefined,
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
    if (!a.authorized) {
      // Waiting materials live in this page only. Drop stale entries before
      // retaining another document or rejecting a new request at the limit.
      if (this.waiting.size >= 32 && !this.waiting.has(taskKey)) {
        const alive = new Set<string>()
        for (const company of s.companies)
          for (const task of company.tasks)
            if (task.state === 'blocked' && task.work?.step === '等待授权')
              alive.add(key(company.id, task.id))
        for (const k of this.waiting.keys()) if (!alive.has(k)) this.waiting.delete(k)
        if (this.waiting.size >= 32) throw Error('本页已有 32 份资料等待授权，请先处理或取消。')
      }
      work.step = '等待授权'
      work.message = '还没有读取资料。你可以补充授权，也可以取消。'
      work.trace.push('未授权，未交给员工')
      log(team, staff.name + ' 的任务等待授权')
      const saved: unknown = store.save(s)
      if (saved === false) throw Error('当前页面无法保存任务，请先检查本地存档。')
      this.waiting.set(taskKey, { id: a.source.id, name: a.source.name, text: a.source.text })
      return id
    }
    work.trace.push('已授权本次读取')
    if (d) work.trace.push(d.lead.name + ' 接管目标 · 可调度 ' + d.pool.length + ' 人')
    if (work.style?.method) work.trace.push('沿用经验 · ' + methods[work.style.method])
    log(team, staff.name + ' 接收了「' + title + '」')
    void send(
      store,
      s,
      {
        id: work.attempt,
        ...(d
          ? {
              kind: 'delegate' as const,
              delegation: d,
              profile: a.engine === 'model' ? profile : { ...profile, system: '' },
            }
          : a.plan
            ? { kind: 'mission' as const, plan: a.plan }
            : {
                kind: a.auto ? ('agent' as const) : a.audit ? ('audit' as const) : ('private' as const),
                profile: a.engine === 'model' ? profile : { ...profile, system: '' },
                style: a.engine === 'extract' ? work.style : undefined,
              }),
        target: id,
        scope,
        source: a.source,
        engine: a.engine,
        prompt: instruction,
        role: staff.role,
        name: label,
      },
      this.running,
      taskKey,
    )
    this.waiting.delete(taskKey)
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
    delete t.work.parts
    if (t.work.auto) delete t.work.auto.decision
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
