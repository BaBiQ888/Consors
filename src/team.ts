import { initReview, instruction, usedPreference, withOpening } from './review'
import { log, uid, type Company, type Save } from './model'
import { gateway, runPi } from './pi'
import { grant, validateSource, type Material } from './work'
import {
  headline,
  askModel,
  recordReply,
  type Question,
  dispatch,
  cancelProject,
  snapshot,
  startMeeting,
  excerpts,
  routes,
  duties,
  roles,
  type Project,
  type Plan,
  type Decision,
} from './project'

type Store = { read: () => Save; save: (s: Save) => void; notify: (s: string) => void }
export type Proposal = Plan & { source: Material; authorized: boolean }
type Choice = Omit<Decision, 'time'>
export async function prepare(c: Company, plan: Proposal, signal: AbortSignal) {
  if (!plan.authorized) throw Error('请先确认资料用途和项目组成员')
  const members = snapshot(c, plan.ids)
  const id = uid()
  validateSource(plan.source)
  const scope = { company: c.id, owner: members.secretary.id, task: id, source: plan.source.id }
  const info = await runPi({
    scope,
    grant: grant(scope, plan.source),
    prompt: plan.goal,
    role: '秘书',
    engine: 'extract',
    name: '本地摘录',
    step: () => {},
    signal,
  })
  signal.throwIfAborted()
  if (info.body.length > 25000) throw Error('摘录过长，请缩短资料或拆成几段短句')
  return (company: Company) => {
    if (c.id !== company.id || JSON.stringify(snapshot(company, plan.ids)) !== JSON.stringify(members))
      throw Error('当前公司或成员已变更，请重新授权')
    return startMeeting(company, plan, id, plan.source.name, info.body, Date.now())
  }
}

export function minutes(p: Project) {
  const d = p.decision
  const sections = [
    '# ' + p.title + ' · 选题会纪要',
    '目标　' + p.goal,
    '截止　' + p.due + '　｜　负责人　' + p.members.lead.name + '　｜　仅送审，不发布',
    '项目组　' +
      roles
        .map((k) => p.members[k].name + '（' + duties[k] + ' · ' + p.members[k].dept + '）')
        .join('、'),
    '## 分歧与决定',
    '讨论 ' + p.round + ' / ' + p.limit + ' 轮。功能拆解便于快速上手，用户故事需要可核实的案例。',
    d
      ? 'CEO 选择「' +
        routes[d.route] +
        '」。' +
        d.reason +
        (d.evidence ? '\n\n案例依据　' + d.evidence : '')
      : '尚未拍板，未派工。',
    '## 交接清单',
    p.tasks
      ? [
          '- ' + p.members.editor.name + ' 读取会议决议和摘录，交付正文.md（' + p.tasks.editor.id + '）',
          '- ' +
            p.members.designer.name +
            ' 接收上述正文的标题，交付封面（' +
            p.tasks.designer.id +
            '）',
          '- ' + p.members.lead.name + ' 核对文件，由' + p.members.secretary.name + '汇总后交给 CEO',
        ].join('\n')
      : '决定方向后，编辑先交正文，设计师再据此制作封面。',
    '## 群聊与项目记录',
    ...p.posts.map(
      (m) =>
        new Date(m.time).toLocaleString('zh-CN', { hour12: false }) +
        '　' +
        (m.by === 'CEO' ? 'CEO' : p.members[m.by].name) +
        (m.model ? ' · ' + m.model : '') +
        '　' +
        m.text,
    ),
    '## 选题材料',
    p.brief.trimEnd(),
  ]
  return sections.join('\n\n') + '\n'
}

