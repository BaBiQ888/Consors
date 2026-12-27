import { uid } from '../../../../../shared/domain/office/journal'
import { grade, career, personalities, personality } from '../../../../../shared/domain/office/people'
import { blockers, freeSeats, hire, interviews, promote, roster, train, trial } from '../../../../../shared/domain/office/talent'
import { profileOf, validateAccess } from '../../../../../shared/domain/employees/agent'
import { daily, extractScheduleInput, isCadence } from '../../../../../shared/domain/employees/operations'
import { validClockTime } from '../../../../../shared/contracts/work-order'
import { authorize, propose, scan, watchOrder } from '../../../../../shared/domain/employees/scheduling'
import { teamTicket } from '../../../../../shared/domain/platform/backgroundTeams'
import { supervisors, candidates } from '../../../../../shared/domain/employees/supervision'
import { beginTurn, decide, finishTurn, formats, interject, minutes, stances } from '../../../../../shared/domain/collaboration/meetings'
import { csv, report, record, amountOf, money } from '../../../../../shared/domain/organization/finance'
import { byName } from '../companyTools'
import { gateway } from '../pi'
import { dutyAction } from '../companyFinance'
import { findProject, meetingByTitle } from '../companyOrders'
import { bindProject, deleteRoom, designRoom, joinRoom, leaveRoom, postRoom, projectRooms, roomColors, roomLayouts } from '../../../../../shared/domain/office/projectRooms'
import { assignFloor } from '../../../../../shared/domain/office/expansion'
import { key } from './orgSupport'
import { occupiedBy } from '../../../../../shared/domain/office/people'
import { reserved } from '../../../../../shared/domain/collaboration/project'
import { action, change, type BusinessModule } from './contracts'
import { material } from './resourceSupport'
import { flag, positive, saveText } from './projectSupport'

function focus(s = 'urgent') {
  if (s !== 'urgent' && s !== 'due' && s !== 'review') throw Error('请指定 urgent、due 或 review。')
  return s
}
function period(s = 'month') {
  if (s !== 'today' && s !== 'week' && s !== 'month' && s !== 'all') throw Error('统计周期无效。')
  return s
}

const operations: BusinessModule = { id: 12, name: '自主经营', scope: '晨报、工作动态定时摘录、立即执行计划', actions: {
  daily: action('查询公司晨报、今日工作量和待办。', '', ({ c }) => {
    const d = daily(c)
    return { observation: { day: d.today, delivered: d.shipped.length, calls: d.calls.length,
      pending: d.pending.slice(0, 20).map(i => i.text), staff: d.staff.map(s => ({ name: s.name, calls: s.attempts })) } }
  }),
  export: action('下载原始晨报和员工日报。', '', ({ c }) => {
    const d = daily(c)
    return saveText('公司晨报-' + d.today + '.md', d.output, [c.name, '包含任务名称、日报和待办。'])
  }),
  run: action('按计划编号立即执行一次，计入授权次数和费用。', 'id', ({ c, ports }, a) => {
    const s = c.duty?.ledger?.schedules?.find(s => s.id === a.id)
    if (!s) throw Error('请重新查询计划。')
    // An autonomous plan calls the models snapshotted at creation, which the
    // ledger row does not name, so it asks. Other plans are local extracts.
    return dutyAction(ports.request, { action: 'schedule', operation: 'preview', id: s.id, run: uid() },
      ['立即执行 · ' + s.title + ' · ' + s.id, s.mode === 'autonomous' ? '可能产生费用，消耗一次计划授权。' : '本机摘录'],
      s.mode === 'autonomous' ? undefined : 'local')
  }),
  digest: action('创建本地摘录计划。默认按工作动态，指定 text 则按固定材料。cadence 为 daily、weekly 或 workdays。time 为 HH:mm，周日为 0。',
    'name title goal time cadence weekday? text?', ({ c, ports }, a) => {
      const s = byName(c, a.name)
      const cadence = a.cadence
      const weekday = Number(a.weekday ?? '1')
      if (!isCadence(cadence) || !validClockTime(a.time) || !Number.isInteger(weekday) || weekday < 0 || weekday > 6 ||
        (cadence === 'weekly' && !a.weekday))
        throw Error('请核对时间与周期。')
      validateAccess(profileOf(s), 'private', 'extract')
      const plan = { title: a.title, time: a.time, cadence, weekday, prompt: a.goal, mode: a.text ? 'text' as const : 'activity' as const }
      return dutyAction(ports.request, { action: 'schedule', operation: 'create', id: uid(),
        input: extractScheduleInput({ id: s.id, role: s.role, profile: profileOf(s) }, plan, a.text, true) }, ['创建本地摘录计划 · ' + s.name + ' · ' + a.title, cadence + ' ' + (a.weekday ?? '') + ' ' + a.time, a.goal, a.text ?? '本公司工作动态'], 'local')
    }),
} }

