import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import { DesktopRuntime } from './desktop-runtime.ts'

// Four-byte length prefix on input. Never allocate on the basis of an unbounded line.
async function* frames() {
  let frame = Buffer.alloc(4)
  let header = true
  let filled = 0
  for await (const chunk of process.stdin) {
    if (!Buffer.isBuffer(chunk)) throw Error()
    let offset = 0
    while (offset < chunk.length) {
      const copied = chunk.copy(frame, filled, offset)
      offset += copied
      filled += copied
      if (filled !== frame.length) continue
      if (header) {
        const size = frame.readUInt32BE()
        if (!size || size > 36 * 1024 * 1024) throw Error()
        frame = Buffer.allocUnsafe(size)
      } else {
        yield JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(frame)) as unknown
        frame = Buffer.alloc(4)
      }
      header = !header
      filled = 0
    }
  }
}

async function serve(instance: string, build: string) {
  const settings = process.env.CONSORS_DESKTOP_UPDATES
  delete process.env.CONSORS_DESKTOP_UPDATES
  const runtime = new DesktopRuntime(build, settings)
  let last = 0
  const active = new Set<Promise<void>>()
  try {
    for await (const frame of frames()) {
      if (!record(frame)) throw Error()
      const { v, seq, kind, id, input } = frame
      if (v !== 1 || frame.instance !== instance || frame.build !== build ||
          typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq <= last ||
          typeof id !== 'string' || id.length !== 32 || typeof kind !== 'string' ||
          kind.length > 12 || Object.keys(frame).length !== 7) throw Error()
      last = seq
      const send = async (result: unknown) => {
        const line = JSON.stringify({ v, instance, build, seq, kind, id, result }) + '\n'
        if (!process.stdout.write(line)) await once(process.stdout, 'drain')
      }
      const task = runtime.run(kind, id, input)
        .then(send, () => send(null))
        .finally(() => active.delete(task))
      active.add(task)
      if (active.size >= 32) await Promise.race(active)
    }
  } finally {
    await runtime.close()
  }
}

const instance = process.env.CONSORS_DESKTOP_INSTANCE
delete process.env.CONSORS_DESKTOP_INSTANCE
const pkg: unknown = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
if (!instance || !/^[a-f0-9]{32}$/.test(instance) || !record(pkg) || typeof pkg.version !== 'string')
  process.exit(1)
try {
  await serve(instance, pkg.version)
  process.exit(0)
} catch {
  process.exit(1)
}
