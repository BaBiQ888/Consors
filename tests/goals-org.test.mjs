import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { deviceStation } from './goals-org-devices.mjs'
import { billingStation } from './goals-org-billing.mjs'
import { setTimeout as pause } from 'node:timers/promises'
import { office, replace, station } from './goals-org-fixture.mjs'

const { remember } = await load('shared/domain/knowledge/library.ts')

test('M20 M21 生日、到访、实训、馆藏检索、机房和楼层', async t => {
  const { ask, read } = office(t)
  const [, { name, id }] = read().staff
  remember(read(), { name: '退款规则', text: '退款需要核对签收日期。', origin: '手写笔记', audience: { kind: 'company' } })
  await ask(20, 'preferences', '把林夏生日改成二月二十九日，生活偏好选安静', { name, birthday: '02-29', style: 'quiet' })
  const { profile, today } = (await ask(20, 'calendar', '查查林夏今天的生活日历和同事关系', { name })).observation
  assert.equal(profile.birthday, '02-29')
  await ask(20, 'interact', '让小满在林夏今天最后一项日常活动中给她留个便条',
    { name, peer: '小满', scene: today.at(-1).scene, choice: 'note' })
  assert.equal(read().m20.memories[0].staff, id)
  await ask(20, 'look', '把林夏的发型换成卷发，再戴上圆框眼镜。', { name, hair: 'curly', glasses: 'round' })
  assert.deepEqual([read().staff[1].appearance.hair, read().staff[1].appearance.glasses], ['curly', 'round'])

  await ask(21, 'add', '公司再启用一层楼，取名研习部', { name: '研习部' })
  const level = '2'
  assert.equal(read().m21.floors[0].name, '研习部')
  await ask(21, 'rename', '把二楼改名为进修中心', { level, name: '进修中心' })
  await ask(21, 'decorate', '把二楼装修成潮汐主题', { level, theme: 'sea' })
  await ask(21, 'fit', '二楼的第四间房改成培训室', { level, room: 'D', kind: 'training' })
  await ask(21, 'visit', '给林夏登记到访二楼第四间培训室', { level, room: 'D', name })
  const [floor] = (await ask(21, 'list', '查一下办公楼层、房间用途和来访名单')).observation.floors
  assert.equal(floor.name, '进修中心')
  assert.equal(floor.theme, 'sea')
  assert.deepEqual(floor.rooms[3], { room: 'D', kind: 'training', visitors: [name] })
  await ask(21, 'train', '让正在培训室的林夏参加分析型工作风格训练', { name, style: 'analyst' })
  assert.equal(read().staff[1].persona, 'analyst')
  await ask(21, 'leave', '结束林夏这次楼上培训室的来访', { name })
  assert.equal(read().m21.floors[0].rooms[3].visitors.length, 0)
  await ask(21, 'visit', '让林夏到二楼图书馆登记来访', { level, room: 'B', name })
  const excerpt = await ask(21, 'search', '让来访的林夏在图书馆查阅退款规定', { name, query: '退款' })
  assert.match(excerpt.changes.join(' '), /退款需要核对签收日期/)
  assert.doesNotMatch(JSON.stringify(excerpt.observation), /签收日期/)
  await ask(21, 'leave', '结束林夏的图书馆来访', { name })
  await ask(21, 'visit', '登记林夏到访二楼机房', { level, room: 'C', name })
  const tools = await ask(21, 'tools', '在机房帮来访的林夏核对当前能用的工具和模型', { name })
  assert.equal(tools.observation.name, name)
  assert.ok(tools.observation.enabled.length)
  await ask(21, 'leave', '把林夏的机房来访登记为已结束', { name })
  await ask(21, 'remove', '二楼没有访客了，请关闭这一层', { level })
  assert.equal(read().m21.floors.length, 0)
  const plants = read().items.filter((i) => i.kind === 'plant').length
  await ask(21, 'furniture', '在大厅添置两盆绿植。', { operation: 'add', kind: 'plant', count: '2' })
  assert.equal(read().items.filter((i) => i.kind === 'plant').length, plants + 2)
  await ask(25, 'rename', '把公司名称改成晨光工作室。', { name: '晨光工作室' })
  assert.equal(read().name, '晨光工作室')
})

