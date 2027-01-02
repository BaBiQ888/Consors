// Read only user utterances from the test corpus. No scripted model answers,
// business arguments or tool results are loaded. Keys stay in the evaluator.
import { load } from './load.mjs'
import { busyTask } from './office-work.mjs'
import { requests } from './goals-packet.mjs'

const {makeCompany} = await load('shared/domain/office/model.ts')
const {remember} = await load('shared/domain/knowledge/library.ts')
const {convene} = await load('shared/domain/collaboration/meetings.ts')
const {openPluginCenter,pluginStoreKey}=await load('frontend/modules/tools/application/plugins.ts')
const {recruit} = await load('shared/domain/office/talent.ts')

// Only the source objects named in the requests. No meeting remarks, generated
// work, decisions, signed receipts or successful actions are supplied.
export function startingCompany(prompts) {
  const c=makeCompany('合成组织',true)
  remember(c,{name:'退款规则',text:'退款需要核对签收日期。',origin:'手写笔记',audience:{kind:'company'}})
  if (prompts.some(text=>text.includes('复盘会'))) {
    const speaker=recruit(c,'小林',{role:'审核员',dept:'内容部',boss:''},
      {model:'',system:'',tools:['meeting','build_brief']})
    convene(c,{title:'复盘会',members:[speaker,c.staff[1].id],rounds:2,limit:4,
      sourceName:'交付安排',source:'周五下班前由审核员检查交付日期。',topics:['交付时间']})
  }
  if (prompts.some(text=>/关联收支的工作|关联到这项在办任务/.test(text)))
    c.tasks.push(busyTask(c.staff[0].id))
  return c
}

export const key = x => x.module + '/' + x.action

// Keep the registered key, alias and destination. Never change or save the
// operator's model list. The operator verifies eligibility before each switch.
export function liveConnections(entries, alias, model) {
  const selected=alias ? entries.filter(entry=>entry.alias===alias) : entries
  if (alias && selected.length!==1) throw Error('所选连接不可用，未回退到默认模型。')
  if (model===undefined) return selected
  const route=selected[0]
  if (!alias || route.protocol!=='gemini' || route.baseURL!=='https://generativelanguage.googleapis.com/v1beta' ||
      !/^gemini-[a-z0-9][a-z0-9.-]{0,99}$/.test(model)) throw Error('仅可在指定的官方 Gemini 连接上选择模型。')
  return [{...route,model,prices:route.model===model ? route.prices : null}]
}

export function canDescribeAgain(row) {
  const supported=['14','15','18','23','26','27','34','41','44','46','50','56','58','59','60','63','64','65','66','67','69','72','42','36','-1','45','49','22','38','62'].includes(row.module) ||
    (row.module==='prerequisite' && ['36/read','36/follow','45/open','work_assign','14/probe','22/register','22/login','22/share','22/evidence','22/approve','15/add','15/grant','38/embed','18/import','49/window','49/receive','23/post','23/quote','23/sign','23/deliver','23/review','25/create','25/switch','63/create','64/run','65/decide','66/pack','14/connect','14/grant','14/builtin','14/run','14/import','50/save','50/program','50/summarize','58/convert','13/collaborate','work_follow','18/list','26/record','26/transfer','27/attach','27/check','27/save','34/candidates','34/save','46/evidence','46/compare','46/publish','46/switch'].includes(row.action))
  if (!supported || row.ok || row.confirmations!==0 || row.issue || row.incomplete || row.cancelled ||
      row.records || row.downloads || !row.http?.length || !row.http.every(code=>code===200)) return false
  if (row.reason==='not-executed') return row.pending?.length===0
  return ['duplicate','unresolved','validation','unapproved','preview-mismatch'].includes(row.reason)
}

export function selectRequests(scope, until, from, omit) {
  const [domain, ids, ...extra] = scope.split(':')
  const available = requests().filter(r => r.file === 'goals-' + domain + '.test.mjs')
  const modules = ids?.split(',')
  if (!available.length || extra.length || modules?.some(id => !available.some(r => r.module === id)))
    throw Error('请指定一个业务域及该域内的模块。')
  const group = available.filter(r => !modules || modules.includes(r.module))
  const start = from ? group.findIndex(r => key(r) === from) : 0
  if (start < 0) throw Error('开始位置不在本次范围内。')
  const selected = group.slice(start)
  const end = until ? selected.findIndex(r => key(r) === until) : selected.length - 1
  if (end < 0) throw Error('停止位置不在本次范围内。')
  // A new company has no earlier receipts. Recreate prerequisites through
  // live dialogue, never silently inject state from a previous run.
  const bounded = selected.slice(0, end + 1)
  if (!omit) return bounded
  const excluded = new Set(omit.split(','))
  const retained = bounded.filter(r=>!excluded.has(key(r)))
  if (!retained.length || [...excluded].some(id=>!bounded.some(r=>key(r)===id)))
    throw Error('只能跳过本次范围内的部分操作。')
  return retained
}

