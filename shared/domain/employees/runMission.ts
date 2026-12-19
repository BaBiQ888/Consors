import { arranged, clip, collect, date, priorityOf, quote, sources, type Extract } from '../platform/brief'
import {
  validPlan,
  skills,
  type AssignmentPlan,
  type PartResult,
  type Skill,
  type Member,
} from '../office/people'
import { runPi } from './pi'
import { grant, grantHandoff, type Material, type Output, type Scope } from '../platform/work'

function renderPart(kind: Skill, items: Extract[], member: Member) {
  const ordered = arranged(items, member)
  if (kind === 'titles') {
    const x = ordered[0]
    const topic = clip(
      Array.from(x.value.replace(/^[\s#>•*-]+/, '').split(/[，。；！：、？]/)[0])
        .slice(0, 20)
        .join('') || '本次讨论',
    )
    const route = x.value.match(
      /从([\u3400-\u9fff]{2,8}?)(?:整理出|变成|生成|转为|写成|到)([\u3400-\u9fff]{2,6})[，。！？；]/,
    )
    const titles = route
      ? ['从' + route[1] + '到' + route[2], route[1] + '怎么变成' + route[2] + '？']
      : ['从「' + topic + '」说起', '「' + topic + '」，下一步怎么做？']
    if (member.persona === 'inventive') titles.reverse()
    return titles.map((t) => '- ' + t + ' 〔选题参考第 ' + x.line + ' 行〕').join('\n')
  }
  return ordered
    .map((x) => {
      const line = quote(x)
      if (kind === 'actions')
        return '- [ ] ' + line.slice(2) + (date.test(x.value) ? '' : ' · 请核对期限')
      if (kind === 'risks')
        return (
          line +
          '\n  - ' +
          (/授权|同意|公开/.test(x.value)
            ? '取得明确授权后再使用。'
            : /延期|逾期|时间|截止/.test(x.value)
              ? '请核对时间并通知负责人。'
              : '请负责人补充确认依据。')
        )
      return line
    })
    .join('\n')
}

export type MissionTurn = (owner: string, run: () => Promise<Output>) => Promise<Output>

// A single durable job contains only local runs. Each extract is a new grant;
// specialists cannot read the original or another specialist's handoff.
export async function runMission(
  job: {
    plan: AssignmentPlan
    engine: string
    scope: Scope
    target: string
    prompt: string
    source: Material
  },
  signal: AbortSignal,
  turn: MissionTurn = (_owner, run) => run(),
): Promise<Output> {
  const { plan, scope, source, prompt } = job
  if (
    job.engine !== 'extract' ||
    !validPlan(plan, scope.owner) ||
    scope.task !== job.target ||
    source.id !== scope.source
  )
    throw Error('派工计划或资料授权不匹配')
  const lead = plan.lead
  async function step(
    owner: Member,
    key: string,
    input: Material,
    compose: (m: Material) => string,
  ) {
    signal.throwIfAborted()
    const sub = { company: scope.company, owner: owner.id, task: key, source: input.id }
    const output = await turn(owner.id, () =>
      runPi({
        scope: sub,
        grant: input === source ? grant(sub, input) : grantHandoff(sub, input),
        engine: 'extract',
        role: owner.name,
        name: '本地协作',
        prompt,
        signal,
        compose,
        step() {},
      }),
    )
    return output.body
  }
  const raw = await step(lead, scope.task, source, (d) => {
    const collected = collect(prompt, d, true)
    if (lead.method)
      for (const k of Object.keys(collected) as (keyof typeof collected)[])
        collected[k] = arranged(collected[k], lead)
    return JSON.stringify(collected)
  })
  const groups: ReturnType<typeof collect> = JSON.parse(raw)
  const parts: PartResult[] = await Promise.all(
    plan.parts.map(async ({ kind, member }) => {
      const items = kind === 'titles' ? groups.facts : groups[kind]
      if (!items.length) return { kind, count: 0, body: '' }
      const key = scope.task + '-' + kind
      const input = {
        id: key + '-notes',
        name: skills[kind] + '.json',
        text: JSON.stringify(items),
      }
      const body = await step(member, key, input, (d) =>
        renderPart(kind, JSON.parse(d.text), member),
      )
      return { kind, count: kind === 'titles' ? 2 : arranged(items, member).length, body }
    }),
  )
  const usage = { input: 0, output: 0 }
  const missing = parts.filter((x) => !x.count)
  if (missing.length)
    return {
      usage,
      parts,
      need: true,
      body:
        '「' +
        missing.map((p) => skills[p.kind]).join('、') +
        '」缺少匹配的原文。请重新提交完整资料，或移除不需要的子任务。标题提案需要有可摘录的事实。',
    }
  const bundle = {
    id: scope.task + '-results',
    name: '子任务汇总.json',
    text: JSON.stringify(parts),
  }
  const body = await step(lead, scope.task + '-review', bundle, (d) => {
    const results: PartResult[] = JSON.parse(d.text)
    const first = priorityOf(lead)
    const blocks = results
      .map(({ kind, body }, i) => {
        const worker = plan.parts[i].member
        if (kind !== plan.parts[i].kind || !body.trim()) throw Error('子任务交接记录不完整')
        return { kind, text: '## ' + skills[kind] + ' · ' + clip(worker.name) + '\n\n' + body }
      })
      .sort((a, b) => Number(b.kind === first) - Number(a.kind === first))
    return (
      [
        '# ' + clip(prompt.split('\n')[0].slice(0, 80)),
        '负责人　' + clip(lead.name) + '　｜　' + blocks.length + ' 项分工',
        ...blocks.map((x) => x.text),
        sources(source),
        '> 本地按关键词摘编。标题和复核建议供审阅，行号对应原始材料。',
      ].join('\n\n') + '\n'
    )
  })
  return { body, usage, parts }
}
