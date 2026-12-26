import { type Appearance, validAppearance } from '../../../shared/domain/office/appearance'
import {
  type Company,
  type Staff,
  canManage,
  log,
  newItem,
  uid,
} from '../../../shared/domain/office/model'
import { type OfficeFormMode } from './routes'
import {
  type Persona,
  type grades,
  occupiedBy,
  personality,
} from '../../../shared/domain/office/people'
import { onboard } from '../../../shared/domain/office/talent'
import { assignFloor } from '../../../shared/domain/office/expansion'
import { defaults } from '../../../shared/domain/employees/agent'
import { reserved } from '../../../shared/domain/collaboration/project'

function assertEditable(x: Company, id: string) {
  if (
    reserved(x, id) ||
    x.tasks.some((t) => (t.work?.plan || t.work?.delegation) && occupiedBy(t, id))
  )
    throw Error('请先结束该员工的协作项目')
}

export function changeAppearance(x: Company, id: string, value: Appearance) {
  const person = x.staff.find((e) => e.id === id)
  if (!person) throw Error('员工已变化，请重新打开档案。')
  assertEditable(x, id)
  if (!validAppearance(value)) throw Error('员工外观无效，请重新选择。')
  person.appearance = structuredClone(value)
  log(x, '更新了' + person.name + '的形象')
}

type OfficeCommand = {
  modal: OfficeFormMode
  val: (name: string) => string
  employee: string
  selected: string
  look: number
  appearance?: Appearance | null
}
export type OfficeResult =
  | { kind: 'staff'; id: string; message: string }
  | { kind: 'team' }
  | { kind: 'removed'; selected: string }

// The only output of this function is an edit to the caller's draft and a
// description of the UI transition to apply once that draft has committed.
export function applyOfficeCommand(x: Company, command: OfficeCommand): OfficeResult {
  const { modal, val, employee, selected, look } = command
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
    assertEditable(x, id)
    const appearance =
      command.appearance === undefined && x.staff[previous]?.look === look
        ? x.staff[previous]?.appearance
        : command.appearance
    if (appearance != null && !validAppearance(appearance))
      throw Error('员工外观无效，请重新选择。')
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
      agent: previous < 0 ? defaults() : x.staff[previous].agent,
      pluginIdentity: x.staff[previous]?.pluginIdentity,
      memory: x.staff.find((y) => y.id === id)?.memory,
    }
    if (appearance) person.appearance = structuredClone(appearance)
    person.persona = personality(person)

    if (modal === 'edit') {
      if (x.staff[previous].dept !== person.dept || x.staff[previous].role !== person.role)
        x.hiring = x.hiring?.filter((rule) => rule.supervisor !== person.id)
      x.staff[previous] = person
      log(x, '更新了' + name + '的档案')
    } else onboard(x, person, '')
    if (val('officeLevel')) assignFloor(x, id, Number(val('officeLevel')))

    return {
      kind: 'staff',
      id,
      message: modal === 'edit' ? '员工档案已保存' : '欢迎 ' + name + ' 入职',
    }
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
