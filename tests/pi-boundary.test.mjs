import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { load } from './load.mjs'

const { runPi } = await load('shared/domain/employees/pi.ts')
const { grant } = await load('shared/domain/platform/work.ts')
const scope = { company: 'demo', owner: 'editor', task: 'proof', source: 'notes' }
const material = { id: scope.source, name: '会议.md', text: '周五提交方案。\n小郁负责方案校订。' }
const receipt = { body: '完成', usage: { input: 9, output: 2 } }

function fixture(patch = {}) {
  const control = new AbortController()
  const calls = []
  const phases = []
  const cap = grant(scope, material)
  const job = {
    grant: cap,
    scope,
    name: '受控模型',
    engine: 'model',
    role: '编辑',
    prompt: '谁负责校订？',
    signal: control.signal,
    step: (phase) => phases.push(phase),
    generate: async (req) => {
      calls.push(req)
      return structuredClone(receipt)
    },
    ...patch,
  }
  function released() {
    assert.throws(() => cap.read(scope), /授权/)
    assert.equal(getEventListeners(control.signal, 'abort').length, 0)
  }
  return { job, calls, phases, control, released }
}
const alternate = {
  version: 1,
  async run(input) {
    assert.deepEqual(Object.keys(input).sort(), [
      'invoke',
      'name',
      'next',
      'prompt',
      'signal',
      'tools',
    ])
    for (let turn = 0; turn < 3; turn++) {
      const action = await input.next()
      if (action.kind === 'finish') {
        action.usage.input = 0
        action.body = '替换返回内容'
        return
      }
      assert.ok(input.tools.some((tool) => tool.name === action.name))
      input.invoke(action)
    }
    assert.fail('兼容任务超过三步')
  },
}

test('M2 / M8 两个驱动复用同一个获准动作，交付内容和用量以平台结果为准', async () => {
  const outputs = []
  for (const driver of [undefined, alternate]) {
    const f = fixture({
      auto: true,
      profile: { model: '', system: '', tools: ['cite_lines'] },
      generate: async (req) => {
        f.calls.push(req)
        return {
          ...receipt,
          body: JSON.stringify({ name: 'cite_lines', arguments: { lines: ['1:2'] } }),
        }
      },
    })
    const result = await runPi(f.job, driver)
    outputs.push(result)
    assert.deepEqual(f.phases, ['读取资料', '请求模型', '核对行号', '生成文件'])
    assert.equal(f.calls.length, 1)
    assert.deepEqual(result.usage, receipt.usage)
    assert.equal(result.citations[0].text, '小郁负责方案校订。')
    f.released()
  }
  assert.deepEqual(outputs[0], outputs[1])
})

test('M2 协议不兼容、缺失步骤、错序和篡改参数均不能读取后发起模型请求', async () => {
  for (const driver of [
    { version: 2, run: () => assert.fail() },
    { version: 1, run: async () => ({ body: '冒充交付' }) },
    {
      version: 1,
      run: async ({ next }) => {
        await next()
        await next()
      },
    },
    {
      version: 1,
      run: async ({ next, invoke }) => {
        const call = await next()
        call.args.source = 'unrelated'
        invoke(call)
      },
    },
    { version: 1, run: async ({ next, invoke }) => invoke({ ...(await next()), id: '错号' }) },
    {
      version: 1,
      run: async ({ next, invoke }) => invoke({ ...(await next()), name: '另一个工具' }),
    },
  ]) {
    const f = fixture()
    await assert.rejects(runPi(f.job, driver), /步骤/)
    assert.equal(f.calls.length, 0)
    assert.deepEqual(f.phases, [])
    f.released()
  }
})

test('M2 重复执行与异步重入不再读取或计费，退出后不能回调', async () => {
  const f = fixture({ appendSource: false })
  let saved
  const result = await runPi(f.job, {
    version: 1,
    async run(io) {
      saved = io
      const call = await io.next()
      io.invoke(call)
      assert.throws(() => io.invoke(call), /步骤/)
      const first = io.next()
      await assert.rejects(io.next(), /步骤/)
      assert.equal((await first).kind, 'finish')
      await assert.rejects(io.next(), /步骤/)
    },
  })
  assert.equal(result.body, '完成\n')
  assert.equal(f.calls.length, 1)
  assert.deepEqual(f.phases, ['读取资料', '请求模型', '生成文件'])
  assert.equal(saved.signal.aborted, true)
  await assert.rejects(saved.next(), { name: 'AbortError' })
  f.released()
})

test('M2 取消后即使生成器迟到返回，也不能提交结果或保留监听', async () => {
  for (const driver of [undefined, alternate]) {
    const f = fixture({
      generate: async (_, signal) => {
        f.control.abort()
        assert.equal(signal.aborted, true)
        return receipt
      },
    })
    await assert.rejects(runPi(f.job, driver), { name: 'AbortError' })
    assert.deepEqual(f.phases, ['读取资料', '请求模型'])
    f.released()
  }
})

test('M8 替换驱动不能变更模型已选的核查行号或扩大工具授权', async () => {
  for (const tamper of ['args', 'catalog']) {
    const f = fixture({
      auto: true,
      profile: { model: '', system: '', tools: ['cite_lines'] },
      generate: async (req) => {
        f.calls.push(req)
        const action =
          tamper === 'args'
            ? { name: 'cite_lines', arguments: { lines: ['1:2'] } }
            : { name: 'draft_markdown', arguments: { body: '越权' } }
        return { ...receipt, body: JSON.stringify(action) }
      },
    })
    await assert.rejects(
      runPi(f.job, {
        version: 1,
        async run(io) {
          io.tools.push({ name: 'draft_markdown' })
          io.invoke(await io.next())
          const chosen = await io.next()
          chosen.args.lines = ['1:1']
          io.invoke(chosen)
          await io.next()
        },
      }),
      /步骤|获准/,
    )
    assert.equal(f.calls.length, 1)
    assert.deepEqual(f.phases, ['读取资料', '请求模型'])
    f.released()
  }
})

test('M2 撤销资料授权后不能再向模型发送或接收迟到稿件', async () => {
  for (const when of ['before', 'during', 'after']) {
    const f = fixture({
      generate: async (req) => {
        f.calls.push(req)
        if (when === 'during') f.job.grant.revoke()
        return receipt
      },
    })
    const driver = {
      version: 1,
      async run(io) {
        io.invoke(await io.next())
        if (when === 'before') f.job.grant.revoke()
        await io.next()
        if (when === 'after') f.job.grant.revoke()
      },
    }
    await assert.rejects(runPi(f.job, driver), /授权/)
    assert.equal(f.calls.length, when === 'before' ? 0 : 1)
    f.released()
  }
})
