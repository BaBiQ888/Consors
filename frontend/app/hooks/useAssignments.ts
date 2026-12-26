import { supportsEntryFeedback } from '../../modules/platform/application/workspace'
import { type Assignment } from '../../modules/employees/views/Delivery'
import { type Company, type Task, log, transition } from '../../../shared/domain/office/model'
import { type Launch } from '../../modules/projects/views/ProjectForms'
import { type Project } from '../../../shared/domain/collaboration/project'
import { type TemplateId } from '../../../shared/domain/office/industries'
import { saveFileVersion, type FileEdit } from '../../../shared/domain/projects/fileVersions'
import { resetRoutineChecks } from '../../../shared/domain/projects/procedures'
import { useState } from 'react'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'
import { type Overview } from './useOverview'

export function useAssignments({
  c,
  close,
  collaboration,
  current,
  dataRef,
  enterProject,
  live,
  mutate,
  open,
  projectId,
  queue,
  sessionFor,
  setError,
  task,
  taskPage,
  workStore,
}: Pick<
  Session & Navigation & Overview,
  | 'c'
  | 'close'
  | 'collaboration'
  | 'current'
  | 'dataRef'
  | 'enterProject'
  | 'live'
  | 'mutate'
  | 'open'
  | 'projectId'
  | 'queue'
  | 'sessionFor'
  | 'setError'
  | 'task'
  | 'taskPage'
  | 'workStore'
>) {
  const [look, setLook] = useState(0),
    [template, setTemplate] = useState<TemplateId>('content'),
    [assignTo, setAssignTo] = useState(''),
    [prefSeat, setPrefSeat] = useState('')
  const [suggestion, setSuggestion] = useState<Task>()
  const [composeGoal, setComposeGoal] = useState<string>()
  const [retryId, setRetryId] = useState('')
  function startProject() {
    if (live && !supportsEntryFeedback()) enterProject(live.id)
    else open('proposal')
  }
  function createProject(commit: (x: Company) => Project) {
    let id = ''
    if (
      mutate((x) => {
        id = commit(x).id
      })
    ) {
      close()
      enterProject(id)
    }
  }
  function updateProject(act: (x: Company, p: Project) => void, msg?: string) {
    return mutate((x) => {
      const p = x.projects?.find((p) => p.id === projectId)
      if (!p || x.id !== c.id) throw Error('项目不存在')
      act(x, p)
    }, msg)
  }
  const launch: Launch = (choice, model) => {
    try {
      if (dataRef.current.active !== c.id) return
      collaboration.launch(workStore, projectId, choice, model)
      close()
    } catch (err) {
      setError((err as Error).message)
    }
  }
  function hire(seat = '') {
    setLook(c.staff.length % 6)
    setPrefSeat(seat)
    open('hire')
  }
  function delegate(retry = '') {
    setRetryId(retry)
    setSuggestion(undefined)
    open('delegate')
  }
  function mission(retry = '', suggested?: Task) {
    setSuggestion(suggested)
    setRetryId(retry)
    open('mission')
  }
  function privateChat(id?: string, retry = '', initialGoal?: string) {
    if (!c.staff.length) {
      hire()
      return
    }
    setRetryId(retry)
    setComposeGoal(initialGoal)
    setAssignTo(
      id ||
        c.staff.find((s) => s.role === '内容编辑' && !current(s.id) && !sessionFor(s.id))?.id ||
        c.staff.find((s) => !current(s.id) && !sessionFor(s.id))?.id ||
        c.staff[0].id,
    )
    open('compose')
  }
  function sendAssignment(input: Assignment) {
    try {
      if (dataRef.current.active !== c.id) return
      const id = queue.start(workStore, input, retryId)
      close()
      taskPage(id)
      return true
    } catch (err) {
      setError((err as Error).message)
    }
  }
  function saveBody(body: string, edit: FileEdit) {
    if (
      mutate((x) => {
        const job = x.tasks.find((y) => y.id === task)
        if (!job?.work || x.id !== c.id) throw Error('请重新打开文件。')
        const previous = job.work.body
        saveFileVersion(job, body, edit)
        if (previous !== job.work.body) resetRoutineChecks(x, job.id)
        const action = edit.operation === 'approve' ? '批准' : edit.operation === 'restore' ? '恢复' : '保存'
        log(x, action + '「' + job.title + '」V' + (job.fileVersions?.length ?? 1))
      }, edit.operation === 'approve' ? '已批准文件新版' : '交付稿已保存')
    )
      close()
  }
  function acceptTask() {
    mutate((x) => {
      const target = x.tasks.find((o) => o.id === task)
      if (!target?.work) throw Error('请重新选择有交付内容的任务。')
      transition(x, target, 'accept', Date.now())
      log(x, '验收通过「' + target.title + '」')
    }, '验收通过，项目已归档')
  }

  return {
    look,
    setLook,
    template,
    setTemplate,
    assignTo,
    composeGoal,
    prefSeat,
    suggestion,
    retryId,
    startProject,
    createProject,
    updateProject,
    launch,
    hire,
    delegate,
    mission,
    privateChat,
    sendAssignment,
    saveBody,
    acceptTask,
  }
}
export type Assignments = ReturnType<typeof useAssignments>
