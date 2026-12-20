import { BudgetNote } from '../../modules/platform/views/Briefing'
import { DecisionForm, ProjectForm } from '../../modules/projects/views/ProjectForms'
import { ProjectFiles } from '../../modules/projects/views/ProjectFiles'
import { type ShellState } from '../hooks/useShell'

export function ProjectDialog({
  c,
  cancelProject,
  clearError,
  close,
  createProject,
  enterProject,
  mutate,
  duty,
  error,
  launch,
  modal,
  project,
  sendRevision,
  stopRevision,
  updateProject,
}: Pick<
  ShellState,
  | 'c'
  | 'cancelProject'
  | 'clearError'
  | 'close'
  | 'createProject'
  | 'enterProject'
  | 'mutate'
  | 'duty'
  | 'error'
  | 'launch'
  | 'modal'
  | 'project'
  | 'sendRevision'
  | 'stopRevision'
  | 'updateProject'
>) {
  return (
    <>
      {modal === 'proposal' ? (
        <>
          {duty && <BudgetNote c={c} />}
          <ProjectForm
            c={c}
            create={createProject}
            error={error}
            mutate={mutate}
            opened={(id) => {
              close()
              enterProject(id)
            }}
          />
        </>
      ) : modal === 'choice' ? (
        project && (
          <>
            {duty && <BudgetNote c={c} target={project.id} />}
            <DecisionForm c={c} p={project} launch={launch} error={error} />
          </>
        )
      ) : modal === 'files' ? (
        project && (
          <ProjectFiles
            key={project.id}
            c={c}
            p={project}
            change={updateProject}
            error={error}
            clearError={clearError}
            send={sendRevision}
            stop={stopRevision}
          />
        )
      ) : modal === 'stopProject' ? (
        <>
          <p className="description">
            停止尚未完成的任务并释放员工。已有群聊与文件会保留。已发出的模型请求可能仍然计费。
          </p>
          <div className="pair">
            <button className="secondary" onClick={close}>
              返回
            </button>
            <button className="primary" onClick={cancelProject}>
              确认取消项目
            </button>
          </div>
        </>
      ) : null}
    </>
  )
}
