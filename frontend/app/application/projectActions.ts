import { type Feedback } from '../../../shared/domain/projects/review'
import { type Question } from '../../../shared/domain/collaboration/project'
import { type Session } from '../hooks/useSession'
import { type Navigation } from '../hooks/useNavigation'
import { type Overview } from '../hooks/useOverview'
import { type Assignments } from '../hooks/useAssignments'

export function projectActions({
  c,
  close,
  collaboration,
  dataRef,
  project,
  projectId,
  revisions,
  setError,
  toast,
  updateProject,
  workStore,
}: Pick<
  Session & Navigation & Overview & Assignments,
  | 'c'
  | 'close'
  | 'collaboration'
  | 'dataRef'
  | 'project'
  | 'projectId'
  | 'revisions'
  | 'setError'
  | 'toast'
  | 'updateProject'
  | 'workStore'
>) {
  function askProject(q: Question) {
    if (dataRef.current.active !== c.id) return false
    try {
      collaboration.ask(workStore, projectId, q)
      return true
    } catch (err) {
      toast((err as Error).message)
      return false
    }
  }
  function sendRevision(parent: number, feedback: Feedback, authorized: boolean) {
    if (dataRef.current.active !== c.id || !project) return false
    try {
      revisions.start(workStore, c.id, project.id, parent, feedback, authorized)
      setError('')
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  function stopRevision(id: string) {
    return updateProject((x, y) => revisions.stop(x, y, id), '已撤回返工，原稿保留')
  }
  function cancelProject() {
    if (updateProject((x, p) => collaboration.cancel(x, p), '项目已取消')) close()
  }
  function clearError() {
    setError('')
  }

  return { askProject, sendRevision, stopRevision, cancelProject, clearError }
}
