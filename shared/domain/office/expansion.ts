import type { Company } from './model'
import { validProjectRooms, type ProjectRoom } from './projectRooms'
import { log } from './journal'

export const themes = {
  oak: { name: '暖木', floor: '#f2dbb9', wall: '#fff6dd', trim: '#b07345', accent: '#2d6956' },
  tea: { name: '茶山', floor: '#d8e6c9', wall: '#c1d7b1', trim: '#6e926d', accent: '#246452' },
  sea: { name: '潮汐', floor: '#d2e6eb', wall: '#cee0f2', trim: '#59869c', accent: '#1c5784' },
  rose: { name: '陶土', floor: '#f0c8af', wall: '#ffe5d8', trim: '#c6816d', accent: '#913f36' },
} as const

export const facilities = {
  training: { title: '培训室', use: '调整员工工作风格', next: '人才管理', module: 17 },
  library: { title: '图书馆', use: '按员工权限查阅原文', next: '企业知识库', module: 15 },
  server: { title: '机房', use: '核对模型和工具权限', next: '技能市场', module: 14 },
  empty: { title: '待规划', use: '选择用途来启用这间房', next: '', module: 0 },
} as const
export type Theme = keyof typeof themes
export type Facility = keyof typeof facilities
export type Room = { kind: Facility; visitors: string[] }
export type Floor = { name: string; theme: Theme; rooms: Room[]; residents?: string[] }
// 1F always belongs to the office editor. The index of an annex is its level minus two.
export type M21Data = { ground: Theme; floors: Floor[]; projectRooms?: ProjectRoom[] }
export const capacity = 3
export const maxLevel = 8

function shape(obj: unknown, keys: string[]) {
  return (
    !!obj &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length &&
    keys.every((key) => Object.hasOwn(obj, key))
  )
}
const validName = (v: string) =>
  typeof v === 'string' &&
  v === v.trim() &&
  v.length > 0 &&
  v.length <= 16 &&
  !/[\u0000-\u001f\u007f]/.test(v)
const isTheme = (v: unknown): v is Theme => typeof v === 'string' && Object.hasOwn(themes, v)
const isKind = (v: unknown): v is Facility => typeof v === 'string' && Object.hasOwn(facilities, v)

export function validM21(data: unknown, c: Company) {
  const state = data as M21Data
  if (
    !(shape(state, ['ground', 'floors']) || shape(state, ['ground', 'floors', 'projectRooms'])) ||
    ('projectRooms' in state && (!state.projectRooms || !validProjectRooms(c, state.projectRooms))) ||
    !isTheme(state.ground) ||
    !Array.isArray(state.floors) ||
    state.floors.length >= maxLevel
  )
    return false
  const available = new Set(c.staff.map((staff) => staff.id))
  const unassigned = new Set(available)
  for (const f of state.floors) {
    if (
      !(shape(f, ['name', 'theme', 'rooms']) || shape(f, ['name', 'theme', 'rooms', 'residents'])) ||
      !validName(f.name) ||
      !isTheme(f.theme) ||
      !Array.isArray(f.rooms) ||
      f.rooms.length !== 4
    )
      return false
    if ('residents' in f && (!Array.isArray(f.residents) || f.residents.some(id => !unassigned.delete(id))))
      return false
    for (const r of f.rooms) {
      if (
        !shape(r, ['kind', 'visitors']) ||
        !isKind(r.kind) ||
        !Array.isArray(r.visitors) ||
        r.visitors.length > (r.kind === 'empty' ? 0 : capacity)
      )
        return false
      for (const id of r.visitors) if (!available.delete(id)) return false
    }
  }
  return true
}

export function groundTheme(c: Company): { floor: string; wall: string } | undefined {
  const key = c.m21?.ground
  if (!isTheme(key) || key === 'oak') return
  const { floor, wall } = themes[key]
  return { floor, wall }
}

function data(c: Company): M21Data {
  return (c.m21 ??= { ground: 'oak', floors: [] })
}

function annex(c: Company, level: number) {
  const floor = c.m21?.floors[level - 2]
  if (!floor || !Number.isInteger(level)) throw Error('请先选择已启用的楼层')
  return floor
}

function roomAt(c: Company, level: number, slot: number) {
  const room = annex(c, level).rooms[slot]
  if (!room || !Number.isInteger(slot)) throw Error('请选择图中的房间')
  return room
}