const teams: BusinessModule = { id: 13, name: '团队协作', scope: '本机部门团队协作。本地摘录用 collaborate，指定 lead 主持人、names 逗号分隔的协作人、goal、原文 text 和 engine=extract，模型处理用 engine=model。roster 查主管与可选协作人。活动单 control 用 id 和 operation（stop 停止或 resume 恢复）。交付后可从 work_list 找到验收编号', actions: {
  roster: action('查询有权主持团队协作的主管及其可选协作人，列出近期协作单编号和状态。teams 是活动单，runs 是已结束的单。', '', ({ c }) =>
    ({ observation: { leads: supervisors(c).map(s => ({ name: s.name, workers: candidates(c, s).map(p => p.member.name) })),
      runs: c.m13?.runs.slice(0, 20).map(({ id, status, goal }) => ({ id, status, goal })),
      teams: c.duty?.ledger?.teams?.map(t => ({ id: t.id, state: t.status })) } })),
  collaborate: action('创建指定人员的协作单，支持部门流程。lead 为主持人，names 为其余协作者，用逗号分隔。text 或 file 办公文件编号或 attachment。engine 为本地摘录 extract 或计费 model，skills=yes 允许使用本地技能。',
    'lead names goal text? file? engine skills?', async (ctx, a) => {
      const { c, ports } = ctx
      const text = await material(ctx,{body:a.text, file:a.file},12000)
      if (a.engine !== 'extract' && a.engine !== 'model') throw Error('请指定协作方式。')
      const pool = a.names.split(/[,，、]/).map(name => byName(c, name.trim()).id)
      const ticket = teamTicket(c, { lead: byName(c, a.lead).id, pool, goal: a.goal,
        source: { name: '本次授权材料', id: uid(), text }, engine: a.engine, allowSkills: flag(a.skills), authorized: true })
      // A model team sends material to each member's own route, which one spend
      // bound cannot express, so it asks. A local extract team runs without a model.
      return dutyAction(ports.request, { action: 'team', operation: 'create', ticket },
        ['提交协作单 · ' + ticket.id, a.lead + ' · ' + a.names, a.engine + (flag(a.skills) ? ' · 允许技能' : ''), a.goal, text],
        a.engine === 'extract' ? 'local' : undefined)
    }),
  control: action('id 取自 activeTeams 或 roster 的 teams，operation 为 stop 停止或 resume 核准恢复。已结束的协作无法停止。中断时请本人先核账。', 'id operation', ({ c, ports }, a) => {
    const t = c.duty?.ledger?.teams?.find(t => t.id === a.id)
    const operation = a.operation
    if (!t || (operation !== 'resume' && operation !== 'stop')) throw Error('协作单或操作无效。')
    // Resuming states that the owner checked the bill. Stopping cannot be undone.
    return dutyAction(ports.request, { action: 'team', operation, id: t.id, confirmation: operation === 'resume' ? t.confirmation : undefined },
      [(operation === 'stop' ? '停止' : '已核对账单，恢复') + '协作 · ' + t.id, t.status], operation === 'resume' ? 'authority' : 'delete')
  }),
  rooms: action('列出会议室层的项目会议室：名称、布置、成员、绑定的目标项目和消息数。', '', ({ c }) =>
    ({ observation: projectRooms(c).map(r => ({ name: r.name, layout: roomLayouts[r.layout], color: roomColors[r.color],
      members: r.members.map(id => c.staff.find(s => s.id === id)?.name ?? id),
      project: c.goalProjects?.find(p => p.id === r.project)?.title ?? '', posts: r.posts.length })) })),
  room: action('管理项目会议室，name 为会议室名称。operation 为 create 新建（可选 layout 为 table、circle、pairs，color 为 oak、mint、sea、rose）、rename 改名为 to、join 拉入 names 中逗号分隔的员工、leave 移出 names、bind 绑定目标项目 project（填 none 解除，负责人须在组内）、message 以本人身份发言 text（本人看过原文后发出）、remove 删除会议室。每间最多 6 人。',
    'name operation to? names? project? text? layout? color?', ({ c, draft }, a) => {
      const find = () => {
        const room = projectRooms(c).find(r => r.name === a.name)
        if (!room) throw Error('没有这间会议室，请先用 rooms 查询。')
        return room
      }
      const people = () => {
        if (!a.names) throw Error('请提供员工姓名。')
        return a.names.split(/[,，、]/).map(name => byName(c, name.trim()))
      }
      switch (a.operation) {
        case 'create': {
          designRoom(c, '', { name: a.name, layout: a.layout ? key(roomLayouts, a.layout) : 'table',
            color: a.color ? key(roomColors, a.color) : 'oak', plants: true, board: true })
          return change(draft, '新建会议室 · ' + a.name, [], undefined, 'local')
        }
        case 'rename': {
          const room = find()
          if (!a.to) throw Error('请提供新名称。')
          designRoom(c, room.id, { name: a.to, layout: room.layout, color: room.color, plants: room.plants, board: room.board })
          return change(draft, '会议室改名 · ' + a.name + ' → ' + a.to, [], undefined, 'local')
        }
        case 'join':
        case 'leave': {
          const room = find()
          const group = people()
          for (const s of group) (a.operation === 'join' ? joinRoom : leaveRoom)(c, room.id, s.id)
          return change(draft, (a.operation === 'join' ? '拉入' : '移出') + '会议室 · ' + a.name + ' · ' +
            group.map(s => s.name).join('、'), [], undefined, 'local')
        }
        case 'bind': {
          const room = find()
          if (!a.project) throw Error('请提供目标项目名称，或填 none 解除。')
          bindProject(c, room.id, a.project === 'none' ? '' : findProject(c, a.project).id)
          return change(draft, (a.project === 'none' ? '解除会议室项目 · ' : '会议室绑定项目 · ') + a.name +
            (a.project === 'none' ? '' : ' · ' + a.project), [], undefined, 'local')
        }
        case 'message': {
          const room = find()
          if (!a.text) throw Error('请提供发言内容。')
          postRoom(c, room.id, room.revision, '', a.text)
          // No effect: the post speaks as the owner, but its words come from the
          // assistant's arguments, so the owner reads them before it is posted.
          return change(draft, '以你的身份在会议室发言 · ' + a.name, [a.text])
        }
        case 'remove': {
          const room = find()
          deleteRoom(c, room.id, room.revision)
          // The room's discussion goes with it.
          return change(draft, '删除会议室 · ' + a.name, [room.posts.length + ' 条消息一并删除'], undefined, 'delete')
        }
        default:
          throw Error('operation 可选 create、rename、join、leave、bind、message、remove。')
      }
    }),
} }