test('M24 M25 商店模板、独立存档与公司切换', async t => {
  const { ask, read, workspace } = office(t)
  const original = read().id
  const offers = await ask(24, 'list', '列出商店里的候选员工与技能模板，顺便看看空工位')
  assert.ok(offers.observation.templates.some(x => x.sku === 'growth'))
  await ask(24, 'install', '安装商店里的需求澄清单技能模板，暂时不授权', { sku: 'intake' })
  assert.deepEqual(read().m14.installed[0].owners, [])
  await ask(24, 'hire', '按商店里鹿遥的品牌策划员工模板录用小叶', { sku: 'growth', name: '小叶' })
  assert.equal(read().staff.at(-1).name, '小叶')
  const catalog = await ask(25, 'list', '展示可以用来开公司的行业模板和首单示例')
  assert.ok(catalog.observation.templates.some(x => x.id === 'software'))
  await ask(25, 'create', '按软件行业模板新建一家名叫青禾的本机公司', { name: '青禾', template: 'software' })
  assert.equal(read().id, original)
  const target = workspace.current().companies[1]
  assert.equal(target.m25.template, 'software')
  await ask(25, 'switch', '把当前本机公司切换到青禾', { name: '青禾' })
  assert.equal(read().id, target.id)
})

test('M23 两家合成公司各自核准报价、授权、交稿、退回与签收', async t => {
  const { ask, read, workspace, files } = office(t)
  await ask(25, 'create', '用内容行业模板另开一家本机公司，叫文社', { name: '文社', template: 'content' })
  const [client, provider] = workspace.current().companies.map(c => c.id)
  const enter = id => workspace.switchTo(workspace.current().companies.find(c => c.id === id))
  const partner = '文社'
  await ask(23, 'post', '给合作公司文社发一份试约稿需求，约一篇预告', { partner, title: '试约稿', brief: '写预告' })
  await ask(23, 'close', '撤回发给文社尚未签约的试约稿需求', { id: read().m23.orders[0].id })
  assert.ok(read().m23.orders[0].cancelled)
  await ask(23, 'post', '向文社发布一条日期核查的公司间协作需求', { partner, title: '日期核查', brief: '写明交稿日期' })
  const { id } = read().m23.orders.find(o => o.title === '日期核查')
  enter(provider)
  await ask(23, 'quote', '作为承接方给日期核查合同报价十二美元，周三交稿', { id, amount: '12', due: '周三' })
  enter(client)
  const [contract] = (await ask(23, 'list', '列出本公司的日期核查合同及其报价', { title: '日期核查' })).observation
  assert.equal(contract.offer.cents, 1200)
  await ask(23, 'sign', '接受文社的报价，签下日期核查合同', { id })
  const source = { id, name: '排期', text: '本周三下午五点交稿。', minutes: '5' }
  await ask(23, 'grant', '把排期资料临时授权给日期核查合同的承接方五分钟', source)
  assert.equal(read().m23.sources.length, 1)
  await ask(23, 'revoke', '撤销文社这份合同的临时资料权限', { id })
  assert.equal(read().m23.sources.length, 0)
  await ask(23, 'grant', '为日期核查合同重新授予五分钟的排期摘录权', source)
  enter(provider)
  const name = read().staff[0].name
  const excerpt = await ask(23, 'extract', '请承接方第一位员工临时摘录委托方授权的排期资料，先别交稿', { id, name })
  assert.match(excerpt.receipt, /本周三下午五点/)
  assert.equal(read().m23.sources.length, 0)
  await ask(23, 'deliverExtract', '由承接方第一位员工按合同授权的排期内容摘录并提交第一稿', { id, name, version: '1' })
  enter(client)
  await ask(23, 'review', '退回日期核查合同的第一稿，要求补上署名', { id, version: '1', decision: 'revise', note: '补上署名' })
  enter(provider)
  const body = '文社出品，本周三下午五点交稿。'
  await ask(23, 'deliver', '给日期核查合同交自撰第二稿，内容是文社出品，本周三下午五点交稿。', { id, version: '2', body })
  enter(client)
  await ask(23, 'review', '我方验收通过日期核查合同的第二稿', { id, version: '2', decision: 'accept' })
  const [a,b] = workspace.current().companies
  assert.deepEqual(a.m23.orders, b.m23.orders)
  assert.ok(a.m23.orders.find(o => o.id === id).accepted)
  await ask(23, 'transfer', '把日期核查合同已验收的第二稿转成办公文档', { id, version: '2', target: 'document' })
  assert.equal(read().m18.files[0].versions[0].content.text, body)
  await ask(23, 'download', '下载日期核查的公司间合同，包括历次交稿和退回意见', { id })
  assert.match(await files.at(-1).blob.text(), /补上署名/)
})

