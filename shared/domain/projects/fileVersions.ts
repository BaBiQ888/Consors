import type { Task } from '../office/model'

export type FileVersion = {
  body: string
  at: number
  parent: number
  author: 'owner' | 'ceo'
  approved: boolean
  note?: string
  restored?: true
}
export type FileEdit = {
  task: string
  attempt: string
  parent: number
  base: string
  head: number
  operation: 'save' | 'restore' | 'approve'
  note: string
}

const valid = (text: unknown, limit: number) =>
  typeof text === 'string' && !!text.trim() && text.length <= limit && !text.includes('\0')

// Old files have one implicit version. Materialize it only when a new
// revision is saved. A published file keeps its approved text until approval.
export function versionsOf(task: Task): FileVersion[] {
  return task.fileVersions ?? [{
    body: task.work!.body!, at: task.work!.finished ?? task.created,
    parent: 0, author: 'owner', approved: task.state === 'done',
  }]
}

export function validFileVersions(task: Task) {
  const rows = task.fileVersions
  if (rows === undefined) return true
  if (!task.work?.body || !['review', 'done'].includes(task.state) ||
    !Array.isArray(rows) || rows.length < 2 || rows.length > 20) return false
  let size = 0
  let approved: FileVersion | undefined
  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== 'object' ||
      Object.keys(row).some((key) => !['body', 'at', 'author', 'approved', 'note', 'parent', 'restored'].includes(key)) ||
      !valid(row.body, 80000) || (size += row.body.length) > 400000 ||
      !Number.isSafeInteger(row.at) || row.at < 0 || row.at > 8640000000000000 ||
      !Number.isSafeInteger(row.parent) || row.parent > index ||
      (index ? row.parent < 1 || row.author !== 'ceo' : row.parent !== 0 || row.author !== 'owner') ||
      typeof row.approved !== 'boolean' ||
      (row.note !== undefined && !valid(row.note, 240)) ||
      (row.restored !== undefined && (row.restored !== true || !index ||
        rows[row.parent - 1].body !== row.body))) return false
    if (row.approved) approved = row
  }
  return task.state === 'review'
    ? !approved && rows.at(-1)?.body === task.work.body
    : approved?.body === task.work.body
}

export function saveFileVersion(task: Task, body: string, input: FileEdit) {
  if (task.id !== input.task || !task.work?.body || task.work.attempt !== input.attempt ||
      !['review', 'done'].includes(task.state)) throw Error('交付来源已变化，请重新打开。')
  const rows = versionsOf(task)
  const base = rows[input.parent - 1]
  if (!base || base.body !== input.base || rows.length !== input.head)
    throw Error('文件已有新版，草稿仍在。请先下载保留，再核对最新版本。')
  if (input.operation === 'approve') {
    if (task.state !== 'done' || base.approved || input.parent !== rows.length || body !== base.body)
      throw Error('请先核对最新待审版本。')
    base.approved = true
    task.work.body = base.body
    return
  }
  if (input.operation === 'restore') {
    if (input.parent === rows.length) throw Error('请选择历史版本。')
    body = base.body
  } else if (body === base.body) return
  if (!valid(body, 80000) || (input.note.trim() && !valid(input.note, 240)))
    throw Error('请核对文件内容和修改说明。')
  if (rows.length >= 20 || rows.reduce((n, r) => n + r.body.length, body.length) > 400000)
    throw Error('每份交付最多 20 版、合计 40 万字，请下载保存草稿。')
  task.fileVersions = [...rows, {
    body, at: Date.now(), author: 'ceo', parent: input.parent, approved: false,
    ...(input.note.trim() && { note: input.note.trim() }),
    ...(input.operation === 'restore' && { restored: true }),
  }]
  if (task.state === 'review') task.work.body = body
}