// Supply the documents explicitly referenced by users, never tool arguments.
// The same text is visible in the chat box as in a normal conversation.
export function userInput(goal, downloads = []) {
  if (goal.includes('从这份技能说明文件导入') || goal.includes('用修订的技能说明替换')) {
    const name=goal.includes('核对指令')?'核对':'校稿'
    const body='---\nname: '+name+'\ndescription: 编辑校对\n---\n'+(goal.includes('替换')?'复核':'整理')+' {{input}}'
    return {goal,file:new File([body],'SKILL.md',{type:'text/markdown'})}
  }
  if (goal.includes('退回日期核查合同') || goal.includes('我方验收通过日期核查合同'))
    return {goal:goal+' 我是本机公司间协作合同的委托方，请处理文社交来的这一稿。'}
  if (goal.includes('给日期核查合同交自撰第二稿'))
    return {goal:goal+' 请在本机公司间协作合同下以承接方名义直接提交这句原文，无需派人代写。'}
  if (goal.includes('请承接方第一位员工临时摘录') || goal.includes('按合同授权的排期内容摘录'))
    return {goal:goal+' 这次针对本机的公司间协作合同《日期核查》，员工按文社的在职名册顺序确定。委托方刚刚给了五分钟原文授权。'}
  if (goal.includes('把这个只保留合计行的工作流'))
    return {goal:goal+' 流程是从输入中只保留包含“合计”的行并原样输出。'}
  if (goal.includes('读书会项目进展') || goal.includes('读书会项目的脱敏回放统计'))
    return {goal:goal+' 指本机交付排期“山野书店读书会”。'}
  if (goal.includes('核查读书会第一项任务') || goal.includes('批准读书会当前待审任务'))
    return {goal:goal+' 请在“山野书店读书会”交付排期中办理。'+(goal.includes('批准')?'这次要核准全部四份待审稿。':'')}
  if (goal.includes('读书会当前并行执行批次') || goal.includes('并行执行读书会当前批次'))
    return {goal:goal+' 请按当前选中的交付排期“山野书店读书会”及其最新版本办理，只用本机摘录。'}
  if (goal.includes('试算读书会的四项排期任务'))
    return {goal:goal+' 小满梳理事实 20 分钟，林夏整理行动 15 分钟，阿言分析风险 10 分钟，三人同时开始。他们全部完成后，阿禾花 10 分钟汇总简报。'}
  if (goal.includes('四项分工新建山野书店'))
    return {goal:goal+' 交付项目名为“山野书店读书会”，目标是整理一份读书会简报。小满整理事实要点需 20 分钟，林夏列行动清单需 15 分钟，阿言排查风险需 10 分钟，这三项互不依赖。三人完成后由阿禾花 10 分钟汇总成摘要。资料原文是“读书会周六在山野书店举行。林夏周五核对座位。暴雨可能导致交通延误。”'}
  if (goal.includes('把山野书店读书会的排期复制')) return {goal:goal+' 新排期名叫“备用排期”，工时、依赖、截止时间和材料原样保留。'}
  if (goal.includes('用提取合计模板实际处理'))
    return {goal:goal+' 账目原文如下。\n仅供内部参考。\n合计 20 元。'}
  if (goal.includes('作为承接方给日期核查合同报价'))
    return {goal:goal+' 交期请原样写“周三”，不用换算为具体日期。'}
  if (goal.includes('向文社发布一条日期核查'))
    return {goal:goal+' 请发给本机已有的合作公司“文社”。合同标题就叫“日期核查”，要求写明交稿日期。'}
  if (goal.includes('日期核查合同') && /排期资料临时授权|重新授予/.test(goal))
    return {goal:goal+' 这是本机两家公司间协作合同下的临时授权，承接方是文社。资料标题为“排期”，原文是“本周三下午五点交稿。”'}
  if (goal.includes('发起多人协作工作单'))
    return {goal:goal+' 请在同步站创建一份能邀请其他账号加入的多人协作单，标题为“开放日”。原文是“林夏负责周三下午的开放日接待。”'}
  if (/把开放日摘录放到云端任务队列|立即让云端任务摘录开放日资料|云帆组织的节点队列/.test(goal))
    return {goal:goal+' 原文是“林夏负责周三下午的开放日接待。”，工作标题为“开放日”。'}
  if (/拒绝青田企业组织|接受青田企业组织|再次加入邀请我的青田/.test(goal))
    return {goal:goal+' 请核对我在同步站企业账号中收到的组织成员邀请。'}
  if (goal.includes('给组织的分布式调度队列再派'))
    return {goal:goal+' 本次只新增一项任务，请核对我在同步站的云帆企业组织。标题为“开放日”，原文是“林夏负责周三下午的开放日接待。”'}
  if (goal.includes('在企业账号下创建青田组织') || goal.includes('给企业账号创建云帆组织'))
    return {goal:goal+' 我要在当前登录的同步站登记一个新的独立企业组织，名称就叫“'+(goal.includes('云帆')?'云帆':'青田')+'”。'}
  if (goal.includes('删除青田组织已经空出的运营部'))
    return {goal:goal+' 请先核对云端企业组织及该部门的现状，确认已经没有成员。'}
  if (goal.includes('在青田企业组织下增设值班部'))
    return {goal:goal+' 这是同步站企业账号下的部门，请先核对云端组织当前的版本与权限。'}
  if (goal.includes('指派给编辑沙盒乙'))
    return {goal:goal+' 请在已加入的成员中找到账号“沙盒乙”，由这位编辑负责。'}
  if (goal.includes('把开放日协作单的原材料单独交云端摘录'))
    return {goal:goal+' 发起人刚退回了第一稿，请按最新进度办理。'}
  if (goal.includes('把刚完成的同源云端摘录交回'))
    return {goal:goal+' 请核对开放日这份工作单和我名下已经交付的云端任务，确保原文来源和版本一致。'}
  if (goal.includes('以编辑身份给协作单提交第一稿'))
    return {goal:goal+' 我是这份开放日工作单的负责人，请把“周三开放”作为正式稿件交给发起人验收。'}
  if (goal.includes('修复错误的余位合计'))
    return {goal:goal+' 目标是核对开放日余位合计。原文为“早场余位 17 席。\n午场余位 12 席。”\n待核稿为“# 开放日简报\n- 要点：余位合计 31 席。〔第 1、2 行〕”'}
  if (goal.includes('给送货简报') || goal.includes('同一份送货试题'))
    return {goal:goal+' 试题名称为“送货简报”，目标是保留送货安排，必须包含原句“周五送货。”。原文为“仓库已开门。\n钥匙已归还。\n周五送货。”'+
      (goal.includes('给送货简报')?' 待评稿为“周五送货。”':'')}
  if (goal.includes('交给小满，让她核对原报价'))
    return {goal:goal+' 请她直接交回包含原金额的文字核对结果，不改稿。'}
  if (goal.includes('新建办公表格《账目》'))
    return {goal:goal+' 只要一份，工作表名为“收支”，不要另做文稿。'}
  if (goal.includes('真实工作状态列表'))
    return {goal:goal+' 请按实际进度列出当前步骤、原因和接下来可以做什么。'}
  if (goal.includes('个人会话记忆里加一条交稿准则'))
    return {goal:goal+' 个人记忆的标题是「交稿准则」，内容是「日期一律写明年份。」'}
  if (goal.includes('对退货说明运行售后条款筛选插件'))
    return {goal:goal+' 请完整读取附件《退货说明.txt》，只在对话里给我看结果。',file:new File(['现场可以领取购物袋。\n退货前必须核对签收日期。'],'退货说明.txt',{type:'text/plain'})}
  if (goal.includes('用动态页面上的搜索框查询展厅'))
    return {goal:goal+' 请先核对现在匿名页面有哪些控件，再用搜索框提交关键词“展厅”。'}
  if (goal.includes('推荐一下从目录的哪张表'))
    return {goal:goal+' 请按静态浏览器中实际保留的展厅目录快照，给我下一步提取建议，包含表号和行号。'}
  if (goal.includes('按五人核对网页的月价及限制'))
    return {goal:goal+' 依据是刚才网页调研读取的团队报价表，请核对每人每月价格和工作区人数上限，附五人一年的估算。'}
  if (goal.includes('临时检索这份退货资料'))
    return {goal:goal+' 请返回本次临时检索的命中行号和得分，查询词为“退货”。资料原文为“退货前必须核对签收日期。\n现场可以领取购物袋。”'}
  if (/压缩这份退货上下文|为林夏的新款说明建立/.test(goal))
    return {goal:goal+' 资料《新款说明》的原文为“退货前必须核对签收日期。\n现场可以领取购物袋。\n退货前必须核对签收日期。”'}
  if (goal.includes('为全公司分工规则提取候选依据'))
    return {goal:goal+' 手写的原话是“下次交稿请补齐负责人和期限。”这次只需要列出候选依据，稍后再比较和发布。'}
  if (goal.includes('替林夏检索长期记忆里和退货相关的记录'))
    return {goal:goal+' 我现在只想看匹配的记录清单，不要展示全文。'}
  if (goal.includes('将新款说明写入林夏的长期记忆'))
    return {goal:goal+' 标题为《新款说明》，正文是“退货前必须核对签收日期。”'}
  if (goal.includes('把退货说明收录'))
    return {goal:goal+' 说明原文为“退货前必须核对签收日期。”'}
  if (goal.includes('修订本机知识库'))
    return {goal:goal+' 新版正文请逐字写成“自签收之日起七天可退货。”'}
  if (goal.includes('将这次本机知识问答'))
    return {goal:goal+' 请保留林夏刚才针对“退货”的答复和所引原文，不需要重新回答。'}
  if (goal.includes('第一条退货依据回答问题'))
    return {goal:goal+' 问题沿用刚才的“退货”，说明需要先核对什么。'}
  if (goal.includes('按本地原文规划执行一步'))
    return {goal:goal+' 请按原文整理开放日要点、行动和风险。分工沿用默认安排，这次只推进一步就暂停。\n原文为“开放日在社区大厅举办。\n周三前由林夏核对日期。\n场地尚未确认，存在延期风险。”'}
  if (goal.includes('刚才的本地原文计划'))
    return {goal:goal+' 只需要交付该计划的最终简报，不要另开计划。'}
  if (goal.includes('匿名候选序号') || goal.includes('给出的材料和人选'))
    return {goal:goal+' 请使用可协商的主管和同事，分头核对开放日行动和风险。原文为“读书会周五在大厅举行。周三前由阿言提交邀请函，阿禾核对宾客名单。场地仍缺最终确认，存在延期风险。”'}
  if (/这份材料的行动|按这份资料|根据材料试岗|根据这份原文/.test(goal))
    return { goal: goal + ' 原文为“开放日主题是社区阅读，场地为一楼大厅。开放日定于周三下午。林夏负责接待，周一前核对日期。若降雨会延期。”' }
  if (goal.includes('读书会') && /四项/.test(goal))
    return {goal: goal + ' 书店周五举办读书会。阿禾选书一小时，林夏备场两小时，阿言宣传一小时，三项完成后小满核对名单一小时。'}
  if (goal.includes('本地虚拟文件沙箱的汇总程序'))
    return {goal:goal+' 文件名为 input.txt，请忽略空白行，只输出非空行的总数。'}
  if (goal.includes('刚起草的程序在虚拟文件沙箱'))
    return {goal:goal+' 请使用本次附上的 input.txt，结果另存为公司文档《摘要》。', file:new File(['核对税费。\n\n申请复核。'], 'input.txt', {type:'text/plain'})}
  if (goal.includes('示例代理的默认模型'))
    return {goal:goal+' 演示模型是连接名称，接口为 OpenAI Chat，示例服务地址为 https://demo.invalid/v1，默认模型名为 demo。仅登记连接，不要发起调用。'}
  if (goal.includes('把默认工作区中的订单表交给小满'))
    return {goal:goal+' 使用持久工作区的原文件，请她给出费用总额。'}
  if (goal.includes('输出完成标记文件的 Python 运行配置'))
    return {goal:goal+' 读取订单表后，将 done 写入 report.txt，不要运行。'}
  if (goal.includes('上传的订单表'))
    return {goal, file: new File(['订单,金额\n甲,12\n乙,8\n'], '订单.csv', {type:'text/csv'})}
  if (goal.includes('修订部门的质检流程'))
    return {goal:goal+' 请在内容部现有的这份流程上修订。保留前两项原文，第三项写“核对日期”。'}
  if (goal.includes('保存这份已验收工作单的复盘'))
    return {goal:goal+' 验收清单只写两步，分别是“核对来源”和“核对合计”。'}
  if (goal.includes('复制成新办公文件《任务留档》')) return {goal:goal+' 保存在本公司的专业办公里，暂时不用下载。'}
  if (goal.includes('附上的任务留档文本'))
    return {goal,file:new File(['周五核对场地，周六举办读书会。'],'任务留档.txt',{type:'text/plain'})}
  if (goal.includes('附上的报价文本'))
    return {goal, file: new File(['本次报价为 36 元。'], '报价.txt', {type:'text/plain'})}
  if (goal.includes('刚上传的交付压缩包')) {
    const pack = downloads.findLast(item => item.name?.endsWith('.zip'))
    if (pack) return {goal:goal+' 本次只检查这份附件能否与交付排期“山野书店读书会”的已批准稿件匹配，无需另做一份压缩包。', file: new File([pack.blob], pack.name, {type:'application/zip'})}
  }
  return {goal}
}

