import { reserved, type Project } from './project'
import { log, uid, type Company, type Save } from './model'
import {
  appendVersion,
  assertProject,
  reviseLocally,
  validFeedback,
  version,
  type Feedback,
} from './review'
import { gateway, runPi } from './pi'
import { grant } from './work'

type Store = { read: () => Save; save: (s: Save) => void; notify: (s: string) => void }

export class RevisionQueue {
  private running = new Map<string, AbortController>()
  start(store: Store, company: string, id: string, parent: number, f: Feedback, authorizeModel = false) {
    const s = structuredClone(store.read())
    const c = s.companies.find((a) => a.id === company)
    const p = c?.projects?.find((a) => a.id === id)
    if (!c || !p || s.active !== company || p.stage !== 'review' || !p.review)
      throw Error('请在本公司待验收项目中操作')
    if (p.review.pending) throw Error('请先处理上一条返工')
    const base = version(p, parent)
    if (!validFeedback(f, base.body)) throw Error('请填写批注并检查修改范围')
    const owner = p.members.editor.id
    if (!c.staff.some((y) => y.id === owner && y.dept === p.members.editor.dept))
      throw Error('编辑已调岗，请由 CEO 直接编辑')
    if (
      reserved(c, owner) ||
      c.tasks.some((t) => t.owner === owner && ['doing', 'paused'].includes(t.state))
    )
      throw Error('编辑还有其他任务，请稍后重试')
    const model = f.action === 'model'
    if (model && !authorizeModel) throw Error('请单独确认本次模型调用')
    const engine = model ? gateway()?.model : '本地修改'
    if (!engine) throw Error('本机模型服务未连接')
    const attempt = uid(),
      controller = new AbortController()
    const source = { id: base.task, name: '正文 V' + parent + '.md', text: base.body }
    const scope = { company, task: attempt, owner, source: source.id }
    const permission = grant(scope, source)
    const feedback = structuredClone(f)
    const prompt = [
      '根据 CEO 批注修订所附的 Markdown 正文。仅输出修订后的完整正文，保留一级标题、事实和引用出处，禁止编造。',
      f.line ? '重点修改原文第 ' + f.line + ' 行。' : '请审阅全文。',
      f.note,
      f.title.trim() ? '新标题为「' + f.title.trim() + '」。' : '保持标题不变。',
    ].join('\n')
    p.review.pending = { id: attempt, parent, feedback, engine, at: Date.now() }
    this.running.set(attempt, controller)
    p.posts.push({
      by: 'CEO',
      time: Date.now(),
      text: '退回正文 V' + parent + (f.line ? ' 第 ' + f.line + ' 行' : '') + '。' + f.note,
    })
    log(c, '退回「' + p.title + '」V' + parent + '，等待编辑修改')
    store.save(s)
    function commit(change: (c: Company, p: Project) => void) {
      const data = structuredClone(store.read())
      const team = data.companies.find((y) => y.id === company)
      const target = team?.projects?.find((y) => y.id === id)
      if (
        !team ||
        !target ||
        target.stage !== 'review' ||
        target.review?.pending?.id !== attempt ||
        controller.signal.aborted
      )
        return false
      change(team, target)
      store.save(data)
      return true
    }
    return runPi({
      scope,
      grant: permission,
      prompt,
      role: '内容编辑',
      name: engine,
      engine: model ? 'model' : 'extract',
      signal: controller.signal,
      step: () => {},
      compose: (doc) => reviseLocally(doc.text, feedback),
      appendSource: false,
    })
      .then((result) => {
        controller.signal.throwIfAborted()
        if (
          commit((team, target) => {
            delete target.review!.pending
            const v = appendVersion(team, target, parent, {
              task: attempt,
              kind: 'revision',
              note: feedback.note,
              engine,
              at: Date.now(),
              feedback,
              body: result.body,
              usage: result.usage,
            })
            if (v.cover === v.number)
              target.posts.push({
                by: 'designer',
                time: v.at,
                text: '已按新标题重排封面 V' + v.number + '。',
              })
          })
        )
          store.notify(c.name + ' · ' + p.members.editor.name + '已提交修改稿')
      })
      .catch((err) =>
        commit((team, target) => {
          const message = String(err.message || '执行失败').slice(0, 460)
          target.review!.pending!.error = message
          log(team, '「' + target.title + '」返工未完成，原稿已保留')
        }),
      )
      .finally(() => {
        permission.revoke()
        this.running.delete(attempt)
      })
  }
  stop(c: Company, p: Project, attempt: string) {
    assertProject(c, p)
    if (p.review?.pending?.id !== attempt) throw Error('本次返工已经结束')
    this.running.get(attempt)?.abort()
    this.running.delete(attempt)
    delete p.review.pending
    p.posts.push({ by: 'CEO', time: Date.now(), text: '已撤回返工，保留原稿和批注记录。' })
    log(c, '撤回了「' + p.title + '」的返工')
  }
  clear() {
    for (const controller of this.running.values()) controller.abort()
    this.running.clear()
  }
}
