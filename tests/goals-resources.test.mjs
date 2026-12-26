import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startAdapters } from '../backend/dist/modules/tools/local-adapters.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import { load } from './load.mjs'
import { handleEmbeddings } from '../backend/dist/modules/tools/embeddings.js'
import { publicPages } from './goals-resources-http.mjs'
import { conversation } from './goals-fixture.mjs'

const { makeCompany } = await load('shared/domain/office/model.ts')
const { pluginStoreKey, examplePlugin, openPluginCenter } = await load('frontend/modules/tools/application/plugins.ts')
const { practiceCompany } = await load('frontend/demos/operationsDemo.ts')
const owner = '林夏'
const query = '退货'
const title = '新款说明'
const body = '退货前必须核对签收日期。\n收到货物后一个工作日内退款。'
const domain = 'https://catalog.example.org'

function fixture(c = makeCompany('合成调研社',true), options = {}) {
  const storage = new Map()
  const ports = {
    session:{}, read: () => c, current: () => true, write(edit) { edit(c); return true },
    storage: { getItem:key => storage.get(key) ?? null, setItem:(k,v) => storage.set(k,v), removeItem:k => storage.delete(k) },
    ...options,
  }
  return { c, storage, ports, ask:conversation(ports) }
}

// Synthetic service boundary. The request, parsing, company save and cache
// logic run unchanged. Tests never send a document or query to a real site.
function service(t, reply) {
  const dom = new JSDOM('<meta name="consors-duty" data-token="synthetic">' +
    '<meta name="consors-gateway" data-token="fixture" data-model="test" data-destination="synthetic">')
  const original = globalThis.document
  globalThis.document = dom.window.document
  t.after(() => {
    dom.window.close()
    if (original) globalThis.document = original
    else delete globalThis.document
  })
  const seen = []
  t.mock.method(globalThis,'fetch',async (_,options) => {
    const cmd = JSON.parse(options.body)
    seen.push(cmd)
    return Response.json(await reply(cmd,options.signal))
  })
  return seen
}

test('M36、调研交付、M15 从两次授权访问开始，按行交付并收录待审稿', async t => {
  const { ask, c } = fixture()
  const seen = service(t, publicPages(domain, path => path === '/price' ?
      { type:'text/plain', body:'团队版每人每月 50 元，按年付费。\n限制：工作区最多 20 人。' } :
      { type:'text/html', body:'<title>产品资料</title><p>参见附表。</p><a href="/price">团队报价表</a>' }
  ))
  assert.deepEqual((await ask(36, 'sites', '这次网页调研允许参考哪些公开站点？')).observation, [domain])
  const entry = await ask(36, 'read', '网页调研先读取产品页 https://catalog.example.org/info', { url:domain + '/info' })
  assert.match(entry.receipt,/产品资料/)
  const [{ id }] = (await ask(36, 'history', '调研最近十分钟读了哪些页面？')).observation
  const links = (await ask(36, 'links', '列出调研资料页上的链接标题，先不要访问。', {id})).observation.items
  assert.equal(links[0].label,'团队报价表')
  const price = await ask(36, 'follow', '继续这次网页调研，沿着团队报价表链接读取价格。', {id,link:String(links[0].rank)})
  assert.match(price.receipt,/每月 50 元/)
  assert.equal(seen.at(-1).url,domain + '/price')
  const [page] = (await ask(36, 'history', '列出本次调研已授权的页面快照。')).observation
  await ask(36, 'collect', '把调研报价页第一行摘录为带网页来源的办公文档《报价》。', {ids:page.id, lines:'1', title:'报价'})
  assert.match(c.m18.files[0].versions[0].content.text,/\[1:1\].*每月 50 元/)
  await ask(-1, 'produce', '林夏带阿言和阿禾按五人核对网页的月价及限制，生成待审调研稿《新款说明》、文档与演示。', {
    pages:page.id, title, owner, members:'阿言,阿禾', goal:'核对限制和每人每月价格', seats:'5',
  })
  assert.equal(c.tasks[0].state,'review')
  assert.equal(c.m13.runs[0].calls,0)
  assert.equal(c.m18.files.length,3)
  const source = (await ask(15, 'sources', '检查哪些现有任务稿件可收录到本地知识库。')).observation.items[0]
  assert.doesNotMatch(JSON.stringify(source), /团队版每人/)
  await ask(15, 'collect', '把第一份任务稿以《决策依据》为名收录为全公司可读的知识库快照。', {
    rank:String(source.rank), title:'决策依据', scope:'company',
  })
  assert.equal(c.m15.docs[0].text,c.tasks[0].work.body)
  const cleared = await ask(36, 'clear', '清空本次网页调研留下的页面快照。')
  assert.match(cleared.receipt,/已清空/)
  assert.deepEqual((await ask(36, 'history', '调研页面访问记录里还剩什么？')).observation,[])
})