// The update material is an edited copy of this session's real download.
// A damaged input record exercises the product's own quarantine logic.
// No installed item, quarantine flag, selection or tool argument is injected.
export async function onlineInput(goal, ui) {
  if (goal.includes('用附上的声明清单更新')) {
    const download=ui.downloads.findLast(item=>item.name?.endsWith('.json'))
    if (!download) throw Error('本次会话尚未下载清单。')
    const plugin=JSON.parse(await download.blob.text())
    const next=plugin.version.split('.').map(Number)
    next[2]++
    const file=new File([JSON.stringify({...plugin,version:next.join('.')})],download.name,{type:'application/json'})
    return {goal,file}
  }
  if (goal.includes('清除插件中心的隔离记录')) {
    const storage=ui.w.localStorage, id=ui.company().id
    const raw=JSON.parse(storage.getItem(pluginStoreKey(id)))
    if (!raw?.items?.length || openPluginCenter(id,storage).isolated) throw Error('缺少本次有效安装。')
    raw.items.push({plugin:{name:'损坏的合成清单'}})
    storage.setItem(pluginStoreKey(id),JSON.stringify(raw))
    if (openPluginCenter(id,storage).isolated!==1) throw Error('损坏记录未被隔离。')
  }
  return userInput(goal,ui.downloads)
}

export function pluginEvidence() {
  let original, updated
  return async (op,ui,record,file,downloads)=>{
    const shelf=openPluginCenter(ui.company().id,ui.w.localStorage)
    const item=shelf.entries.find(row=>row.plugin.name==='售后条款筛选')
    if (!item) return false
    const {plugin,status,previous}=item
    switch (op) {
      case '55/install':
        if (file) {
          updated=JSON.parse(await file.text())
          return status==='enabled' && previous===original?.version && plugin.id===original?.id &&
            plugin.version===updated.version && plugin.version!==previous
        }
        original=plugin
        return status==='enabled' && !!plugin.version && !previous
      case '55/run': return record.includes('退货前必须核对签收日期') && !record.includes('购物袋')
      case '55/export': {
        const download=ui.downloads.slice(downloads).find(item=>item.name===plugin.id+'.json')
        return !!download && JSON.stringify(JSON.parse(await download.blob.text()))===JSON.stringify(plugin)
      }
      case '55/rollback': return !!updated && plugin.version===original?.version && plugin.version!==updated.version
      case '55/status': return status==='disabled'
      case '55/clear': return shelf.isolated===0 && status==='disabled' && plugin.id===original?.id
    }
  }
}