export function addFloor(c: Company): number {
  const { floors } = data(c)
  const level = floors.length + 2
  if (level > maxLevel) throw Error('目前最多开放八层')
  const kinds: Facility[] = ['training', 'library', 'server', 'empty']
  floors.push({
    name: level === 2 ? '研习中心' : '新楼层',
    theme: (['tea', 'sea', 'rose', 'oak'] as const)[floors.length % 4],
    rooms: kinds.map((kind) => ({ kind, visitors: [] })),
  })
  log(c, '已启用 ' + level + 'F · 培训室、图书馆和机房')
  return level
}

export function renameFloor(c: Company, level: number, name: string) {
  const value = name.trim()
  if (!validName(value)) throw Error('楼层名称须为 1 至 16 个字符')
  annex(c, level).name = value
}

export function decorate(c: Company, level: number, key: Theme) {
  if (!isTheme(key)) throw Error('请选择可用的装修主题')
  if (level === 1) data(c).ground = key
  else annex(c, level).theme = key
}

export function removeTop(c: Company, level: number) {
  const floor = annex(c, level)
  if (level !== data(c).floors.length + 1) throw Error('只能关闭最顶层')
  if (floor.rooms.some((r) => r.visitors.length)) throw Error('请先结束本层所有来访')
  if (floor.residents?.length) throw Error('请先为本层常驻员工更换办公楼层')
  data(c).floors.pop()
  log(c, '已关闭 ' + level + 'F · ' + floor.name)
}

export function fitRoom(c: Company, level: number, slot: number, kind: Facility) {
  const room = roomAt(c, level, slot)
  if (!isKind(kind)) throw Error('请选择房间用途')
  if (room.visitors.length) throw Error('请先结束房间内的来访')
  room.kind = kind
}

export function visiting(c: Company, owner: string) {
  for (const [i, floor] of (c.m21?.floors ?? []).entries()) {
    const slot = floor.rooms.findIndex((room) => room.visitors.includes(owner))
    if (slot >= 0) return { level: i + 2, slot }
  }
}

export function workLevel(c: Company, owner: string) {
  const i = c.m21?.floors.findIndex(f => f.residents?.includes(owner)) ?? -1
  return i + 2
}

export function staffLevel(c: Company, owner: string) {
  return visiting(c, owner)?.level ?? workLevel(c, owner)
}

export function releaseFloor(c: Company, owner: string) {
  const previous = workLevel(c, owner)
  if (previous === 1) return
  const old = annex(c, previous)
  old.residents = old.residents?.filter(id => id !== owner)
  if (!old.residents?.length) delete old.residents
}

// A floor assignment does not change the employee's seat id, authority or current visit.
export function assignFloor(c: Company, owner: string, level: number) {
  const person = c.staff.find(s => s.id === owner)
  if (!person) throw Error('请重新选择在职员工')
  const destination = level === 1 ? undefined : annex(c, level)
  const previous = workLevel(c, owner)
  if (previous === level) return
  releaseFloor(c, owner)
  if (destination) (destination.residents ??= []).push(owner)
  log(c, person.name + ' · 常驻楼层调整至 ' + level + 'F')
}

function logVisit(c: Company, owner: string, level: number, slot: number, action: string) {
  const name = c.staff.find((s) => s.id === owner)?.name ?? owner
  const room = facilities[roomAt(c, level, slot).kind].title
  log(c, name + ' · ' + action + ' · ' + level + 'F ' + 'ABCD'[slot] + ' ' + room)
}

export function beginFloorVisit(c: Company, level: number, slot: number, owner: string) {
  const room = roomAt(c, level, slot)
  if (room.kind === 'empty') throw Error('请先设置房间用途')
  if (!c.staff.some((s) => s.id === owner)) throw Error('请重新选择在职员工')
  if (visiting(c, owner)) throw Error('该员工已在楼上，请先结束原来访')
  if (room.visitors.length >= capacity) throw Error('房间已满')
  room.visitors.push(owner)
  logVisit(c, owner, level, slot, '登记来访')
}

// Visits reserve a room seat only. They confer no permissions and never move a 1F desk.
export function endFloorVisit(c: Company, owner: string) {
  const location = visiting(c, owner)
  if (!location) return
  const room = roomAt(c, location.level, location.slot)
  room.visitors.splice(room.visitors.indexOf(owner), 1)
  logVisit(c, owner, location.level, location.slot, '结束来访')
}
