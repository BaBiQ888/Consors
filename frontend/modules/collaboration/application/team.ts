import { employee, profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { instruction, usedPreference } from '../../../../shared/domain/projects/review'
import { uid, type Company } from '../../../../shared/domain/office/model'
import { gateway, runPi } from '../../employees/application/pi'
import { grant, validateSource, type Material } from '../../../../shared/domain/platform/work'
import {
  askModel,
  type Question,
  dispatch,
  cancelProject,
  snapshot,
  startMeeting,
  routes,
  duties,
  roles,
  type Project,
  type Plan,
  type Decision,
} from '../../../../shared/domain/collaboration/project'

import { localTurns } from '../../platform/application/localSessions'
import { send, type Store } from '../../platform/application/dispatch'
export type Proposal = Plan & { source: Material; authorized: boolean }
type Choice = Omit<Decision, 'time'>
export async function prepare(c: Company, request: Proposal, signal: AbortSignal) {
  if (!request.authorized) throw Error('请先确认资料用途和项目组成员')
  const plan = structuredClone(request)
  const members = snapshot(c, plan.ids)
  const id = uid()
  validateSource(plan.source)
  const scope = { company: c.id, owner: members.secretary.id, task: id, source: plan.source.id }
  const info = await localTurns.run(c.id, scope.owner, signal, () =>
    runPi({
      scope,
      grant: grant(scope, plan.source),
      prompt: plan.goal,
      role: '秘书',
      engine: 'extract',
      name: '本地摘录',
      step: () => {},
      signal,
    }),
  )
  signal.throwIfAborted()
  if (info.body.length > 25000) throw Error('摘录过长，请缩短资料或拆成几段短句')
  return (company: Company) => {
    signal.throwIfAborted()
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
    ...(d?.waivedCase ? ['CEO 已取消本次真实案例要求。'] : []),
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

export class TeamQueue {
  private running = new Map<string, AbortController>()
  ask(store: Store, id: string, question: Question) {
    const s = structuredClone(store.read()),
      c = s.companies.find((x) => x.id === s.active)!
    const p = c.projects?.find((y) => y.id === id)
    if (!p) throw Error('本机服务或项目不可用')
    const speaker = employee(c, p.members[question.target === 'all' ? 'lead' : question.target].id)
    const profile = profileOf(speaker)
    validateAccess(profile, 'reply', 'model')
    const info = gateway(speaker)
    if (!info) throw Error('该员工的模型不可用')
    const key = c.id + '|' + p.id
    if (this.running.has(key)) throw Error('本轮已经发送')
    const reply = askModel(p, Date.now(), question, info.model)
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
    void send(
      store,
      s,
      {
        id: reply.id,
        kind: 'reply',
        profile,
        target: id,
        scope,
        source,
        role: duties[reply.by],
        engine: 'model',
        name: info.model,
        prompt,
      },
      this.running,
      key,
    )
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
    const writer = employee(c, p.members.editor.id)
    const profile = useModel && writing ? profileOf(writer) : undefined
    if (profile) validateAccess(profile, 'article', 'model')
    const engine = useModel && writing ? gateway(writer)?.model : '本地摘编'
    if (!engine) throw Error('当前未连接模型服务')
    p.stage = writing ? 'writing' : 'designing'
    if (writing) {
      p.engine = engine
      p.tasks!.editor.attempts++
    } else p.tasks!.designer.attempts++
    delete p.error
    const attempt = (p.attempt = uid())
    const { editor, designer } = p.tasks!
    const designScope = {
      company: c.id,
      task: designer.id,
      owner: designer.owner,
      source: designer.input,
    }
    if (!writing)
      return send(
        store,
        s,
        {
          id: attempt,
          kind: 'cover',
          target: id,
          scope: designScope,
          source: { id: editor.id, name: '正文.md', text: editor.output! },
          role: '视觉设计师',
          name: '本地排版',
          engine: 'extract',
          prompt: '提取已提交的正文标题，制作封面。',
        },
        this.running,
        key,
      )
    const d = p.decision!
    const pref = usedPreference(c, p)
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
    return send(
      store,
      s,
      {
        id: attempt,
        kind: 'article',
        profile,
        target: id,
        scope: { company: c.id, task: editor.id, owner: editor.owner, source: p.id },
        source: { id: p.id, name: p.sourceName, text: p.brief },
        role: '内容编辑',
        engine: useModel ? 'model' : 'extract',
        name: engine,
        prompt,
        title: p.title,
        decision: d,
        style: pref?.style,
        designer: designScope,
      },
      this.running,
      key,
    )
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
