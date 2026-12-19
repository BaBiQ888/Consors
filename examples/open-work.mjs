// External Node client. The host, employee runtime and model stay in another process.
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { createConsors, ConsorsError } from '../sdk/consors.mjs'

export async function connectWork({ origin, token, app, owner }) {
  const client = createConsors({ origin, token })
  const caps = await client.capabilities()
  const needs = ['submit', 'status', 'evidence', 'accept', 'cancel']
  if (caps.app !== app || caps.owner !== owner || needs.some((op) => !caps.operations.includes(op)))
    throw Error('请核对应用、员工及可用操作。')
  return client
}

// Stop polling on human action, a terminal state, or the observation budget.
// A dropped connection never triggers another write. Reconnect with the last saved revision.
export async function observe(client, query, save, options = {}) {
  for await (const state of client.subscribe(query, options)) {
    await save(state)
    if (!['queued', 'thinking', 'running', 'waiting'].includes(state.phase)) return state
  }
}

export async function runExample(client, action, id, confirm, save, options = {}) {
  let ifRevision
  if (action === 'submit') {
    const goal = '拟一条开馆通知。日期不明确时请等待确认，不能核实时向我求助。'
    const source = '场馆北门开放，日期待确认。'
    const limit = 6
    if ((await confirm({ action, id, goal, source, limit })) !== true) return
    await client.submit({ id, goal, source, limit, approved: true })
  } else if (action !== 'status') {
    const current = await client.status({ id })
    ifRevision = current.revision
    if (action === 'evidence' && current.phase === 'listening' && current.wake) {
      const { version: wakeVersion, revision, reason } = current.wake
      const eventId = 'date-confirmation'
      const text = '确认周三开馆。'
      if ((await confirm({ action, id, reason, text, eventId })) !== true) return
      await client.evidence({ id, wakeVersion, revision, eventId, text, approved: true })
    } else if (action === 'accept' && current.phase === 'done' &&
      current.deliveryVersion && current.result?.trim() && current.accepted === false) {
      const { result, deliveryVersion } = current
      if ((await confirm({ action, id, result, deliveryVersion })) !== true) return
      await client.accept({ id, deliveryVersion, approved: true })
    } else if (action === 'cancel' && !['done', 'help', 'stopped'].includes(current.phase)) {
      if ((await confirm({ action, id, phase: current.phase })) !== true) return
      await client.cancel({ id, approved: true })
    } else {
      throw Error('请重新核对工单与可用操作。')
    }
  }
  return observe(client, ifRevision ? { id, ifRevision } : { id }, save, options)
}

async function main() {
  const [, , action, id] = process.argv
  if (!process.stdin.isTTY || !process.stdout.isTTY || !/^[a-zA-Z0-9_-]{1,64}$/.test(id || ''))
    throw Error('请在交互终端内指定工单。')
  const { CONSORS_SDK_ORIGIN: origin, CONSORS_SDK_TOKEN: token,
    CONSORS_SDK_APP: app, CONSORS_SDK_OWNER: owner } = process.env
  const client = await connectWork({ origin, token, app, owner })
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const confirm = async (request) =>
      (await terminal.question(JSON.stringify({ app, owner, ...request }) + '\n确认请输入 yes > ')) === 'yes'
    await runExample(client, action, id, confirm, ({ phase, step, progress, accepted }) => {
      console.log(JSON.stringify({ phase, step, progress, accepted }))
    })
  } finally {
    terminal.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error instanceof ConsorsError ? error.code : '请核对配置、操作和工单状态。')
    process.exitCode = 1
  })
