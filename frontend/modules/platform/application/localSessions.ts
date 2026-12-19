// One application-wide queue across the private, meeting and revision entry
// points. A page render can replace its Store wrapper, so it is not a stable key.
type Waiter = {
  start: () => void
  cancel: () => void
}

export class LocalTurns {
  private lanes = new Map<string, Waiter[]>()
  private size = 0

  async run<T>(
    company: string,
    owner: string,
    signal: AbortSignal,
    work: () => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted()
    const key = JSON.stringify([company, owner])
    const lane = this.lanes.get(key)
    if (this.size >= 64 || (lane && lane.length >= 8)) throw Error('本机员工队列已满，请稍后再试。')
    this.size++
    if (lane) {
      await new Promise<void>((resolve, reject) => {
        const waiter = {
          start() {
            signal.removeEventListener('abort', waiter.cancel)
            resolve()
          },
          cancel: () => {
            lane.splice(lane.indexOf(waiter), 1)
            this.size--
            reject(signal.reason)
          },
        }
        lane.push(waiter)
        signal.addEventListener('abort', waiter.cancel, { once: true })
      })
    } else this.lanes.set(key, [])
    try {
      signal.throwIfAborted()
      return await work()
    } finally {
      this.size--
      const next = this.lanes.get(key)!.shift()
      if (next) next.start()
      else this.lanes.delete(key)
    }
  }
}

export const localTurns = new LocalTurns()
