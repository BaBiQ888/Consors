// Use a separate in-memory company and the same local Pi work queue as the
// game. No demo data touches the active company, external model, or gateway.
import { uid } from '../../shared/domain/office/model'
import { ReviewExampleStore } from '../modules/platform/application/dispatch'
import { roles, sampleTitle, sampleGoal, sampleMaterial, acceptProject } from '../../shared/domain/collaboration/project'
import { prepare, TeamQueue } from '../modules/collaboration/application/team'
import { RevisionQueue } from '../modules/projects/application/revisions'
import { remember, edit } from '../../shared/domain/projects/review'
export const demoName = '纸飞机编辑部 · 审阅示例'
export async function makeDemo() {
  const store = new ReviewExampleStore()
  const current = () => store.read().companies[0]
  const latest = () => current().projects![0]
  current().name = demoName
  const ids = Object.fromEntries(roles.map((k, i) => [k, current().staff[i].id])) as Record<
    (typeof roles)[number],
    string
  >
  const team = new TeamQueue(),
    revisions = new RevisionQueue()
  async function deliver(title: string, goal: string, text: string, name: string) {
    const start = await prepare(
      current(),
      {
        ids,
        title,
        goal,
        limit: 1,
        due: '明早 9 点',
        authorized: true,
        source: { id: uid(), name, text },
      },
      new AbortController().signal,
    )
    const p = start(current())
    await team.launch(store, p.id, { route: 'feature', reason: '读者需要看清具体步骤。', evidence: '' })
    if (latest().stage !== 'review') throw Error(latest().error || '示例立项失败')
  }
  await deliver(sampleTitle, sampleGoal, sampleMaterial, '产品手册（示例）.md')
  await revisions.start(store, current().id, latest().id, 1, {
    action: 'question',
    line: 3,
    note: '开头少讲功能，用找不到采访原文的困难引出做法。',
    title: '',
    replacement: '',
  })
  const revised = latest().review!.versions[1]
  if (!revised) throw Error('示例返工未完成')
  edit(
    current(),
    latest(),
    2,
    revised.body.replace(/^# .+/, '# 如何找回采访里的关键一句'),
    '备选标题，留给下一次选题会。',
    Date.now(),
  )
  acceptProject(current(), latest(), Date.now(), 2)
  remember(current(), latest(), 2, 'question', Date.now())
  await deliver(
    '把评审意见交给编辑',
    '整理一篇审阅上手指南，说明批注、返工和批准的区别。',
    [
      '# 审阅手册（示例）',
      '在项目文件中打开正文，找到需要调整的段落。',
      '批注会随返工稿保留，编辑按所选操作提交修改。',
      '对比视图会标出新增与删除的行。',
      '验收时选中要批准的正文版本，封面会随这个版本一起归档。',
    ].join('\n'),
    '审阅手册（示例）.md',
  )
  const line =
    latest()
      .tasks!.editor.output!.split('\n')
      .findIndex((t) => t.includes('找到需要调整的段落')) + 1
  await revisions.start(store, current().id, latest().id, 1, {
    action: 'replace',
    line,
    title: '一条批注，怎样变成新稿？',
    note: '写清楚批注按钮在哪里，标题改成读者的问题。',
    replacement:
      '进入「项目 → 文件中心」，打开正文，点段落右边的批注图标，把修改意见交给编辑。〔第 2 行〕',
  })
  if (latest().review!.versions.length !== 2) throw Error('示例返工未完成')
  return current()
}