const hiring: BusinessModule = { id: 17, name: '人才管理', scope: '候选人面试、材料试岗与录用、职级、普通职业培训（不含培训室来访）', actions: {
  interview: action('面试与材料试岗。仅查回答可省略参数。需要试岗必须同时提供 goal 试岗任务和 text 原材料，返回各候选人的试岗结果。候选人尚未入职，不能派工。', 'goal? text?', (_, a) => {
    if (!!a.goal !== !!a.text) throw Error('试岗需目标和材料。')
    return { observation: roster.map(({ name, role, persona }) => ({ name, role, persona,
      answers: interviews.map(i => [i.question, i.answers[persona]]),
      trial: a.goal ? undefined : '尚未试岗。试岗请带 goal 和 text 再调用 interview，不向候选人派工。',
      result: a.goal ? trial(persona, a.goal, a.text) : undefined })) }
  }),
  onboard: action('按候选人原名录用，保留面试评分、风格，初始仅本地摘录。', 'candidate name role department rating manager?', ({ c, draft }, a) => {
    hire(c, roster.findIndex(r => r.name === a.candidate), { name: a.name, role: a.role, dept: a.department,
      boss: a.manager ? byName(c, a.manager).id : '', seat: freeSeats(c)[0]?.id ?? '', rating: positive(a.rating, 5) })
    return change(draft, '录用 · ' + a.name + ' · ' + a.role, [a.candidate + ' · ' + a.department + ' · ' + a.rating + '/5'], undefined, 'local')
  }),
  career: action('核对职级、在岗风格、成长、离职阻断和可用课程。', 'name', ({ c }, a) => {
    const s = byName(c, a.name)
    return { observation: { grade: grade(s), style: personality(s), career: career(c, s.id),
      blockers: blockers(c, s.id).length, courses: personalities } }
  }),
  train: action('一般职业培训。若员工正在楼层培训室来访，请查公司扩张的培训室活动。style 为 analyst 分析型、driver 执行型、careful 谨慎型、inventive 创意型。', 'name style', ({ c, draft }, a) => {
    const style = Object.keys(personalities).find((s): s is keyof typeof personalities => s === a.style)
    if (!style) throw Error('课程不存在，请填写课程的英文编号。')
    train(c, byName(c, a.name).id, style)
    return change(draft, '培训 · ' + a.name + ' · ' + personalities[style].name, [], undefined, 'local')
  }),
  promote: action('晋升一个职级，不增加其他工具授权。', 'name', ({ c, draft }, a) => {
    const s = byName(c, a.name)
    promote(c, s.id)
    // There is no demotion, and 主管/总监 grades make the employee eligible to lead and delegate.
    return change(draft, '晋升 · ' + s.name + ' · ' + grade(s), [], undefined, 'authority')
  }),
  profile: action('修改员工档案：to 改名（1 至 10 字，不能与他人重名），floor 设常驻楼层（1 为大厅，2 及以上为已启用的楼层）。部门、岗位、上级和模型用 employee_update，晋升用 promote。',
    'name to? floor?', ({ c, draft }, a) => {
      const s = byName(c, a.name)
      if (!a.to && !a.floor) throw Error('请指定要修改的姓名或常驻楼层。')
      // Same guard as the profile form.
      if (reserved(c, s.id) || c.tasks.some(t => (t.work?.plan || t.work?.delegation) && occupiedBy(t, s.id)))
        throw Error('请先结束该员工的协作项目。')
      const notes: string[] = []
      if (a.to) {
        const to = a.to.trim()
        if (!to || [...to].length > 10 || /[\r\n\t]/.test(to)) throw Error('员工姓名为 1 至 10 字。')
        if (c.staff.some(p => p.id !== s.id && p.name === to) || c.m17?.departed.some(p => p.name === to))
          throw Error('已有同名员工，请换个名字。')
        s.name = to
        notes.push('改名为 ' + to)
      }
      if (a.floor) {
        const level = positive(a.floor, 99)
        assignFloor(c, s.id, level)
        notes.push('常驻 ' + level + 'F')
      }
      return change(draft, '档案 · ' + a.name + ' · ' + notes.join('，'), [], undefined, 'local')
    }),
} }

