// Enter synthetic data through the same editable fields as a user.
// Keep the test documents and examples out of the shipped office.
import { load } from './load.mjs'
const { samplePrompt, sampleText } = await load('shared/domain/platform/work.ts')
const { sampleGoal, sampleMaterial, sampleTitle } = await load('shared/domain/collaboration/project.ts')
const { missionExample } = await load('shared/domain/employees/plan.ts')
const { auditPrompt } = await load('shared/domain/knowledge/audit.ts')
const { exampleGoal } = await load('shared/domain/collaboration/teamwork.ts')

export async function fillProject(ui) {
  if (ui.d.querySelector('[aria-label="项目类型"]'))
    await ui.click('首发文章模板', '[aria-label="项目类型"] button')
  await ui.fill('[aria-label="项目标题"]', sampleTitle)
  await ui.fill('[aria-label="项目目标"]', sampleGoal)
  await ui.fill('[aria-label="项目资料"]', sampleMaterial)
}
export async function fillMission(ui) {
  await ui.fill('[aria-label="团队目标"]', missionExample)
  await ui.fill('[aria-label="派工资料"]', sampleText)
}
export async function fillPrivate(ui, audit = false) {
  await ui.fill('[aria-label="工作要求"]', audit ? auditPrompt : samplePrompt)
  await ui.fill('[aria-label="参考资料"]', sampleText)
}
export async function fillTeam(ui) {
  await ui.fill('[aria-label="协作目标"]', exampleGoal)
  await ui.fill('[aria-label="协作原文"]', sampleText)
}
export async function fillMeeting(ui) {
  await ui.fill('[aria-label="会议名称"]', '首发文章评审会')
  await ui.fill('[aria-label="议题"]', '哪些材料可以用于首发？\n封面和初稿如何交接？')
  await ui.fill('[aria-label="会前资料"]', sampleText)
  await ui.fill('[aria-label="资料名称"]', '选题会记录.md')
}
