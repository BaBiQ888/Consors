// PRD and verified evidence stay editable. Only generated pages opt into replacement.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(resolve(root, file), 'utf8')
const marker =
  '<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->'
const write = process.argv.includes('--write')
const directory = (id) =>
  id.slice(1).split('.')[0].padStart(3, '0') + '-m' + id.slice(1).padStart(2, '0')
const statuses = ['本机通过', '部分验证', '未通过', '待开发']
const mdRows = (s) =>
  s
    .split(/\r?\n/)
    .filter((l) => l.trim().startsWith('|'))
    .map((l) =>
      l
        .trim()
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim()),
    )
const prd = read('docs/agent-working-prd.md')
function section(n) {
  const result = prd.split(/^## /m).find((part) => part.startsWith(n + ' '))
  assert.ok(result, '找不到 PRD 第 ' + n + ' 节')
  return mdRows(result)
}
function checkSeries(ids, prefix, digits) {
  assert.ok(ids.length, '缺少 ' + prefix)
  ids.forEach((id, i) =>
    assert.equal(
      id,
      prefix + String(i + 1).padStart(digits, '0'),
      '编号应从 1 连续且唯一，检查 ' + id,
    ),
  )
}
const modules = JSON.parse(read('specs/modules.json'))
const rows = section(7).filter((row) => /^\[?M\d+(?:\.5)? /.test(row[1]))
const rules = section(6).filter((row) => /^A\d+/.test(row[0]))
const ids = rows.map((row) => row[1].match(/M\d+(?:\.5)?/)[0])
// An optional half-step records infrastructure work without renumbering
// product milestones. Only one is allowed directly after its parent.
for (const [index, id] of ids.entries()) {
  if (id.endsWith('.5')) assert.equal(id, ids[index - 1] + '.5', '检查补充里程碑 ' + id)
}
checkSeries(
  ids.filter((id) => !id.endsWith('.5')),
  'M',
  1,
)
checkSeries(
  rules.map((r) => r[0]),
  'A',
  2,
)
assert.deepEqual(Object.keys(modules), ids, '模块清单应按 PRD 顺序逐项对应')
assert.deepEqual(
  readdirSync(resolve(root, 'specs'), { withFileTypes: true })
    .filter((f) => f.isDirectory() && /^\d+-m/.test(f.name))
    .map((f) => f.name)
    .sort(),
  ids.map(directory),
)
const evidence = new Map()
for (const file of readdirSync(resolve(root, 'docs/acceptance')).filter((f) =>
  /^M\d+(?:\.5)?-M\d+(?:\.5)?\.md$/.test(f),
)) {
  const [start, end] = file.match(/\d+(?:\.5)?/g).map(Number)
  for (const cells of mdRows(read('docs/acceptance/' + file)).filter((r) => /^A\d+/.test(r[0]))) {
    const [a, id, state, proof, gap] = cells
    assert.equal(cells.length, 5, file + ' ' + a + ' 核对单元格数量')
    assert.ok(+id.slice(1) >= start && +id.slice(1) <= end, file + ' ' + id + ' 分组范围有误')
    assert.ok(!evidence.has(a), a + ' 有多条结论')
    assert.ok(
      statuses.includes(state) &&
        proof.length >= 6 &&
        gap &&
        (state === '本机通过' || gap.length > 3),
      file + ' ' + a + ' 缺有效证据或边界',
    )
    evidence.set(a, { file, id, state, proof, gap })
  }
}
assert.equal(evidence.size, rules.length, '验收表与第 6 节行数不符')
for (const [a, id, scenario, condition] of rules) {
  assert.ok(ids.includes(id), a + ' 引用未登记的里程碑')
  assert.equal(evidence.get(a)?.id, id, a + ' 缺证据或证据关联错误')
  assert.ok(scenario && condition, a + ' 需写明场景与通过条件')
  Object.assign(evidence.get(a), { scenario, condition })
}
const pages = new Map()
function generate(file, body) {
  const text = marker + '\n\n' + body.trim() + '\n'
  const current = existsSync(resolve(root, file)) ? read(file) : ''
  if (current !== text) {
    assert.ok(write, '文件缺失或内容过期 ' + file + '，运行 npm run specs:sync')
    assert.ok(!current || current.startsWith(marker), '请先合并手工文件 ' + file)
  }
  pages.set(file, text)
}
const titles = {}
for (const [i, id] of ids.entries()) {
  titles[id] = rows[i][1].replace(/^\[?(M\d+(?:\.5)? )/, '').split(']')[0]
}
function links(refs, prefix) {
  return (
    refs
      .map((m) => '[' + m + ' ' + titles[m] + '](' + prefix + directory(m) + '/spec.md)')
      .join('、') || '无'
  )
}
const headings = ['职责与边界', '入口与依赖', '数据与接口', '关键流程与设计取舍', '异常与验证']
const plans = new Map()
const groups = new Map()
for (const [i, id] of ids.entries()) {
  const { domain, story, boundary, related } = modules[id]
  assert.ok(
    domain &&
      story.length > 10 &&
      boundary.length > 10 &&
      new Set(related).size === related.length &&
      related.every((m) => m !== id && ids.includes(m)),
    id + ' 缺少有效情境、边界或关联模块',
  )
  const title = id + ' ' + titles[id]
  const folder = 'specs/' + directory(id) + '/'
  const plan = read(folder + 'plan.md')
  assert.ok(
    plan.startsWith('# ' + id + ' ') &&
      plan.includes('../../tests/') &&
      /\.\.\/\.\.\/(?:backend|desktop|mac|frontend|shared|scripts|examples|sdk)\//.test(plan),
    id + ' 需有正确标题、实现与测试链接',
  )
  for (const h of headings) {
    const piece = plan
      .split('## ' + h + '\n')[1]
      ?.split('\n## ')[0]
      .trim()
    assert.ok(piece?.length >= 15, id + ' 技术设计缺少 ' + h)
  }
  plans.set(folder + 'plan.md', plan)
  const scope = rules.filter((r) => r[1] === id)
  const cover = scope.map((r) => r[0])
  assert.ok(
    cover.length &&
      rows[i][3] === (cover.length === 1 ? cover[0] : cover[0] + '–' + cover.at(-1)) &&
      cover.every((a, j) => Number(a.slice(1)) === Number(cover[0].slice(1)) + j),
    id + ' 编号对照关系有误',
  )
  const states = scope.map(([a]) => evidence.get(a).state)
  const state = statuses[Math.max(...states.map((v) => statuses.indexOf(v)))]
  const tests = [
    ...new Set(
      Array.from(plan.matchAll(/\]\(\.\.\/\.\.\/(tests\/[\w.-]+\.test\.mjs)\)/g), (m) => m[1]),
    ),
  ]
  assert.ok(tests.length, id + ' 需要可执行的回归用例')
  const affected = ids.filter((m) => modules[m].related.includes(id))
  const files = Array.from(
    new Set(
      Array.from(
        plan.matchAll(/\]\(\.\.\/\.\.\/((?:backend|desktop|mac|frontend|shared|scripts|examples|sdk)\/[\w./-]+)\)/g),
        (m) => m[1],
      ),
    ),
  )
  const nav =
    '[模块总表](../README.md) · [技术设计](plan.md) · [验证任务](tasks.md) · [产品需求](../../docs/agent-working-prd.md)'
  const detail = existsSync(resolve(root, 'docs/' + id + '.md'))
    ? ' · [使用说明](../../docs/' + id + '.md)'
    : ''
  generate(
    folder + 'spec.md',
    [
      '# ' + title + ' · 需求规格',
      nav + detail,
      '## 用户场景',
      story,
      '## 交付范围',
      rows[i][2].replace(/。$/, '') + '。' + boundary,
      '## 验收条件',
      scope
        .map(
          ([a, , scenario, condition]) =>
            '### ' + a + ' ' + scenario + '\n\n' + condition.replace(/。$/, '') + '。',
        )
        .join('\n\n'),
      '## 变更影响',
      '业务归属为「' + domain + '」。修改前核对 ' + links(related, '../') + '。',
      '在模块清单中引用本模块的有 ' + links(affected, '../') + '。',
    ].join('\n\n'),
  )
  const lines = [
    '# ' + title + ' · 验证任务',
    '[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)',
    '## 验证路径',
    '遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。',
    '在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。',
    "```sh\nnode --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs\n```",
    tests.map((file) => '- [' + file + '](../../' + file + ')').join('\n'),
    '## 逐项记录',
  ]
  for (const [a, , scenario] of scope) {
    const { file, state, proof, gap } = evidence.get(a)
    const items = [
      '### ' + a + ' ' + scenario + ' · ' + state,
      '- [' + (['未通过', '待开发'].includes(state) ? ' ' : 'x') + '] 核对本机行为。' + proof,
    ]
    if (state !== '本机通过') items.push('- [ ] 继续复验。' + gap)
    else if (!['无', '无。', '—'].includes(gap)) items.push('- 验证边界。' + gap)
    items.push('- [查看原始验收记录](../../docs/acceptance/' + file + ')')
    lines.push(items.shift(), items.join('\n'))
  }
  generate(folder + 'tasks.md', lines.join('\n\n'))
  if (!groups.has(domain)) groups.set(domain, [])
  groups
    .get(domain)
    .push(
      '| [' +
        title +
        '](' +
        directory(id) +
        '/spec.md) | [设计](' +
        directory(id) +
        '/plan.md) | [' +
        rows[i][3] +
        '](' +
        directory(id) +
        '/tasks.md) | ' +
        state +
        ' | ' +
        related.join('、') +
        ' |',
    )
  Object.assign(modules[id], {
    title: titles[id],
    folder,
    scope: rows[i][2],
    state,
    files,
    tests,
    criteria: cover,
  })
}
const count = (type) => Array.from(evidence.values()).filter((e) => e.state === type).length
const intro = [
  '# Consors 模块设计总表',
  ids.length +
    ' 个里程碑，' +
    rules.length +
    ' 条验收条件。按条件计，' +
    statuses.map((s) => s + ' ' + count(s) + ' 条').join('，') +
    '。每个模块显示其中进度最低的一项。',
  '[设计与验收约定](../.specify/memory/constitution.md) · [产品需求文档](../docs/agent-working-prd.md) · [架构决策](../docs/architecture.md) · [代码依赖表](../docs/architecture/modules.md) · [复验清单](../docs/acceptance/README.md) · [机器可读索引](catalog.json)',
  '先读模块的需求规格，再查技术设计中的实现和接口。验收编号链接到复验命令与剩余问题。关联列列出变更时要一起核对的业务模块，允许双向引用。代码的实际依赖以构建结果为准。',
  '## 维护流程',
  '1. 在需求文档第 6、7 节分配稳定的 A 与 M 编号，在 [模块清单](modules.json) 编辑使用情境、边界和关联。\n2. 按[技术设计模板](../.specify/templates/plan-template.md) 维护对应模块的 plan.md，链接实现和测试。新模块沿用三位序号与至少两位 M 号的目录格式。跨模块补充工作可紧随原编号使用 .5，目录如 079-m79.5。\n3. 先运行对应回归并更新 [验收表](../docs/acceptance)。每行记录 A、M、状态、证据和边界。部分验证或未通过时必须写清剩余工作。\n4. 执行 `npm run specs:sync`，再执行 `npm run architecture` 更新代码依赖，检查差异，提交前执行 `npm run check:specs`。这两条命令不替代执行产品测试。规格、任务及索引从上述来源生成，直接改生成页会被同步覆盖。',
]
for (const [name, lines] of groups)
  intro.push(
    '## ' + name,
    [
      '| 模块需求 | 技术设计 | 验收任务 | 进度 | 关联 |',
      '| --- | --- | --- | --- | --- |',
      ...lines,
    ].join('\n'),
  )
generate('specs/README.md', intro.join('\n\n'))
const records = rules.map(([a]) => [a, evidence.get(a)])
const open = records.filter(([, e]) => e.state !== '本机通过')
const entries = [...new Set(records.map(([, e]) => e.file))]
const acceptance = [
  '# Consors 逐项验收与复验清单',
  '[模块设计总表](../../specs/README.md) · [产品需求](../agent-working-prd.md) · [架构决策](../architecture.md)',
  '本轮核对 ' +
    ids.length +
    ' 个里程碑的 ' +
    rules.length +
    ' 条条件。' +
    statuses.map((s) => s + ' ' + count(s) + ' 条').join('，') +
    '。需继续复验的条件分布在 ' +
    new Set(open.map(([, e]) => e.id)).size +
    ' 个模块。',
  '本机通过表示在记录所列版本、材料与运行方式下观察到预期结果。部分验证表示还有实际环境、实物文件或外部服务的证据待补。未通过表示已复现且尚未修复的差异。待开发表示尚未实现，不计为失败或通过。测试用例数与产品验收条件分别统计。',
  '## 分组记录',
  [
    '| 范围 | 条件数 | 本机通过 | 部分验证 | 未通过 | 待开发 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...entries.map((file) => {
      const group = records.filter(([, e]) => e.file === file)
      return (
        '| [' +
        file.slice(0, -3) +
        '](' +
        file +
        ') | ' +
        group.length +
        ' | ' +
        statuses.map((s) => group.filter(([, e]) => e.state === s).length).join(' | ') +
        ' |'
      )
    }),
  ].join('\n'),
  '## 待复验',
  open.length
    ? [
        '| 任务 | 条件 | 需要补齐的证据 |',
        '| --- | --- | --- |',
        ...open.map(
          ([a, e]) =>
            '| [' +
            e.id +
            ' ' +
            titles[e.id] +
            '](../../' +
            modules[e.id].folder +
            'tasks.md) | [' +
            a +
            ' ' +
            e.scenario +
            '](' +
            e.file +
            ') | ' +
            e.gap +
            ' |',
        ),
      ].join('\n')
    : '本轮没有待复验条件。',
  '## 复验与变更',
  '1. 打开对应任务，核对需求、设计和原始证据。先在隔离环境中使用测试数据复现，涉及付费、写入或外发时单独确认目标与授权。\n2. 记录日期、执行方式、实际输出和剩余限制，更新分组记录。运行 npm run specs:sync 重建总表。\n3. 按改动范围检查分层与文档，根据[项目 Agent 规范](../../agent.md)逐一回归受影响模块。新证据须能说明缺口已消除，不能只凭本机自动化通过提升验收结论。',
]
generate('docs/acceptance/README.md', acceptance.join('\n\n'))
const catalog =
  JSON.stringify(
    {
      generatedBy: 'scripts/specs.mjs',
      modules,
      evidence: Object.fromEntries(rules.map(([a]) => [a, evidence.get(a)])),
    },
    null,
    2,
  ) + '\n'
const path = resolve(root, 'specs/catalog.json')
if (!existsSync(path) || read('specs/catalog.json') !== catalog) {
  assert.ok(write, '机器可读目录已过期')
  assert.ok(
    !existsSync(path) || JSON.parse(read('specs/catalog.json')).generatedBy === 'scripts/specs.mjs',
    '目录文件非自动生成',
  )
}
pages.set('specs/catalog.json', catalog)
for (const [file, content] of [...pages, ...plans]) {
  if (!file.endsWith('.md')) continue
  for (const [, link] of content.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:https?:|#)/.test(link)) continue
    const target = relative(root, resolve(root, dirname(file), link.split('#')[0]))
      .split(sep)
      .join('/')
    assert.ok(
      !target.startsWith('..') && (pages.has(target) || existsSync(resolve(root, target))),
      file + ' 引用无效 ' + link,
    )
  }
}
if (write) for (const [name, text] of pages) writeFileSync(resolve(root, name), text)
console.log(
  ids.length +
    ' modules, ' +
    rules.length +
    ' criteria, ' +
    plans.size +
    ' plans. ' +
    statuses.map((s) => s + ' ' + count(s)).join(' / '),
)
