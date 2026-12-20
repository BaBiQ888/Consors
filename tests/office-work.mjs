// Match a WorkQueue reservation. A bare legacy task has no execution receipt.
export function pendingWork(task) {
  task.work = {
    attempt: task.id,
    engine: 'extract',
    name: '本地摘录',
    sourceName: '资料.md',
    sourceSize: 12,
    prompt: task.title,
    step: '授权检查',
    trace: [],
  }
}

export function readyForReview(task) {
  if (!task.work) pendingWork(task)
  task.state = 'review'
  task.work.body = '已整理的交付正文'
  task.work.step = '等待验收'
}

export function busyTask(owner, id = 'job' + owner) {
  const task = {
    id, owner, title: '在办任务', state: 'doing',
    created: 1, started: 1, elapsed: 0, round: 1,
  }
  pendingWork(task)
  return task
}
