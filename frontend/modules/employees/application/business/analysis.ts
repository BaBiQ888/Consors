import { activeRules } from '../../../../../shared/domain/knowledge/learning'
import { byName } from '../companyTools'
import { gateway } from '../pi'
import { plan, execute, delivery, candidates, labels, supplement, reassign, type Key, type Plan } from '../planning'
import { runDecision, candidates as writers, type Decision, type Input } from '../decisions'
import { advice51, advance51, begin51, close51, delivery51, leads51, pool51, suggest51, supplement51, type Input51, type Team51 } from '../../../collaboration/application/negotiation'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { documentCopy, split, live } from './resourceSupport'
import { flag, positive } from './projectSupport'

// Plan/decision proofs are opaque and short lived in the original domain.
// Keep one per company dialog. Never serialize a user's draft into model history.
type Work = { company: string; plan?: Plan; decision?: { input: Input; result: Decision; owner: string }; team?: Team51 }
const sessions = new WeakMap<object, Work>()
function session({ ports, c }: BusinessContext) {
  const key = ports.session ?? ports
  let state = sessions.get(key)
  if (!state || state.company !== c.id) {
    state = { company: c.id }
    sessions.set(key, state)
    ports.lifetime?.addEventListener('abort', () => {
      if (state?.team) close51(state.team)
      sessions.delete(key)
    }, { once: true })
  }
  return state
}
function result(ctx: BusinessContext, source: string, body: string, title?: string) {
  if (!title || !body) return body
  if (!ctx.ports.current() || !ctx.ports.write(c => documentCopy(c, title, body, source))) throw Error('成果未保存。')
  return '已另存公司文档 · ' + title + '\n' + body
}
function stepKey(raw: string) {
  const key = Object.keys(labels).find((k): k is Key => k === raw)
  if (!key) throw Error('规划步骤不存在。')
  return key
}
const planning: BusinessModule = { id:43, name:'自主规划', scope:'当前对话的本地原文计划，独立于项目和工单。run 新建时填 goal（最终交付内容，如要点或风险，不能只写执行一步）、text（完整原文），单步 one=yes。status 查进度和 id。继续计划使用 run，仅填 id', actions: {
  candidates: action('查询本地原文规划步骤、候选人以及可用复盘规则。执行和续办原文计划使用本模块 run。','lead?', ({ c },a) =>
    ({ observation: { candidates: Object.keys(labels).map(key => ({ key, people: candidates(c, stepKey(key)).map(s => s.name) })),
      rules: a.lead ? activeRules(c, byName(c,a.lead).id) : undefined } })),
  run: action('在当前对话内执行本地原文规划，不创建项目。新计划同时必填 goal（原文中要提炼的要点、行动、风险、标题或关键数字）和 text（完整原文）。仅推进一步填 one=yes，goal 仍须描述最终交付内容。可选主管、规则编号列表。首次可用 step、owner 调整分工。续办请用 status 返回的 id，不重复提交原文。可补充 extra。title 表示完成后另存文档。',
    'goal? text? lead? rules? id? extra? step? owner? one? title?', (ctx,a) => {
      const { c,ports } = ctx
      const state = session(ctx)
      const one = flag(a.one)
      let p: Plan
      if (a.id) {
        if (a.id !== state.plan?.id || a.lead || a.goal || a.text || a.rules) throw Error('请核对当前对话的原计划。')
        p = state.plan
      } else {
        if (!a.goal) throw Error('首次执行缺少 goal，请按用户要求说明要提炼的交付项。')
        if (!a.text) throw Error('首次执行缺少 text，请提供用户给出的原文。')
        if (a.extra) throw Error('extra 仅在继续已有规划时使用。')
        const lead = a.lead ? byName(c,a.lead).id : undefined
        const rules = a.rules ? split(a.rules).map(id => {
          const r = activeRules(c,lead).find(r => r.id === id)
          if (!r) throw Error('规则已失效。')
          return r
        }) : []
        p = plan(c, { name: '本单原文', goal:a.goal, text:a.text, lead, rules })
      }
      if (!!a.step !== !!a.owner || a.id && a.step) throw Error('首次派工时指定替换的步骤和人选。')
      if (a.step) p = reassign(c,p,stepKey(a.step),byName(c,a.owner).id)
      const steps = p.steps.map(s => ({ key:s.key, name:s.owner.name, state:s.status }))
      return { observation:{ staged:true, id:p.id, steps }, preview:['本地原文规划 · ' + p.id, JSON.stringify(steps), p.input.goal, p.input.text, a.extra ?? '', a.title ?? '仅本轮显示'],
        execute: async signal => {
          const source = a.extra ? supplement(ports.read(),p,a.extra) : p
          const next = await execute(ports.read(),source,true,signal,{ one, read:ports.read,canWrite:ports.current })
          state.plan = next
          const fresh = live(ctx,signal)
          return next.id + ' · ' + next.message + (next.status === 'done' ? '\n' + result(ctx,'本地规划',delivery(fresh,next).text,a.title) : '')
        } }
    }),
  status: action('查看当前对话的本地原文规划进度、编号和补料需求。可省略 id，指定时只查询匹配的本轮计划。继续执行用 run。','id?', (ctx,a) => {
    const p = session(ctx).plan
    if (!p || (a.id && a.id!==p.id)) return { observation:null }
    return { observation: { id:p.id, state:p.status, scope:'当前对话的本地原文规划，与工单无关',
      completed:p.steps.filter(s=>s.status==='done').length, total:p.steps.length,
      continuation:p.status==='paused' ? '本地计划可续办。使用本模块 run，字段只需 id。' : undefined,
      steps:p.steps.map(s=>[s.key,s.status]), message:p.message,
      needsMaterial:p.steps.filter(s=>s.status==='blocked').map(s=>({ step:s.key, reason:s.comment })) } }
  }),
} }