test('M62 模拟 Mac 服务窗口核准，检查宿主请求与回执', async t => {
  const { ask } = office(t)
  const commands = []
  const host = { location: new URL('http://127.0.0.1:4399/'),
    navigator: { userAgent:'AppleWebKit ConsorsService/sample ConsorsReview/1' },
    prompt(command, args) {
      assert.equal(args, '')
      commands.push(command)
      return command + '/sample/accepted'
    },
  }
  host.self = host.top = host
  replace(t, 'window', host)
  assert.equal((await ask(62, 'status', '检查苹果电脑客户端能否逐次核准原生请求')).observation.macReview, true)
  assert.equal((await ask(62, 'service', '连接苹果电脑客户端的本机服务窗口')).observation.service, true)
  await ask(62, 'notifications', '开启苹果电脑离线工作台的原生未读提醒', { enabled: 'yes' })
  await ask(62, 'test', '请苹果电脑客户端发送一条系统提醒测试')
  await ask(62, 'update', '请苹果电脑客户端检查有没有签名更新')
  await ask(62, 'hide', '将苹果电脑的服务窗口收起到菜单栏')
  assert.deepEqual(commands, ['enable','test','update','hide'].map(op=>'ConsorsReview/1/' + op))
})

test('M22 同步站账号与设备，云端修订、巡检、合并、导出与拉取', async t => {
  const { ask, files, workspace, credentials, hub, request } = station(t)
  const health = (await ask(22, 'status', '查一下同步站是否可用、当前有无登录')).observation
  assert.ok(health.available && !health.loggedIn)
  const code = await ask(22, 'station', '让我核验这个同步站的连接码')
  assert.ok(code.receipt.includes((await hub.request({ action:'station' })).station))
  const joined = await ask(22, 'register', '用授权栏的凭据在同步站注册账号，设备名为甲机', { device: '甲机' })
  assert.ok(!JSON.stringify(joined).includes(credentials.password))
  await ask(22, 'logout', '退出当前同步站账号')
  await ask(22, 'login', '用已授权的账号登录同步站，设备名为一号机', { device: '一号机' })
  await hub.request({ action: 'login', ...credentials, device: '备用机' })
  const devices = (await ask(22, 'devices', '帮我检查哪些设备登录了这个同步账号')).observation
  const peer = devices.find(d => d.device === '备用机')
  assert.equal(peer.current, false)
  await ask(22, 'disconnect', '撤销备用机在同步站的登录', { id: peer.id })
  assert.equal((await request({ action:'devices' })).devices.length, 1)

  await ask(22, 'push', '把当前公司资料作为快照上传到本人的云端同步站')
  const [snapshot] = (await ask(22, 'list', '列出我的同步站公司快照目录')).observation
  assert.equal(snapshot.version, 1)
  const { id } = snapshot
  const first = { id, version:'1' }
  await ask(22, 'queue', '为合成组织的第一版云端快照安排一分钟后巡检', { ...first, delay:'60' })
  assert.equal((await request({ action:'inspection', op:'status', id, version:1 })).job.status, 'queued')
  await ask(22, 'cancel', '取消刚安排的云端快照巡检', first)
  const inspection = await ask(22, 'inspect', '查看第一版云端快照的巡检状态', first)
  assert.equal(inspection.observation.job.status, 'cancelled')
  await ask(22, 'export', '下载一份当前公司的脱敏同步副本')
  const original = JSON.parse(await files.at(-1).blob.text())
  assert.equal(original.company.name, '合成组织')

  // The second device changed only the company name. Use the real version
  // store to advance the remote revision without changing the local base.
  original.company.name = '合成组织新版'
  await request({ action:'push', id, base:1, retain:true, raw:JSON.stringify(original) })
  const history = await ask(22, 'history', '查合成组织在同步站的历史快照版本', { id })
  assert.equal(history.observation.current, 2)
  assert.equal(history.observation.versions[0].version, 1)
  await ask(22, 'merge', '把云端比本机更新的公司快照合并到独立副本中')
  assert.equal(workspace.current().companies.at(-1).name, '合成组织新版')
  await ask(22, 'pull', '从同步站拉取合成组织的历史第一版作为本机副本', first)
  assert.equal(workspace.current().companies.length, 3)
  await ask(22, 'logout', '注销这台电脑上的同步站登录会话')
})

