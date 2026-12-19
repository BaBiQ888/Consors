import Avatar from '../../modules/office/views/Avatar'
import { Clock3 } from 'lucide-react'
import { type Dialog } from '../application/routes'
import M25Templates from '../../modules/office/views/IndustriesTemplates'
import { ProfileFields } from '../../modules/employees/views/Career'
import { areaAt } from '../../../shared/domain/office/layout'
import { canManage, lookNames } from '../../../shared/domain/office/model'
import { type ShellState } from '../hooks/useShell'

export function OfficeForm({
  assignTo,
  c,
  current,
  editing,
  error,
  look,
  modal,
  occupied,
  prefSeat,
  sessionFor,
  setAssignTo,
  setLook,
  setTemplate,
  submit,
  template,
}: Pick<
  ShellState,
  | 'assignTo'
  | 'c'
  | 'current'
  | 'editing'
  | 'error'
  | 'look'
  | 'modal'
  | 'occupied'
  | 'prefSeat'
  | 'sessionFor'
  | 'setAssignTo'
  | 'setLook'
  | 'setTemplate'
  | 'submit'
  | 'template'
>) {
  if (!modal || !isFormDialog(modal)) return null
  return (
    <form onSubmit={submit}>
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
                aria-pressed={look === i}
                type="button"
                onClick={() => setLook(i)}
              >
                <Avatar look={i} size={43} />
              </button>
            ))}
          </div>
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
      {modal === 'assign' && (
        <>
          <label>
            交给谁
            <select name="owner" value={assignTo} onChange={(ev) => setAssignTo(ev.target.value)}>
              {c.staff.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name} · {y.role}
                  {current(y.id) || sessionFor(y.id) ? ' （已有任务）' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            任务内容
            <textarea
              name="title"
              required
              maxLength={160}
              placeholder="例如，为我们的 Agent 平台写一篇首发文章"
              rows={4}
            />
          </label>
          <p className="demo-note">
            <Clock3 size={16} />
            45 秒流程演示，不调用模型或生成文件
          </p>
        </>
      )}
      {modal === 'cancel' && <p>取消后将移除这条演示记录，员工可以接收新任务。</p>}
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
            assign: '确认派发',
            cancel: '确认取消',
            remove: '确认移除',
          }[modal]
        }
      </button>
    </form>
  )
}

function isFormDialog(
  value: Dialog,
): value is 'assign' | 'cancel' | 'remove' | 'department' | 'hire' | 'edit' | 'rename' | 'create' {
  return ['assign', 'cancel', 'remove', 'department', 'hire', 'edit', 'rename', 'create'].includes(
    value,
  )
}
