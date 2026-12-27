import type { Company } from '../../../../../shared/domain/office/model'
import { taskMaterialId } from '../../../../../shared/domain/projects/documents'
import { remember } from '../../../../../shared/domain/knowledge/library'
import { changes, deliveries, record, replay, suggest, transfer } from '../../../../../shared/domain/projects/retrospective'
import { attachRoutine, checkStep, current, disableRoutine, saveRoutine } from '../../../../../shared/domain/projects/procedures'
import { byName } from '../companyTools'
import { action, change, type BusinessModule } from './contracts'
import { show } from './resourceSupport'
import { positive, saveText } from './projectSupport'

function delivery(c: Company, a: Record<string, string>) {
  const row = deliveries(c).find(r => r.kind === a.kind &&
    (r.id === a.id || (r.kind === 'task' && taskMaterialId(r) === a.id)))
  if (!row) throw Error('未找到本公司当前交付。')
  return row
}
function recap(c: Company, id: string) {
  const item = c.m26?.entries.find(e => e.id === id)
  if (!item) throw Error('未找到复盘记录。')
  return item
}
function reference(a: Record<string, string>) {
  return { id: a.id, version: positive(a.version) }
}
const retrospectives: BusinessModule = {
  id: 26, name: '工作复盘', related: [27],
  scope: '本机工作单与文章的复盘。list 同时列出有交付的工作单和文章，含 kind、id、version、所属部门和最近复盘编号 previous。hasMore 为 false 时已到末页。replay 按 kind 和交付项 id 看事件，detail 另填 position 看原始依据。保存已验收工作单的复盘用 record，需 kind=task、工作单 id、当前 version、复盘名 name、改进意见 note 和每行一步的 steps。export 下载或 transfer 转交用复盘编号，转为流程另填 department',
  actions: {
    list: action('列出有交付的本地工作单、文章项目和最近复盘编号，page 从 1 开始，每页 20 份。', 'page?', ({ c }, a) => {
      const offset = (positive(a.page ?? '1') - 1) * 20
      const rows = deliveries(c)
      const owners = new Map(c.tasks.map(t=>[t.id,t.owner]))
      const departments = new Map(c.staff.map(s=>[s.id,s.dept]))
      return { observation: { total: rows.length, page: offset / 20 + 1, hasMore: offset + 20 < rows.length,
        items: rows.slice(offset, offset + 20).map(row => ({
          ...row, department: row.kind === 'task' ? departments.get(owners.get(row.id) ?? '') : undefined,
          previous: c.m26?.entries.find(e => e.target === row.id)?.id,
        })) } }
    }),
    replay: action('回看工作单 task 或文章 project 的分工与版本变化。page 从 1 开始，按时间每页 20 个事件。', 'kind id page?', ({ c }, a) => {
      const row = delivery(c, a)
      const result = replay(c, row)
      const start = (positive(a.page ?? '1') - 1) * 20
      return { observation: { ...row, members: result.members, revisions: result.revisions,
        events: result.events.slice(start, start + 20).map(e => ({
          at: e.at, actor: e.actor, label: e.label, edits: changes(e).length })),
        count: result.events.length, suggested: suggest(row, result.revisions).steps,
        history: c.m26?.entries.filter(e => e.target === a.id).map(e => ({
          id: e.id, name: e.name, version: e.version, at: e.at })) ?? [] } }
    }),
    detail: action('按事件序号 position（从 1 起），向本人展示原始依据、正文和行差异，不发给模型。', 'kind id position', ({ c }, a) => {
      const row = delivery(c, a)
      const { events } = replay(c, row)
      const event = events[positive(a.position, events.length) - 1]
      return show('仅本人查看 · ' + row.title + ' · ' + event.label,
        [event.actor, event.source, event.detail, event.body, ...changes(event)].filter(Boolean).join('\n'))
    }),
    record: action('保存已验收版本的复盘，kind 为 task 或 project，有最近复盘时必填 previous。steps 为每行一步的清单。',
      'kind id version previous? name note steps', ({ c, draft }, a) => {
        const row = delivery(c, a)
        if (row.version !== positive(a.version)) throw Error('当前验收版本已变化。')
        const entry = record(c, row, { name: a.name, note: a.note, steps: a.steps.split('\n').map(s => s.trim()) }, a.previous ?? '')
        return change(draft, '复盘 · ' + row.title + ' V' + row.version, [a.name, a.note, a.steps],
          { id: entry.id, staged: true, version: entry.version, name: entry.name, stepCount: entry.steps.length }, 'local')
      }),
    transfer: action('按复盘 id 转交。填 department 保存部门流程，仅含步骤。填 owner 收录本机知识，含改进意见。二选一。', 'id department? owner?', ({ c, draft }, a) => {
      if (!!a.department === !!a.owner) throw Error('请明确唯一转交目标。')
      const entry = recap(c, a.id)
      const data = transfer(entry, a.department ? 27 : 15)
      const result = a.department ? saveRoutine(c, { ...data, dept: a.department }) : {
        id: remember(c, { ...data, origin: '工作台', audience: { kind: 'employee', id: byName(c, a.owner).id } }),
      }
      return change(draft, (a.department ? '保存部门流程 · ' + a.department : '收录本机知识 · ' + a.owner) +
        ' · ' + data.name, [data.text], result, 'local')
    }),
    export: action('按复盘编号下载改进意见和验收步骤。', 'id', ({ c }, a) => {
      const data = transfer(recap(c, a.id), 15)
      return saveText(data.name, data.text, [data.text])
    }),
  },
}

