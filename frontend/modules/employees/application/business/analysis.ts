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
const planning: BusinessModule = { id:43, name:'自主规划', actions: {
  candidates: action('查询本地原文规划步骤、候选人以及可用复盘规则。真正自主派工使用 work_assign。','lead?', ({ c },a) =>
    ({ observation: { candidates: Object.keys(labels).map(key => ({ key, people: candidates(c, stepKey(key)).map(s => s.name) })),
      rules: a.lead ? activeRules(c, byName(c,a.lead).id) : undefined } })),
  run: action('原有本地原文规划。首次提交 goal、text，可选主管、规则编号列表和单步 one=yes。首次可用 step、owner 调整分工。后续给 id 可继续或补充 extra。title 表示完成后另存文档。',
    'goal? text? lead? rules? id? extra? step? owner? one? title?', (ctx,a) => {
      const { c,ports } = ctx
      const state = session(ctx)
      const one = flag(a.one)
      let p: Plan
      if (a.id) {
        if (a.id !== state.plan?.id || a.lead || a.goal || a.text || a.rules) throw Error('请核对当前对话的原计划。')
        p = state.plan
      } else {
        if (!a.goal || !a.text || a.extra) throw Error('请注明目标和原文。')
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
  status: action('查看本对话中本地规划最近进度、补料需求。','', ctx => {
    const p = session(ctx).plan
    return { observation: p ? { id:p.id, state:p.status, steps:p.steps.map(s => [s.key,s.status]), message:p.message } : null }
  }),
} }

const decisions: BusinessModule = { id:48, name:'模型决策', actions: {
  candidates: action('查看可运行原决策工具的人员和最近一次状态。','', ctx => {
    const d = session(ctx).decision?.result
    return { observation: { local:writers(ctx.c,'local').map(p=>p.name), model:writers(ctx.c,'model').map(p=>p.name),
      latest:d && { id:d.id, status:d.status, steps:d.steps.map(s=>s.tool), calls:d.calls } } }
  }),
  run: action('按给定原文运行决策简报。engine 为 model 或本地规则 local。1 至 8 轮。续办仅填 resume 为原决策编号。title 可另存。','name? engine? rounds? goal? text? resume? title?', (ctx,a) => {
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
const negotiation: BusinessModule = { id:51, name:'团队通信', actions: {
  status: action('查询本机协商候选人及当前会话的请求、接单、退回和补料状态。真实团队消息用 work_assign 和 70。','', ctx => {
    const t = session(ctx).team
    return { observation:{ leads:leads51(ctx.c).map(s=>({ lead:s.name, pool:pool51(ctx.c,s.id).map(p=>p.name) })),
      run:t?.run, status:t?.status, messages:t?.messages.map(m=>({ from:m.from, to:m.to, topic:m.topic, action:m.action })) } }
  }),
  suggest: action('请主管用模型推荐协作人，使用匿名候选序号和专长，不发送原文。','lead names goal text', (ctx,a) => {
    const input = teamInput(ctx,a)
    const info = advice51(ctx.c,input)
    return { observation:{ staged:true }, preview:['主管模型建议 · ' + a.lead + ' · 可能计费',info.data],
      execute: async signal => {
        const choices = await suggest51(ctx.c,input,ctx.ports.decide,signal,true,ctx.ports.read)
        return Object.entries(choices).map(([k,id]) => k + ' · ' + ctx.c.staff.find(s=>s.id===id)?.name).join('\n')
      } }
  }),
  run: action('本地协商演练。首次需 lead、逗号分隔 names、goal、text。可选 reference 对照。按 run 续办，extra 补料。step 可选 accept、decline 或 auto 单步，不填就推进至等待或交稿。title 可另存。',
    'lead? names? goal? text? reference? run? extra? step? title?', (ctx,a) => {
      const state = session(ctx)
      if (a.run ? state.team?.run !== a.run || !!(a.text || a.goal || a.names || a.lead || a.reference) :
        !a.names || !a.text || !a.goal || !a.lead || !!a.extra) throw Error('请核对协商对象和材料。')
      const input = a.run ? undefined : teamInput(ctx,a)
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
