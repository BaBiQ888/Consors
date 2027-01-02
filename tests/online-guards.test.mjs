// Contract checks only. No model request or business action is replayed here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepare } from '../backend/dist/application/generation-policy.js'
import { rejectionHint } from '../backend/dist/providers/response.js'
import { readFile } from 'node:fs/promises'
import { startingCompany, selectRequests, userInput, key, dialogueEvidence, canDescribeAgain } from './online-requests.mjs'
import { load } from './load.mjs'
import { inventory, requests } from './goals-packet.mjs'

const { businessCatalog, businessDirectory, businessFields, relatedDirectory, unknownActionKey } = await load('frontend/modules/employees/application/business/index.ts')
const catalog = inventory()
// M118 added these after the 329-operation campaign began. They still need
// catalog and prompt coverage but cannot stand in for an original operation.
const additions = new Set(['13/rooms','13/room','17/profile','19/bill','20/look','21/furniture','25/rename'])

test('M110 线上问题只含用户需求及核验标识，简明目录与执行器逐项相等', () => {
  const keys = rows => new Set(rows.map(x => x.module + '/' + x.action))
  const entries = businessDirectory().flatMap(([module, name, actions]) => {
    assert.ok(name && actions)
    return actions.split(' ').map(action => ({module, action}))
  })
  assert.deepEqual(businessDirectory('meeting_manage').map(row=>row[0]),['16'])
  for (const id of ['26','27','70','71','76']) assert.ok(businessDirectory('work_list').some(([module])=>module===id))
  assert.deepEqual(businessDirectory('not-registered'),[])
  const visible = id => relatedDirectory(id).map(row=>row[0])
  assert.deepEqual(visible('40'),['40','41'])
  assert.deepEqual(visible('41'),['40','41'])
  assert.deepEqual(visible('59'),['59','60','61'])
  assert.deepEqual(visible('60'),['59','60'])
  assert.deepEqual(visible('61'),['59','61'])
  assert.deepEqual(visible('15'),['15','34'])
  assert.deepEqual(visible('18'),['18','23','58'])
  assert.deepEqual(visible('22'),['22'])
  assert.deepEqual(visible('26'),['26','27'])
  assert.deepEqual(visible('27'),['26','27'])
  assert.deepEqual(visible('63'),['63','64','65','66','67'])
  assert.deepEqual(visible('64'),['63','64'])
  assert.deepEqual(visible('65'),['63','65','66'])
  assert.deepEqual(visible('66'),['63','65','66'])
  assert.deepEqual(visible('67'),['63','66','67'])
  assert.deepEqual(visible('-1'),['-1','36'])
  assert.deepEqual(visible('36'),['-1','36'])
  assert.deepEqual(visible('69'),['69','71'])
  assert.deepEqual(visible('71'),['69','71','72'])
  assert.deepEqual(visible('72'),['69','71','72'])
  for (const tool of ['work_list','work_assign']) assert.ok(businessDirectory(tool).some(([id])=>id==='69'))
  assert.deepEqual(visible('unknown'),[])
  assert.deepEqual(relatedDirectory('41',[]),[])
  assert.equal(unknownActionKey({module:'16', action:'missing'}), unknownActionKey({module:'16', action:'speak'}))
  assert.notEqual(unknownActionKey({module:'16'}), unknownActionKey({module:'19'}))
  assert.equal(unknownActionKey({module:'unknown'}),undefined)
  assert.equal(businessFields({module:'17', action:'constructor'}), undefined)
  for (const {module,action,required,optional,description} of catalog)
    assert.deepEqual(businessFields({module,action}), {description,required,optional})
  const prompts = requests()
  const summaries=businessDirectory()
  for (const item of businessCatalog()) {
    assert.equal(item.scope,businessCatalog(item.module).scope)
    if (item.scope) assert.ok(summaries.find(([id])=>id===item.module)[1].includes(item.scope))
  }
  assert.equal(entries.length, 327 + additions.size)
  assert.deepEqual(keys(entries), keys(catalog))
  assert.deepEqual(keys(prompts), keys(catalog))
  for (const prompt of prompts) {
    assert.deepEqual(Object.keys(prompt).sort(), ['action','file','goal','module'])
    assert.ok(prompt.goal.length && prompt.goal.length <= 1200)
  }
})

