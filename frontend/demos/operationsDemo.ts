import { makeCompany, transition, uid } from '../../shared/domain/office/model'
import { sampleText } from '../../shared/domain/platform/work'
import { collaborate, exampleGoal, saveRun } from '../../shared/domain/collaboration/teamwork'
import { install, localCatalog, setGrant, runLocalTool, recordTool } from '../../shared/domain/tools/skills'
import { remember } from '../../shared/domain/knowledge/library'
import { beginTurn, convene, decide, findMeeting, finishTurn, interject } from '../../shared/domain/collaboration/meetings'
import { hire, train } from '../../shared/domain/office/talent'
import { saveRevision, addNote } from '../../shared/domain/projects/documents'
import { localDay, record } from '../../shared/domain/organization/finance'

export const practiceName = '松林编辑部 · 经营示例'

// Run the real local paths in a new company. This fixture never inherits the
// current company's data, schedules, connector access, or model allowance.
export async function practiceCompany() {
  const c = makeCompany(practiceName, true)
  const [secretary, lead, editor, artist] = c.staff
  const proofreader = hire(c, 2, {
    name: '宁言',
    role: '审校编辑',
    dept: lead.dept,
    boss: lead.id,
    seat: '',
    rating: 4,
  })
  train(c, proofreader, 'careful')
  const source = { id: uid(), name: '首发选题会记录（示例）.md', text: sampleText }
  remember(c, {
    name: source.name,
    text: sampleText,
    origin: '示例资料',
    audience: { kind: 'company' },
  })
  const item = localCatalog.find((s) => s.id === 'actions')!
  install(c, item)
  setGrant(c, item.id, editor.id, true)
  const list = runLocalTool(c, editor.id, item.id, sampleText)
  recordTool(c, editor.id, item, '本地示例', true, list.length)
  setGrant(c, item.id, editor.id, false)
  const result = await collaborate(
    c,
    {
      goal: exampleGoal,
      source,
      authorized: true,
      engine: 'extract',
      allowSkills: false,
      lead: lead.id,
      pool: [editor.id, secretary.id, artist.id],
    },
    new AbortController().signal,
  )
  if (!result.task?.work?.body) throw Error(result.run.message)
  saveRun(c, result)
  transition(c, result.task, 'accept', Date.now())
  const meeting = convene(c, {
    title: '首发前审校会',
    sourceName: source.name,
    source: sampleText,
    members: [lead.id, editor.id, proofreader],
    rounds: 1,
    limit: 0,
    topics: ['客户引语尚未取得书面授权，如何处理？'],
  })
  for (const text of ['请核对客户引语授权。', '尚未收到书面授权。', '建议先交内部审核。'])
    finishTurn(c, beginTurn(c, meeting, 0, 'local'), text)
  interject(findMeeting(c, meeting), 0, '未授权的引语不采用，先交内部审核，不对外发布。')
  decide(c, meeting, 0, '逐条核对引用授权，将缺失项列给主管。', {
    owner: proofreader,
    due: '周四中午',
    format: '风险核查单',
  })
  saveRevision(c, {
    title: '选题会开支（示例）',
    source: '经营示例',
    content: {
      kind: 'xlsx',
      sheets: [
        {
          name: '制作成本',
          rows: [
            ['项目', '美元'],
            ['内容校对', '12'],
            ['封面排版', '8'],
            ['合计', '=SUM(B2:B3)'],
          ],
        },
      ],
    },
  })
  saveRevision(c, {
    title: '首发评审',
    source: source.name,
    content: {
      kind: 'pptx',
      slides: [
        {
          title: '首发文章的交稿安排',
          body: '阿言周四中午前提交初稿。\n阿禾周四下午提交两版封面。',
        },
        {
          title: '发布前需核实',
          body: '客户引语尚未获得书面授权。\n内部验收后，另请 CEO 确认发布时间。',
        },
      ],
    },
  })
  const file = saveRevision(c, {
    title: '首发协作简报',
    source: source.name,
    content: {
      kind: 'docx',
      text: result.task.work.body,
    },
  })
  addNote(c, file, 1, proofreader, '请核对文中每条客户引语的书面授权。')
  const shared = { target: result.task.id, day: localDay(Date.now()) }
  record(c, { ...shared, amount: 20000000, kind: 'expense', note: '示例 · 校对及排版' }, true)
  record(c, { ...shared, amount: 50000000, kind: 'income', note: '示例 · 已交付简报稿费' }, true)
  return c
}