function draft(doc: Material, title: string, decision: Decision) {
  const line = (s: string) => Number(s.match(/〔第 (\d+) 行〕$/)?.[1] || 0)
  const parts = excerpts(doc.text).sort((a, b) => line(a) - line(b))
  if (!parts.length) throw Error('没有可用的摘录')
  const evidence = decision.evidence
  const caseLines = new Set(parts.filter((x) => /案例|虚构演示/.test(x)).map(line))
  const facts = parts.filter((x) => x !== evidence && !caseLines.has(line(x)))
  const story = decision.route === 'story'
  if (!facts.length && !story) throw Error('资料里缺少功能介绍。请取消后补充产品说明。')
  const heading = title + (story ? ' · 一个用户的故事' : ' · 上手指南')
  const intro = story ? evidence : facts.shift()
  return (
    [
      '# ' + heading,
      intro,
      facts.length ? (story ? '## 从这个场景出发' : '## 关键步骤') : '',
      ...facts.map((x, i) => i + 1 + '. ' + x),
      '## 资料出处',
      doc.name +
        '。行号对应原始资料。' +
        (story ? '案例由 CEO 选定或补充，演示案例不能作为真实背书。' : ''),
      '> 本地摘编稿。审批记录保存在项目中。',
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  )
}

export class TeamQueue {
  private running = new Map<string, AbortController>()
  ask(store: Store, id: string, question: Question) {
    const s = structuredClone(store.read()),
      c = s.companies.find((x) => x.id === s.active)!
    const p = c.projects?.find((y) => y.id === id)
    const info = gateway()
    if (!info || !p) throw Error('本机服务或项目不可用')
    const key = c.id + '|' + p.id
    if (this.running.has(key)) throw Error('本轮已经发送')
    const reply = askModel(p, Date.now(), question, info.model)
    const controller = new AbortController()
    this.running.set(key, controller)
    store.save(s)
    const source = { id: p.id, name: p.sourceName, text: p.brief }
    const scope = { company: c.id, owner: p.members[reply.by].id, task: reply.id, source: source.id }
    const prompt = [
      '请作为选题会的' +
        duties[reply.by] +
        '，只针对 CEO 这条消息回答。讨论功能拆解和用户故事，不代替 CEO 拍板。用 120 字以内的中文，引用摘录，明确资料缺口。',
      question.challenge ? '请提出相反意见及依据。' : '请给出建议及理由。',
      '目标　' + p.goal,
      'CEO　' + question.message,
    ].join('\n')
    const finish = (answer: string, usage?: Project['usage']) => {
      const fresh = structuredClone(store.read()),
        team = fresh.companies.find((x) => x.id === c.id)
      const v = team?.projects?.find((y) => y.id === id)
      if (
        team &&
        v &&
        !controller.signal.aborted &&
        recordReply(team, v, reply.id, Date.now(), answer, usage)
      )
        store.save(fresh)
    }
    runPi({
      scope,
      grant: grant(scope, source),
      role: duties[reply.by],
      engine: 'model',
      name: info.model,
      prompt,
      signal: controller.signal,
      step: () => {},
    })
      .then((result) => finish(result.body.split('\n\n## 参考资料\n')[0] || result.body, result.usage))
      .catch((err) => finish(String(err.message || '请求失败')))
      .finally(() => {
        if (this.running.get(key) === controller) this.running.delete(key)
      })
  }
  launch(store: Store, id: string, choice: Choice | null, useModel = false) {
    const s = structuredClone(store.read())
    const c = s.companies.find((x) => x.id === s.active)!
    const p = c.projects?.find((y) => y.id === id)
    if (!p) throw Error('没有找到本公司的项目')
    const key = c.id + '|' + p.id
    if (this.running.has(key)) throw Error('项目已经派工')
    if (choice) dispatch(c, p, choice, Date.now())
    else if (p.stage !== 'failed' || !p.tasks || !p.decision) throw Error('本次运行不能重试')
    const writing = !p.tasks!.editor.output
    const engine = useModel && writing ? gateway()?.model : '本地摘编'
    if (!engine) throw Error('当前未连接模型服务')
    p.stage = writing ? 'writing' : 'designing'
    if (writing) {
      p.engine = engine
      p.tasks!.editor.attempts++
    } else p.tasks!.designer.attempts++
    delete p.error
    const attempt = (p.attempt = uid())
    const controller = new AbortController()
    this.running.set(key, controller)
    store.save(s)
    function patch(apply: (c: Company, p: Project) => void) {
      const fresh = structuredClone(store.read())
      const company = fresh.companies.find((x) => x.id === c.id)
      const current = company?.projects?.find((y) => y.id === id)
      if (
        !company ||
        !current ||
        current.attempt !== attempt ||
        (current.stage !== 'writing' && current.stage !== 'designing') ||
        controller.signal.aborted
      )
        return false
      apply(company, current)
      store.save(fresh)
      return true
    }
    const run = async () => {
      const { editor, designer } = p.tasks!
      const d = p.decision!
      let article = editor.output
      if (!article) {
        const pref = usedPreference(c, p)
        const source = { id: p.id, name: p.sourceName, text: p.brief }
        const scope = { company: c.id, task: editor.id, owner: editor.owner, source: source.id }
        const prompt = [
          '用中文撰写首发文章，首行必须是 # 加一个简短标题。只根据提供资料，保留出处，不得编造事实，不发布。',
          p.title,
          p.goal,
          pref ? instruction[pref.style] : '',
          '开场方向为' + routes[d.route] + '。CEO 决策依据为' + d.reason,
          d.evidence
            ? '获准使用的案例为' + d.evidence + '。不得把演示案例写成真实经历。'
            : '请跳过案例，专注功能。',
        ].join('\n')
        if (useModel && prompt.length > 1200) throw Error('模型指令超过 1200 字，请改用本地摘编')
        const output = await runPi({
          scope,
          grant: grant(scope, source),
          role: '内容编辑',
          engine: useModel ? 'model' : 'extract',
          name: engine,
          prompt,
          signal: controller.signal,
          step: () => {},
          compose: (doc) => {
            const body = draft(doc, p.title, d)
            return pref ? withOpening(body, pref.style) : body
          },
        })
        controller.signal.throwIfAborted()
        article = output.body
        headline(article)
        if (article.length > 30000) throw Error('正文超过 30,000 字，不能交给设计师。请改用本地摘编。')
        if (
          !patch((team, v) => {
            const now = Date.now()
            v.usage = output.usage
            v.stage = 'designing'
            v.tasks!.editor.output = output.body
            v.tasks!.editor.finished = now
            v.tasks!.designer.attempts++
            v.posts.push({
              by: 'editor',
              time: now,
              text:
                '正文已提交。请' +
                v.members.designer.name +
                '按《' +
                headline(output.body) +
                '》制作封面。',
            })
            log(team, v.members.editor.name + ' 已将正文交给' + v.members.designer.name)
          })
        )
          return
      }
      const source = { id: editor.id, name: '正文.md', text: article }
      const scope = { company: c.id, task: designer.id, owner: designer.owner, source: designer.input }
      const cover = await runPi({
        scope,
        grant: grant(scope, source),
        role: '视觉设计师',
        engine: 'extract',
        name: '本地排版',
        prompt: '提取已提交的正文标题，制作封面。',
        signal: controller.signal,
        step: () => {},
        compose: (doc) => headline(doc.text),
      })
      controller.signal.throwIfAborted()
      if (
        patch((team, v) => {
          const now = Date.now()
          if (cover.body !== headline(v.tasks!.editor.output!))
            throw Error('正文标题已变更，请重新制作封面')
          v.tasks!.designer.output = cover.body
          v.tasks!.designer.finished = now
          v.posts.push(
            { by: 'designer', time: now, text: '已按正文标题完成' + routes[d.route] + '版封面。' },
            { by: 'lead', time: now, text: '已核对封面标题来自本次正文，内容与案例请 CEO 复核。' },
            { by: 'secretary', time: now, text: '正文、封面和纪要已汇总，等待验收。没有对外发布。' },
          )
          v.stage = 'review'
          initReview(v)
          delete v.attempt
          log(team, '「' + v.title + '」已提交正文和封面')
        })
      )
        store.notify(c.name + ' · 团队已提交正文和封面')
    }
    return run()
      .catch((err) => {
        patch((team, v) => {
          v.stage = 'failed'
          v.error = String(err.message || '执行失败').slice(0, 440)
          delete v.attempt
          log(team, '「' + v.title + '」执行中断，打开项目查看原因')
        })
      })
      .finally(() => {
        if (this.running.get(key) === controller) this.running.delete(key)
      })
  }
  cancel(c: Company, p: Project) {
    cancelProject(c, p, Date.now())
    const key = c.id + '|' + p.id
    this.running.get(key)?.abort()
    this.running.delete(key)
  }
  clear() {
    for (const a of this.running.values()) a.abort()
    this.running.clear()
  }
}