test('M101 根据本次授权与待确认状态缩小实际传给模型的函数声明，不改变其他会话', () => {
  const tools = state => prepare({model:'test',models:['test']},{
    management:true,role:'公司管理助手',prompt:'查询公司状态',source:JSON.stringify(state),
  }).request.tools
  const hasNext = state => Object.hasOwn(tools(state).find(t=>t.name==='finish').parameters.properties,'next')
  assert.ok(hasNext({}))
  const initial={canContinue:false,knowledgeCredential:false}
  assert.ok(!hasNext(initial))
  assert.ok(!tools(initial).some(t=>t.name.startsWith('knowledge_')))
  assert.ok(tools(initial).some(t=>t.name==='business_catalog'))
  assert.ok(hasNext({canContinue:true,knowledgeCredential:false}))
  for (const name of ['work_assign','team_plan','project_manage']) {
    assert.ok(tools(initial).some(t=>t.name===name))
    assert.ok(!tools({canContinue:true}).some(t=>t.name===name))
    const fix={...initial,observations:[{tool:'business_execute/39/run',status:'error'}]}
    assert.ok(!tools(fix).some(t=>t.name===name))
    assert.ok(tools(fix).some(t=>t.name==='business_execute'))
    assert.ok(!hasNext(fix))
    assert.ok(tools({...initial,observations:[{tool:name,status:'error'}]}).some(t=>t.name===name))
    assert.ok(tools({...initial,completed:['business_execute/39/draft']}).some(t=>t.name===name))
  }
  assert.ok(!tools({...initial,work:true}).some(t=>t.name==='work_assign'))
  assert.ok(tools({...initial,work:true}).some(t=>t.name==='work_list'))
  const repeated=tools({...initial,repeatedRead:'work_list'})
  assert.ok(!repeated.some(t=>t.name==='work_list'))
  assert.ok(repeated.some(t=>t.name==='organization_list'))
  assert.ok(tools({...initial,repeatedRead:'business_execute/43/status'}).some(t=>t.name==='business_execute'))
  assert.ok(!tools({canContinue:true}).some(t=>t.name==='business_execute'))
  assert.deepEqual(tools({canContinue:true}).map(t=>t.name).sort(),['clarify','finish'])
  assert.ok(tools({canContinue:true,unresolved:1}).some(t=>t.name==='business_execute'))
  const finish = tools({canContinue:true}).find(t=>t.name==='finish')
  assert.deepEqual(finish.parameters.properties.next.enum,['done','continue'])
  assert.ok(!finish.parameters.required.includes('next'))
  assert.ok(tools({knowledgeCredential:true}).some(t=>t.name==='knowledge_list'))
  assert.ok(hasNext({}))
})

test('M101 活动协作内部进度不改变占用，撤权、人员和独立任务仍使草稿失效', async () => {
  const {managementRevision} = await load('frontend/modules/employees/application/companyAssistant.ts')
  const company=startingCompany([])
  const owner=company.staff[0].id
  const team={id:'team1',members:[owner],status:'running',phase:'开始',calls:0,cached:0,steps:[]}
  const ledger={teams:[team],jobs:[]}
  company.duty={ledger}
  const initial=managementRevision(company)
  team.calls++
  team.phase='整理材料'
  team.steps.push({action:'检查'})
  ledger.jobs.push({id:'work',owner,teamRun:team.id,status:'calling'})
  assert.equal(managementRevision(company),initial)
  for (const change of [{status:'budget'},{confirmation:'updated'},{members:[]},{id:'team2'}]) {
    ledger.teams=[{...team,...change}]
    assert.notEqual(managementRevision(company),initial)
  }
  ledger.teams=[]
  assert.notEqual(managementRevision(company),initial)
  ledger.teams=[team]
  ledger.jobs.push({id:'outside',owner,status:'running'})
  assert.notEqual(managementRevision(company),initial)
})