async function deliveredJob(request, title) {
  // Let the real station worker tick on its own. Never synthesize job results.
  for (let step = 0; step < 120; step++) {
    const { items } = await request({ action:'jobs', op:'list' })
    const job = items.find(item => item.title === title)
    if (job?.status === 'done') return job.id
    await pause(50)
  }
  assert.fail('云端摘录未完成')
}
const assignment = { title:'开放日', goal:'整理开放日时间', text:'林夏负责周三下午的开放日接待。' }

test('M40 云端任务队列、交付、办公副本和原稿下载', async t => {
  const { ask, request, read, files } = station(t)
  await ask(22, 'register', '用凭据栏新建一个同步站账号')
  await ask(40, 'create', '把开放日摘录放到云端任务队列，一小时后开始', { ...assignment, delay:'3600' })
  const [queued] = (await ask(40, 'list', '查询云端任务列表和开放日工作的状态', { title:assignment.title })).observation
  assert.equal(queued.state, 'queued')
  await ask(40, 'stop', '停止尚未运行的开放日云任务', { id:queued.id })
  assert.equal((await request({action:'jobs', op:'get', id:queued.id})).job.status,'stopped')
  await ask(40, 'delete', '从云端任务记录里删除已停止的开放日工作', { id:queued.id })
  assert.equal((await request({action:'jobs', op:'list'})).items.length,0)
  await ask(40, 'create', '立即让云端任务摘录开放日资料，林夏负责周三下午的开放日接待。', assignment)
  const id = await deliveredJob(request, assignment.title)
  await ask(40, 'document', '把已完成的开放日云端任务稿另存为本公司办公文档', { id })
  const text = read().m18.files[0].versions[0].content.text
  assert.match(text,/林夏/)
  await ask(40, 'download', '下载开放日云任务交付的原稿', { id })
  assert.equal(await files.at(-1).blob.text(),text)
  await ask(22, 'logout', '退出云端同步账号')
})

async function users(t) {
  const s = station(t)
  const { ask, credentials, hub } = s
  const owner = credentials.username
  const guest = '沙盒乙'
  await hub.request({ action:'register', ...credentials, username:guest })
  await ask(22, 'register', '在同步站给授权栏里的账号完成注册和登录')
  async function use(username) {
    await ask(22, 'logout', '请退出当前云端账号')
    credentials.username = username
    await ask(22, 'login', '用授权栏指定的另一账号登录同步站')
  }
  return { ...s, owner, guest, use }
}

