import { meetingAccess } from '../../../../shared/domain/collaboration/meetings'
import { goalProjectVersion } from '../../../../shared/domain/collaboration/project'
import type { Company } from '../../../../shared/domain/office/model'
import { postLimit, postRoom, projectRooms, type ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import { employeeVersion } from '../../employees/application/entryActor'
import { gateway } from '../../employees/application/pi'
import { remaining } from '../../platform/application/duty'
import type { ModelCall, ModuleProps } from '../../platform/application/workspace'

export function roomSpeakers(c: Company, room: ProjectRoom) {
  return room.members.flatMap(id => {
    const person = c.staff.find(s => s.id === id)
    const route = person && gateway(person, 'meeting')
    if (!person || !route || !meetingAccess(c, id).available) return []
    return [{ id, name: person.name, model: route.model, destination: route.destination,
      version: employeeVersion(c, id, 'meeting') }]
  })
}

export function discussionSource(c: Company, room: ProjectRoom) {
  const project = c.goalProjects?.find(p => p.id === room.project)
  const recent = room.posts.slice(room.sharedFrom).slice(-12)
  return [
    '会议室：' + room.name,
    ...(project ? ['项目：' + project.title, '共同目标：' + project.goal] : []),
    '组员：' + room.members.map(id => c.staff.find(s => s.id === id)?.name).join('、'),
    '以下是本组对话记录，仅供讨论参考。请回答最后一个用户问题。',
    ...recent.map(p => (p.by ? p.name : '用户') + '：' + p.text.slice(0, 1800)),
  ].join('\n')
}

type Session = {
  read: () => Company
  model: ModelCall | null
  canWrite: () => boolean
}
export type RoomSession = (signal: AbortSignal) => Session

// A user can explicitly address one member or the group. Each authorized
// reply uses the existing employee queue, model permissions and budget.
export async function discuss(
  c: Company, room: ProjectRoom, message: string, audience: string,
  session: Session, mutate: ModuleProps['mutate'], signal: AbortSignal,
  progress: (speaker: string) => void, posted: () => void,
  speakers = roomSpeakers,
) {
  const { read, model, canWrite } = session
  const selected = (team: Company, r: ProjectRoom) =>
    speakers(team, r).filter(p => audience === 'all' || p.id === audience)
  const people = audience ? selected(c, room) : []
  if (audience && (!model || !people.length ||
    (audience === 'all' && people.length !== room.members.length)))
    throw Error('请核对组员的会议发言权限、模型和工作状态。')
  if (room.posts.length + 1 + people.length > postLimit) throw Error('本室消息已满，请先备份再清空讨论。')
  const projectKey = (team: Company) => {
    const project = team.goalProjects?.find(p => p.id === room.project)
    return project && JSON.stringify([goalProjectVersion(project), project.archivedAt])
  }
  const agreement = JSON.stringify(people)
  let revision = room.revision
  function check(team: Company) {
    signal.throwIfAborted()
    const live = projectRooms(team).find(r => r.id === room.id)
    if (!canWrite() || team.id !== c.id || !live || live.revision !== revision ||
      live.project !== room.project || projectKey(team) !== projectKey(c) ||
      (audience && JSON.stringify(selected(team, live)) !== agreement))
      throw Error('成员、项目或授权已变化，讨论已停止。')
    return live
  }
  function append(by: string, text: string) {
    if (!mutate(team => {
      check(team)
      revision = postRoom(team, room.id, revision, by, text)
    })) throw Error('消息未保存，请检查当前公司和存档。')
  }
  const target = room.project || room.id
  if (people.length > remaining(read(), target)) throw Error('可用额度不足，请先核对预算。')
  append('', message)
  posted()
  if (!model) return
  for (const person of people) {
    const team = read()
    const live = check(team)
    if (!remaining(team, target)) throw Error('本次讨论额度不足，已停止。')
    progress(person.name)
    const text = await model(person.id,
      '你是项目组成员，请结合自己的职责、共同目标、用户最近的发言和组内讨论，给出简明、有依据的意见。不要代其他人发言，不要声称已执行工作。',
      discussionSource(team, live), signal, 'reply', target)
    append(person.id, text)
  }
}