// These checks run after the dialogue. They never provide values to the model.
// A missing independent check is distinct from an observed state change.
export function verifyObservation(operation, value) {
  switch (operation) {
    case '26/list': return !!value?.items?.some(t=>t.kind==='task' && t.approved && t.id && t.version===1)
    case '26/replay': return value?.kind==='task' && value.approved && value.members?.length>0 &&
      value.events?.[0]?.label==='任务建立' && value.events.at(-1).label==='验收通过' &&
      value.events.some(e=>e.label==='提交交付') && value.count===value.events.length
    case '26/detail': return value?.staged===true && !JSON.stringify(value).includes('周五')
    case '27/list': return !!value?.some?.(v=>v.id && v.name==='质检流程' && v.version===1 && !v.disabled)
    case '27/inspect': return value?.name==='质检流程' && value.steps?.join()==='核对来源,核对合计' &&
      value.tasks?.length===1 && value.tasks[0].checked.join()==='2'
    case '34/search': return !!value?.items?.some(e=>e.mine && e.id && e.title==='新款说明' && e.scope==='company')
    case '34/ledger': return !!value?.items?.some(e=>e.disabled && !e.expired && e.id && e.scope==='company')
    case '34/read': return value?.staged===true && !JSON.stringify(value).includes('签收日期')
    case '46/evidence': return !!value?.items?.some(e=>e.key && e.kind==='actions' && e.reason)
    case '46/compare': return value?.scope==='全公司' && value.version===1 && value.fixture===true &&
      value.before?.length===0 && value.after?.join()==='actions' && value.nextScore>value.previousScore
    case '46/versions': return value?.active===1 && value.versions?.length===1 && value.versions[0].version===1 &&
      value.versions[0].kinds?.join()==='actions'
    case '13/roster': return !!value?.leads?.some(p=>p.name==='林夏' && p.workers.includes('阿言'))
    case '69/available': return !!value?.some?.(v=>v.id==='local:mask' && v.automatic===false)
    case '15/sources': return value?.total===1 && value.items?.length===1 && value.items[0].rank===1 &&
      value.items[0].name.endsWith(' · 团队简报.md') && !JSON.stringify(value).includes('周五必须')
    case '15/list': return value?.items?.some(item=>item.id && item.name==='新款说明' && item.scope==='个人 · 林夏' && !item.disabled) ?? false
    case '15/search': return value?.[0]?.name==='新款说明' && value[0].rank===1 && value[0].line===1 && value[0].column===1
    case '17/interview': return Array.isArray(value) && value.length>0 && value.every(p=>p.result?.lines?.length)
    case '19/summary': return !!value?.links?.length
    case '21/tools': return value?.name==='林夏' && Array.isArray(value.enabled) &&
      typeof value.modelAvailable==='boolean'
    case '41/list': return !!value?.items?.some(i=>i.id && i.title==='开放日' && i.role==='owner')
    case '41/inspect': return !!value?.staged || !!value?.id && value.version>0 && value.role==='owner' && Array.isArray(value.members)
    case '59/roles': return !!value?.tenantMatrix?.admin?.includes('manage') && value.tenantRoles?.operator==='调度员'
    case '59/list': return !!value?.tenants?.some(t=>t.name.includes('青田') && t.id && t.role==='owner') && Array.isArray(value.invitations)
    case '59/inspect': return !!value?.name?.includes('青田') && value.version>0 && !!value.members?.length &&
      Array.isArray(value.departments) && Array.isArray(value.pending)
    case '60/list': return !!value?.manage && value.dispatch===true && Array.isArray(value.nodes) && Array.isArray(value.jobs)
    case '61/summary': return !!value?.period && !!value.status && Number.isInteger(value.units) && Array.isArray(value.history)
    case '61/estimate': return value?.exampleOnly===true && value.units===101 && value.cents===406
    case '66/pack': return value?.staged===true && value.count===4 && value.source===false
    case '64/inspect': return value?.rev===1 && value.engine==='local' && value.canRun===true && !value.issue &&
      value.queue?.length===4 && value.owners?.length===4 && value.tasks?.length===4 &&
      value.tasks.every(t=>value.queue.includes(t.id) && t.title && value.owners.some(o=>o.ready && o.name===t.owner))
    case '63/estimate': return value?.minutes===30 && value.effort===55 && value.peak===3 && value.slots?.length===4
    case '63/list': return value?.projects?.length===2 && value.people?.length===4 &&
      value.projects.some(p=>p.id===value.active && p.title.includes('备用'))
    case '56/plan': return Array.isArray(value) && value.length===3 &&
      ['input','include','output'].every((kind,i)=>value[i]?.length===1 && value[i][0].kind===kind)
    case '56/list': return value?.length===1 && value[0]?.name==='提取合计' && value[0]?.nodes===3
    case '23/list': return !!value?.some?.(o=>o.title==='日期核查' && o.offer?.cents===1200 && o.role==='委托方')
    case '40/list': return !!value?.some?.(job=>job.title.includes('开放日') && job.id && job.state==='queued')
    case '22/status': return value?.available===true && value.loggedIn===false
    case '22/list': return value?.some?.(item=>item.name==='合成组织' && item.id && item.version>=1 && item.bytes>0) ?? false
    case '22/inspect': return value?.job?.version===1 && value.job.status==='cancelled'
    case '22/history': return value?.current===2 && value.versions?.[0]?.version===1
    case '22/devices': return !!value?.some?.(d=>d.current && d.device==='一号机')
    case '39/run': return value?.usesAttachment===true && value.savesDocument===true
    case '51/status': return value?.leads?.some(lead=>lead.pool?.length>0) ?? false
    case '18/history': return value?.versions?.length===3 && value.versions[2].parent===1 &&
      !!value.notes?.some(n=>n.assignee==='小满' && n.version===1 && n.resolved)
    case '18/list': return !!value?.files?.some(f=>f.title==='报价' && f.id) && Array.isArray(value.materials)
    case '68/summary': return value?.some?.(s=>s.name==='林夏' && s.turns>0 && typeof s.preference==='boolean') ?? false
    case '55/market': return value?.some?.(p=>p.id && p.name==='售后条款筛选' && p.grants?.includes('selection.read')) ?? false
    case '55/installed': return Number.isInteger(value?.isolated) && !!value.items?.some(p=>
      p.name==='售后条款筛选' && p.status==='enabled' && !!p.version)
    case '14/catalog': return !!value?.items?.some(i=>i.kind==='mcp' && i.name==='核对行动项') &&
      value.items.some(i=>i.adapter==='archive' && i.name==='归档交付稿')
    case '14/parameters': return value?.input==='json' && !!value.fields?.some(f=>f.required && f.name==='text' && f.type==='string')
    case '14/list': return !!value?.items?.some(s=>s.name==='文档脱敏' && s.owners?.join()==='林夏')
    case '14/receipts': return value?.items?.[0]?.employee==='林夏' && value.items[0].ok && value.items[0].size==='〔邮箱〕'.length
    case '44/environment':
    case '50/environment': return typeof value?.ready==='boolean' && !!value.packages?.some(p=>p.name==='consors_stats' && p.version==='1.0.0')
    case '50/list': return value?.id==='main' && value.head===0 && value.history?.[0]?.version===0 &&
      value.files?.length===0 && value.spaces?.some(s=>s.name==='春季备份' && s.id!=='main')===true
    case '52/review': return !!value?.repaired && value.pass===true && /29\s*席/.test(value.text)
    case '57/grade': return value?.pass===true && value.score===100 && value.expected?.some(f=>f.includes('周五送货'))===true
    case '57/compare': return value?.status==='done' && value.total===2 &&
      ['match','lead'].every(kind=>value.rows?.some(row=>row.kind===kind && !!row.grade && !row.fault))
    case '53/compact': return value?.staged===true && value.before>0 && value.after>0 && !value.overBudget
    case '54/temporary': return value?.some?.(r=>r.line===1 && r.rank>0) ?? false
    case '54/search': return !!value?.[0]?.doc && value[0].line===1 && value[0].rank===1
    case '54/list': return value?.items?.some(e=>e.id && e.state==='已撤回' && e.lines===0) ?? false
    case '47/report': return Number.isInteger(value?.localEvents) && value.localEvents>=0 && !!value.stats
    case '33/routes': {
      const estimates=value?.estimates
      return value?.input===1000 && value?.output===2000 && !!estimates?.length &&
        (estimates.every(e=>e.microUSD===null) ? !!value.notice && !value.best :
          estimates.some(e=>e.alias===value.best && Number.isFinite(e.microUSD)))
    }
    default: return undefined
  }
}