const meetings: BusinessModule = { id: 16, name: '智能会议', scope: '议题意见、提案发言、会议决议转任务、下载原始会议纪要、删除会议', actions: {
  comment: action('按本人原意为指定议题补充意见。', 'title topic note', ({ c, draft }, a) => {
    const m = meetingByTitle(c, a.title)
    interject(m, m.issues.findIndex(i => i.title === a.topic), a.note)
    return change(draft, '会议意见 · ' + m.title + ' · ' + a.topic, [a.note], undefined, 'local')
  }),
  speak: action('邀请一名参会人员按议题、立场和已有发言调用模型。stance 可选提案、反驳、回应、补充。', 'title topic name? stance?', ({ c, ports }, a) => {
    const m = meetingByTitle(c, a.title)
    const who = a.name ? byName(c, a.name).id : undefined
    const stance = stances.find(k => k === a.stance)
    if (a.stance && !stance) throw Error('立场无效。')
    const i = m.issues.findIndex(t => t.title === a.topic)
    const turn = beginTurn(structuredClone(c), m.id, i, 'model', who, stance)
    const s = c.staff.find(s => s.id === turn.by)!
    // One reply call on the speaker's route, billed to the meeting.
    const route = gateway(s)?.model
    return { observation: { staged: true, speaker: s.name }, preview: ['会议发言 · ' + m.title + ' · ' + s.name,
      '将向该员工模型提交，消耗一次授权', turn.prompt, turn.source],
      effect: route ? 'spend' : undefined, spend: route ? { route, turns: 1, target: m.id } : undefined,
      execute: async active => {
      if (!ports.write(next => {
        const now = beginTurn(next, m.id, i, 'model', turn.by, turn.kind)
        if (JSON.stringify(now) !== JSON.stringify(turn)) throw Error('发言范围已变化。')
      })) throw Error('会议授权未保存。')
      const body = await ports.decide(turn.by, turn.prompt, turn.source, active, 'reply', m.id)
      active.throwIfAborted()
      if (!ports.current() || !ports.write(next => finishTurn(next, turn, body))) throw Error('发言结果未保存。')
      return s.name + ' · ' + body.slice(0, 900)
    } }
  }),
  assign: action('按已有员工发言作出决议并交付原会议单。承办人需有本地摘录权限，name 是参会员工姓名，note 是决议，format 为执行清单、风险核查单或决议简报。', 'title topic name note format due?', ({ c, draft }, a) => {
    const m = meetingByTitle(c, a.title)
    const format = formats.find(f => f === a.format)
    if (!format) throw Error('交付格式无效。')
    const id = decide(c, m.id, m.issues.findIndex(t => t.title === a.topic), a.note,
      { owner: byName(c, a.name).id, due: a.due ?? '', format })
    // Same as closing a topic in meeting_manage: it cannot be reopened.
    return change(draft, '决议交付 · ' + m.title + ' · ' + a.name, [a.topic, a.note, format, a.due ?? '期限未指定'], { id }, 'delete')
  }),
  minutes: action('下载指定会议纪要，材料不转给管理模型。', 'title', ({ c }, a) =>
    saveText(a.title + '.md', minutes(meetingByTitle(c, a.title)), [a.title])),
  remove: action('删除会议，保留已派工作。', 'title', ({ c, draft }, a) => {
    const m = meetingByTitle(c, a.title)
    c.m16!.meetings = c.m16!.meetings.filter(item => item.id !== m.id)
    return change(draft, '永久移除会议 · ' + m.title, ['保留已派任务'], undefined, 'delete')
  }),
} }