test('M15、38 本机问答、引用和向量排序只使用该员工获准访问的资料', async t => {
  const seen = service(t, (cmd,signal) => handleEmbeddings(cmd,signal,async (_,options) => {
    const { input } = JSON.parse(options.body)
    assert.equal(input[0],query)
    return Response.json({data:input.map((_,index)=>({index,embedding:index>1 ? [0,1] : [1,0]}))})
  },{CONSORS_EMBEDDING_MODEL:'synthetic'}))
  const { c, ask } = fixture(undefined,{ decide:async (id,prompt,source) => {
    assert.equal(id,c.staff.find(s=>s.name===owner).id)
    assert.match(prompt,/退货/)
    assert.match(source,/签收日期/)
    return '先核实日期 [1]。'
  } })
  const { id } = (await ask(15, 'add', '把退货说明收录到本机知识库，题为《新款说明》，仅林夏可读。', {
    title, body, scope:'employee', reader:owner,
  })).observation
  const items = (await ask(15, 'list', '查本机企业知识库里的《新款说明》和谁有权限阅读。', { keyword:title })).observation.items
  assert.equal(items[0].id,id)
  assert.match(items[0].scope,/林夏/)
  await ask(15, 'grant', '将本机知识库的《新款说明》授权给全公司阅读。', {id, scope:'company'})
  assert.equal(c.m15.docs[0].audience.kind,'company')
  const hits = (await ask(15, 'search', '林夏在本机知识库查退货一词能命中哪些原文位置？', {owner,query})).observation
  assert.equal(hits[0].doc,id)
  const selection = { owner, query, ranks:String(hits[0].rank) }
  const answer = await ask(15, 'answer', '请林夏的模型根据本机知识库第一条退货依据回答问题并标注出处。', selection)
  assert.match(answer.receipt,/先核实日期/)
  await ask(15, 'excerpts', '将这次本机知识问答和第一条引文整理成文档《退货问答》。', {
    ...selection, title:'退货问答', answer:'yes',
  })
  assert.match(c.m18.files[0].versions[0].content.text,/先核实日期[\s\S]*签收日期/)
  const batch = await ask(38, 'embed', '在混合检索中用本机向量服务为林夏的退货问题排序。', {owner,query})
  assert.match(batch.receipt,/本机向量排序/)
  assert.deepEqual(seen.map(r=>r.action),['preview','embed'])
  const ranked = (await ask(38, 'search', '按刚才的向量排序查看林夏的退货混合检索命中项。', {owner,query,embedded:'yes'})).observation
  assert.equal(ranked[0].doc,id)
  await ask(38, 'extract', '把混合检索排名第一的退货结果摘引到《售后条款》。', {
    owner, query, embedded:'yes', ranks:String(ranked[0].rank), title:'售后条款',
  })
  assert.match(c.m18.files[0].versions[0].content.text,/签收日期/)
  const next = await ask(15, 'revise', '修订本机知识库《新款说明》为自签收之日起七天可退货，沿用读者范围。', {
    id, body:'自签收之日起七天可退货。',
  })
  assert.notEqual(next.observation.id,id)
  assert.equal(c.m15.docs.find(r=>r.id === id).disabled,true)
  await ask(15, 'retire', '永久删除知识库里已停用的旧版《新款说明》。', {id,mode:'forget'})
  assert.deepEqual(c.m15.docs.map(r=>r.id),[next.observation.id])
})