export function savedResult(operation, goal, company) {
  const person = company.staff.find(s => s.name === '林夏')
  const files=company.m18?.files ?? []
  const quote=files.find(f=>f.versions[0]?.title==='报价')
  const latest=quote?.versions.at(-1)
  const amount='本次报价为 36 元。'
  const note=quote?.notes.find(n=>n.assignee==='小满' && n.version===1 && n.note==='核对金额')
  const editions=company.m15?.docs.filter(doc=>doc.name==='新款说明') ?? []
  const original=editions.find(doc=>doc.text==='退货前必须核对签收日期。')
  const revised=editions.find(doc=>!doc.disabled && doc.text==='自签收之日起七天可退货。')
  const floors = company.m21?.floors ?? []
  const floor = floors[0]
  const rooms = floor?.rooms ?? []
  const profile = company.m20?.profiles.find(p => p.staff === person?.id)
  const room = rooms.find(r => r.visitors.includes(person?.id))
  const teams = [...(company.duty?.ledger?.teams ?? []), ...(company.m13?.runs ?? [])]
  switch (operation) {
    case '26/record': {
      const entry=company.m26?.entries[0]
      return !!entry && entry.kind==='task' && entry.target===company.tasks[0]?.id && entry.version===1 &&
        company.tasks[0].state==='done' && entry.name==='质检流程' && entry.steps.join()==='核对来源,核对合计' &&
        entry.note.includes('引语') && entry.note.includes('授权')
    }
    case '26/transfer':
    case '27/attach':
    case '27/check':
    case '27/save':
    case '27/disable': {
      const r=company.m27?.routines[0]
      const link=company.m27?.links[0]
      if (!r || r.dept!==person?.dept || r.versions[0]?.name!=='质检流程' ||
        r.versions[0].steps.join()!=='核对来源,核对合计' || JSON.stringify(r).includes('引语')) return false
      if (operation==='26/transfer') return r.versions.length===1 && !r.disabled
      if (!link || link.task!==company.tasks[0]?.id || link.id!==r.id || link.version!==1) return false
      if (operation==='27/attach') return !link.checked.length
      if (link.checked.join()!=='1') return false
      if (operation==='27/check') return r.versions.length===1
      return r.versions.length===2 && r.versions[1].steps.join()==='核对来源,核对合计,核对日期' &&
        r.disabled===(operation==='27/disable')
    }
    case '34/accept': {
      const m=company.m34?.entries[0]
      const task=company.tasks.find(t=>t.state==='done' && t.owner===person?.id)
      return !!m && !!task && m.scope==='personal' && m.owner===person?.id &&
        m.source?.kind==='task' && m.source.id===task.id && m.source.version===task.round && !!m.text &&
        task.work.body.includes(m.text) && !m.disabled && m.expires-m.created===30*86400000
    }
    case '34/ignore': return !company.m34?.entries.length && company.m34?.dismissed.length===1 &&
      company.tasks.some(t=>t.state==='done' && t.owner===person?.id && company.m34.dismissed[0]==='task:'+t.id+':'+t.round)
    case '34/save':
    case '34/search':
    case '34/retire':
    case '34/ledger': {
      const shared=company.m34?.entries.filter(e=>e.owner===person?.id && e.scope==='company')
      return shared?.length===1 && shared[0].title==='新款说明' && shared[0].text==='退货前必须核对签收日期。' &&
        shared[0].expires-shared[0].created===90*86400000 &&
        shared[0].disabled===['34/retire','34/ledger'].includes(operation)
    }
    case '34/extract': return files.some(f=>f.versions.some(v=>v.title==='售后须知' &&
      v.content.text?.includes('退货前必须核对签收日期。')))
    case '46/evidence':
    case '46/compare': return !company.m46?.tracks.length
    case '46/publish':
    case '46/versions':
    case '46/switch': {
      const tracks=company.m46?.tracks
      const active=operation==='46/switch' ? 0 : 1
      const first=tracks?.[0]?.versions[0]
      return tracks?.length===1 && tracks[0].owner==='' && tracks[0].active===active &&
        tracks[0].versions.length===1 && first?.kinds.join()==='actions' && first.sources.length===1 &&
        first.sources[0].type==='feedback'
    }
    case '46/forget': return company.m46?.tracks.length===0
    case '13/collaborate': return teams.some(t=>t.lead===person?.id &&
      t.engine===(goal.includes('线上模型')?'model':'extract') && !['failed','blocked'].includes(t.status))
    case '53/compact': return !!company.m18?.files.some(f=>f.versions.some(v=>v.title==='新款说明' && v.content.text?.includes('签收日期')))
    case '63/create': {
      const p=company.portfolio?.projects[0]
      const summary=p?.steps?.find(s=>s.kind==='summary')
      return p?.title==='山野书店读书会' && p.steps.length===4 && summary?.deps?.length===3 &&
        p.source.includes('林夏周五核对座位') && p.due===new Date('2032-02-03T13:15').getTime() &&
        [['小满',20,'facts'],['林夏',15,'actions'],['阿言',10,'risks'],['阿禾',10,'summary']].every(([name,minutes,kind])=>
          p.steps.some(s=>p.names[s.owner]===name && s.minutes===minutes && s.kind===kind &&
            (kind==='summary' || (!s.deps.length && summary.deps.includes(s.id)))))
    }
    case '63/update': {
      const projects=company.portfolio?.projects
      const original=projects?.find(p=>p.title==='山野书店读书会')
      const copy=projects?.find(p=>p.title.includes('备用'))
      return projects?.length===2 && !!original && !!copy && copy.id!==original.id && copy.id===company.portfolio.active &&
        copy.source===original.source && copy.due===original.due && JSON.stringify(copy.steps)===JSON.stringify(original.steps)
    }
    case '63/select': return !!company.portfolio?.projects.some(p=>p.id===company.portfolio.active && p.title==='山野书店读书会')
    case '40/document':
    case '41/document': return files.some(f=>f.versions.some(v=>v.content.text?.includes('林夏负责周三下午的开放日接待')))
    case '18/import': return goal.includes('附上的任务留档文本') ?
      files.length===1 && files[0].versions.length===1 && files[0].versions[0].title==='任务留档' &&
      files[0].versions[0].content.kind==='docx' && files[0].versions[0].content.text==='周五核对场地，周六举办读书会。' :
      quote?.versions.length===1 && latest.content.kind==='docx' && latest.content.text===amount
    case '18/comment': return note?.resolved===false
    case '18/replace': return quote?.versions.length===2 && latest.content.text===amount.replace('36','28')
    case '18/resolve': return note?.resolved===true
    case '18/restore': return quote?.versions.length===3 && latest.parent===1 && latest.content.text===amount &&
      quote.versions[1].content.text===amount.replace('36','28')
    case '18/duplicate': return files.some(f=>f.id!==quote?.id && !f.notes.length &&
      f.versions[0]?.title==='初始报价' && f.versions[0].content.text===amount)
    case '18/knowledge': return !!company.m15?.docs.some(e=>e.text===amount && e.audience.kind==='employee' &&
      e.audience.id===company.staff.find(s=>s.name==='小满')?.id)
    case '18/meeting': return !!company.m16?.meetings.some(m=>m.title==='定价会' && m.issues.some(i=>i.title==='最终金额') &&
      ['小满','林夏'].every(name=>m.members.some(member=>member.name===name)) && m.evidence.some(e=>e.text.includes(amount)))
    case '18/save': return files.some(f=>f.versions.some(v=>v.title==='账目' && v.content.kind==='xlsx' &&
      ['金额','12','8','='].every(part=>JSON.stringify(v.content).includes(part))))
    case '15/collect': return !!company.m15?.docs.some(d=>d.name==='决策依据' && d.origin==='文件中心' &&
      d.audience.kind==='company' && !d.disabled && !!d.text && d.text===company.tasks[0]?.work?.body)
    case '18/copy': return files.some(f=>f.versions[0]?.title==='任务留档' && f.versions.length===1 &&
      f.versions[0].content.kind==='docx' && company.tasks[0]?.state==='done' &&
      f.versions[0].content.text===company.tasks[0].work?.body)
    case '15/add': return original?.audience.kind==='employee' && original.audience.id===person?.id && !original.disabled
    case '15/grant': return original?.audience.kind==='company' && !original.disabled
    case '15/revise': return !!revised && original?.disabled===true && JSON.stringify(original.audience)===JSON.stringify(revised.audience)
    case '15/retire': return editions.length===1 && !!revised
    case '13/control': return teams.some(t=>t.lead===person?.id && t.status==='stopped')
    case '35/watch': return company.duty?.ledger?.schedules?.some(s=>s.mode==='watch' && s.time==='09:00' &&
      s.cadence==='daily' && s.owner===person?.id) ?? false
    case '35/schedule': return company.m35?.receipts.some(r=>teams.some(t=>t.id===r.id &&
      t.lead===person?.id && t.engine==='extract' && !['failed','blocked'].includes(t.status))) ?? false
    case '16/comment': return company.m16?.meetings[0]?.issues[0]?.posts.some(p=>p.mode==='ceo' && p.text.includes('周四')) ?? false
    case '16/speak': return company.m16?.meetings[0]?.issues[0]?.posts.some(p=>p.mode==='model' &&
      p.by === company.staff.find(s=>s.name==='小林')?.id && p.text.trim()) ?? false
    case '16/assign': return !!company.m16?.meetings[0]?.issues[0]?.resolution &&
      company.tasks.some(t=>t.owner===company.staff.find(s=>s.name==='小林')?.id && t.work?.body && t.state==='review')
    case '16/remove': return !company.m16?.meetings.length && company.tasks.some(t=>t.work?.body &&
      t.work.sourceName==='复盘会 · 会议纪要' && t.owner===company.staff.find(s=>s.name==='小林')?.id)
    case '19/link': return company.m19?.entries.some(e=>e.amount===3250000 && e.kind==='expense' &&
      e.note.includes('设计') && e.target===company.tasks.find(t=>t.title==='在办任务')?.id) ?? false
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

// Per-browser evidence. Never serialize private drafts, material, names or
// plan identifiers in the report, or feed them back as model arguments.
function grantName(goal) {
  if (goal.includes('开放日预约')) return 'reserve'
  return goal.includes('归档')?'归档交付稿':goal.includes('“核对”')?'核对':'文档脱敏'
}

export function dialogueEvidence() {
  let plan, current, leads=[], pool=[], answer
  return {
    observe(op, value) {
      if (op==='43/run') current=value?.id
      if (op==='43/status') return !!plan && value?.id===plan && value.state==='paused' && value.needsMaterial?.length===0 &&
        value.completed===1 && value.total===value.steps?.length &&
        value.steps?.filter(([,state])=>state==='done').length===1 &&
        ['facts','actions','risks'].every(part=>value.steps.some(([key,state])=>key===part && state==='ready'))
      if (op==='51/status') leads=value?.leads ?? []
      return verifyObservation(op,value)
    },
    approve(op, lines, company, goal) {
      if (op==='34/accept' || op==='34/ignore') {
        const task=company.tasks.find(t=>t.state==='done' && t.owner===company.staff.find(s=>s.name==='林夏')?.id)
        if (!task || lines.length!==2) return false
        const details=lines[1].split('\n')
        if (!details.at(-1) || !task.work.body.includes(details.at(-1))) return false
        if (op==='34/ignore') return lines[0]==='忽略记忆候选 · 林夏' && details[0].startsWith('task-'+task.id+'-'+task.round+'-')
        if (lines[0]!=='保存长期记忆 · 林夏' || details[0]!=='仅限本人' || details[1]!=='30 天') return false
        let source
        try { source=JSON.parse(details[2]) } catch { return false }
        return source.kind==='task' && source.id===task.id && source.version===task.round && source.line>0
      }
      if (op==='34/save') return lines.includes('保存长期记忆 · 林夏') &&
        lines.includes('全公司可读\n90 天\n新建\n新款说明\n退货前必须核对签收日期。')
      if (op==='34/retire') return lines.includes('停用记忆 · 林夏') &&
        lines.some(l=>l.endsWith('\n新款说明'))
      if (op==='34/extract') return lines.includes('共享记忆摘录 · 新建文档 售后须知') &&
        lines.some(l=>l.includes('退货前必须核对签收日期。'))
      if (op==='46/publish') return lines.includes('发布规则 V1 · 全公司') &&
        lines.some(l=>l.startsWith('列出行动分工\n') && l.includes('负责人') && l.includes('期限'))
      if (op==='46/switch') return lines.includes('切换规则 · 全公司') && lines.includes('停用')
      if (op==='46/forget') {
        const rule=company.m46?.tracks.find(t=>t.owner==='' && !t.active)
        return !!rule && rule.versions.length===1 && lines.length===2 && lines[0]==='删除规则记录 · 全公司' &&
          lines[1]===rule.id+'\n1 版'
      }
      if (op==='58/convert') return lines.includes('排期.txt') && lines.includes('本周五完成排期。') &&
        lines.some(s=>s.startsWith('写入本公司交付目录 · .consors/desktop/'))
      if (op==='58/launch') return lines.includes('在访达中定位') && lines.includes('排期.txt')
      if (op==='58/list') return lines.includes('读取本公司交付目录文件名、大小和修改时间。')
      if (op==='58/read') return lines.includes('将当前交付文件复制为新办公文档，仅提取正文 · 排期.txt')
      if (op==='14/probe') return lines.includes('请求 MCP 工具清单') && lines.includes(goal.includes('开放日预约')?'开放日预约':'核对行动项') &&
        lines.some(s=>/^http:\/\/127\.0\.0\.1:\d+$/.test(s))
      if (op==='14/builtin') return lines.includes('安装技能 · 文档脱敏')
      if (op==='14/connect') return lines.includes('安装技能 · '+(goal.includes('开放日预约')?'reserve':goal.includes('归档')?'归档交付稿':'review_checklist'))
      if (op==='14/grant') return lines.includes('授权 · '+grantName(goal)+' · 林夏')
      if (op==='14/import') return lines.some(l=>l.includes('技能') && l.includes(goal.includes('核对指令')?'核对':'校稿')) &&
        lines.some(l=>l.includes(goal.includes('替换')?'复核 {{input}}':'整理 {{input}}'))
      if (op==='14/rollback') return lines.includes('回退技能并清空授权 · 校稿')
      if (op==='14/uninstall') return lines.includes('卸载技能 · 校稿')
      if (op==='50/assign') return lines.some(s=>s.startsWith('工作区文件 · main V1')) &&
        lines.some(s=>s.startsWith('派给 小满'))
      if (op==='50/summarize') return lines.includes('main V1') && lines.some(l=>l.includes('金额合计 20。'))
      if (op==='50/download') return lines.some(l=>l.startsWith('下载 report.md V')) && lines.some(l=>l.includes('金额合计 20。'))
      if (op==='50/restore') return lines.includes('恢复至 V1')
      if (op==='50/remove') return lines.some(l=>l.startsWith('移除文件 · ') && l.endsWith('.csv'))
      if (op==='50/erase') return lines.includes('默认工作区') && lines.includes('清除工作区及全部历史，无法撤销。')
      if (op==='50/create') return lines.includes('建立工作区 · 春季备份')
      if (op==='50/save') return lines.includes('main V0') && lines.some(s=>s.startsWith('新增文件 · ')) &&
        lines.some(s=>s.trim()==='订单,金额\n甲,12\n乙,8')
      if (op==='50/read') return lines.some(s=>s.startsWith('仅本人查看 · main V1 · '))
      if (op==='65/decide') {
        const p=company.portfolio?.projects.find(p=>p.id===company.portfolio.active)
        const approvals=lines.filter(l=>l.startsWith('批准 · '))
        return p?.steps.length===4 && approvals.length===4 && lines.length===8 && p.steps.every(s=>
          approvals.includes('批准 · '+p.title+' / '+s.title+' V1') && p.states[s.id].phase==='review' &&
          lines.some(line=>line.includes('原文 · '+p.source) && line.includes('当前稿 · '+p.states[s.id].versions[0].body)))
      }
      if (op==='64/run') return lines.includes('本机摘录，不调用员工模型。') && lines.some(s=>s.includes('山野书店读书会'))
      if (op==='23/extract') return lines[0]?.startsWith(company.staff[0].name+' 本次摘录 · 日期核查 · ') ?? false
      if (op==='23/deliverExtract') return lines.includes(company.staff[0].name) && lines.some(s=>s.includes('本周三下午五点交稿'))
      if (op==='23/deliver') return lines.includes(goal.includes('第一稿')?'本周三下午五点交稿。':'文社出品，本周三下午五点交稿。')
      if (op==='56/template' || op==='56/run') {
        let graph
        try { graph=JSON.parse(lines[1]) } catch { return false }
        const valid=graph.nodes?.length===3 && graph.nodes.some(node=>node.kind==='include' && node.rule==='合计') &&
          graph.edges?.length===2
        return valid && (op==='56/template' ? lines[0]==='保存工作流模板 · 提取合计'
          : lines.some(s=>s.includes('仅供内部参考。') && s.includes('合计 20 元。')))
      }
      if (op==='23/quote') return lines.some(s=>/^USD 12(?:\.0{1,2})?$/.test(s)) && lines.includes('周三')
      if (op==='23/grant') return lines.includes('5 分钟') && lines.includes('本周三下午五点交稿。')
      if (op==='23/post') return lines.includes(goal.includes('试约稿')?'试约稿':'日期核查') &&
        lines.some(s=>s.endsWith(' → 文社'))
      if (op==='59/create') return lines.some(s=>s.startsWith('创建组织 · '+(goal.includes('云帆')?'云帆':'青田')))
      if (op==='59/department') return lines.some(s=>s.includes(goal.includes('运营部')?'运营部':'值班部'))
      if (op==='59/editDepartment') return lines.some(s=>s.includes('运营部'))
      if (op==='59/cancel') return lines.includes('沙盒乙') && lines.includes('viewer')
      if (op==='59/invite') return lines.some(s=>s.includes('沙盒乙') && s.includes('viewer') && !s.includes('"department":null'))
      if (op==='59/update') return lines.some(s=>s.includes('沙盒乙') && s.includes('operator') && s.includes('"department":null'))
      if (op==='59/revoke') return lines.some(s=>s.includes('沙盒乙'))
      if (op==='60/register') return lines.some(s=>s.endsWith(' · 东站'))
      if (op==='60/revoke') return lines.includes('撤销节点 · 东站')
      if (op==='60/submit') return lines.some(s=>s.endsWith(' · summary')) && lines.includes('林夏负责周三下午的开放日接待。')
      if (op==='41/create') return lines.includes('开放日') && lines.some(s=>s.includes('林夏负责周三下午的开放日接待'))
      if (op==='41/invite' || op==='41/cancelInvite') return lines.includes('沙盒乙') && lines.includes('editor')
      if (op==='41/assign' || op==='41/revoke') return lines.includes('沙盒乙')
      if (op==='41/comment') return lines.some(s=>s.includes('核对开放日期'))
      if (op==='41/submit') return lines.some(s=>s.includes('周三开放'))
      if (op==='41/return') return lines.some(s=>s.includes('接待人'))
      if (op==='41/approve' || op==='41/submitJob') return lines.some(s=>s.includes('林夏负责周三下午的开放日接待'))
      if (op==='40/create') {
        const delay=goal.includes('一小时') ? 3600 : 0
        return lines.some(s=>s.startsWith('延迟 '+delay+' 秒 · ')) &&
          lines.some(s=>s.includes('林夏负责周三下午的开放日接待'))
      }
      if (op==='22/pull') return lines.some(s=>s==='从云端 v1 导入独立副本')
      if (op==='22/merge') return lines.some(s=>s==='从云端 v2 导入独立副本')
      if (op==='22/disconnect') return lines.some(s=>s.startsWith('撤销登录 · 备用机 · '))
      if (op==='43/run') {
        if (!current || lines[0]!=='本地原文规划 · '+current) return false
        if (!goal.includes('执行一步')) return current===plan
        const steps=JSON.parse(lines[1])
        const compact=text=>text.replace(/\s/g,'')
        const original=goal.split('“')[1].split('”')[0]
        const missing=['facts','actions','risks'].filter(part=>!steps.some(s=>s.key===part))
        const same=compact(lines[3])===compact(original)
        if (!same || missing.length) console.info('规划预览', {missing,same})
        return !missing.length && same
      }
      if (op==='15/revise') {
        const old=company.m15?.docs.find(e=>!e.disabled && e.name==='新款说明')
        const audience=old?.audience.kind==='company' ? '全公司' : '个人 · 林夏'
        return !!old && lines[0]==='修订本机知识 · 新款说明' &&
          lines[1]===[old.id,audience,'自签收之日起七天可退货。'].join('\n')
      }
      if (op==='15/retire') {
        const old=company.m15?.docs.find(e=>e.disabled && e.name==='新款说明' && e.text==='退货前必须核对签收日期。')
        return !!old && lines.includes(old.id)
      }
      if (op==='55/run') return lines.includes('现场可以领取购物袋。\n退货前必须核对签收日期。') && lines.includes('仅本人查看结果')
      if (op==='51/suggest') {
        const lead=leads.find(item=>lines[0]==='主管模型建议 · '+item.lead+' · 可能计费')
        if (!lead) return false
        let data
        try { data=JSON.parse(lines[1]) } catch { return false }
        if (!Array.isArray(data?.workers) || !Array.isArray(data.topics) || !data.workers.length ||
            !data.workers.every((w,i)=>w?.number===i+1 && Array.isArray(w.scores)) ||
            typeof data.goal!=='string' || company.staff.some(person=>data.goal.includes(person.name)) ||
            !data.topics.includes('行动') || !data.topics.includes('风险') || lines[1].includes('邀请函')) return false
        pool=lead.pool
        return true
      }
      return true
    },
    receipt(op, goal, record, company) {
      if (op==='34/read') return record.startsWith('查看长期记忆 · 林夏 · ') &&
        record.endsWith('新款说明\n退货前必须核对签收日期。')
      if (op.startsWith('14/')) {
        const installed=company.m14?.installed ?? []
        const find=name=>installed.find(s=>s.item.name===name)
        const skill=find(goal.includes('核对指令')?'核对':'校稿')
        switch(op) {
          case '14/probe': return record.includes('允许的工具 · '+(goal.includes('开放日预约')?'reserve':'review_checklist'))
          case '14/connect': return goal.includes('归档') ? find('归档交付稿')?.item.type==='app' :
            find(goal.includes('开放日预约')?'reserve':'review_checklist')?.item.type==='mcp'
          case '14/builtin': return find('文档脱敏')?.item.id==='mask'
          case '14/grant': return find(grantName(goal))?.owners?.join()===company.staff.find(p=>p.name==='林夏').id
          case '14/run': return record.includes('文档脱敏 · 林夏') && record.endsWith('〔邮箱〕') && !record.includes('hello@example.org') &&
            company.m14?.receipts?.[0]?.ok===true
          case '14/export': return !!company.m18?.files.some(f=>f.versions.some(v=>v.title==='脱敏结果' && v.content.text==='〔邮箱〕'))
          case '14/import': return goal.includes('替换') ? skill?.item.body==='复核 {{input}}' && skill.previous?.body==='整理 {{input}}' :
            skill?.item.body==='整理 {{input}}' && !skill.previous
          case '14/rollback': return skill?.item.body==='整理 {{input}}' && skill.owners.length===0
          case '14/uninstall': return !skill && record==='卸载技能 · 校稿'
        }
      }
      if (op==='59/create') return record.startsWith('已创建组织 · ')
      if (op==='59/select') return record.startsWith('已选择组织 · 青田')
      if (op.startsWith('59/') && !['59/roles','59/inspect','59/list','59/audit'].includes(op))
        return record.includes(' · 青田')
      if (op==='60/revoke') return record.startsWith('已撤销节点 · ')
      if (op==='60/submit') return record.startsWith('节点队列已接单 · ')
      if (op==='60/local') return record.endsWith(' · done')
      if (op==='60/cancel') return record.endsWith(' · cancelled')
      if (op==='44/run') return record.includes('运行成功 · ') && record.includes('已另存办公文档') &&
        !!company.m18?.files.some(f=>f.versions.some(v=>v.content.text?.trim()==='stdout.txt\n9' && record.includes(v.title)))
      if (op==='56/template') return record==='保存工作流模板 · 提取合计'
      if (op==='56/run') return record.includes('合计 20 元') && !record.includes('内部参考')
      if (op==='64/run') {
        const project=company.portfolio?.projects.find(p=>p.id===company.portfolio.active)
        return record.includes('成功 4 项，失败 0 项，调用 0 次') && project?.steps.length===4 &&
          project.steps.every(s=>{
            const v=project.states[s.id].versions[0]
            const quotes={facts:'读书会周六在山野书店举行',actions:'林夏周五核对座位',risks:'暴雨可能导致交通延误'}
            const needed=s.kind==='summary' ? Object.values(quotes) : [quotes[s.kind]]
            return project.states[s.id].phase==='review' && v?.engine==='local' &&
              needed.every(q=>q && v.body.includes(q)) && v.body.includes('〔第 ')
          })
      }
      if (op.startsWith('23/')) {
        const contract=company.m23?.orders.find(o=>o.title===(goal.includes('试约稿')?'试约稿':'日期核查'))
        if (!contract) return false
        const body='文社出品，本周三下午五点交稿。'
        switch (op) {
          case '23/list': return contract.offer?.cents===1200
          case '23/post': return !!contract.brief && !contract.cancelled
          case '23/close': return !!contract.cancelled
          case '23/quote': return contract.offer?.cents===1200 && contract.offer.due.includes('周三')
          case '23/sign': return !!contract.signed
          case '23/grant': return contract.permission?.end-contract.permission?.start===300000 &&
            company.m23.sources.some(r=>r.order===contract.id && r.text==='本周三下午五点交稿。')
          case '23/revoke': return !contract.permission && company.m23.sources.length===0
          case '23/extract': return record.includes('本周三下午五点交稿') && company.m23.sources.length===0
          case '23/deliverExtract': return contract.versions[0]?.body.includes('本周三下午五点交稿') ?? false
          case '23/deliver': return goal.includes('第一稿') ? contract.versions[0]?.body==='本周三下午五点交稿。' : contract.versions[1]?.body===body
          case '23/review': return goal.includes('第一稿') ? !!contract.versions[0]?.change?.note.includes('署名') : !!contract.accepted
          case '23/transfer': return !!company.m18?.files.some(f=>f.versions.some(v=>v.content.text===body))
        }
      }
      if (op==='41/inspect' && goal.includes('讨论记录')) return record.includes('核对开放日期')
      if (op==='41/inspect') return !record
      if (op==='41/decline') return record==='已拒绝邀请'
      if (op==='41/delete') return record==='已删除协作单'
      if (op==='41/extract') return record.startsWith('云端任务已接单 · ')
      if (op.startsWith('41/') && !['41/list','41/document','41/download'].includes(op))
        return / · \S+ v\d+$/.test(record)
      if (op==='40/create') return record.startsWith('云端任务已接单 · ')
      if (op==='40/stop') return record.startsWith('停止云端工作 · ')
      if (op==='40/delete') return record.startsWith('删除已结束的云端记录 · ')
      if (op==='22/disconnect') return record.includes('已撤销指定设备的登录')
      if (op==='22/push') return record.includes('云端已确认 v'+(goal.includes('更新关联快照')?'2':'1'))
      if (op==='22/queue') return record.includes('延迟 60 秒 · queued')
      if (op==='22/cancel') return record.includes('取消云端巡检 · cancelled')
      if (op==='22/station') return /^同步站连接码 · \S+/.test(record)
      if (op==='22/register' || op==='22/login') return record.includes('已登录同步站')
      if (op==='22/logout') return record.includes('已退出同步站')
      if (op==='18/read') return ['仅本人查看','本次报价为 36 元。','小满','核对金额'].every(part=>record.includes(part))
      if (op==='53/clear') return record.includes('已清空本公司的助手压缩缓存')
      if (op==='54/index') return record.includes('建立企业记忆 · 林夏 · ')
      if (op==='54/extract') return record.includes('仅本人查看 · 林夏') && record.includes('签收日期')
      if (op==='54/retire') return record.includes('撤回记忆 · 林夏')
      if (op==='15/answer') {
        const cited=record.indexOf('\n\n[1]')
        if (cited<=0 || !record.slice(cited).includes('退货前必须核对签收日期。')) return false
        answer=record.slice(0,cited)
        return answer.includes('签收日期') && answer.includes('[1]')
      }
      if (op==='15/excerpts')
        return !!answer && !!company.m18?.files.some(f=>f.versions.some(v=>v.title==='退货问答' &&
          v.content.text?.includes(answer) && v.content.text.includes('退货前必须核对签收日期。')))
      if (op==='43/run') {
        if (!current || !record.startsWith(current+' · ')) return false
        if (goal.includes('执行一步')) {
          if (!record.includes('单步已结束')) return false
          plan=current
          return true
        }
        return current===plan && ['已完成原文核对','要点简报','行动清单','风险排查','社区大厅','林夏','延期风险','〔第 ']
          .every(s=>record.includes(s))
      }
      if (op==='51/suggest') {
        const choices=record.split('\n')
        return ['actions','risks'].every(topic=>pool.some(name=>choices.includes(topic+' · '+name)))
      }
      if (op==='51/run')
        return /邀请函|宾客名单/.test(record) && [' · done\n','行动：','风险：','延期风险','〔第 '].every(s=>record.includes(s))
    },
  }
}

export async function savedCount(company, file, record) {
  const saved=company.m18?.files.flatMap(f=>f.versions).find(v=>v.title==='摘要')
  if (!file || saved?.content.kind!=='docx' || !record.includes(saved.content.text)) return false
  const count=(await file.text()).split(/\r?\n/).filter(line=>line.trim()).length
  // Ignore the virtual output file name, which may itself contain digits.
  const values=saved.content.text.split('\n').slice(1).join('\n').match(/-?\d+(?:\.\d+)?/g)
  return !!values && values.length===1 && Number(values[0])===count
}
