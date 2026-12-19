import { createHash } from 'node:crypto'

export function spaceOf(key) {
  const [client, company] = JSON.parse(key)
  return createHash('sha256')
    .update(client + '|' + company)
    .digest('hex')
}

// No parked promises chained to a never-settling job. Jobs waiting for an
// employee do not consume another employee's execution slot.
export function createSessions(rows, { maxActive = 8, maxWaiting = 256, perOwner = 32 } = {}) {
  const active = new Map()
  const released = new Set()
  const queue = []
  let closed = false
  const keyOf = (space, owner) => space + '\0' + owner
  const closedError = () => Error('员工会话服务已关闭。')
  function drain() {
    while (!closed && active.size < maxActive && queue.length) {
      const index = queue.findIndex((item) => !active.has(item.key))
      if (index < 0) return
      const [item] = queue.splice(index, 1)
      active.set(item.key, { space: item.space, owner: item.owner })
      item.detach()
      void execute(item)
    }
  }
  async function execute({ key, signal, work, resolve, reject }) {
    try {
      signal?.throwIfAborted()
      resolve(await work())
    } catch (error) {
      reject(error)
    } finally {
      active.delete(key)
      drain()
      if (!closed && !active.has(key)) for (const notify of released) notify()
    }
  }
  function withLane({ space, owner, signal }, work) {
    return new Promise((resolve, reject) => {
      if (closed) throw closedError()
      signal?.throwIfAborted()
      const key = keyOf(space, owner)
      if (queue.length >= maxWaiting || queue.filter((item) => item.key === key).length >= perOwner)
        throw Object.assign(Error('员工等待队列已满，请稍后重试。'), { code: 'LANE_BUSY' })
      const item = {
        space,
        owner,
        key,
        signal,
        work,
        resolve,
        reject,
        detach: () => signal?.removeEventListener('abort', abort),
      }
      function abort() {
        const i = queue.indexOf(item)
        if (i < 0) return
        queue.splice(i, 1)
        item.detach()
        reject(signal.reason)
      }
      signal?.addEventListener('abort', abort, { once: true })
      queue.push(item)
      drain()
    })
  }
  function run(input, work, guard) {
    const { space, owner, kind } = input
    return withLane(input, () => {
      guard?.()
      return work(rows.advance(space, owner, kind))
    })
  }
  function record(input) {
    const { space, owner, kind, id } = input
    return withLane(input, () => rows.advance(space, owner, kind, id))
  }
  function close() {
    closed = true
    released.clear()
    for (const item of queue.splice(0)) {
      item.detach()
      item.reject(closedError())
    }
  }
  return {
    run,
    record,
    withLane,
    get: rows.get,
    occupied: () => [...active.values()],
    onRelease(notify) {
      released.add(notify)
      return () => released.delete(notify)
    },
    close,
    busy: (space, owner) =>
      active.has(keyOf(space, owner)) || queue.some((item) => item.key === keyOf(space, owner)),
    stats: () => ({ active: active.size, waiting: queue.length }),
  }
}