test('M41 多人协作，邀请决策、交稿、退回、以同源摘录重交及验收', async t => {
  const { ask, owner, guest, use, files, request, read } = await users(t)
  await ask(41, 'create', '发起多人协作工作单，主题是开放日，整理林夏周三下午的接待安排', assignment)
  const list = async () => (await ask(41, 'list', '查当前账号的多人协作单和协作邀请')).observation
  const [{ id }] = (await list()).items
  const inspect = async () => (await ask(41, 'inspect', '查看开放日协作单的版本、稿次和当前成员', { id })).observation
  const version = async () => ({ id, version:String((await inspect()).version) })
  async function invite() {
    await ask(41, 'invite', '邀请沙盒乙作为编辑加入开放日多人协作单', { ...await version(), username:guest, role:'editor' })
  }
  await invite()
  const [pending] = (await inspect()).pending
  await ask(41, 'cancelInvite', '撤销刚发给沙盒乙的开放日协作单邀请', { ...await version(), invitation:pending.id })
  assert.equal((await inspect()).pending.length,0)
  await invite()
  await use(guest)
  await ask(41, 'decline', '拒绝收到的开放日工作单协作邀请', { id:(await list()).invitations[0].id })
  assert.equal((await list()).invitations.length,0)
  await use(owner)
  await invite()
  await use(guest)
  await ask(41, 'join', '接受新的开放日协作单编辑邀请', { id:(await list()).invitations[0].id })
  assert.equal((await inspect()).role, 'editor')
  await use(owner)
  await ask(41, 'assign', '把开放日协作单指派给编辑沙盒乙', { ...await version(), username:guest })
  await ask(41, 'comment', '给协作单加条评论，提醒成员核对开放日期', { ...await version(), text:'核对开放日期' })
  assert.match((await ask(41, 'inspect', '给我看开放日协作单的讨论记录', { id, view:'history' })).receipt, /核对开放日期/)
  await use(guest)
  await ask(41, 'submit', '以编辑身份给协作单提交第一稿，写周三开放', { ...await version(), text:'周三开放' })
  assert.equal((await inspect()).revision,1)
  await use(owner)
  await ask(41, 'return', '退回开放日多人协作稿，要求补上接待人', { ...await version(), text:'补上接待人' })
  await use(guest)
  await ask(41, 'extract', '把开放日协作单的原材料单独交云端摘录，先不交稿', await version())
  const job = await deliveredJob(request, assignment.title)
  await ask(41, 'submitJob', '把刚完成的同源云端摘录交回开放日协作单作为第二稿', { ...await version(), job })
  assert.equal((await inspect()).revision,2)
  await use(owner)
  await ask(41, 'approve', '确认验收通过开放日多人协作单的新稿', await version())
  assert.equal((await inspect()).state,'done')
  await ask(41, 'document', '把协作单验收稿转入我公司的办公文档', await version())
  const text = read().m18.files[0].versions[0].content.text
  assert.match(text,/林夏/)
  await ask(41, 'download', '下载开放日多人协作单已验收的稿件', await version())
  assert.equal(await files.at(-1).blob.text(),text)
  await ask(41, 'revoke', '移除开放日协作单的成员沙盒乙', { ...await version(), username:guest })
  assert.equal((await inspect()).members.some(m=>m.username === guest),false)
  await ask(41, 'delete', '永久删除这份已办完的多人协作单和历史讨论', await version())
  assert.equal((await list()).total,0)
  await ask(22, 'logout', '从同步站退出本次登录')
})