const finance: BusinessModule = { id: 19, name: '经营分析', scope: '收支关联和报表', actions: {
  summary: action('经营概览、绩效与收支关联编号，period 为 today、week、month 或 all。单位为百万分之一美元。', 'period?', ({ c }, a) => {
    const r = report(c, period(a.period))
    return { observation: { from: r.from, to: r.to, passed: r.passed, returns: r.returnCount, average: r.average, roi: r.roi,
      net: r.net, revenue: r.revenue, expenses: r.expenses, actual: r.actual, estimated: r.estimated, unknown: r.unknown,
      links: [...r.links].slice(0, 30), people: r.personnel.slice(0, 30) } }
  }),
  link: action('按原凭证登记收支。target 须从本模块 summary 的 links 里核对，每项依次是编号和标题。只传编号，不可猜测。day 用当地 YYYY-MM-DD，amount 为美元小数，kind 为 income 或 expense。', 'target amount day note kind', ({ c, draft }, a) => {
    const kind = a.kind
    if (kind !== 'income' && kind !== 'expense') throw Error('收支类别无效。')
    const amount = amountOf(a.amount)
    if (!report(c, 'all').links.has(a.target)) throw Error('未找到目标，请从经营概览 links 核实工作编号。')
    const id = record(c, { target: a.target, kind, amount, day: a.day, note: a.note }, true)
    // Bookkeeping stays with the owner.
    return change(draft, '登记' + (kind === 'income' ? '收入' : '支出') + ' · ' + money(amount), [a.target, a.day, a.note], { id }, 'authority')
  }),
  export: action('导出经营报告 CSV，period 为 today、week、month 或 all。', 'period?', ({ c }, a) =>
    saveText('经营报告.csv', csv(report(c, period(a.period)), c.name), [c.name, period(a.period)])),
  bill: action('为已结束且调用过模型的一次执行登记服务商的实际账单。id 为执行编号，可从 business_report 或 work_list 核对；usd 为美元，可含 6 位小数。',
    'id usd', ({ c, ports }, a) => {
      const r = c.duty?.ledger?.jobs.find(j => j.id === a.id)
      if (!r || !r.called || !['done', 'needsInput', 'uncertain', 'cancelled', 'failed'].includes(r.status))
        throw Error('只能为已结束且调用过模型的执行登记账单。')
      const usd = a.usd.trim() === '0' ? 0 : amountOf(a.usd)
      if (!usd && a.usd.trim() !== '0') throw Error('请核对美元金额。')
      // Bookkeeping stays with the owner.
      return dutyAction(ports.request, { action: 'bill', id: r.id, usd },
        ['登记实际账单 · ' + r.name + ' · ' + money(usd), '执行编号 ' + r.id], 'authority')
    }),
} }