test('M33 免费额度耗尽与普通权限拒绝分开提示，不传播错误正文、凭据或链接', async () => {
  const hint = (status, payload) =>
    rejectionHint(Response.json(payload,{status}),new AbortController().signal)
  const message = 'Free quota exhausted. Sensitive diagnostic https://test.invalid/secret'
  const detail = {message:'per minute https://test.invalid/secret',
    details:[{violations:[{quotaId:'RequestsPerDayPerProject'}]}]}
  assert.equal(await hint(429,{error:detail}),'模型服务今日额度已用尽，请在额度恢复后继续。')
  assert.equal(await hint(429,{message:'per minute'}),'模型服务达到每分钟限额，请稍后再试。')
  assert.equal(await hint(429,{error:{details:[null,{}]}}),'模型服务限流或额度不足。')
  const quota = await hint(403,{error:{code:'PERMISSION_DENIED',message}})
  assert.match(quota,/免费额度已耗尽/)
  assert.doesNotMatch(quota,/Sensitive|secret|https/)
  assert.equal(await hint(403,{code:'PERMISSION_DENIED',message}),quota)
  assert.equal(await hint(403,{error:{code:'PERMISSION_DENIED',message:'not allowed'}}),'该模型未授权。')
  assert.equal(await hint(403,{message:message.repeat(300)}),'该模型未授权。')
  assert.match(await hint(401,{message}),/密钥/)
  assert.match(await hint(429,{message}),/限流/)
  assert.match(await hint(503,{message}),/暂时不可用/)
})

test('M110 选择单组需求并保留组内前置描述，拒绝不存在的范围', async () => {
  const group = selectRequests('org:21', '21/tools')
  assert.equal(key(group[0]), '21/add')
  assert.equal(key(group.at(-1)), '21/tools')
  assert.ok(group.every(r => r.module === '21'))
  assert.ok(group.filter(r => r.action === 'visit').length > 1)
  const partial=selectRequests('org:21','21/fit',undefined,'21/rename,21/decorate')
  assert.deepEqual(partial.map(key),['21/add','21/fit'])
  assert.throws(()=>selectRequests('org:21','21/fit',undefined,'25/list'))
  assert.throws(()=>selectRequests('org:21','21/add',undefined,'21/add'))
  const single = selectRequests('management:12','12/digest','12/digest')
  assert.deepEqual(single.map(key),['12/digest'])
  assert.throws(() => selectRequests('org:21', undefined, '17/train'))
  assert.throws(() => selectRequests('org:21', '17/train'))
  assert.throws(() => selectRequests('org:21,101'))
  assert.throws(() => selectRequests('all'))
  for (const {goal} of requests()) {
    const input = userInput(goal)
    assert.ok(input.goal.startsWith(goal) && input.goal.length <= 1200)
    if (input.file) assert.ok(input.file.size > 0)
  }
})

test('M110 仅允许明确未提交的隔离操作重新描述，已确认或状态不明时停下', () => {
  const row={module:'41',reason:'validation',confirmations:0,http:[200],pending:[]}
  assert.equal(canDescribeAgain(row),true)
  const order={...row,module:'prerequisite',action:'work_assign'}
  assert.ok(canDescribeAgain(order))
  assert.equal(canDescribeAgain({...order,confirmations:1}),false)
  assert.equal(canDescribeAgain({...order,records:1}),false)
  assert.equal(canDescribeAgain({...order,issue:'connection'}),false)
  assert.equal(canDescribeAgain({...row,reason:'not-executed'}),true)
  for (const blocked of [{module:'61'},{reason:'alert'},{issue:'daily'},{confirmations:1},{incomplete:true},
    {records:1},{cancelled:1},{downloads:1},{http:[200,429]},{reason:'not-executed',pending:['department_create']}])
    assert.equal(canDescribeAgain({...row,...blocked}),false)
})

test('M110 同步站确认区核对设备、快照版本、任务原文和延迟', () => {
  const {approve,observe,receipt}=dialogueEvidence()
  assert.equal(approve('22/disconnect',['撤销登录 · 一号机 · 2']),false)
  assert.equal(approve('22/disconnect',['撤销登录 · 备用机 · 2']),true)
  assert.equal(approve('22/pull',['从云端 v2 导入独立副本']),false)
  assert.equal(approve('22/merge',['从云端 v1 导入独立副本']),false)
  assert.equal(observe('22/history',{current:2,versions:[]}),false)
  assert.equal(observe('22/inspect',{job:{version:1,status:'queued'}}),false)
  assert.equal(receipt('22/push','更新关联快照','云端已确认 v1'),false)
  const job=selectRequests('org:40','40/create')[0]
  const goal=userInput(job.goal).goal
  assert.ok(goal.includes('林夏负责周三下午的开放日接待。'))
  const lines=['延迟 3600 秒 · 1','林夏负责周三下午的开放日接待。']
  assert.equal(approve('40/create',lines,null,goal),true)
  assert.equal(approve('40/create',lines.slice(0,1),null,goal),false)
  assert.equal(approve('40/create',lines,null,'立即开始'),false)
})