test('M59 不同账号对企业邀请、部门、调岗、退出和审计各自决策', async t => {
  const { ask, owner, guest, use, files } = await users(t)
  const roles = await ask(59, 'roles', '查询企业组织的角色和各自权限')
  assert.ok(roles.observation.tenantMatrix.admin.includes('manage'))
  await ask(59, 'create', '在企业账号下创建青田组织', { name:'青田' })
  const listing = async () => (await ask(59, 'list', '列出我所属的企业组织和收到的组织邀请')).observation
  const { id:tenant } = (await listing()).tenants[0]
  await ask(59, 'select', '把当前企业组织切换到青田', { tenant })
  assert.equal((await listing()).current,tenant)
  const details = async () => (await ask(59, 'inspect', '查青田组织的部门、成员和未处理邀请', { tenant })).observation
  const version = async () => ({ tenant, version:String((await details()).version) })
  await ask(59, 'department', '在青田企业组织下增设值班部', { ...await version(), name:'值班部' })
  const [{id}] = (await details()).departments
  await ask(59, 'editDepartment', '把青田组织的值班部改名为运营部', { ...await version(), id, name:'运营部' })
  assert.equal((await details()).departments[0].name,'运营部')
  async function invite() {
    await ask(59, 'invite', '邀请沙盒乙作为只读成员加入青田企业的运营部',
      { ...await version(), username:guest, role:'viewer', department:id })
  }
  const invitation = async () => ({ invitation:(await listing()).invitations[0].id })
  await invite()
  await ask(59, 'cancel', '撤销青田企业组织发给沙盒乙的加入邀请',
    { ...await version(), invitation:(await details()).pending[0].id })
  assert.equal((await details()).pending.length,0)
  await invite()
  await use(guest)
  await ask(59, 'decline', '拒绝青田企业组织发来的只读成员邀请', await invitation())
  assert.equal((await listing()).invitations.length,0)
  await use(owner)
  await invite()
  await use(guest)
  await ask(59, 'join', '接受青田企业组织发来的新邀请并加入', await invitation())
  assert.equal((await listing()).tenants[0].role, 'viewer')
  await ask(59, 'leave', '从我加入的青田企业组织退出', await version())
  assert.equal((await listing()).tenants.length,0)
  await use(owner)
  await invite()
  await use(guest)
  await ask(59, 'join', '再次加入邀请我的青田企业组织', await invitation())
  await use(owner)
  await ask(59, 'update', '将青田组织的沙盒乙调到根级，改任调度员',
    { ...await version(), username:guest, role:'operator' })
  assert.equal((await details()).members.find(m => m.username === guest).role,'operator')
  await ask(59, 'revoke', '把成员沙盒乙移出青田企业组织', { ...await version(), username:guest })
  assert.equal((await details()).members.length,1)
  await ask(59, 'removeDepartment', '删除青田组织已经空出的运营部', { ...await version(), id })
  assert.equal((await details()).departments.length,0)
  await ask(59, 'audit', '把青田企业组织的操作审计记录匿名导出', { tenant })
  const audit = await files.at(-1).blob.text()
  assert.ok(JSON.parse(audit).events.some(e => e.action === 'removeDepartment'))
  assert.doesNotMatch(audit,/沙盒/)
  await ask(22, 'logout', '退出同步站的登录账号')
})

