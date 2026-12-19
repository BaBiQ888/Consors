import {
  ArrowRight,
  ChartNoAxesCombined,
  Check,
  CodeXml,
  LayoutGrid,
  Palette,
  CalendarDays,
  UsersRound,
} from 'lucide-react'
import { templateIds, templateTitle, templatePreview, type TemplateId } from '../../../../shared/domain/office/industries'

const icons = {
  content: UsersRound,
  empty: LayoutGrid,
  software: CodeXml,
  design: Palette,
  consulting: ChartNoAxesCombined,
  assistant: CalendarDays,
}

type Props = { value: TemplateId; onChange: (id: TemplateId) => void }

export default function M25Templates({ value, onChange }: Props) {
  const selection = templatePreview(value)
  return (
    <section className="m25-picker" aria-label="选择初始团队">
      <div className="m25-heading">
        <h3>选择初始团队</h3>
        <span>
          {selection.roles.length
            ? '4 人 · ' + (value === 'content' ? 3 : 2) + ' 个部门'
            : '2 个空工位'}
        </span>
      </div>
      <div className="templates m25-grid" role="group" aria-label="公司模板">
        {templateIds.map((id) => {
          const Icon = icons[id]
          return (
            <button
              type="button"
              key={id}
              data-template={id}
              aria-pressed={value === id}
              aria-label={templateTitle(id)}
              className={value === id ? 'picked' : ''}
              onClick={() => onChange(id)}
            >
              <span className="m25-icon">
                <Icon size={18} aria-hidden />
              </span>
              <strong>{templateTitle(id)}</strong>
              <small>{templatePreview(id).summary}</small>
              {value === id && <Check size={16} aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="m25-preview" aria-live="polite" aria-atomic="true">
        {selection.title ? (
          <>
            <div className="m25-sample">
              <span>首单示例</span>
              <strong>{selection.title}</strong>
            </div>
            <p>{selection.goal}</p>
            <div className="m25-roles" aria-label="团队岗位">
              {selection.roles.map((role) => (
                <span key={role}>{role}</span>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="m25-sample">
              <strong>从第一位员工开始</strong>
            </div>
            <p>先在「员工」里创建部门并招聘，再选一位主管和一名执行人，即可开始团队协作。</p>
            <div className="m25-path">
              建部门
              <ArrowRight />
              招员工
              <ArrowRight />
              派任务
            </div>
          </>
        )}
      </div>
      <p className="description">原有公司会保留。点击左上角的公司名称即可切换。</p>
    </section>
  )
}
