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
    assign: '派发演示任务',
    help: '办公室指南',
    cancel: '取消这项任务？',
    remove: '移除这件家具？',
  }

  return (
    <Modal title={dialogName[modal]} close={close}>
      {['proposal', 'choice', 'files', 'stopProject'].includes(modal) ? (
        <ProjectDialog {...state} />
      ) : ['agentSettings', 'brief', 'mission', 'delegate', 'compose', 'reader'].includes(modal) ? (
        <EmployeeDialog {...state} />
      ) : modal === 'help' ? (
        <OfficeHelp {...state} />
      ) : (
        <OfficeForm {...state} />
      )}
    </Modal>
  )
}
