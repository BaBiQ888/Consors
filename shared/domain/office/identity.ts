import type { Company, Save, Item } from './model'
import { uid } from './journal'

export const decor = {
  desk: '工位',
  plant: '绿植',
  lamp: '落地灯',
  stool: '软墩',
  sofa: '沙发',
  shelf: '书柜',
}
export const hues = ['#ee9960', '#658e73', '#6794bc', '#dd7772', '#9687c4', '#d4a044']
export const lookNames = ['橘子', '青松', '晴空', '珊瑚', '紫藤', '琥珀']
export const makeCompany = (name: string, template: boolean): Company => {
  const id = uid()
  const depts = template ? ['总经办', '内容部', '设计部'] : []
  const items: Item[] = [
    [-2, -0.65],
    [1.5, -0.65],
    [-2, 2.55],
    [1.5, 2.55],
  ]
    .slice(0, template ? 4 : 2)
    .map(([x, z], i) => ({ id: 'D' + (i + 1), kind: 'desk', x, z }))
  const staff = template
    ? ['小满', '林夏', '阿言', '阿禾'].map((name, i) => ({
        id: uid(),
        name,
        role: ['CEO 秘书', '内容主管', '内容编辑', '视觉设计师'][i],
        dept: depts[[0, 1, 1, 2][i]],
        boss: '',
        look: i,
        seat: items[i].id,
      }))
    : []
  if (template) staff[2].boss = staff[1].id
  return {
    id,
    name,
    staff,
    depts,
    items,
    tasks: [],
    events: [
      {
        time: Date.now(),
        text: template ? '团队已就位，四位成员加入工作室' : '新公司开业，准备组建团队',
      },
    ],
  }
}
export const firstSave = (): Save => {
  const c = makeCompany('小满工作室', true)
  return { active: c.id, companies: [c] }
}
export function canManage(c: Company, employee: string, manager: string) {
  const seen = new Set([employee])
  while (manager) {
    if (seen.has(manager)) return false
    seen.add(manager)
    const p = c.staff.find((e) => e.id === manager)
    if (!p) return false
    manager = p.boss
  }
  return true
}