const decisions: BusinessModule = { id:48, name:'模型决策', scope:'决策简报，candidates 查询有权限的人选，普通名册不含该权限。run 需 name、engine（本地规则 local 或 model）、goal 和 text', actions: {
  candidates: action('查询具备决策简报权限的员工和最近状态。local 是本地规则人选，model 是模型人选。','', ctx => {
    const d = session(ctx).decision?.result
    return { observation: { local:writers(ctx.c,'local').map(p=>p.name), model:writers(ctx.c,'model').map(p=>p.name),
      latest:d && { id:d.id, status:d.status, steps:d.steps.map(s=>s.tool), calls:d.calls } } }
  }),
  run: action('制作决策简报。首次必须提供有权限的员工 name、处理方式 engine、目标 goal 和完整原文 text。engine 为 model 或本地规则 local。1 至 8 轮。续办仅填 resume 为原决策编号。title 可另存。','name? engine? rounds? goal? text? resume? title?', (ctx,a) => {
    const { c, ports } = ctx
    const state = session(ctx)
    const prev = a.resume ? state.decision : undefined
    if (a.resume && (!prev || prev.result.id !== a.resume || a.goal || a.text || a.name || a.engine)) throw Error('仅可接续原决策。')
    const engine = prev?.result.engine ?? a.engine
    if (engine !== 'local' && engine !== 'model') throw Error('请明确决策方式。')
    const input = prev?.input ?? { name: '本次资料', goal: a.goal, text: a.text }
    const owner = prev?.owner ?? byName(c,a.name).id
    const s = writers(c,engine).find(p => p.id === owner)
    if (!s || !input.goal || !input.text) throw Error('请核对员工、决策权限和原文。')
    const rounds = positive(a.rounds ?? '8',8)
    return { observation:{ staged:true }, preview:['决策简报 · ' + s.name, engine === 'model' ?
      '最多 ' + rounds + ' 轮 · 可能计费 · ' + gateway(s)?.destination : '本地规则',input.goal,input.text,a.title ?? '仅本次显示'],
      execute: async signal => {
        const d = await runDecision(input,{ approved:true, engine, owner, rounds, company:ports.read(), model:ports.decide,
          signal, read:ports.read, canWrite:ports.current, resume:prev?.result })
        live(ctx,signal)
        state.decision = { input, result:d, owner }
        return d.id + ' · ' + d.status + ' · ' + d.message + '\n' + result(ctx,'决策简报',d.text,d.status === 'done' ? a.title : undefined)
      } }
  }),
} }