test('M34 从已验收任务分别采纳和忽略候选，长期记忆仅转交共享内容', async () => {
  const initial = await practiceCompany()
  const employee = initial.tasks.find(t=>t.state === 'done').owner
  const name = initial.staff.find(p=>p.id === employee).name
  const { ask, c } = fixture(structuredClone(initial))
  const [{ candidate }] = (await ask(34, 'candidates', '从林夏已验收的工作里提取可保存为长期记忆的候选。', { owner:name })).observation
  const accepted = await ask(34, 'accept', '采纳首条候选为林夏本人的长期记忆，保留三十天。', {
    owner:name, candidate, scope:'personal', days:'30',
  })
  assert.equal(c.m34.entries[0].id,accepted.observation.id)
  assert.equal(c.m34.entries[0].scope,'personal')
  const other = fixture(initial)
  await other.ask(34, 'ignore', '忽略林夏第一条长期记忆候选，不要保存内容。', {owner:name,candidate})
  assert.equal(initial.m34.dismissed.length,1)
  assert.equal(initial.m34.entries.length,0)
  const saved = await ask(34, 'save', '将新款说明写入林夏的长期记忆，共享给全公司并保留九十天。', {
    owner, title, body, scope:'company', days:'90',
  })
  const id = saved.observation.id
  const found = await ask(34, 'search', '替林夏检索长期记忆里和退货相关的记录。',{ owner, query })
  assert.ok(found.observation.items.some(r=>r.id===id))
  const shown = await ask(34, 'read', '仅向我展示林夏刚保存的长期记忆《新款说明》的全文。',{owner,id})
  assert.match(shown.receipt,/签收日期/)
  assert.doesNotMatch(JSON.stringify(shown.observation),/签收日期/)
  await ask(34, 'extract', '把林夏共享的长期记忆《新款说明》摘录成独立文档《售后须知》。',{ owner,ids:id,title:'售后须知' })
  assert.match(c.m18.files[0].versions[0].content.text,/签收日期/)
  await ask(34, 'retire', '停用林夏的长期记忆《新款说明》，保留停用记录。',{owner,id,mode:'disable'})
  const ledger = await ask(34, 'ledger', '看林夏的长期记忆台账，包括停用和过期的条目。',{ owner })
  assert.equal(ledger.observation.items.find(r=>r.id===id).disabled,true)
})

test('M46 使用本次反馈，核验规则预演不生效、发布后方可切换和清理', async () => {
  const { c, ask } = fixture()
  const feedback = '下次交稿时请补齐负责人和期限。'
  const hints = await ask(46, 'evidence', '根据下次交稿补齐负责人和期限的反馈，为全公司分工规则提取候选依据。', {feedback})
  const keys = hints.observation.items[0].key
  const compare = await ask(46, 'compare', '先用示例比较刚才这项候选分工规则启用前后的效果。',{ feedback,keys })
  assert.equal(compare.observation.fixture,true)
  assert.equal(c.m46,undefined)
  await ask(46, 'publish', '在全公司发布刚才比较过的第一条分工规则。',{ feedback,keys })
  const history = await ask(46, 'versions', '列出全公司技能进化的分工规则历史版本和生效版本。')
  assert.equal(history.observation.active,1)
  assert.equal(history.observation.versions.length,1)
  await ask(46, 'switch', '把全公司分工规则切换为停用状态。',{version:'0'})
  assert.equal(c.m46.tracks[0].active,0)
  await ask(46, 'forget', '永久删除刚停用的全公司技能进化规则及历史版本。')
  assert.equal(c.m46.tracks.length,0)
})