const procedures: BusinessModule = {
  id: 27, name: '部门流程', related: [26],
  scope: '已有工作单的流程自查用 check。list 按 department 查流程 id 和当前 version。inspect 查看指定版步骤和关联工作单 task。attach 将流程 id、version 绑定到工作复盘 list 返回的本地工作单 task，check 勾选只填 task、step 序号和 state=done，不改部门或流程。save 修订需 id、version、department、name 和完整 steps。每行一步，不加编号。追加步骤应保留已有步骤原文。disable 停用指定 id 和 version',
  actions: {
    list: action('按部门查询流程及状态，含已停用流程。', 'department?', ({ c }, a) =>
      ({ observation: (c.m27?.routines ?? []).filter(r => !a.department || r.dept === a.department)
        .map(r => ({ ...current(r), name: r.versions.at(-1)?.name, department: r.dept, disabled: r.disabled })) })),
    inspect: action('按流程编号核对指定版的步骤及关联工作单自查情况。', 'id version', ({ c }, a) => {
      const ref = reference(a)
      const routine = c.m27?.routines.find(r => r.id === ref.id)
      const revision = routine?.versions[ref.version - 1]
      if (!revision) throw Error('未找到指定版本。')
      return { observation: { ...revision, disabled: routine?.disabled,
        tasks: c.m27?.links.filter(x => x.id === ref.id && x.version === ref.version)
          .map(x => ({ task: x.task, checked: x.checked.map(i => i + 1) })) } }
    }),
    save: action('新建部门流程或填写 id、version 在当前版追加修订。steps 每行一步。', 'department name steps id? version?', ({ c, draft }, a) => {
      if (!!a.id !== !!a.version) throw Error('修订须同时提供流程编号和当前版号。')
      const ref = saveRoutine(c, { dept: a.department, name: a.name, text: a.steps }, a.id ? reference(a) : undefined)
      return change(draft, '保存流程 · ' + a.department + ' / ' + a.name + ' V' + ref.version, [a.steps], ref, 'local')
    }),
    disable: action('停用流程，旧单清单不变。', 'id version', ({ c, draft }, a) => {
      const ref = reference(a)
      disableRoutine(c, ref)
      const row = c.m27!.routines.find(r => r.id === ref.id)!
      return change(draft, '停用流程 · ' + row.dept + ' / ' + row.versions.at(-1)!.name + ' V' + ref.version, [], undefined, 'local')
    }),
    attach: action('将当前流程绑定到同部门主管的本地团队协作交付工作单 task。', 'id version task', ({ c, draft }, a) => {
      const ref = reference(a)
      const task = c.tasks.find(t=>taskMaterialId(t)===a.task)?.id ?? a.task
      attachRoutine(c, ref, task)
      return change(draft, '绑定自查清单 · ' + ref.id + ' V' + ref.version + ' · 工作单 ' + task, [], undefined, 'local')
    }),
    check: action('对单份工作单清单勾选或撤销，step 从 1 起，state 为 done 或 open。', 'task step state', ({ c, draft }, a) => {
      if (!['done', 'open'].includes(a.state)) throw Error('请明确自查状态。')
      const index = positive(a.step) - 1
      const task = c.tasks.find(t=>taskMaterialId(t)===a.task)?.id ?? a.task
      checkStep(c, task, index, a.state === 'done')
      const link = c.m27!.links.find(l => l.task === task)!
      const step = c.m27!.routines.find(r => r.id === link.id)!.versions[link.version - 1].steps[index]
      return change(draft, (a.state === 'done' ? '勾选' : '撤销') + '自查 · ' + task + ' · 第 ' + a.step + ' 步', [step], undefined, 'local')
    }),
  },
}
export const projectProcedures = [retrospectives, procedures]
