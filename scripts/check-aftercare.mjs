import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { verifyAftercare } from '../backend/dist/generated/aftercare-verification.js'
import { parsePlugin, runPlugin } from '../shared/plugins/m55-sdk.mjs'

try {
  const pkg = new URL('../shared/plugins/m55-aftercare.json', import.meta.url)
  const plugin = parsePlugin(await readFile(pkg, 'utf8'))
  const sample = plugin.tests[0]
  const output = runPlugin(plugin, sample.input)
  assert.equal(output.text, sample.expected)
  console.log('✓ 随包 SDK 读取插件，包内自检与去重通过')
  const { initial } = await verifyAftercare((msg) => console.log('✓ ' + msg))
  assert.equal(output.text, initial.text)
  console.log('\n' + initial.text + '\n\n售后验收通过。仅使用虚构资料和本机策略。')
} catch (e) {
  console.error('售后验收未通过。', e.message)
  process.exitCode = 1
}