test('M53、54 压缩后清理缓存、临时召回不建索引、索引写入后撤回原文', async () => {
  const { c, ask, storage } = fixture()
  const input = { owner, title, goal:query, budget:'80', body }
  const first = await ask(53, 'compact', '请给林夏压缩这份退货上下文，预算八十，保存文档《新款说明》。', input)
  assert.equal(first.observation.cacheHit,false)
  assert.match(c.m18.files[0].versions[0].content.text,/退货/)
  const clear = await ask(53, 'clear', '清空当前公司的上下文压缩缓存。')
  assert.match(clear.receipt,/已清空/)
  const temp = await ask(54, 'temporary', '为林夏临时检索这份退货资料，不写入企业记忆索引。', { owner, goal:query, body })
  assert.ok(temp.observation.length)
  assert.equal(storage.size,0)
  await ask(54, 'index', '为林夏的新款说明建立企业记忆索引。',{ owner,title,body })
  const search = await ask(54, 'search', '查林夏的企业记忆索引，哪些行与退货相关？',{owner,query})
  assert.equal(search.observation[0].line,1)
  const { doc:id, rank } = search.observation[0]
  const read = await ask(54, 'extract', '把林夏在企业记忆中召回的第一条退货依据展示给我核对。', { owner,query,ranks:String(rank) })
  assert.match(read.receipt,/签收日期/)
  assert.doesNotMatch(JSON.stringify(read.observation),/签收日期/)
  await ask(54, 'retire', '撤回林夏这份企业记忆的内容，保留索引。',{ owner,id,mode:'revoke' })
  const list = await ask(54, 'list', '列出林夏的企业记忆索引及其状态。',{ owner })
  assert.deepEqual(list.observation.items,[{id,state:'已撤回',lines:0}])
})

test('M14 本机技能授权、MCP 发现、归档与技能版本替换。回读本机交付目录', async t => {
  const base = await mkdtemp(join(tmpdir(),'consors-m14-goal-'))
  const directory = join(base,'deliveries')
  const env = {}
  t.after(() => rm(base,{recursive:true,force:true}))
  const server = await startAdapters({env,directory,port:0})
  t.after(() => server.close())
  // Only the application’s isolated loopback adapters can be resolved here.
  const request = globalThis.fetch
  let file
  service(t, async (cmd,signal) => {
    const response = await handleTools(cmd,signal,request,env)
    if (response.file) file = response.file
    return response
  })
  const { c, ask } = fixture()
  const catalog = (await ask(14, 'catalog', '技能市场配置了哪些工具连接器？')).observation.items
  const connector = catalog.find(r=>r.adapter === 'checklist').id
  const archive = catalog.find(r=>r.adapter === 'archive').id
  const probe = await ask(14, 'probe', '请在技能市场探测本机清单检查的 MCP 连接器，拿到工具清单。',{connector})
  assert.match(probe.receipt,/review_checklist/)
  const discovery = (await ask(14, 'catalog', '列出技能市场最近发现的 MCP 工具名称。')).observation
  const [tool] = discovery.items.find(r=>r.id === connector).tools
  const mcp = (await ask(14, 'connect', '安装刚探测到的清单检查连接器下的第一项工具。',{ connector,tool })).observation
  const schema = (await ask(14, 'parameters', '这个新装的清单核查工具需要哪些参数，哪些是必填的？',{ id:mcp.id })).observation
  assert.ok(schema.fields.some(f=>f.name === 'text' && f.required))
  const target = (await ask(14, 'connect', '从已配置连接器安装本机归档应用。',{ connector:archive })).observation.id
  const { id } = (await ask(14, 'builtin', '安装技能市场里的内置文档脱敏工具。',{id:'mask'})).observation
  await ask(14, 'grant', '允许林夏使用本机归档工具。',{ owner,id:target,mode:'allow' })
  await ask(14, 'grant', '把刚安装的脱敏技能单独授权给林夏。',{ owner,id,mode:'allow' })
  const list = await ask(14, 'list', '列出本公司实际安装的技能及各自的授权员工。')
  assert.deepEqual(list.observation.items.find(v=>v.id === id).owners,[owner])
  const masked = await ask(14, 'run', '让林夏用已授权的内置脱敏技能处理邮箱 hello@example.org。',{ owner,id,body:'hello@example.org' })
  assert.match(masked.receipt,/〔邮箱〕/)
  assert.doesNotMatch(masked.receipt,/hello@example.org/)
  const receipt = (await ask(14, 'receipts', '查技能市场最近一次工具执行记录的员工和结果长度。')).observation.items[0]
  assert.equal(receipt.employee,owner)
  assert.equal(receipt.size,'〔邮箱〕'.length)
  await ask(14, 'export', '把林夏最近一次脱敏技能输出另存为办公文档《脱敏结果》。',{ owner,id,title:'脱敏结果' })
  assert.equal(c.m18.files[0].versions[0].content.text,'〔邮箱〕')
  const archived = await ask(14, 'archive', '通过林夏的归档工具将脱敏技能输出写入本机交付目录，标题为《核对稿》。',{
    owner,id,target,title:'核对稿',
  })
  assert.match(archived.receipt,/已写入交付目录/)
  assert.equal(await readFile(join(directory,file.group,file.name),'utf8'),'# 核对稿\n\n〔邮箱〕\n')
  const skill = '---\nname: 校稿\ndescription: 编辑校对\n---\n整理 {{input}}'
  const previous = (await ask(14, 'import', '从这份技能说明文件导入校稿指令技能。',{body:skill})).observation.id
  const updated = (await ask(14, 'import', '用修订的技能说明替换已安装的校稿指令。',{previous,body:skill.replace('整理','复核')})).observation.id
  assert.ok(c.m14.installed.some(r=>r.item.id===updated && r.previous.id===previous))
  await ask(14, 'rollback', '将校稿技能回退到更新前的版本并撤销原授权。',{id:updated})
  assert.ok(c.m14.installed.some(r=>r.item.id===previous && !r.owners.length))
  await ask(14, 'uninstall', '卸载技能市场里的校稿指令。',{id:previous})
  assert.ok(!c.m14.installed.some(r=>r.item.id===previous))
})