const scheduling: BusinessModule = { id: 35, name: '自主调度', scope: '巡检、待办排序、部门摘录', actions: {
  priorities: action('查待办和调度记录，focus 为 urgent、due、review。', 'focus?', ({ c }, a) =>
    ({ observation: { items: scan(c, focus(a.focus)).slice(0, 25), receipts: c.m35?.receipts.map(r => r.id) } })),
  watch: action('给有本地摘录权限的员工创建异常巡检，每天服务端当地 time 执行。', 'name time', ({ c, ports }, a) => {
    const s = byName(c, a.name)
    if (c.duty?.ledger?.schedules?.some(p => p.mode === 'watch' && p.owner === s.id)) throw Error('已有巡检，请核对原计划。')
    return dutyAction(ports.request, watchOrder(c, s.id, a.time, uid(), true), [s.name + ' · 每天 ' + a.time + ' 巡检值班异常'], 'local')
  }),
  schedule: action('给指定主管创建一单本地摘录调度。用原始材料 text 与目标 goal，或指定 1 至 4 个待办编号 ids，逗号分隔。focus 可选 urgent、due、review。默认仅本部门，跨部门需 cross=yes。', 'name focus? ids? cross? goal? text?', ({ c, draft, ports }, a) => {
    if (!!a.ids === !!a.text || !!a.goal !== !!a.text) throw Error('请指定待办或目标和材料。')
    const input: import('../../../../../shared/domain/employees/scheduling').Brief = { focus: focus(a.focus), selected: a.ids?.split(',') ?? [], lead: byName(c, a.name).id,
      cross: flag(a.cross), notes: a.text ? { name: '本次调度', goal: a.goal, text: a.text } : undefined }
    const plan = propose(c, input)
    const ticket = authorize(c, input, plan, true)
    change(draft, '登记调度 · ' + ticket.id, [], undefined, 'local')
    return dutyAction(ports.request, { action: 'team', operation: 'create', ticket },
      ['本地调度 · ' + a.name + ' · ' + ticket.id, plan.order.goal, plan.order.source.text, input.cross ? '允许跨部门' : '仅本部门'], 'local')
  }),
} }

export const management = [operations, teams, meetings, hiring, finance, scheduling]