test('M110 调度的合成材料同时有事实、行动和风险证据', async () => {
  const {collect} = await load('shared/domain/platform/brief.ts')
  const [entry] = selectRequests('management:35','35/schedule','35/schedule')
  const text = userInput(entry.goal).goal.split('“')[1].split('”')[0]
  const groups = collect('',{text},true)
  assert.ok(groups.facts.length && groups.actions.length && groups.risks.length)
})

test('M110 交付排期按日期摘录核对行动，保留事实和受阻原文的类别', async () => {
  const {collect} = await load('shared/domain/platform/brief.ts')
  const [entry] = selectRequests('projects:63','63/create','63/create')
  const text = userInput(entry.goal).goal.split('资料原文是“')[1].split('”')[0]
  const groups = collect('',{text},true)
  assert.deepEqual(groups.actions.map(s=>s.value),['林夏周五核对座位。'])
  assert.deepEqual(groups.facts.map(s=>s.value),['读书会周六在山野书店举行。'])
  assert.deepEqual(groups.risks.map(s=>s.value),['暴雨可能导致交通延误。'])
  const blocked=collect('',{text:'周四复核名单受阻。周五检查过材料。'},true)
  assert.equal(blocked.actions.length,0)
  assert.equal(blocked.risks.length,1)
  const team=collect('',{text:'阿禾周二务必复核账目。降雪可能会影响送货。周三核对过的材料不可能影响交期。'},true)
  assert.deepEqual(team.actions.map(t=>t.value),['阿禾周二务必复核账目。'])
  assert.deepEqual(team.risks.map(t=>t.value),['降雪可能会影响送货。'])
  assert.deepEqual(team.facts.map(t=>t.value),['周三核对过的材料不可能影响交期。'])
})

test('M110 线上清单逐项对应可执行目录，各阶段尝试数与进度相符', async () => {
  const md = await readFile('docs/acceptance/M110-online.md', 'utf8')
  const progress = new Map()
  const rows = md.split('\n').filter(line => /^\| \d+ \|/.test(line))
  const count = cell => {
    if (cell === '—') return 0
    assert.match(cell, /^\d+\/\d+$/)
    const [hits,total] = cell.split('/').map(Number)
    assert.ok(total>0 && hits<=total)
    return hits
  }
  for (const line of rows) {
    const [, , , code, links, component, page, status] = line.split('|').map(v=>v.trim())
    const op = code.slice(1,-1)
    assert.ok(!progress.has(op))
    assert.ok(links.includes('../../tests/goals-'))
    const here = count(page), earlier = count(component)
    if (here) assert.equal(status,'页面收到结果')
    else if (earlier) assert.equal(status,'仅组件联调')
    else if (component === '—' && page === '—') assert.equal(status,'待测')
    else assert.ok(['待复验','额度阻断'].includes(status))
    progress.set(op,status)
  }
  assert.equal(progress.size,327)
  for (const id of additions) {
    assert.ok(!progress.has(id) && md.includes('`'+id+'`'))
  }
  assert.deepEqual(new Set([...progress.keys(),...additions]), new Set(catalog.map(key)))
  const states=[...progress.values()]
  for (const status of ['页面收到结果','仅组件联调','待复验','额度阻断','待测']) {
    const matches=states.filter(s=>s===status).length
    assert.ok(md.includes('| '+status+' | '+matches+' |'),status+' 汇总与逐项记录不符')
  }
  const total=states.filter(s=>s==='页面收到结果').length
  assert.ok(md.includes(total+' 项收到完整页面结果，'+(progress.size-total)+' 项仍需完整验证'))
})

test('M110 交付文件、长期记忆和规则核对用户指定的内容、范围和版本', () => {
  const {approve,observe,receipt}=dialogueEvidence()
  assert.equal(observe('69/available',[{id:'local:mask',automatic:true}]),false)
  assert.equal(observe('69/available',[{id:'local:mask',automatic:false}]),true)
  assert.equal(approve('58/launch',['打开 · 文本编辑','排期.txt']),false)
  assert.equal(approve('58/launch',['在访达中定位','排期.txt']),true)
  assert.equal(approve('58/launch',['在访达中定位','其他.txt']),false)
  assert.equal(approve('34/retire',['遗忘记忆 · 林夏','新款说明']),false)
  assert.equal(observe('34/read',{staged:true,body:'签收日期'}),false)
  assert.equal(receipt('34/read','','查看长期记忆 · 林夏 · 1'),false)
  assert.equal(observe('46/versions',{active:0,versions:[{version:1,kinds:['actions']}]}),false)
  const check=(active,detail)=>approve('46/forget',['删除规则记录 · 全公司',detail],
    {m46:{tracks:[{id:'A',owner:'',active,versions:[{}]}]}})
  assert.equal(check(1,'A\n1 版'),false)
  assert.equal(check(0,'B\n1 版'),false)
  assert.equal(check(0,'A\n2 版'),false)
  assert.equal(check(0,'A\n1 版'),true)
})

