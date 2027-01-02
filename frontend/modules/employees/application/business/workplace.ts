import { isMemoryLayer,isMemoryText,isMemoryTitle,validMemoryList } from '../../../../../shared/contracts/memory'
import { matches, type Directory, type MemoryChange } from '../../hooks/useMemoryDesk'
import type { Company } from '../../../../../shared/domain/office/model'
import { uid } from '../../../../../shared/domain/office/journal'
import { workStates } from '../../../../../shared/contracts/work-status'
import { record } from '../../../../../shared/contracts/agent-runtime'
import { callHarness } from '../../../platform/application/workspace'
import { clearTrace, readTrace } from '../../../quality/application/trace'
import { chains, measure, tracePhases, safeReport, select, windows } from '../../../quality/application/traces'
import { activeStaff, workEnded, importedGrants, phaseLabels, receiptFor, type WorkBoard, type WorkJob } from '../../hooks/harnessClient'
import { completedSources, proposals, validMethod } from '../../hooks/useExperience'
import { invalidateWork } from '../../hooks/useWorkStatus'
import { byName, capabilityId } from '../companyTools'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { saveText } from './projectSupport'
import { page, split } from './resourceSupport'
import type { Prepared } from '../companyOrders'
import type { Effect } from '../../../../../shared/application/autonomy'

const inbox: BusinessModule = { id:42, name:'消息中心',
  scope:'本页面的浏览器系统提醒用 notify，填 state=on 开启或 off 关闭。Mac 原生提醒另由 Mac 客户端处理。',
  actions:{
  list: action('查询当前公司及已登录账号的消息标识、来源、级别与已读状态。filter 可选 read 或 unread。', 'filter? offset?', ({ ports },a) => {
    const data = ports.inbox?.()
    if (!data || a.filter && !['read','unread'].includes(a.filter)) throw Error('消息源未就绪或筛选无效。')
    return page(data.items.filter(i => !a.filter || i.read === (a.filter === 'read')).map(i =>
      ({ id:i.id, source:i.source, at:i.at, level:i.level, read:i.read, title:i.destination.kind === 'remote' ? undefined : i.title })),a.offset)
  }),
  mark: action('标记已读 read 或未读 unread。ids 为消息编号，多个逗号分隔，all 表示当前整组。','ids state', ({ ports },a) => {
    const data = ports.inbox?.()
    if (!data || !['read','unread'].includes(a.state)) throw Error('无法标记消息。')
    const ids = a.ids === 'all' ? data.items.map(i => i.id) : split(a.ids)
    const found = data.items.filter(i => ids.includes(i.id))
    if (!found.length || found.length !== ids.length) throw Error('消息已改变。')
    const text = found.length + ' 条消息标为' + (a.state === 'read' ? '已读' : '未读')
    return { observation:{ staged:true }, preview:[text, ...found.slice(0,20).map(i => i.title)], effect:'local', execute:async () => {
      const fresh = ports.inbox!()
      if (found.some(i => !fresh.items.some(n => n.id === i.id && n.scope === i.scope && n.at === i.at))) throw Error('消息范围已变化。')
      if (!fresh.mark(found,a.state === 'read')) throw Error('消息标记未能保存，可能只在本页生效。')
      return text
    } }
  }),
  notify: action('切换本页系统提醒，state 为 on 或 off。','state', ({ ports },a) => {
    const data = ports.inbox?.()
    if (!data || !['on','off'].includes(a.state)) throw Error('提醒不可用。')
    if (data.enabled === (a.state === 'on')) return { observation:{ enabled:data.enabled } }
    return { observation:{ staged:true }, preview:[(data.enabled ? '关闭' : '开启') + '本页系统提醒'], effect:'local',
      // Browsers only grant notification permission from a click.
      gesture: !data.enabled, execute:async () => {
      const latest = ports.inbox!()
      if (data.enabled !== latest.enabled) throw Error('提醒状态已变化。')
      const result = await latest.toggle()
      if (result.enabled !== (a.state === 'on')) throw Error(result.message)
      return result.message
    } }
  }),
  sync: action('刷新当前云端账号的消息。','', async ({ ports }) => {
    if (!ports.inbox) throw Error('当前没有消息中心。')
    const count = await ports.inbox().refresh()
    if (count === undefined || !Number.isSafeInteger(count) || count < 0)
      throw Error('云端消息刷新未确认，请核对账号和连接。')
    return { observation:{ refreshed:true, count } }
  }),
} }
function traces(ctx: BusinessContext, a: Record<string,string>, events = readTrace(ctx.c.id)) {
  const period = Object.keys(windows).find((p):p is keyof typeof windows => p === (a.period || 'all'))
  const state = a.state ? Object.keys(tracePhases).find((p):p is keyof typeof tracePhases => p === a.state) : 'all'
  if (!period || !state) throw Error('时间段或状态无效。')
  return select(chains(ctx.c,events),{ period, state, module:a.module ?? 'all', query:a.query ?? '' })
}
const trace: BusinessModule = { id:47, name:'执行观测', scope:'report 查询和核对本机轨迹、export 下载报告、clear 清除轨迹', actions:{
  report: action('核对本机轨迹及统计执行、用时和费用。不带参数返回全部。localEvents 是本机轨迹条数，清空后工作单和账本仍在统计内。period 可选 hour、day、week。按模块、状态或关键词过滤。','period? state? module? query? offset?', (ctx,a) => {
    const events = readTrace(ctx.c.id)
    const rows = traces(ctx,a,events)
    const items = rows.map(r=>({ run:r.run, module:r.module, state:r.state, start:r.start, end:r.end, count:r.points.length }))
    return { observation:{ localEvents:events.length, stats:measure(rows), ...page(items,a.offset).observation } }
  }),
  export: action('下载指定范围的脱敏链路报告。','period? state? module? query?', (ctx,a) => {
    const rows = traces(ctx,a)
    return saveText('执行观测.json',safeReport(rows),[rows.length + ' 条执行链路'])
  }),
  clear: action('仅本人明确要求删除时清除本公司本机执行轨迹，不清除账本或任务。查询是否已清空只用 report。','', ({ c }) => {
    const events = JSON.stringify(readTrace(c.id))
    return { observation:{ staged:true }, preview:['清除本机执行轨迹 · ' + c.name, '不可撤销'], effect:'delete', execute:async () => {
      if (JSON.stringify(readTrace(c.id)) !== events) throw Error('执行记录已更新。')
      clearTrace(c.id)
      if (readTrace(c.id).length) throw Error('无法确认执行轨迹清理结果。')
      return '已清除本机执行轨迹。'
    } }
  }),
} }