function teamInput(ctx: BusinessContext, a: Record<string,string>): Input51 {
  return { name:'本次协商原文', goal:a.goal, text:a.text, reference:a.reference, lead:byName(ctx.c,a.lead).id,
    pool:split(a.names).map(name=>byName(ctx.c,name).id) }
}
const negotiation: BusinessModule = { id:51, name:'团队通信', scope:'本地团队协商演练，不发起正式协作单。status 查主管及候选池，suggest 请主管按匿名序号推荐，run 办理协商及交稿', actions: {
  status: action('查询本机协商候选人及当前会话的请求、接单、退回和补料状态。真实团队消息用 work_assign 和 70。','', ctx => {
    const t = session(ctx).team
    return { observation:{ leads:leads51(ctx.c).map(s=>({ lead:s.name, pool:pool51(ctx.c,s.id).map(p=>p.name) })),
      run:t?.run, status:t?.status, messages:t?.messages.map(m=>({ from:m.from, to:m.to, topic:m.topic, action:m.action })) } }
  }),
  suggest: action('请主管用模型推荐协作人。lead 为主管，names 为 status 中其候选池姓名，逗号分隔。goal 只填匿名分工目标，不含人名和原文，text 填本机授权材料。主管模型仅接收分工目标、主题、匿名候选序号和专长评分。','lead names goal text', (ctx,a) => {
    const input = teamInput(ctx,a)
    if (ctx.c.staff.some(person=>a.goal.includes(person.name)) || a.goal.includes(a.text))
      throw Error('主管模型只接收匿名分工目标，请从 goal 移除员工姓名和材料原文。')
    const info = advice51(ctx.c,input)
    return { observation:{ staged:true }, preview:['主管模型建议 · ' + a.lead + ' · 可能计费',info.data],
      execute: async signal => {
        const choices = await suggest51(ctx.c,input,ctx.ports.decide,signal,true,ctx.ports.read)
        return Object.entries(choices).map(([k,id]) => k + ' · ' + ctx.c.staff.find(s=>s.id===id)?.name).join('\n')
      } }
  }),
  run: action('本地协商演练。首次用 status 核对授权，lead 为主管，names 填该主管候选池中的协作人姓名（逗号分隔，不含主管），goal 为交付目标，text 为原文。可选 reference 对照。按 run 续办，extra 补料。step 可选 accept、decline 或 auto 单步，不填就推进至等待或交稿。title 可另存。',
    'lead? names? goal? text? reference? run? extra? step? title?', (ctx,a) => {
      const state = session(ctx)
      if (a.run ? state.team?.run !== a.run || !!(a.text || a.goal || a.names || a.lead || a.reference) :
        !a.names || !a.text || !a.goal || !a.lead || !!a.extra) throw Error('请核对协商对象和材料。')
      const input = a.run ? undefined : teamInput(ctx,a)
      // Validate the current lead, eligible collaborators and review rights
      // before offering an approval. begin51 rechecks them on submission.
      if (input) advice51(ctx.c,input)
      const step = a.step
      if (step && step !== 'accept' && step !== 'decline' && step !== 'auto') throw Error('未知协商动作。')
      return { observation:{ staged:true }, preview:['本地协商演练 · ' + (a.run || [a.lead,a.names].join('、')),a.goal,a.text,a.reference,a.extra,step,a.title].filter(Boolean),
        execute: async signal => {
          const c = live(ctx,signal)
          let t = input ? begin51(c,input,true) : state.team!
          if (a.extra) t = supplement51(c,t,a.extra,true)
          const next = advance51(c,t,step === 'accept' || step === 'decline' || step === 'auto' ? { action:step } : undefined)
          if (input && state.team) close51(state.team)
          state.team = next
          return next.run + ' · ' + next.status + (next.status === 'done' ? '\n' + result(ctx,'本地协商演练',delivery51(c,next).text,a.title) : '')
        } }
    }),
} }
export const analysis = [planning, decisions, negotiation]
