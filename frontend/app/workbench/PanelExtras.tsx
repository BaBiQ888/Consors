import { AftercareGuide } from '../../modules/quality/views/AftercareHome'
import { type Company } from '../../../shared/domain/office/model'
import { Handoff } from '../../modules/tools/views/Workflow'
import Recipes from '../../modules/tools/views/Recipes'
import { modules } from './registry'
import { practiceName } from '../../demos/operationsDemo'
import { sampleRole } from '../../modules/organization/application/expansion'
import { useWorkbench } from './useWorkbench'

export function PanelExtras({
  c,
  active,
  change,
  resume,
  setResume,
  user,
  selected,
  context,
}: Pick<
  ReturnType<typeof useWorkbench>,
  'active' | 'change' | 'resume' | 'setResume' | 'user' | 'selected' | 'context'
> & { c: Company }) {
  const growth = sampleRole(c)
  return (
    <>
      {active.id >= 53 && active.id <= 57 && (
        <AftercareGuide key={'guide-' + selected.key} id={active.id} seed={selected.seed} />
      )}
      {active.id >= 48 && active.id <= 52 && <Handoff id={active.id} seed={selected.seed} />}
      {active.id === 44 && <Recipes key={'recipe' + selected.key} {...context} />}
      {resume && (active.id === 22 || (active.id === 59 && resume.id === 60)) && (
        <section
          className="relay-start ws-row"
          aria-label={resume.id === 60 ? '待转交的桌面文稿' : '待转交的沙箱输出'}
        >
          <strong>{resume.seed.name}</strong>
          <span>
            {user
              ? '仅带入编辑区，提交前可核对内容。'
              : '请先登录。输出仅保留在本页，离开此模块将丢弃。'}
          </span>
          {user && (
            <button className="ws-primary" onClick={() => change(resume.id, resume.seed)}>
              继续转交
            </button>
          )}
          {active.id === 22 && user && resume.id === 60 && (
            <button className="ws-btn" onClick={() => change(59)}>
              先管理组织
            </button>
          )}
          <button className="ws-btn" onClick={() => setResume(undefined)}>
            放弃转交
          </button>
        </section>
      )}
      {growth && (
        <div className="ws-demo-label ws-tour">
          <b>成长示例 · {growth}</b>
          {modules
            .filter((m) => m.id >= 20 && m.id <= 24)
            .map((m) => (
              <button key={m.id} onClick={() => change(m.id)} aria-pressed={m.id === active.id}>
                {m.name}
              </button>
            ))}
        </div>
      )}
      {c.name === practiceName && (
        <p className="ws-demo-label">
          经营示例 · 业务与收支均为演示数据，可通过左上角公司菜单切回原公司。
        </p>
      )}
    </>
  )
}
