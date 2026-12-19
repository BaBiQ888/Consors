import { Building2, ChevronRight, Plus, UserRoundPlus } from 'lucide-react'
import { DepartmentPreference } from '../../modules/platform/views/Preferences'
import { StaffRow } from './Rows'
import { empty } from './display'
import { type ShellState } from '../hooks/useShell'

export function TeamPage({
  c,
  open,
  operate,
  page,
  revokePreference,
  staffPage,
  status,
  viewProjectFiles,
}: Pick<
  ShellState,
  | 'c'
  | 'open'
  | 'operate'
  | 'page'
  | 'revokePreference'
  | 'staffPage'
  | 'status'
  | 'viewProjectFiles'
>) {
  return (
    <>
      {page === 'team' && (
        <>
          <button className="link shelf-link" onClick={() => operate(17)}>
            <UserRoundPlus />
            人才管理
            <ChevronRight />
          </button>
          <div className="line">
            <span className="description">
              {c.staff.length} 名员工 · {c.depts.length} 个部门
            </span>
            <button className="link" onClick={() => open('department')}>
              <Plus />
              创建部门
            </button>
          </div>
          {c.depts.map((d) => (
            <div className="department" key={d}>
              <h3>
                <Building2 size={16} />
                {d}
                <small>{c.staff.filter((y) => y.dept === d).length}</small>
              </h3>
              <DepartmentPreference
                c={c}
                dept={d}
                source={viewProjectFiles}
                revoke={revokePreference}
              />
              {c.staff
                .filter((y) => y.dept === d)
                .map((p) => (
                  <StaffRow key={p.id} p={p} status={status} staffPage={staffPage} />
                ))}
              {!c.staff.some((y) => y.dept === d) && <p className="description">暂时没有成员</p>}
            </div>
          ))}
          {!c.depts.length && empty('创建部门，组建你的第一支团队')}
        </>
      )}
    </>
  )
}
