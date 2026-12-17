import { actions } from './agent'
import { skills, permittedPlan } from './people'
import { execute, type Ticket, type Checkpoint, type Delivery } from './execution'
import { log } from './journal'
import type { Company, Save } from './model'
import { type Project, recordReply, routes } from './project'
import { appendVersion, initReview, headline } from './review'
import { missing } from './work'

export type Store = {
  read: () => Save
  save: (s: Save) => void
  notify: (s: string) => void
  submit?: (s: Save, ticket: Ticket) => void
}
export type Ref = Pick<Ticket, 'id' | 'kind' | 'target'>
function handoff(c: Company, p: Project, written: Checkpoint) {
  if (p.tasks!.editor.output) return
  p.usage = written.usage
  p.stage = 'designing'
  p.tasks!.editor.output = written.body
  p.tasks!.editor.finished = written.at
  p.tasks!.designer.attempts++
  p.posts.push({
    by: 'editor',
    time: written.at,
    text: '正文已提交。请' + p.members.designer.name + '按《' + headline(written.body) + '》制作封面。',
  })
  log(c, p.members.editor.name + ' 已将正文交给' + p.members.designer.name)
}

// Check the current attempt, not the UI's selected company or project. A
// duplicate delivery or late reply after cancellation must be a no-op.
export function settle(
  c: Company,
  ref: Ref,
  now: number,
  result?: Delivery,
  error = '执行失败',
  written?: Checkpoint,
) {
  const { id, kind, target } = ref
  const output = result?.output
  if (
    kind === 'delegate' ||
    kind === 'agent' ||
    kind === 'mission' ||
    kind === 'private' ||
    kind === 'audit'
  ) {
    const t = c.tasks.find((x) => x.id === target)
    if (!t || t.state !== 'doing' || t.work?.attempt !== id) return
    const w = t.work
    if ((kind === 'delegate') !== !!w.delegation) return
    w.finished = now
    const staff = c.staff.find((x) => x.id === t.owner)?.name || '员工'
    if (
      w.delegation &&
      output &&
      (!output.plan ||
        !permittedPlan(w.delegation, output.plan) ||
        !Array.isArray(output.parts) ||
        output.parts.length !== output.plan.parts.length ||
        !output.parts.every((p, i) => p?.kind === output.plan!.parts[i].kind) ||
        output.parts.some((p) => !p.count) !== !!output.need)
    ) {
      t.state = 'failed'
      w.step = '执行失败'
      w.message = '分工与本次托管授权不匹配，已拒绝接收'
      log(c, w.message)
      return w.message
    }
    if (!output) {
      t.state = error === missing ? 'blocked' : 'failed'
      w.step = error === missing ? '等待授权' : '执行失败'
      w.message = error
      log(c, staff + ' 的任务' + w.step)
      return w.delegation ? staff + ' 汇报了执行问题' : undefined
    }
    if (kind === 'agent' && w.auto && output.decision) {
      w.auto.decision = output.decision
      w.trace.push(
        '读取资料',
        w.engine === 'model' ? '模型选择工具' : '本地规则选择工具',
        actions[output.decision.tool],
      )
      if (output.citations) w.trace.push('核对行号')
    }
    if (kind === 'audit' && output.trace) w.trace.push(...output.trace)
    if (w.delegation && output.plan) {
      w.plan = output.plan
      w.trace.push(
        (w.engine === 'model' ? '主管模型' : '本地规则') +
          '拆解目标，分配 ' +
          w.plan.parts.length +
          ' 项',
      )
    }
    if ((kind === 'mission' || kind === 'delegate') && w.plan && output.parts) {
      w.parts = output.parts
      w.trace.push(w.plan.lead.name + ' 拆分资料')
      for (const [i, p] of w.plan.parts.entries())
        w.trace.push(
          (w.delegation ? p.member.dept + ' · ' : '') +
            p.member.name +
            ' · ' +
            skills[p.kind] +
            (output.parts[i].count ? '已提交' : '缺少资料'),
        )
      w.trace.push(output.need ? '等待补充材料' : w.plan.lead.name + ' 汇总交付')
    }
    if (
      (kind === 'agent' || kind === 'audit' || kind === 'mission' || kind === 'delegate') &&
      output.need
    ) {
      t.state = 'blocked'
      w.step = '待补资料'
      w.message = output.body
      if (w.delegation) w.trace.push('向 CEO 请求补充资料')
      w.usage = output.usage
      log(c, staff + ' 需要你为「' + t.title + '」补充资料')
      return staff + ' 需要补充资料'
    }
    t.state = 'review'
    w.step = '等待验收'
    w.body = output.body
    if (kind === 'audit' || kind === 'agent') w.citations = output.citations
    w.usage = output.usage
    w.trace.push('已提交 Markdown')
    if (w.delegation) {
      w.trace.push('已向 CEO 汇报')
      log(c, staff + ' 已汇总「' + t.title + '」，请 CEO 验收')
      return staff + ' 已向你汇报，等待验收'
    }
    log(c, staff + ' 提交了「' + t.title + '」')
    return staff + ' 已提交文件'
  }
  const p = c.projects?.find((x) => x.id === target)
  if (!p) return
  if (kind === 'reply') {
    recordReply(
      c,
      p,
      id,
      now,
      output ? output.body.split('\n\n## 参考资料\n')[0] || output.body : error,
      output?.usage,
    )
    return
  }
  if (kind === 'revision') {
    const pending = p.review?.pending
    if (!pending || pending.id !== id || p.stage !== 'review' || pending.error) return
    if (output) {
      delete p.review!.pending
      try {
        const { parent, feedback, engine } = pending
        const v = appendVersion(c, p, parent, {
          task: id,
          kind: 'revision',
          note: feedback.note,
          engine,
          at: now,
          feedback,
          body: output.body,
          usage: output.usage,
        })
        if (v.cover === v.number)
          p.posts.push({ by: 'designer', time: now, text: '已按新标题重排封面 V' + v.number + '。' })
        return p.members.editor.name + '已提交修改稿'
      } catch (e) {
        p.review!.pending = pending
        error = (e as Error).message
      }
    }
    pending.error = error
    log(c, '「' + p.title + '」返工未完成，原稿已保留')
    return
  }
  if (p.attempt !== id || !['writing', 'designing'].includes(p.stage)) return
  const article = result?.written || written
  if (article) handoff(c, p, article)
  delete p.attempt
  if (!output || !p.tasks?.editor.output || output.body !== headline(p.tasks.editor.output)) {
    p.stage = 'failed'
    p.error = output ? '正文标题已变更，请重新制作封面' : error
    log(c, '「' + p.title + '」执行中断，打开项目查看原因')
    return
  }
  p.tasks.designer.output = output.body
  p.tasks.designer.finished = now
  p.posts.push(
    { by: 'designer', time: now, text: '已按正文标题完成' + routes[p.decision!.route] + '版封面。' },
    { by: 'lead', time: now, text: '已核对封面标题来自本次正文，内容与案例请 CEO 复核。' },
    { by: 'secretary', time: now, text: '正文、封面和纪要已汇总，等待验收。没有对外发布。' },
  )
  p.stage = 'review'
  initReview(p)
  log(c, '「' + p.title + '」已提交正文和封面')
  return '团队已提交正文和封面'
}

export function send(
  store: Store,
  save: Save,
  job: Ticket,
  running: Map<string, AbortController>,
  key: string,
) {
  if (store.submit) {
    store.submit(save, job)
    return Promise.resolve()
  }
  const controller = new AbortController()
  running.set(key, controller)
  store.save(save)
  function patch(fn: (c: Company) => string | void) {
    if (controller.signal.aborted) return
    const next = structuredClone(store.read())
    const c = next.companies.find((x) => x.id === job.scope.company)
    if (!c) return
    const note = fn(c)
    store.save(next)
    if (note) store.notify(c.name + ' · ' + note)
  }
  return execute(job, controller.signal, {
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
      if (running.get(key) === controller) running.delete(key)
    })
}