async function request(ctx: BusinessContext, command: object, signal=ctx.signal) {
  const value: unknown = await callHarness(ctx.c.id,command,AbortSignal.any([signal,AbortSignal.timeout(12000)]))
  signal.throwIfAborted()
  if (!record(value)) throw Error('后台回执无效。')
  return value
}
async function board(ctx: BusinessContext, command: object = { op:'read' }, signal=ctx.signal): Promise<WorkBoard> {
  const data = await request(ctx,command,signal)
  if (!Array.isArray(data.tasks) || !Array.isArray(data.sessions) || !Array.isArray(data.employees) ||
      data.tasks.some(j => !j?.id || !j.root || !Object.hasOwn(phaseLabels,j.phase) || !Array.isArray(j.history))) throw Error('员工后台未确认。')
  return { tasks:data.tasks, sessions:data.sessions, employees:data.employees }
}
function getTask(b: WorkBoard, id: string) {
  const row = b.tasks.find(t=>t.id === id)
  if (!row) throw Error('当前公司不存在这项工作。')
  return row
}
function sameJob(a: WorkJob,b: WorkJob) {
  return a.owner === b.owner && a.root === b.root && a.updated === b.updated && a.phase === b.phase &&
    JSON.stringify(a.pending) === JSON.stringify(b.pending) && JSON.stringify(a.tools) === JSON.stringify(b.tools)
}
const sessions: BusinessModule = { id:68, name:'员工会话',
  scope:'name 指员工姓名。长期偏好用 preference（operation=set、text），个人记忆用 memory（operation=save、title、text、layer=personal）。经验用 experience，先用 operation=list 取得交付来源，再用 operation=remember、source 和 text 记录',
  actions:{
  summary: action('查员工会话轮次、更新时间及偏好设置状态，不读正文。','name?', async (ctx,a) => {
    const people = a.name ? [byName(ctx.c,a.name)] : activeStaff(ctx.c)
    const b = await board(ctx)
    return { observation:people.map(s => {
      const row = b.sessions.find(x=>x.owner === s.id)
      return { name:s.name, turns:row?.turns ?? 0, updated:row?.updated, preference:!!row?.preference }
    }) }
  }),
  preference: action('按本人指示设置长期工作偏好，或 operation=clear 清除。','name operation text?', async (ctx,a) => {
    const s = byName(ctx.c,a.name)
    const row = (await board(ctx)).sessions.find(x=>x.owner === s.id)
    if (!row || !['set','clear'].includes(a.operation) || !!a.text !== (a.operation === 'set') || a.text?.length > 400)
      throw Error('请核对已有会话、偏好及操作。')
    const value = a.text?.trim() ?? ''
    return { observation:{ staged:true }, preview:[s.name + ' · 跨单长期工作偏好，后续可能发送给员工模型',value || '清空偏好'],
      effect:a.operation === 'clear' ? 'delete' : 'local', execute:async signal => {
      const result = await board(ctx,{ op:'preference', owner:s.id, session:row.id, previous:row.preference ?? '', text:value, approved:true },signal)
      if (!result.sessions.some(x=>x.id === row.id && x.owner === s.id && (x.preference ?? '') === value)) throw Error('未确认偏好更新。')
      return s.name + ' · 已更新工作偏好'
    } }
  }),
  memory: action('查员工会话记忆目录 list，按本人要求 save 新增或按 id 修订，forget 按 id 删除，show 本人查看。layer 可选 personal、organization、preference。标题与内容仅供本人核准。', 'name operation id? title? text? source? layer? compress?', async (ctx,a) => {
    const s = byName(ctx.c,a.name)
    const row = (await board(ctx)).sessions.find(r=>r.owner === s.id)
    if (!row) throw Error('请核对员工会话。')
    const owner = s.id, session = row.id
    async function memory(command:object, signal:AbortSignal):Promise<Directory> {
      const data = await callHarness(ctx.c.id,{ ...command,owner,session },signal)
      if (!validMemoryList(data,owner,session)) throw Error('记忆目录已变化。')
      return data
    }
    const old = await memory({op:'memory'},ctx.signal)
    if (a.operation === 'list') return { observation:old.entries.map(({id,layer,updated,source})=>({id,layer,updated,source})) }
    const previous = old.entries.find(e=>e.id === a.id)
    if ((a.id || a.operation !== 'save') && !previous) throw Error('请核对原记忆编号。')
    if (a.operation === 'show' && previous) return {
      observation:{ staged:true },preview:[s.name+' · 查看本人会话记忆',previous.title], effect:'read',
      execute:async signal => {
        if ((await memory({op:'memory'},signal)).revision !== old.revision) throw Error('记忆已变化。')
        return previous.title+' · '+previous.text
      } }
    const revision = old.revision
    let cmd:MemoryChange
    if (a.operation === 'forget') cmd={ op:'forgetMemory',revision,id:a.id }
    else {
      const layer = a.layer || previous?.layer || 'personal'
      if (a.operation !== 'save' || !isMemoryTitle(a.title) || !isMemoryText(a.text) || !isMemoryLayer(layer) ||
        a.compress && a.compress !== 'yes') throw Error('请核对层级、标题与简短记忆。')
      cmd = { op:'saveMemory',revision,layer,title:a.title,text:a.text,id:a.id,source:a.source,...(a.compress ? {compress:true} : {}) }
    }
    return { observation:{ staged:true },preview:[s.name + ' · ' + (cmd.op === 'forgetMemory' ? '删除记忆' : '保存长期记忆'),
      previous?.title,previous?.text,cmd.op === 'saveMemory' ? cmd.layer : '',a.title,a.text,a.source,a.compress ? '压缩' : ''].filter((x):x is string=>!!x),
      effect:cmd.op === 'forgetMemory' ? 'delete' : 'local',
      execute:async signal=>{
        const next=await memory({...cmd,approved:true},signal)
        if (!matches(old,next,cmd)) throw Error('记忆变更未确认。')
        return s.name+' · 已更新会话记忆'
      } }
  }),
  experience: action('员工个人经验。operation=list 查来源和提议数量，remember 按交付 source 记录指定 text，或按 proposal 序号从 1 起核准该交付的员工提议。show 本人查看，forget 按 id 撤销。','name operation source? text? id? proposal?', async (ctx,a) => {
    const s = byName(ctx.c,a.name)
    const b = await board(ctx)
    const row = b.sessions.find(x=>x.owner === s.id)
    if (!row) throw Error('员工还未建立会话。')
    const keys = { owner:s.id, session:row.id }
    const sources = completedSources(b.tasks,row)
    const entries = (await request(ctx,{ ...keys,op:'experience' })).entries
    if (!Array.isArray(entries) || entries.some(v=>v.owner !== s.id || v.session !== row.id || !validMethod(v.text))) throw Error('经验目录无效。')
    if (a.operation === 'list') return { observation:{
      entries:entries.map(({ id, source, created })=>({ id,source,created })),
      sources:sources.map(t=>({ id:t.id, proposals:proposals(t).length })),
    } }
    const add = a.operation === 'remember'
    const existing = entries.find(v=>v.id === a.id)
    const source = sources.find(t=>t.id === a.source)
    const text = a.proposal && source ? proposals(source)[Number(a.proposal)-1] : a.text
    if (add ? !source || !!a.text === !!a.proposal || !validMethod(text) || a.id :
      !['forget','show'].includes(a.operation) || !existing || a.text || a.proposal || a.source)
      throw Error('请核对经验、来源及会话。')
    if (a.operation === 'show') return {
      observation:{ staged:true }, preview:[s.name + ' · 本人查看个人经验',existing.source], effect:'read',
      execute:async signal => {
        const now = (await request(ctx,{...keys,op:'experience'},signal)).entries
        if (!Array.isArray(now) || !now.some(e=>e.id === existing.id && e.text === existing.text))
          throw Error('个人经验已变化。')
        return existing.text
      },
    }
    const command = add ? { op:'remember', source:a.source, text, kind:a.proposal ? 'proposal' : 'manual' } : { op:'forget', id:a.id }
    return { observation:{ staged:true }, preview:[s.name + (add ? ' · 新增个人经验' : ' · 撤销个人经验'),add ? a.source : existing.source,add ? text : existing.text],
      effect:add ? 'local' : 'delete',
      execute:async signal => {
        const rows = (await request(ctx,{ ...command,...keys,approved:true },signal)).entries
        if (!Array.isArray(rows) || (add ? !rows.some(v=>v.source === a.source && v.text === text) : rows.some(v=>v.id === a.id)))
          throw Error('无法确认经验变更。')
        return s.name + ' · 已更新个人经验'
      } }
  }),
} }

