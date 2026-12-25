import { useState } from 'react'
import { Palette, ChevronRight } from 'lucide-react'
import { AppearanceEditor } from '../../modules/office/views/AppearanceEditor'
import Avatar from '../../modules/office/views/Avatar'
import { type Dialog } from '../application/routes'
import M25Templates from '../../modules/office/views/IndustriesTemplates'
import { ProfileFields } from '../../modules/employees/views/Career'
import { areaAt } from '../../../shared/domain/office/layout'
import { canManage, lookNames } from '../../../shared/domain/office/model'
import { type ShellState } from '../hooks/useShell'

export function OfficeForm({
  c,
  editing,
  error,
  look,
  modal,
  occupied,
  prefSeat,
  setLook,
  setTemplate,
  submit,
  template,
}: Pick<
  ShellState,
  | 'c'
  | 'editing'
  | 'error'
  | 'look'
  | 'modal'
  | 'occupied'
  | 'prefSeat'
  | 'setLook'
  | 'setTemplate'
  | 'submit'
  | 'template'
>) {
  const [appearance, setAppearance] = useState(editing?.appearance)
  const [designing, design] = useState(false)
  if (!modal || !isFormDialog(modal)) return null
  return (
    <form onSubmit={(event) => submit(event, appearance ?? null)}>
      {['create', 'rename', 'department', 'hire', 'edit'].includes(modal) && (
        <label>
          {editing || modal === 'hire'
            ? '员工姓名'
            : modal === 'department'
              ? '部门名称'
              : '公司名称'}
          <input
            name="name"
            required
            maxLength={editing || modal === 'hire' ? 10 : 24}
            autoComplete="off"
            placeholder={
              editing || modal === 'hire'
                ? '例如 小麦'
                : modal === 'department'
                  ? '例如 研发部'
                  : '给公司起个名字'
            }
            defaultValue={editing?.name || (modal === 'rename' ? c.name : '')}
          />
        </label>
      )}
      {modal === 'create' && <M25Templates value={template} onChange={setTemplate} />}
      {(modal === 'hire' || modal === 'edit') && (
        <>
          <ProfileFields staff={editing} />
          <div className="looks">
            {lookNames.map((name, i) => (
              <button
                key={name}
                aria-label={name}
                aria-pressed={!appearance && look === i}
                type="button"
                onClick={() => {
                  setLook(i)
                  setAppearance(undefined)
                }}
              >
                <Avatar look={i} size={43} />
              </button>
            ))}
          </div>
          <button type="button" className="custom-look" onClick={() => design(true)}>
            {appearance ? (
              <Avatar look={look} appearance={appearance} size={34} />
            ) : (
              <Palette size={17} />
            )}
            自定义形象
            <ChevronRight size={16} />
          </button>
          {designing && (
            <AppearanceEditor
              look={look}
              appearance={appearance}
              cancel={() => design(false)}
              apply={(draft) => {
                setAppearance(draft)
                design(false)
              }}
            />
          )}
          <label>
            职位
            <input
              name="role"
              required
              maxLength={20}
              placeholder="例如 产品经理"
              defaultValue={editing?.role}
            />
          </label>
          <div className="pair">
            <label>
              部门
              <select
                name="dept"
                defaultValue={
                  editing?.dept ||
                  areaAt(
                    c.layout,
                    c.items.find((i) => i.id === prefSeat) ?? { x: Infinity, z: Infinity },
                  )?.dept ||
                  c.depts.at(-1)
                }
              >
                {c.depts.length ? (
                  c.depts.map((d) => <option key={d}>{d}</option>)
                ) : (
                  <option value="">总经办（新建）</option>
                )}
              </select>
            </label>
            <label>
              直属上级
              <select name="boss" defaultValue={editing?.boss || ''}>
                <option value="">CEO · 你</option>
                {c.staff
                  .filter((y) => canManage(c, editing?.id || '', y.id))
                  .map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label>
            专属工位
            <select
              name="seat"
              defaultValue={
                editing?.seat ||
                prefSeat ||
                c.items.find((i) => i.kind === 'desk' && !occupied(i.id))?.id ||
                ''
              }
            >
              {c.items
                .filter(
                  (i) =>
                    i.kind === 'desk' && (!occupied(i.id) || editing?.id === occupied(i.id)?.id),
                )
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.id} 工位
                    {areaAt(c.layout, i) ? ' · ' + areaAt(c.layout, i)!.name : ''}
                  </option>
                ))}
              <option value="">自动添加新工位</option>
            </select>
          </label>
        </>
      )}
      {modal === 'remove' && <p>移除后可以在布置面板中撤销。</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary wide" type="submit">
        {
          {
            create: '创建并进入',
            rename: '保存名称',
            department: '确认创建',
            hire: '确认入职',
            edit: '保存档案',
            remove: '确认移除',
          }[modal]
        }
      </button>
    </form>
  )
}

function isFormDialog(
  value: Dialog,
): value is 'remove' | 'department' | 'hire' | 'edit' | 'rename' | 'create' {
  return ['remove', 'department', 'hire', 'edit', 'rename', 'create'].includes(value)
}
