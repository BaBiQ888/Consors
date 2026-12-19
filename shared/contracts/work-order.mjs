// The UI checks the visible board. The service repeats both checks with
// the current scope's committed tasks before admitting a new root.
export const orderEnded = (task) => ['done', 'stopped', 'help'].includes(task.phase)

export function continuationBlocker(previous, tasks) {
  if (!previous || previous.parent || previous.root !== previous.id || previous.phase !== 'help')
    return '原求助工作单不可用，请刷新员工后台。'
  if (previous.continuedBy) return '原工作单已续办，请返回员工后台查看续办单。'
  if (tasks.some((t) => t.root === previous.id && (!orderEnded(t) || t.pending)))
    return '请先核对原工作单及所有分项的回执。'
  return ''
}

export function materialIssue(previous, source) {
  if (typeof source !== 'string' || !source.trim()) return '请填写续办所需的完整资料。'
  const normalize = (s) => s.trim().replace(/\r\n?/g, '\n')
  if (normalize(previous.source ?? '') === normalize(source))
    return '资料与原单相同，请补充或修正后再授权。'
  return ''
}
