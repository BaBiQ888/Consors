import { CompanyAssistant } from '../../modules/employees/views/CompanyAssistant'
import { StaffChat } from '../../modules/employees/views/StaffChat'
import { companyManager } from '../../modules/platform/application/workspace'
import { managerAppearance } from '../../modules/office/application/manager'
import Avatar from '../../modules/office/views/Avatar'
import { EmployeeDialog } from './EmployeeDialog'
import { Modal } from './display'
import { OfficeForm } from './OfficeForm'
import { OfficeHelp } from './OfficeHelp'
import { ProjectDialog } from './ProjectDialog'
import { type ShellState } from '../hooks/useShell'

export function ActiveDialog(state: ShellState) {
  const { modal, project, close } = state
  if (!modal) return null
  const dialogName = {
    assistant: '公司助手',
    managerChat: '和总经理聊天',
    agentSettings: '员工 AI 设置',
    delegate: '主管托管',
    mission: '目标派工',
    brief: '秘书简报',
    proposal: '新建协作项目',
    choice: project?.stage === 'failed' ? '重试交付' : 'CEO 拍板',
    files: '项目文件',
    stopProject: '取消协作项目？',
    compose: '员工私聊',
    reader: '交付文件',
    create: '创建公司',
    rename: '修改公司名称',
    department: '创建部门',
    hire: '招聘员工',
    edit: '编辑员工',
    help: '办公室指南',
    remove: '移除这件家具？',
  }

  return (
    <Modal key={modal === 'managerChat' ? 'managerChat' : 'dialog'} title={dialogName[modal]} close={close}>
      {modal === 'managerChat' ? (
        <div className="manager-chat" key={state.c.id}>
          <div className="ca-manager">
            <Avatar look={companyManager.look} appearance={managerAppearance} size={42} />
            <div>
              <strong>{state.c.name}</strong>
              <small>聊天不会自动派工。</small>
            </div>
            <button type="button" className="secondary" onClick={() => state.open('assistant')}>交代工作</button>
          </div>
          <StaffChat name={companyManager.name} chat={state.staffChat({ ...companyManager, appearance: managerAppearance })}
            budget={state.showBudget}
            models={() => { close(); state.operate(33) }}
            settings={() => { close(); state.operate(33) }} />
        </div>
      ) : modal === 'assistant' ? (
        <CompanyAssistant key={state.c.id} c={state.c}
          ready={!!state.duty && !state.dutyError && !!state.c.duty?.ledger && !state.storageWarning}
          manual={state.storageWarning ? undefined : (owner, goal) => state.privateChat(owner, '', goal)}
          hire={state.storageWarning ? undefined : () => state.hire()}
          ports={state.companyPorts}
          connect={() => { close(); state.operate(33) }}
          budget={state.showBudget}
          showWork={id => { close(); state.operate(72, { name: '工作单编号', text: '', workRoot: id }) }} />
      ) : ['proposal', 'choice', 'files', 'stopProject'].includes(modal) ? (
        <ProjectDialog {...state} />
      ) : ['agentSettings', 'brief', 'mission', 'delegate', 'compose', 'reader'].includes(modal) ? (
        <EmployeeDialog {...state} />
      ) : modal === 'help' ? (
        <OfficeHelp {...state} />
      ) : (
        <OfficeForm key={modal + state.editing?.id} {...state} />
      )}
    </Modal>
  )
}
