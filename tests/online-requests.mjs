// Read only user utterances from the test corpus. No scripted model answers,
// business arguments or tool results are loaded. Keys stay in the evaluator.
import { load } from './load.mjs'
import { busyTask } from './office-work.mjs'
import { requests } from './goals-packet.mjs'

const {makeCompany} = await load('shared/domain/office/model.ts')
const {remember} = await load('shared/domain/knowledge/library.ts')
const {convene} = await load('shared/domain/collaboration/meetings.ts')
const {recruit} = await load('shared/domain/office/talent.ts')

// Only the source objects named in the requests. No meeting remarks, generated
// work, decisions, signed receipts or successful actions are supplied.
export function startingCompany(prompts) {
  const c=makeCompany('合成组织',true)
  remember(c,{name:'退款规则',text:'退款需要核对签收日期。',origin:'手写笔记',audience:{kind:'company'}})
  if (prompts.some(text=>text.includes('复盘会'))) {
    const speaker=recruit(c,'小林',{role:'审核员',dept:'内容部',boss:''},
      {model:'',system:'',tools:['meeting']})
    convene(c,{title:'复盘会',members:[speaker,c.staff[1].id],rounds:2,limit:4,
      sourceName:'交付安排',source:'周五下班前由审核员检查交付日期。',topics:['交付时间']})
  }
  if (prompts.some(text=>text.includes('关联收支的工作')))
    c.tasks.push(busyTask(c.staff[0].id))
  return c
}

export const key = x => x.module + '/' + x.action

export function selectRequests(scope, until) {
  const [domain, ids, ...extra] = scope.split(':')
  const available = requests().filter(r => r.file === 'goals-' + domain + '.test.mjs')
  const modules = ids?.split(',')
  if (!available.length || extra.length || modules?.some(id => !available.some(r => r.module === id)))
    throw Error('请指定一个业务域及该域内的模块。')
  const selected = available.filter(r => !modules || modules.includes(r.module))
  if (!until) return selected
  const end = selected.findIndex(r => key(r) === until)
  if (end < 0) throw Error('停止位置不在本次范围内。')
  // A new company has no earlier receipts. Recreate prerequisites through
  // live dialogue, never silently inject state from a previous run.
  return selected.slice(0, end + 1)
}

// Supply the documents explicitly referenced by users, never tool arguments.
// The same text is visible in the chat box as in a normal conversation.
export function userInput(goal, downloads = []) {
  if (/这份材料的行动|按这份资料|根据材料试岗|把材料按本地|根据这份原文|给出的材料和人选/.test(goal))
    return { goal: goal + ' 原文为“开放日定于周三下午，林夏负责接待。请周一核对日期，若降雨会延期。”' }
  if (goal.includes('读书会') && /四项/.test(goal))
    return {goal: goal + ' 书店周五举办读书会。阿禾选书一小时，林夏备场两小时，阿言宣传一小时，三项完成后小满核对名单一小时。'}
  if (goal.includes('上传的订单表'))
    return {goal, file: new File(['订单,金额\n甲,12\n乙,8\n'], '订单.csv', {type:'text/csv'})}
  if (goal.includes('附上的报价文本'))
    return {goal, file: new File(['本次报价为 36 元。'], '报价.txt', {type:'text/plain'})}
  if (goal.includes('刚上传的交付压缩包')) {
    const pack = downloads.findLast(item => item.name?.endsWith('.zip'))
    if (pack) return {goal, file: new File([pack.blob], pack.name, {type:'application/zip'})}
  }
  return {goal}
}

// These checks run after the dialogue. They never provide values to the model.
// A missing independent check is distinct from an observed state change.
export function savedResult(operation, goal, company) {
  const person = company.staff.find(s => s.name === '林夏')
  const floors = company.m21?.floors ?? []
  const floor = floors[0]
  const rooms = floor?.rooms ?? []
  const profile = company.m20?.profiles.find(p => p.staff === person?.id)
  const room = rooms.find(r => r.visitors.includes(person?.id))
  switch (operation) {
    case '20/preferences': return profile?.birthday === '02-29' && profile.style === 'quiet'
    case '20/interact': return company.m20?.memories.some(m => m.staff === person?.id &&
      m.peer === company.staff.find(s => s.name === '小满')?.id && m.choice === 'note') ?? false
    case '21/add': return floor?.name === '研习部'
    case '21/rename': return floor?.name === '进修中心'
    case '21/decorate': return floor?.theme === 'sea'
    case '21/fit': return rooms[3]?.kind === 'training'
    case '21/train': return room?.kind === 'training' && person?.persona === 'analyst'
    case '21/visit': return goal.includes('第四间') ? !!room && room === rooms[3] :
      room?.kind === (goal.includes('图书馆') ? 'library' : 'server')
    case '21/leave': return !!person && !!floor && !room
    case '21/remove': return floors.length === 0
    case '24/hire': return company.staff.some(s => s.name === '小叶' && s.role === '品牌策划')
    case '17/onboard': return company.staff.some(s => s.name === '初晴' && s.role === '策划')
    case '17/train': return company.staff.some(s => s.name === '初晴' && s.persona === 'analyst')
    default: return undefined
  }
}
