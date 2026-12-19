import {
  type Company,
  type Staff,
  addTask,
  canManage,
  log,
  newItem,
  transition,
  uid,
} from '../../../shared/domain/office/model'
import { type Dialog } from './routes'
import { type Persona, type grades, occupiedBy, personality } from '../../../shared/domain/office/people'
import { reserved } from '../../../shared/domain/collaboration/project'

type OfficeCommand = {
  modal: Dialog | null
  val: (name: string) => string
  employee: string
  task: string
  selected: string
  assignTo: string
  look: number
}
export type OfficeResult =
  | { kind: 'staff'; id: string; message: string }
  | { kind: 'task'; id: string }
  | { kind: 'team' | 'projects' }
  | { kind: 'removed'; selected: string }

// The only output of this function is an edit to the caller's draft and a
// description of the UI transition to apply once that draft has committed.
export function applyOfficeCommand(x: Company, command: OfficeCommand): OfficeResult {
  const { modal, val, employee, task, selected, assignTo, look } = command
  const name = val('name')
  if (modal === 'department') {
    if (x.depts.includes(name)) throw Error('已有同名部门')
    x.depts.push(name)
    log(x, '成立了' + name)

    return { kind: 'team' }
  } else if (modal === 'hire' || modal === 'edit') {
    const id = modal === 'edit' ? employee : uid()

    const previous = x.staff.findIndex((s) => s.id === id)
    if (modal === 'edit' && previous < 0) throw Error('员工已变化，请重新打开档案。')
    if (
      reserved(x, id) ||
      x.tasks.some((t) => (t.work?.plan || t.work?.delegation) && occupiedBy(t, id))
    )
      throw Error('请先结束该员工的协作项目')
    if (!val('role')) throw Error('请填写职位')
    if (x.staff.some((y) => y.name === name && y.id !== id)) throw Error('已有同名员工，请换个名字')
    let dept = val('dept')
    if (!dept && x.depts.length === 0) {
      dept = '总经办'
      x.depts.push(dept)
    }
    let seat = val('seat')
    if (!seat) {
      const next = newItem(x.items, 'desk', x.layout, dept)
      seat = next.id
      x.items.push(next)
    }

    if (!x.items.some((i) => i.kind === 'desk' && i.id === seat))
      throw Error('工位已变化，请重新选择。')
    if (x.staff.some((y) => y.seat === seat && y.id !== id)) throw Error('这个座位已有人使用')
    const boss = val('boss')
    if (!canManage(x, id, boss)) throw Error('汇报关系不能成环')
    const person: Staff = {
      id,
      name,
      dept,
      role: val('role'),
      boss,
      seat,
      look,
      grade: val('grade') as (typeof grades)[number],
      persona: (val('persona') || undefined) as Persona | undefined,
      agent: x.staff.find((y) => y.id === id)?.agent,
      memory: x.staff.find((y) => y.id === id)?.memory,
    }
    person.persona = personality(person)

    if (modal === 'edit') x.staff[previous] = person
    else x.staff.push(person)
    log(x, modal === 'edit' ? '更新了' + name + '的档案' : name + ' 加入了' + dept)

    return {
      kind: 'staff',
      id,
      message: modal === 'edit' ? '员工档案已保存' : '欢迎 ' + name + ' 入职',
    }
  } else if (modal === 'assign') {
    const title = val('title'),
      id = addTask(x, assignTo, title, Date.now())
    log(x, '已向' + x.staff.find((y) => y.id === assignTo)!.name + '派发「' + title + '」')

    return { kind: 'task', id }
  }
  if (modal === 'cancel') {
    const current = x.tasks.find((t) => t.id === task)
    if (!current) throw Error('任务已变化，请重新打开。')
    transition(x, current, 'cancel', Date.now())
    log(x, '取消了「' + current.title + '」')
    return { kind: 'projects' }
  }
  if (modal === 'remove') {
    if (!x.items.some((i) => i.id === selected) || x.staff.some((s) => s.seat === selected))
      throw Error('家具已变化或工位已有员工，请重新选择。')
    x.items = x.items.filter((i) => i.id !== selected)
    return { kind: 'removed', selected: x.items[0]?.id || '' }
  }
  throw Error('请选择有效的操作。')
}

export function commitOfficeCommand(
  commit: (edit: (company: Company) => void) => boolean,
  edit: (draft: Company) => OfficeResult,
  publish: (result: OfficeResult) => void,
) {
  let result: OfficeResult | undefined
  if (
    !commit((draft) => {
      result = edit(draft)
    }) ||
    !result
  )
    return false
  publish(result)
  return true
}
