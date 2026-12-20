import { type Assignment } from '../../modules/employees/views/Delivery'
import { type Company, type Task, log, transition } from '../../../shared/domain/office/model'
import { type Launch } from '../../modules/projects/views/ProjectForms'
import { type Project } from '../../../shared/domain/collaboration/project'
import { type TemplateId } from '../../../shared/domain/office/industries'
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
  const [retryId, setRetryId] = useState('')
  function startProject() {
    if (live) enterProject(live.id)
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
  function assign(id = '') {
    if (!c.staff.length) {
      hire()
      return
    }
    setAssignTo(id || c.staff.find((y) => !current(y.id) && !sessionFor(y.id))?.id || c.staff[0].id)
    open('assign')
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
  function privateChat(id?: string, retry = '') {
    if (!c.staff.length) {
      hire()
      return
    }
    setRetryId(retry)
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
  function saveBody(body: string) {
    if (
      mutate((x) => {
        const job = x.tasks.find((y) => y.id === task)
        if (!job?.work || job.state !== 'review' || !body.trim())
          throw Error('文件已归档或内容为空')
        if (job.work.body !== body) resetRoutineChecks(x, job.id)
        job.work.body = body
        log(x, '编辑了「' + job.title + '」的交付稿')
      }, '交付稿已保存')
    )
      close()
  }
  function action(kind: 'pause' | 'resume' | 'revise' | 'accept') {
    mutate((x) => {
      const target = x.tasks.find((o) => o.id === task)!
      transition(x, target, kind, Date.now())
      log(
        x,
        { pause: '暂停', resume: '继续', revise: '退回', accept: '验收通过' }[kind] +
          '「' +
          target.title +
          '」',
      )
    }, { pause: '任务已暂停', resume: '继续演示', revise: '已退回修改', accept: '验收通过，项目已归档' }[kind])
  }

  return {
    look,
    setLook,
    template,
    setTemplate,
    assignTo,
    setAssignTo,
    prefSeat,
    suggestion,
    retryId,
    startProject,
    createProject,
    updateProject,
    launch,
    hire,
    assign,
    delegate,
    mission,
    privateChat,
    sendAssignment,
    saveBody,
    action,
  }
}
export type Assignments = ReturnType<typeof useAssignments>
