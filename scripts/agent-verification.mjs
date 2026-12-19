// Bundled from the same domain modules as the release page. No GUI, account,
// browser profile, customer file or external model participates in this check.
import assert from 'node:assert/strict'
import { makeCompany } from '../shared/domain/office/model.ts'
import { plan, execute, sample as launch } from '../frontend/modules/employees/application/planning.ts'
import { next, demoGoal, extract, fair } from '../frontend/modules/tools/application/browser.ts'
import {
  evidence,
  preview,
  activate,
  activeRules,
  sample,
  track,
  switchVersion,
} from '../shared/domain/knowledge/learning.ts'
import { chains, safeReport } from '../frontend/modules/quality/application/traces.ts'
import { trace, linkTrace, readTrace, clearTrace, relatedRuns } from '../frontend/modules/quality/application/trace.ts'
import { columns, totals, report } from '../shared/domain/tools/recipe.ts'

export async function verifyAgents(checkTotals, log) {
  const c = makeCompany('花期工作室', true)
  const now = Date.now()
  const controller = new AbortController()
  function event(module, run, step) {
    trace(c.id, { module, run, step, start: now, end: Date.now(), status: 'done' })
  }
  try {
    const page = {
      title: '会展演练',
      url: fair + '/',
      limited: false,
      rejected: 0,
      rows: [],
      links: [],
      tables: [],
      forms: [
        {
          action: fair + '/search',
          fields: [
            { key: 'q', label: '搜索', required: true },
            { key: 'lang', label: '语言', required: false },
          ],
        },
      ],
    }
    const search = next(page, demoGoal, [page.url])
    assert.equal(search.kind, 'search')
    assert.deepEqual(search.values, ['设计', 'zh'])
    const link = next(
      {
        ...page,
        url: search.url,
        forms: [],
        links: [
          { url: fair + '/intro', label: '交通指南', file: false },
          { url: fair + '/events', label: '设计开放日', file: false },
        ],
      },
      demoGoal,
      [page.url, search.url],
    )
    assert.equal(link.kind, 'link')
    assert.equal(link.link.url, fair + '/events')
    const found = {
      ...page,
      url: link.link.url,
      forms: [],
      tables: [
        {
          name: '场次表',
          head: ['场次', '展区', '余位'],
          rows: [
            ['10:00', '主展厅', '24'],
            ['14:30', '创意工坊', '8'],
          ],
        },
      ],
    }
    const action = next(found, demoGoal, [page.url, search.url, found.url])
    assert.equal(action.kind, 'extract')
    const csv = extract(found, action.table, action.selected)
    assert.equal(csv.csv, true)
    event(45, 'fair', '采集表格')
    log('M45 在内存示例中填入查询、选择匹配链接，导出两场活动的表格')
    const [col] = columns(csv.body)
    assert.equal(col.name, '余位')
    const stats = totals(col.values)
    assert.deepEqual(stats, [2, 32, 8, 24])
    const both = await checkTotals(col.values)
    linkTrace(c.id, 'summary', 'fair')
    event(44, 'summary', '汇总余位')
    const text = report(col.name, stats, both)
    const draft = plan(c, {
      name: '余位汇总.txt',
      text,
      goal: '提取关键数字与要点，保留原文行号。',
    })
    linkTrace(c.id, draft.id, 'summary')
    const result = await execute(c, draft, true, controller.signal)
    assert.equal(result.status, 'done')
    assert.match(result.body, /余位合计 32/)
    const release = await execute(c, plan(c, launch), true, controller.signal)
    assert.equal(release.status, 'done')
    assert.ok(release.steps.some((x) => x.corrected && x.attempts === 2))
    log('M43 从合计数生成带出处的简报。另一份发布计划扩大检索范围重试，找回遗漏的风险')
    const keys = evidence(c, '', '', true).map((s) => s.key)
    const proposed = preview(c, { company: c.id, owner: '', keys, demo: true, feedback: '' })
    const before = plan(c, sample)
    activate(c, proposed, true)
    const changed = plan(c, { ...sample, rules: activeRules(c, before.input.lead) })
    assert.equal(changed.steps.length, before.steps.length + 2)
    const work = await execute(c, changed, true, controller.signal)
    assert.equal(work.status, 'done')
    assert.match(work.body, /原文行号索引/)
    assert.match(work.body, /小林负责周四前提交报名表格/)
    switchVersion(c, c.id, track(c, ''), 0, true)
    assert.equal(activeRules(c).length, 0)
    log('M46 预演并启用三条改进，确认交付新增分工、风险和行号索引，停用后恢复原流程')
    const events = readTrace(c.id)
    const ids = relatedRuns(events, draft.id)
    const linked = chains(c, events).filter((row) => ids.has(row.run))
    const safe = safeReport(linked)
    assert.doesNotMatch(safe, /主展厅|余位合计|fair.example|花期工作室/)
    const { traces } = JSON.parse(safe)
    assert.deepEqual(traces.map((t) => t.module).sort(), [43, 44, 45])
    assert.equal(traces.filter((t) => t.parent).length, 2)
    assert.equal(traces.find((t) => t.module === 43).status, 'done')
    log('M47 将采集、汇总、规划关联起来，导出报告未包含资料、网址或公司名')
  } finally {
    controller.abort()
    clearTrace(c.id)
  }
}
