import { restore, type Company } from '../../../../shared/domain/office/model'
import { inspectSnapshot } from './cloud'

// Portable files convey material, never the right to use a model, employee,
// knowledge source or installed tool on this installation.
export function desktopImport(raw: string, existing: Company[]) {
  const preview = inspectSnapshot(raw)
  const copy = restore(raw, existing)
  if (existing.some(c => c.id === copy.id)) throw Error('副本编号冲突，请重新选择文件。')
  for (const person of [...copy.staff, ...copy.m17?.departed ?? []]) {
    delete person.memory
    delete person.pluginIdentity
    person.agent = { system: '', model: null, tools: [], chat: false, autonomous: false }
  }
  for (const doc of copy.m15?.docs ?? []) doc.disabled = true
  for (const task of copy.tasks)
    if (!task.work && task.state === 'doing') task.state = 'paused'
  return { preview, copy, documents: copy.m15?.docs.length ?? 0 }
}
