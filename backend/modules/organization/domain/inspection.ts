import { object } from './cloud.ts'
// A job runs only on the named version, never on a newer upload. Store a minimal
// projection instead of credentials, original material, or arbitrary commands.
export function check(ok: unknown, message: string, status = 400): asserts ok {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export function project(raw: string) {
  const envelope: unknown = JSON.parse(raw)
  check(object(envelope) && object(envelope.company), '存档内容无法读取。')
  const { company } = envelope
  check(Array.isArray(company.staff) && Array.isArray(company.tasks), '存档内容无法读取。')
  const staff: unknown[] = company.staff
  const tasks: unknown[] = company.tasks
  const names = new Map(
    staff.filter(object).map((s) => [s.id, typeof s.name === 'string' ? s.name.slice(0, 10) : '']),
  )
  return JSON.stringify(
    tasks
      .filter(object)
      .filter((t) => t.work)
      .map((t) => [
        typeof t.state === 'string' ? t.state.slice(0, 10) : '',
        names.get(t.owner) || '未在岗',
        typeof t.title === 'string' ? t.title.slice(0, 60).replace(/[\r\n]/g, ' ') : '未命名任务',
      ]),
  )
}
type Projection = [string, string, string]
const projection = (row: unknown): row is Projection =>
  Array.isArray(row) && row.length === 3 && row.every((s: unknown) => typeof s === 'string')
export function report(payload: string) {
  const tasks: unknown = JSON.parse(payload)
  check(Array.isArray(tasks) && tasks.every(projection), '无法读取巡检记录。')
  const done = tasks.filter(([state]) => state === 'done').length
  const waiting = tasks.filter(([state]) => state === 'review')
  const risks = tasks.filter(([state]) => ['blocked', 'failed', 'stopped'].includes(state))
  const follow = [...risks, ...waiting]
  return [
    '工作交付 ' +
      tasks.length +
      ' 单 · 已验收 ' +
      done +
      ' · 待验收 ' +
      waiting.length +
      ' · 需跟进 ' +
      risks.length,
    ...follow
      .slice(0, 8)
      .map(
        ([state, name, title]) =>
          (state === 'review' ? '请验收' : '请跟进') + ' · ' + name + ' · ' + title,
      ),
    ...(follow.length > 8 ? ['另有 ' + (follow.length - 8) + ' 项请在工作台查看。'] : []),
    '统计快照中的工作任务，不含演示任务和独立项目。',
  ].join('\n')
}

export interface Inspection {
  version: number
  status: 'queued' | 'cancelled' | 'done'
  due: number
  report: string | null
  finished: number | null
}
export interface InspectionRepository {
  read(id: string): Inspection | undefined
  ready(now: number): { id: string; version: number; payload: string }[]
  complete(id: string, version: number, now: number, text: string): void
  discardOlder(id: string, version: number): void
  queue(id: string, version: number, due: number, payload: string): void
  cancel(id: string, version: number): void
}