test('M110 技能和工作区按当前员工、文件版本和实测内容验收', () => {
  const {approve,observe,receipt}=dialogueEvidence()
  assert.equal(approve('14/grant',['授权 · 文档脱敏 · 林夏'],null,'授权脱敏'),true)
  assert.equal(approve('14/grant',['授权 · 文档脱敏 · 阿禾'],null,'授权脱敏'),false)
  assert.equal(observe('14/list',{items:[{name:'文档脱敏',owners:['林夏','阿言']}]}),false)
  assert.equal(approve('50/erase',['默认工作区']),false)
  assert.equal(approve('50/restore',['恢复至 V2']),false)
  assert.equal(receipt('14/probe','','已请求清单',{}),false)
  assert.equal(observe('44/environment',{ready:true,packages:[]}),false)
})

test('M110 会议与收支素材可载入，未预填发言、决议和交易', async () => {
  const {restore} = await load('shared/domain/office/model.ts')
  const goals = selectRequests('management:16,19').map(r=>r.goal)
  const company = startingCompany(goals)
  const restored = restore(JSON.stringify({format:'consors-company',version:1,company}), [])
  assert.deepEqual(restored.staff.find(s=>s.name==='小林').agent.tools.sort(),['build_brief','meeting'])
  assert.equal(restored.m16.meetings[0].issues[0].posts.length,0)
  assert.ok(!restored.m16.meetings[0].issues[0].resolution)
  assert.equal(restored.tasks.length,1)
  assert.ok(!restored.tasks[0].work.body)
  assert.equal(restored.m19?.entries.length ?? 0,0)
})

test('M33 Gemini 参数列表保持原文本，重复、非文本和多余字段一律拒绝', async () => {
  const {declaration, normalizeFields} = await import('../backend/dist/providers/gemini-fields.js')
  const {companyTools} = await load('shared/contracts/company-assistant.ts')
  const spec = companyTools.find(tool=>tool.name==='business_execute')
  const schema = declaration(spec).parametersJsonSchema
  assert.equal(schema.properties.input.type,'array')
  assert.equal(spec.parameters.properties.input.type,'string')
  const field = {key:'text',value:'含有“引号”、"双引号"、反斜线\\与\n换行'}
  const normalize = input => normalizeFields(spec.name,{input}).input
  assert.deepEqual(JSON.parse(normalize([field])),{text:field.value})
  assert.equal(normalize('{}'),'{}')
  assert.equal(normalizeFields('other',{input:[field]}).input[0],field)
  for (const invalid of [[field,field],[{...field,value:2}],[{...field,extra:'1'}],
    [{...field,key:'__proto__'}],[{...field,key:''}],[{...field,value:' '}], [null]]) {
    assert.throws(()=>normalize(invalid))
  }
})

test('M110 仅在隔离环境选择同一官方 Gemini 连接的模型，不改动本机配置或回退',async()=>{
  const {liveConnections}=await import('./online-requests.mjs')
  const route=Object.freeze({alias:'测试连接',protocol:'gemini',model:'gemini-test',
    baseURL:'https://generativelanguage.googleapis.com/v1beta',prices:[1,2]})
  const other={...route,alias:'其他连接',baseURL:'https://example.invalid/v1beta'}
  const entries=Object.freeze([other,route])
  assert.equal(liveConnections(entries),entries)
  assert.deepEqual(liveConnections(entries,route.alias),[route])
  const [changed]=liveConnections(entries,route.alias,'gemini-alternative')
  assert.deepEqual(changed,{...route,model:'gemini-alternative',prices:null})
  assert.equal(route.model,'gemini-test')
  for (const alias of [undefined,'','不存在',other.alias])
    assert.throws(()=>liveConnections(entries,alias,'gemini-alternative'))
  for (const model of ['','gemini-x?key=a','gemini-a/b','other','gemini-a:generateContent'])
    assert.throws(()=>liveConnections(entries,route.alias,model))
  assert.throws(()=>liveConnections([route,route],route.alias,'gemini-alternative'))
})
