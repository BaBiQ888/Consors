import type { Company } from './model'
import { uid, staffRecord } from './journal'

export const roomLayouts = { table: '长桌', circle: '围坐', pairs: '分组' }
export const roomColors = { oak: '暖木', mint: '松绿', sea: '海蓝', rose: '陶土' }
export type RoomDesign = {
  name: string
  layout: keyof typeof roomLayouts
  color: keyof typeof roomColors
  plants: boolean
  board: boolean
}
export type RoomPost = { by: string; name: string; text: string; time: number }
export type ProjectRoom = RoomDesign & {
  id: string
  members: string[]
  project: string
  posts: RoomPost[]
  sharedFrom: number
  revision: number
}
export const roomCapacity = 6
export const roomLimit = 64
export const postLimit = 200

function emptyRoom(id: string, name: string): ProjectRoom {
  return { id, name, layout: 'table', color: 'oak', plants: true, board: true,
    members: [], project: '', posts: [], sharedFrom: 0, revision: 0 }
}

// An old company can explore the meeting floor without changing its snapshot.
export function projectRooms(c: Company): readonly ProjectRoom[] {
  return c.m21?.projectRooms ?? [
    emptyRoom('firstroom', '第一会议室'),
    { ...emptyRoom('secondroom', '第二会议室'), layout: 'circle', color: 'mint' },
    { ...emptyRoom('thirdroom', '第三会议室'), layout: 'pairs', color: 'sea' },
  ]
}
function writable(c: Company) {
  const data = (c.m21 ??= { ground: 'oak', floors: [] })
  return (data.projectRooms ??= [...projectRooms(c)])
}
function roomById(c: Company, id: string) {
  const room = writable(c).find(r => r.id === id)
  if (!room) throw Error('会议室已变化，请重新选择。')
  return room
}
function validText(value: string, max: number) {
  return typeof value === 'string' && !!value.trim() && value.length <= max &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)
}
function validDesign(r: RoomDesign) {
  return validText(r.name, 24) && r.name === r.name.trim() && !/[\r\n\t]/.test(r.name) &&
    typeof r.layout === 'string' && Object.hasOwn(roomLayouts, r.layout) &&
    typeof r.color === 'string' && Object.hasOwn(roomColors, r.color) &&
    typeof r.board === 'boolean' && typeof r.plants === 'boolean'
}
function active(c: Company, id: string) {
  return c.staff.some(s => s.id === id) && !c.m17?.suspended.includes(id)
}
export function validProjectRooms(c: Company, rooms: ProjectRoom[]) {
  if (!Array.isArray(rooms) || rooms.length > roomLimit) return false
  const ids = new Set<string>(), names = new Set<string>(), projects = new Set<string>()
  for (const r of rooms) {
    if (!r || Object.keys(r).length !== 11 || !validDesign(r) ||
      typeof r.id !== 'string' || !/^[a-zA-Z0-9]{1,64}$/.test(r.id) ||
      ids.has(r.id) || names.has(r.name) || typeof r.project !== 'string' ||
      (r.project && (projects.has(r.project) || !c.goalProjects?.some(p => p.id === r.project))) ||
      !Array.isArray(r.members) || r.members.length > roomCapacity ||
      r.members.some(id => !active(c, id)) || new Set(r.members).size !== r.members.length ||
      !Array.isArray(r.posts) || r.posts.length > postLimit ||
      !Number.isSafeInteger(r.sharedFrom) || r.sharedFrom < 0 || r.sharedFrom > r.posts.length ||
      !Number.isSafeInteger(r.revision) || r.revision < r.posts.length || r.revision >= Number.MAX_SAFE_INTEGER ||
      r.posts.some((p, i) => !p || Object.keys(p).length !== 4 || typeof p.by !== 'string' ||
        (p.by ? !staffRecord(c, p.by) || (i >= r.sharedFrom && !r.members.includes(p.by)) : p.name !== '我') || !validText(p.name, 10) ||
        !validText(p.text, p.by ? 4000 : 1200) ||
        !Number.isSafeInteger(p.time) || p.time < 0 || p.time > 8640000000000000)) return false
    ids.add(r.id)
    names.add(r.name)
    if (r.project) projects.add(r.project)
  }
  return true
}
export function designRoom(c: Company, id: string, design: RoomDesign) {
  const rooms = writable(c)
  const { layout, color, board, plants } = design
  const name = design.name.trim()
  const next = { name, layout, color, board, plants }
  if (!validDesign(next)) throw Error('请填写 1 至 24 字的会议室名称并选择布置。')
  if (rooms.some(r => r.id !== id && r.name === name)) throw Error('已有同名会议室。')
  if (!id && rooms.length >= roomLimit) throw Error('会议室已满，请整理不用的房间。')
  const room = id ? roomById(c, id) : emptyRoom(uid(), name)
  Object.assign(room, next)
  room.revision++
  if (!id) rooms.push(room)
  return room.id
}
export function deleteRoom(c: Company, id: string, revision: number) {
  const room = roomById(c, id)
  if (room.revision !== revision) throw Error('会议室内容已变化，请重新核对。')
  const rooms = writable(c)
  rooms.splice(rooms.indexOf(room), 1)
}
function newAudience(room: ProjectRoom) {
  // A newly added member must not receive text shared with the previous group.
  room.sharedFrom = room.posts.length
  room.revision++
}
export function joinRoom(c: Company, id: string, employee: string) {
  const r = roomById(c, id)
  if (!active(c, employee)) throw Error('只能邀请本公司在岗员工。')
  if (r.members.includes(employee)) throw Error('已经是项目组成员。')
  if (r.members.length >= roomCapacity) throw Error('会议室已满。')
  r.members.push(employee)
  newAudience(r)
}
export function leaveRoom(c: Company, id: string, employee: string) {
  const r = roomById(c, id)
  if (!r.members.includes(employee)) return
  r.members = r.members.filter(member => member !== employee)
  newAudience(r)
}
export function bindProject(c: Company, id: string, project: string) {
  const r = roomById(c, id)
  if (project) {
    const p = c.goalProjects?.find(x => x.id === project && x.archivedAt === undefined)
    if (!p || !r.members.includes(p.owner)) throw Error('请先邀请在岗的项目负责人加入会议室。')
    if (projectRooms(c).some(x => x.id !== id && x.project === project))
      throw Error('这个项目已有会议室。')
  }
  r.project = project
  newAudience(r)
}
export function postRoom(c: Company, id: string, revision: number, by: string, message: string) {
  const r = roomById(c, id)
  if (r.revision !== revision) throw Error('讨论已变化，请核对最新消息。')
  if (!r.members.length) throw Error('请先拖入一名员工。')
  if (r.posts.length >= postLimit) throw Error('本室已存 200 条消息，请先备份再清空讨论。')
  const person = c.staff.find(s => s.id === by)
  if (by && (!person || !r.members.includes(by) || !active(c, by))) throw Error('发言员工已不在组内。')
  const text = message.trim()
  if (!validText(text, by ? 4000 : 1200)) throw Error('消息为空、过长或含无效字符。')
  r.posts.push({ by, name: person?.name ?? '我', text, time: Date.now() })
  return ++r.revision
}
export function clearDiscussion(c: Company, id: string, revision: number) {
  const r = roomById(c, id)
  if (r.revision !== revision) throw Error('有新消息，请重新核对。')
  r.posts = []
  newAudience(r)
}
