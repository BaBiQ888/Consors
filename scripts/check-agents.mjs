import assert from 'node:assert/strict'
import { verifyAgents } from '../backend/dist/generated/agent-verification.js'
import { handleRecipe } from '../backend/dist/modules/tools/recipes.js'

const passed = (message) => console.log('✓', message)
async function calculate(values) {
  const result = await handleRecipe(
    { action: 'totals', confirmed: true, values },
    AbortSignal.timeout(10000),
  )
  assert.deepEqual(result.python, [2, 32, 8, 24])
  assert.deepEqual(result.node, result.python)
  passed('M44 固定程序在本机 Python 和 Node.js 中分别计算，24 + 8 合计 32')
  return true
}
try {
  await verifyAgents(calculate, passed)
  console.log('智能体验收通过。自定义代码容器需另行运行 node backend/dist/modules/tools/runtime.js --self-test。')
} catch (error) {
  console.error('智能体验收未通过。', error.message)
  process.exitCode = 1
}