test('M55 真实插件目录、声明导出、升级与隔离清理，下载只捕获生成的字节', async t => {
  const { ask, c, storage, ports } = fixture()
  const key = pluginStoreKey(c.id)
  storage.set(key,JSON.stringify({ revision:'2.test', items:[{quarantined:{invalid:true}}] }))
  const read = () => openPluginCenter(c.id,ports.storage)
  const market = (await ask(55, 'market', '插件市场里有哪些内置插件和所需权限？')).observation
  const { id,version } = market.find(p=>p.name === '售后条款筛选')
  await ask(55, 'install', '从插件市场安装售后条款筛选插件。',{id})
  const installed = (await ask(55, 'installed', '查插件中心当前安装状态、版本及隔离记录数量。')).observation
  assert.equal(installed.items[0].status,'enabled')
  assert.equal(installed.isolated,1)
  const extracted = await ask(55, 'run', '对退货说明运行售后条款筛选插件。',{id,body:'不相关的信息\n'+body})
  assert.match(extracted.receipt,/签收日期/)
  assert.doesNotMatch(extracted.receipt,/不相关/)
  service(t,assert.fail)
  let blob
  t.mock.method(URL,'createObjectURL',bytes=>{ blob=bytes; return 'blob:fixture' })
  let filename
  t.mock.method(document.defaultView.HTMLAnchorElement.prototype,'click',function () { filename=this.download })
  await ask(55, 'export', '请下载售后条款筛选插件的声明文件。',{id})
  assert.equal(filename,id+'.json')
  assert.equal(await blob.text(),examplePlugin)
  const newer = JSON.stringify({...JSON.parse(examplePlugin),version:'1.1.0'})
  await ask(55, 'install', '用附上的声明清单更新售后条款筛选插件到新版。',{body:newer})
  assert.equal(read().entries[0].plugin.version,'1.1.0')
  await ask(55, 'rollback', '将售后条款筛选插件还原到上个可用版本。',{id})
  assert.equal(read().entries[0].plugin.version,version)
  await ask(55, 'status', '停用售后条款筛选插件，保留安装记录。',{id,mode:'disable'})
  assert.equal(read().entries[0].status,'disabled')
  await ask(55, 'clear', '清除插件中心的隔离记录，保留正常安装的插件。')
  assert.equal(read().isolated,0)
  assert.equal(read().entries[0].plugin.id,id)
})