const tools: BusinessModule = { id:69, name:'工具授权', related:[71],
  scope:'按单选用扩展。available 只填员工姓名 name，返回这名员工已获授权的单次扩展名称、完整编号以及是否自动选用。revoke 需工作单 id 和单次授权 grant，先从自主派工的 inspect 核对原单 grants，撤权会停止该单',
  actions:{
  available: action('查本单可以单独选用的工具。将返回编号按 姓名=编号 填入 work_assign 的 extensions。','name', ({ c },a) => {
    const s = byName(c,a.name)
    return { observation:importedGrants(c).filter(g=>g.owners.includes(s.id)).map(g=>({
      id:'type' in g.item && g.item.type==='mcp' ? capabilityId(g.item) : g.id,
      name:g.item.name, automatic:g.automatic.includes(s.id),
    })) }
  }),
  revoke: action('按根单 id 和自主派工 inspect 返回的 grants 中对应的完整 id（填 grant）撤销本单工具并停止工作。','id grant', async (ctx,a) => {
    const job = getTask(await board(ctx),a.id)
    const g = job.tools?.find(t=>t.id === a.grant)
    if (job.parent || workEnded(job)) throw Error('请指定尚未结束的根单。')
    if (!g) throw Error('该授权不在原单上。请用自主派工的 inspect 查原单 grants，按名称核对完整授权编号后再撤权。单独停止不会撤权。')
    // Also stops the work, which cannot be undone.
    return handle(ctx,job,{ op:'revoke', id:a.id, grant:g.id },['撤销本单工具并停止工作 · ' + g.name,job.goal], t=>t?.phase === 'stopped' && !t.tools?.some(tool=>tool.id === g.id), 'delete')
  }),
} }
const peers: BusinessModule = { id:70, name:'同事协作', scope:'用根单编号 id 查看各分支的进度及通信类型', actions:{
  progress: action('按根单编号核对各分支、同事通信与复核进度。仅返回事件类型，不读同事原话。','id',async (ctx,a) => {
    const b = await board(ctx)
    const task = getTask(b,a.id)
    return { observation:b.tasks.filter(t=>t.root === task.root).map(t=>({ id:t.id, parent:t.parent,
      who:ctx.c.staff.find(s=>s.id===t.owner)?.name, state:phaseLabels[t.phase], steps:t.history.length,
      recent:t.history.slice(-6).map(e=>e.type) })) }
  }),
} }