test('M60 M61 组织调度、计量与月账单，支付平台使用隔离替身', async t => {
  const { ask, files, paid, meters } = billingStation(t)
  await ask(22, 'register', '按授权资料注册并登录同步站')
  await ask(59, 'create', '给企业账号创建云帆组织', {name:'云帆'})
  const { id:tenant } = (await ask(59, 'list', '查看当前账号的企业组织和权限')).observation.tenants[0]
  const queue = async () => (await ask(60, 'list', '查云帆分布式调度的执行节点和待派队列', {tenant})).observation
  const summary = async () => (await ask(61, 'summary', '核对云帆组织当月的订阅状态和用量账单', {tenant})).observation
  assert.equal((await ask(61, 'estimate', '按示例套餐试算一百零一个单位的订阅费用', {units:'101'})).observation.cents,406)
  await ask(61, 'checkout', '给云帆组织的订阅创建结账链接并打开支付页', {tenant})
  assert.equal((await summary()).status,'pending')
  await paid(tenant)
  assert.equal((await summary()).ready,0)

  const registered = await ask(60, 'register', '给云帆的分布式调度注册执行节点东站并下载一次性密钥',
    { tenant, name:'东站' })
  const key = await files.at(-1).blob.text()
  assert.ok(/^[a-f0-9]{64}$/.test(key) && !JSON.stringify(registered).includes(key))
  const [node] = (await queue()).nodes
  assert.equal(node.name,'东站')
  await ask(60, 'revoke', '撤销云帆的东站执行节点', {tenant,node:node.id})
  assert.ok(!(await queue()).nodes.some(n=>n.id === node.id && !n.revoked))
  const job = { tenant, name:assignment.title, goal:assignment.goal, text:assignment.text, kind:'summary' }
  await ask(60, 'submit', '把开放日资料提交到云帆组织的节点队列做原文摘录',job)
  await ask(60, 'cancel', '取消分布式队列里还没执行的开放日任务', {tenant,job:(await queue()).next})
  assert.equal((await queue()).jobs[0].status,'cancelled')
  await ask(60, 'submit', '给组织的分布式调度队列再派一份开放日原句摘录任务',job)
  const target = {tenant,job:(await queue()).next}
  await ask(60, 'local', '让本站完成执行节点队列最前面的摘录任务', target)
  assert.equal((await queue()).jobs.find(j=>j.id === target.job).status,'done')
  await ask(60, 'download', '下载执行节点已交付的开放日摘录稿', target)
  assert.match(await files.at(-1).blob.text(),/林夏/)
  assert.equal((await summary()).ready,1)
  await ask(61, 'sync', '把云帆订阅本月已确认的超额用量上报给计费平台', {tenant})
  assert.deepEqual(meters,[{stripe_customer_id:'cus_Test',value:'1'}])
  assert.equal((await summary()).pending,0)
  await ask(61, 'export', '下载云帆企业订阅的匿名月用量账单表格', {tenant})
  assert.match(await files.at(-1).blob.text(),/,101,6,1/)
  await ask(61, 'cancel', '把云帆订阅改为到期取消续订', {tenant})
  assert.equal((await summary()).cancelAtEnd,true)
  await ask(22, 'logout', '退出这个同步账号')
})

test('M22 设备交接，真实工单补料、审批、回执与撤销分享', async t => {
  const { ask, work, bookings, received, id } = await deviceStation(t)
  await ask(22, 'register', '在同步站注册本次设备交接使用的账号')
  const list = async () => (await ask(22, 'handoffs', '列出可跨设备交接的原单和本账号已分享的工单')).observation
  const available = await list()
  assert.equal(available.candidates[0].id,id)
  assert.equal(available.links.length,0)
  await ask(22, 'share', '把开放日预约工单分享给我在同步站登录的其他设备', {id})
  assert.equal((await list()).links[0].id,id)
  await ask(22, 'evidence', '给跨设备交接的预约单补料，开放日定在周三', {id,text:'周三'})
  const [pending] = (await work.read(([row]) => row.phase === 'approval')).tasks
  // The employee gets the evidence. The public board exposes only a receipt.
  assert.deepEqual(received,['周三'])
  assert.deepEqual(pending.history.filter(e => e.type === 'wake').map(e => e.text),['已收到本次补充证据。'])
  assert.equal(bookings.length,0)
  await ask(22, 'approve', '批准交接单上这一次预约工具调用', {id,decision:'allow'})
  const [done] = (await work.read(([row]) => row.phase === 'done')).tasks
  assert.deepEqual(bookings,['reserve'])
  assert.equal(done.result,'预约已登记。')
  const card = await ask(22, 'handoff', '查看已分享的跨设备预约交接单的当前进展和结果', {id})
  assert.match(card.receipt,/预约已登记/)
  await ask(22, 'unshare', '撤销开放日原单的设备交接授权，保留原单', {id})
  assert.equal((await list()).links.length,0)
  assert.equal((await work.request()).tasks[0].id,id)
  await ask(22, 'logout', '登出设备交接使用的同步站账号')
})
