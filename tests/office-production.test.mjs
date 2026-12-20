import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'

test('正式界面的文案和无障碍标签不暴露里程碑、测试入口或执行轮次', () => {
  const root = new URL('../frontend/', import.meta.url)
  const findings = []
  const views = readdirSync(root, { recursive: true }).filter((file) => file.endsWith('.tsx'))
  assert.ok(views.includes('modules/employees/views/EntryConsent.tsx'))
  const internal =
    /(?:\bM\d+\b|(?:载入|导入|填入|创建|生成|试跑|打开|启动|发送|使用)[^。\n]{0,12}(?:示例|样例|演练|测试数据|测试提醒)|本机问候|可在本机打招呼|模拟执行|演示回执|模拟订阅|模拟合计|决策上限|决策轮|轮次|轮数|每轮|最多.{0,5}轮)/
  for (const file of views) {
    const content = readFileSync(new URL(file, root), 'utf8')
    const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true)
    function visit(node) {
      // SVG paths are drawing instructions. Module identifiers and comments aren't copy.
      if (ts.isJsxAttribute(node) && node.name.getText() === 'd') return
      if (
        (ts.isJsxText(node) ||
          ts.isStringLiteralLike(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node)) &&
        internal.test(node.text)
      ) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
        findings.push(file + ':' + (line + 1) + ' ' + node.text.trim().slice(0, 60))
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  assert.deepEqual(findings, [])
})

test('正式页面构建产物不含预设回复、演示计时、会议脚本或模拟计费入口', () => {
  const page = readFileSync(new URL('../Consors.html', import.meta.url), 'utf8')
  const source = page.replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
  assert.ok(source.includes('草稿未发送'))
  for (const text of [
    '你好！我是', '本机问候', '试试新的咖啡豆吧', '本地自主处理', '演示任务已提交',
    '模拟执行', '演示回执', '我建议先讲功能', '本机按资料行号和员工风格组织发言',
    '已更新模拟订阅', '模拟账单_', '试算请求次数',
  ]) assert.equal(source.includes(text), false, text)
})