function handle(ctx: BusinessContext, job: WorkJob, command: object, preview: string[], check: (row?: WorkJob)=>boolean,
  effect: Effect | undefined): Prepared {
  return { observation:{ staged:true },preview:[job.id,...preview],effect,execute:async (signal: AbortSignal) => {
    const current = getTask(await board(ctx,undefined,signal),job.id)
    if (!sameJob(job,current)) throw Error('审批对象或工作状态已变化。')
    const data = await board(ctx,command,signal)
    if (!check(data.tasks.find(t=>t.id === job.id))) throw Error('操作未确认，请核对原单。')
    invalidateWork(ctx.c.id,true)
    return preview[0] + ' · ' + job.id
  } }
}
const tasks: BusinessModule = { id:71, name:'自主派工', related:[69,72], scope:'按工作单编号 id 用 inspect 核对本单授权、消耗和交稿版本，用 export 下载待验收或已验收交稿。核对或下载无需验收', actions:{
  inspect: action('核对根单或子单实际授权、交稿版本、等待原因类型和模型消耗。','id',async (ctx,a) => {
    const t = getTask(await board(ctx),a.id)
    return { observation:{ id:t.id, root:t.root, state:phaseLabels[t.phase], attempts:t.attempts, limit:t.limit, usage:t.usage,
      grants:t.tools?.map(g=>({ id:g.id,name:g.name })), wake:t.wake?.kind, deliveryVersion:t.deliveryVersion, review:t.review?.decision } }
  }),
  export: action('下载指定工单可查看的交稿，未验收版本在文件名中注明。','id',async (ctx,a) => {
    const t = getTask(await board(ctx),a.id)
    if (!t.result || t.phase !== 'done' || t.parent) throw Error('请指定已交稿的根单。')
    return saveText((t.review?.decision === 'accepted' ? '已验收-' : '待核稿-') + t.id + '.md',t.result,[t.goal,t.result])
  }),
} }
const desk: BusinessModule = { id:72, name:'员工后台', related:[69,71],
  scope:'用工作清单中的工单编号 id。对等待项静默用 wake 的 mode=quiet，恢复用 resume。停止在途单用 intervene 的 operation=stop。撤销单次工具并停止用工具授权目录的 revoke。remove 永久移除已结束工单',
  actions:{
  remove: action('清理一份已结束且已核账的根单及其所有分支。','id',async (ctx,a) => {
    const b = await board(ctx)
    const t = getTask(b,a.id)
    if (t.parent || b.tasks.some(item=>item.root === a.id && !workEnded(item))) throw Error('只可清理已结束的根单。')
    return handle(ctx,t,{ op:'remove', id:t.id, approved:true },['永久移除工单及所有分支',t.goal],item=>!item,'delete')
  }),
  wake: action('对实际等待项静默 quiet、恢复 resume、取消 cancel 或按本人提供的 text 补证 evidence。','id mode text?', async (ctx,a) => {
    const t = getTask(await board(ctx),a.id)
    if (!t.wake || !['quiet','resume','cancel','evidence'].includes(a.mode) || !!a.text !== (a.mode === 'evidence') || a.text?.length > 1200)
      throw Error('等待项或补证无效。')
    const command = { op:'wake', id:a.id, mode:a.mode, approved:true, version:t.wake.version, revision:t.wake.revision,
      ...(a.text ? { eventId:uid(), text:a.text } : {}) }
    const title = { quiet:'静默等待',resume:'恢复唤醒',cancel:'取消等待并停止',evidence:'提交证据' }[a.mode]!
    // Quiet and resume only toggle the wait; cancel stops the work. Evidence should be
    // the owner's own, but this text comes from the assistant's arguments, so it asks.
    return { observation:{ staged:true }, preview:[title,t.id,t.wake.reason,a.text ?? ''],
      effect:a.mode === 'cancel' ? 'delete' : a.mode === 'evidence' ? undefined : 'local', execute:async signal => {
      receiptFor(command)!(await request(ctx,command,signal))
      invalidateWork(ctx.c.id,true)
      return title + ' · ' + t.id
    } }
  }),
  intervene: action('处理在途后台单或子单。operation 可选 stop 停止、allow 同意、deny 拒绝、resolve 本人已核账后结束且不重发。','id operation',async (ctx,a) => {
    const t = getTask(await board(ctx),a.id)
    const cmd = a.operation
    if (cmd === 'stop' && !workEnded(t)) return handle(ctx,t,{ op:'stop',id:t.id },['停止工作',t.goal],row=>!!row && workEnded(row),'delete')
    const p = t.pending
    const resolve = cmd === 'resolve'
    if (!p?.id || (resolve ? t.phase !== 'uncertain' : t.phase !== 'approval' || !['allow','deny'].includes(cmd)) ||
      (cmd === 'allow' && (!p.destination || p.error))) throw Error('当前操作不适用。')
    const op = resolve ? { op:'resolve', approved:true } : { op:'confirm', allow:cmd === 'allow' }
    // Allowing releases the call to its destination. Denying is the owner's approval
    // decision and resolving is the owner's statement about the bill.
    return handle(ctx,t,{ ...op, id:t.id,call:p.id },[resolve ? '本人已核账，结束且不重发' : cmd === 'allow' ? '批准本次调用' : '拒绝调用',
      p.name, JSON.stringify(p.destination ?? p.error ?? ''), JSON.stringify(p.args)], row=>!!row && row.phase !== 'approval' && row.phase !== 'uncertain',
      cmd === 'allow' ? 'external' : 'authority')
  }),
} }
const status: BusinessModule = { id:76, name:'工作状态', scope:'用 list 查看真实工作状态列表、当前步骤、原因、待办和下一步，可按员工 name 过滤。普通工单目录不含这些详情', actions:{
  list: action('查看当前公司真实工作状态，按员工或 attention=yes 仅查待办。翻页须同时提供 cursor 和 revision。','name? attention? cursor? revision?',async (ctx,a) => {
    const owner = a.name ? byName(ctx.c,a.name).id : undefined
    if (!!a.cursor !== !!a.revision || a.attention && a.attention !== 'yes') throw Error('请核对翻页或筛选条件。')
    const data = await request(ctx,{ op:'workStatus',limit:20,owner,cursor:a.cursor,...(a.attention ? {attention:true} : {}) })
    if (data.version !== 1 || typeof data.revision !== 'string' || (a.revision && a.revision !== data.revision) ||
      !Array.isArray(data.items) || data.items.length > 20 || data.items.some(i=>!workStates.includes(i.state) || (owner && owner !== i.owner)))
      throw Error('工作记录已变化，请重新读取。')
    return { observation:{ revision:data.revision,cursor:data.nextCursor, items:data.items.map(({ id, root, owner, state, step, next, reason }) =>
      ({ id,root,who:ctx.c.staff.find(s=>s.id===owner)?.name,state,step,next,reason })) } }
  }),
} }
export const workplace = [inbox,trace,sessions,tools,peers,tasks,desk,status]

export async function experienceFor(c: Company, requested: { owner:string; id:string }[], signal: AbortSignal) {
  const owners = requested.map(r=>r.owner)
  if (owners.length !== new Set(owners).size) throw Error('每人每单只能授权一条个人经验。')
  const response = await callHarness(c.id,{ op:'sessions', owners },signal)
  const sessions: WorkBoard['sessions'] = response?.sessions
  if (!Array.isArray(sessions)) throw Error('员工会话无效。')
  const result: { owner:string; id:string; session:string; name:string; text:string }[] = []
  for (const {owner,id} of requested) {
    const s = c.staff.find(s=>s.id === owner)
    const session = sessions.find(r=>r.owner === owner)?.id
    if (!s || !session) throw Error('经验持有人已变化。')
    const rows: unknown = (await callHarness(c.id,{op:'experience',owner,session},signal))?.entries
    const entry: unknown = Array.isArray(rows) && rows.find(r=>r.owner === owner && r.session === session && r.id === id)
    if (!record(entry) || !validMethod(entry.text)) throw Error('本人经验已失效。')
    result.push({owner,id,session,name:s.name,text:entry.text})
  }
  return result
}
