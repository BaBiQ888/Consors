import { Builder } from './Builder'
import { areaAt, designError, type Snapshot } from './layout'
import { FloorGuide } from './FloorGuide'
import type { Room } from './rooms'
import { AgentEntry, AgentSettings } from './AgentSettings'
import { employee as findEmployee, validAgent } from './agent'
import { occupiedBy, involved, personalities, personality, type Persona, type grades } from './people'
import { MissionForm } from './Mission'
import { MissionEntry, SupervisorInbox } from './SupervisorPanel'
import { ProfileFields, Career, Teaching } from './Career'
import { LightPicker } from './LightPicker'
import { deskSignal, periodAt, lightKey, loadLight, type Mode, type Signal } from './studio'
import { DutyClient, hosted, runStatus } from './duty'
import { BriefButton, DutyPanel, BudgetNote } from './Briefing'
import { demoName, makeDemo } from './demo'
import { useState, useEffect, useLayoutEffect, useRef, type ReactNode, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Sofa,
  LibraryBig,
  ArrowDown,
  MessageCircle,
  MessagesSquare,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Heart,
  Armchair,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FolderKanban,
  House,
  LayoutGrid,
  Leaf,
  Maximize,
  Minus,
  MousePointer2,
  Move,
  PanelRightClose,
  PanelRightOpen,
  PawPrint,
  Pencil,
  Plus,
  RotateCw,
  Save as SaveIcon,
  Download,
  Upload,
  Send,
  Trash2,
  UserRoundPlus,
  UsersRound,
  X,
  Clock3,
  Cat,
  Dog,
  Pause,
  Play,
  LampFloor,
  CheckCheck,
  Tags,
  FileText,
  Undo2,
  Redo2,
  PenTool,
  Box,
  Shapes,
  Monitor,
} from 'lucide-react'
import {
  makeCompany,
  interrupt,
  backup,
  restore,
  firstSave,
  storeKey,
  uid,
  log,
  canManage,
  addTask,
  transition,
  advance,
  progress,
  newItem,
  decor,
  lookNames,
  type Company,
  type Staff,
  type Item,
  type Save,
  type Task,
} from './model'
import { office, type EventHooks } from './office'
import Avatar from './Avatar'
import { Compose, Receipt, Reader, WorkActions, type Assignment } from './Delivery'
import { WorkQueue } from './tasks'

import { turnTime, meeting, occupation, reserved, participant, running, type Project } from './project'
import { TeamQueue } from './team'
import { ProjectEntry, ProjectCard, ProjectRoom } from './Meeting'
import { ProjectForm, DecisionForm, type Launch } from './ProjectForms'
import { RevisionQueue } from './revisions'
import { FileCenter } from './FileCenter'
import { DepartmentPreference } from './Preferences'
import { revoke } from './review'
import { ProjectFiles } from './ProjectFiles'

type Page =
  | 'library'
  | 'meeting'
  | 'room'
  | 'home'
  | 'team'
  | 'projects'
  | 'build'
  | 'employee'
  | 'task'
  | 'company'
type Dialog =
  | 'agentSettings'
  | 'delegate'
  | 'mission'
  | 'brief'
  | 'proposal'
  | 'choice'
  | 'files'
  | 'stopProject'
  | 'compose'
  | 'reader'
  | 'create'
  | 'rename'
  | 'department'
  | 'hire'
  | 'edit'
  | 'assign'
  | 'help'
  | 'cancel'
  | 'remove'
type Mutate = (f: (c: Company) => void, message?: string) => boolean
const nav = [
  { page: 'home', label: '办公室', icon: House },
  { page: 'team', label: '员工', icon: UsersRound },
  { page: 'projects', label: '项目', icon: FolderKanban },
  { page: 'meeting', label: '会议', icon: MessagesSquare },
  { page: 'build', label: '布置', icon: Armchair },
] as const
const itemIcons = {
  desk: Monitor,
  plant: Leaf,
  lamp: LampFloor,
  stool: Shapes,
  sofa: Sofa,
  shelf: LibraryBig,
}
const clock = (t: number) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
const states = {
  blocked: '待授权',
  failed: '失败',
  stopped: '已停止',
  doing: '进行中',
  paused: '已暂停',
  review: '待验收',
  done: '已完成',
}
const taskLabel = (t: Task) =>
  t.state === 'blocked' && t.work?.step === '待补资料' ? '待补资料' : states[t.state]
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(storeKey) || 'null') as Save
    if (s?.companies.some((c) => c.id === s.active)) {
      s.companies.forEach(interrupt)
      return s
    }
  } catch {}
  return firstSave()
}
function Mark() {
  return (
    <svg viewBox="0 0 48 48" width="43" height="43" aria-hidden>
      <rect width="48" height="48" rx="14" fill="#1e5546" />
      <path d="m7 19 13 2 17-13-4 21-11 8z" fill="#f7f5d9" />
      <path d="M7 19 19 35 34 29 20 21" fill="#b8d788" />
      <path d="m20 21 2 16 5-11 10-18" fill="#79b38b" />
      <circle cx="13.5" cy="12" r="3.5" fill="#f9ad59" />
    </svg>
  )
}
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector<HTMLElement>('input:not([type=file]):not([type=checkbox]),textarea')?.focus()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="modal-inner">
        <div className="titleline">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
const taskStatus = (t: Task | undefined, activity?: string) =>
  t
    ? {
        blocked: '待授权',
        failed: '执行失败',
        stopped: '已停止',
        doing: '工作中',
        review: '待验收',
        paused: '已暂停',
        done: '在工位',
      }[t.state]
    : activity || '在工位'
function Status({ label }: { label: string }) {
  return (
    <span
      className={
        'status ' +
        (label === '工作中' || label === '进行中'
          ? 'work'
          : label === '待验收'
            ? 'review'
            : label === '已暂停'
              ? 'paused'
              : '')
      }
    >
      <i />
      {label}
    </span>
  )
}
function meter(t: Task, now: number) {
  const n = Math.floor(progress(t, now) * 100)
  return (
    <div className="meter">
      <div>
        <span style={{ width: n + '%' }} />
      </div>
      <small>{n}%</small>
    </div>
  )
}
function App() {
  const [data, setData] = useState(load),
    dataRef = useRef(data)
  const c = data.companies.find((x) => x.id === data.active)!
  const [error, setError] = useState(''),
    [volatile, setVolatile] = useState(false)
  const [page, setPage] = useState<Page>('home'),
    [hidden, hide] = useState(false)
  const [modal, setModal] = useState<Dialog | null>(null),
    [employee, setEmployee] = useState(''),
    [task, setTask] = useState(''),
    [selected, setSelected] = useState('')
  const [acts, setActs] = useState<Record<string, string>>({}),
    [zoom, setZoom] = useState(1),
    [cameraRoom, setCameraRoom] = useState<Room>('all'),
    [tags, setTags] = useState(true)
  const [now, tick] = useState(Date.now()),
    [notice, setNotice] = useState(''),
    [filter, setFilter] = useState('全部')
  const [look, setLook] = useState(0),
    [template, setTemplate] = useState(true),
    [assignTo, setAssignTo] = useState(''),
    [prefSeat, setPrefSeat] = useState('')
  const [loadingDemo, setLoadingDemo] = useState(false)
  const [demoCompare, setDemoCompare] = useState(false)
  const [revisions] = useState(() => new RevisionQueue())
  const [collaboration] = useState(() => new TeamQueue())
  const [projectId, setProject] = useState('')
  const [queue] = useState(() => new WorkQueue())
  const [suggestion, setSuggestion] = useState<Task>()
  const [retryId, setRetryId] = useState('')
  const [history, setHistory] = useState<Snapshot[]>([]),
    [future, setFuture] = useState<Snapshot[]>([])
  const [drawing, setDrawing] = useState(false),
    [areaId, setAreaId] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const timer = useRef(0),
    canvas = useRef<HTMLCanvasElement>(null),
    pins = useRef<HTMLDivElement>(null)
  const world = useRef<ReturnType<typeof office> | null>(null)
  const e = c.staff.find((x) => x.id === employee),
    t = c.tasks.find((x) => x.id === task),
    item = c.items.find((x) => x.id === selected)
  const isBuild = page === 'build'
  const inPlan = isBuild && drawing && !hidden
  const occupied = (id: string) => c.staff.find((x) => x.seat === id)
  const current = (id: string) => c.tasks.find((a) => occupiedBy(a, id))
  const projects = c.projects || []
  const project = projects.find((p) => p.id === projectId)
  const live = projects.find(meeting)
  const featured = live || projects.find((p) => running(p) || p.stage === 'review')
  const sessionFor = (id: string) => reserved(c, id)
  const match = (p: Project) =>
    filter === '全部' ||
    filter ===
      (p.review?.pending
        ? p.review.pending.error
          ? '失败'
          : '进行中'
        : meeting(p) || ['writing', 'designing'].includes(p.stage)
          ? '进行中'
          : (
              { failed: '失败', review: '待验收', archived: '已完成', cancelled: '已停止' } as Record<
                string,
                string
              >
            )[p.stage])
  const status = (id: string) =>
    occupation(c, id) ||
    (['前往汇报', '当面汇报'].includes(acts[id]) && !current(id) && acts[id]) ||
    deskSignal(c, id)?.label ||
    taskStatus(current(id) || c.tasks.find((a) => a.owner === id && a.state === 'review'), acts[id])
  const active =
      projects.filter(
        (p) =>
          (p.review?.pending && !p.review.pending.error) ||
          meeting(p) ||
          p.stage === 'writing' ||
          p.stage === 'designing',
      ).length + c.tasks.filter((a) => a.state === 'doing').length,
    pending =
      projects.filter((p) => p.stage === 'review' && !p.review?.pending).length +
      c.tasks.filter((a) => a.state === 'review').length
  const day = new Date(now)
  const [mode, setMode] = useState(loadLight)
  const period = periodAt(mode, day.getHours())
  function selectLight(m: Mode) {
    setMode(m)
    try {
      localStorage.setItem(lightKey, m)
    } catch {
      toast('光照设置仅在本次打开期间有效')
    }
  }
  function inspect(cue: Signal) {
    switch (cue.action) {
      case 'budget':
        return showBrief()
      case 'task':
        return taskPage(cue.target)
      case 'project':
        return enterProject(cue.target)
      case 'files':
        enterProject(cue.target)
        return viewProjectFiles(cue.target)
    }
  }
  const open = (d: Dialog) => {
    setError('')
    setModal(d)
  }
  const close = () => {
    setError('')
    setModal(null)
    setDemoCompare(false)
  }
  function go(p: Page) {
    if (p !== 'build') setDrawing(false)
    setPage(p)
    hide(false)
    setFilter('全部')
    if (p === 'build' && !c.items.some((i) => i.id === selected)) setSelected(c.items[0]?.id || '')
  }
  function toast(msg: string) {
    setNotice(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(''), 2800)
  }
  function save(s: Save) {
    dataRef.current = s
    setData(s)
    try {
      localStorage.setItem(storeKey, JSON.stringify(s))
      setVolatile(false)
    } catch {
      setVolatile(true)
    }
  }
  const [dutyError, setDutyError] = useState('')
  const [duty] = useState(() =>
    hosted() ? new DutyClient({ read: () => dataRef.current, save, notify: toast }, setDutyError) : null,
  )
  const workStore = { read: () => dataRef.current, save, notify: toast, submit: duty?.submit }
  function showBrief() {
    duty?.check(true)
    open('brief')
  }
  const mutate: Mutate = (fn, msg) => {
    try {
      const s = structuredClone(dataRef.current),
        team = s.companies.find((y) => y.id === s.active)!
      advance(team, Date.now(), false)
      fn(team)
      save(s)
      if (team.duty?.pending.length) duty?.check()
      setError('')
      if (msg) toast(msg)
      return true
    } catch (err) {
      const text = (err as Error).message
      setError(text)
      if (!modal) toast(text)
      return false
    }
  }
  function switchTo(team: Company, create = false) {
    const s = structuredClone(dataRef.current)
    if (create) s.companies.push(team)
    s.active = team.id
    advance(s.companies.find((x) => x.id === s.active)!, Date.now())
    save(s)
    duty?.check(true)
    setEmployee('')
    setTask('')
    setProject('')
    setSelected('')
    setHistory([])
    setFuture([])
    setActs({})
    close()
    go('home')
    toast('已进入 ' + team.name)
  }
  const importRef = useRef<HTMLInputElement>(null)
  function exportFile() {
    const href = URL.createObjectURL(new Blob([backup(c)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = href
    a.download = 'Consors-' + c.name + '-' + Date.now() + '.json'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(href), 30000)
  }
  async function importFile(file?: File) {
    if (!file) return
    if (file.size > 8 * 1024 * 1024) {
      toast('请选择小于 8 MB 的公司存档')
      return
    }
    try {
      switchTo(restore(await file.text(), dataRef.current.companies), true)
    } catch (err) {
      toast((err as Error).message)
    }
  }
  function staffPage(id: string) {
    setEmployee(id)
    go('employee')
  }
  function taskPage(id: string) {
    setTask(id)
    go('task')
  }
  function enterProject(id: string) {
    setProject(id)
    go('room')
  }
  const renderProject = (p: Project) => <ProjectCard p={p} key={p.id} open={() => enterProject(p.id)} />
  async function demo() {
    if (loadingDemo) return
    setLoadingDemo(true)
    try {
      const existing = dataRef.current.companies.find((x) => x.name === demoName)
      const example = existing || (await makeDemo())
      if (dataRef.current.active !== c.id) return
      switchTo(example, !existing)
      go('library')
      if (example.projects?.length) {
        setDemoCompare(true)
        viewProjectFiles(example.projects[0].id)
      }
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setLoadingDemo(false)
    }
  }
  function viewProjectFiles(id: string) {
    setProject(id)
    open('files')
  }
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
      const id = queue.start(workStore, input, retryId)
      close()
      taskPage(id)
    } catch (err) {
      setError((err as Error).message)
    }
  }
  function saveBody(body: string) {
    if (
      mutate((x) => {
        const job = x.tasks.find((y) => y.id === task)
        if (!job?.work || job.state !== 'review' || !body.trim()) throw Error('文件已归档或内容为空')
        job.work.body = body
        log(x, '编辑了「' + job.title + '」的交付稿')
      }, '交付稿已保存')
    )
      close()
  }
  const snapshot = (): Snapshot => ({ items: c.items, layout: c.layout })
  function remember() {
    setHistory((s) => [...s.slice(-23), snapshot()])
    setFuture([])
  }
  function arrange(next: Snapshot, message = '布局已保存') {
    const issue = designError(next, c)
    if (issue) {
      toast(issue)
      return false
    }
    if (
      !mutate((x) => {
        x.items = next.items
        x.layout = next.layout
      }, message)
    )
      return false
    remember()
    if (!next.items.some((i) => i.id === selected)) setSelected(next.items[0]?.id ?? '')
    return true
  }
  function rewind(redo = false) {
    const next = (redo ? future : history).at(-1)
    if (!next) return
    if (
      !mutate(
        (x) => {
          x.items = next.items
          x.layout = next.layout
        },
        redo ? '已重做' : '已撤销',
      )
    )
      return
    if (redo) {
      setHistory((h) => [...h, snapshot()])
      setFuture((f) => f.slice(0, -1))
    } else {
      setFuture((f) => [...f, snapshot()])
      setHistory((h) => h.slice(0, -1))
    }
    if (!next.items.some((i) => i.id === selected)) setSelected(next.items[0]?.id ?? '')
  }
  function move(i: Item) {
    const old = c.items.find((y) => y.id === i.id)
    if (!old || (old.x === i.x && old.z === i.z && old.rotation === i.rotation)) return
    if (arrange({ items: c.items.map((y) => (y.id === i.id ? i : y)), layout: c.layout }))
      setSelected(i.id)
  }
  function add(kind: Item['kind']) {
    try {
      const next = newItem(c.items, kind, c.layout)
      if (
        arrange({ items: [...c.items, next], layout: c.layout }, '已放置' + decor[kind] + '，可拖动调整')
      )
        setSelected(next.id)
    } catch (error) {
      toast((error as Error).message)
    }
  }
  const callbacks = useRef<EventHooks>(null!)
  callbacks.current = {
    move,
    zoom: setZoom,
    message: toast,
    activity: (id, text) => setActs((v) => ({ ...v, [id]: text })),
    pick(s) {
      if (s.kind === 'staff') staffPage(s.id)
      if (s.kind === 'item') {
        const staff = occupied(s.id)
        if (isBuild) {
          setSelected(s.id)
          hide(false)
        } else if (staff) staffPage(staff.id)
        else {
          setSelected(s.id)
          setPage('build')
          hide(false)
        }
      }
    },
  }
  useLayoutEffect(() => {
    world.current = office(canvas.current!, pins.current!, {
      pick: (s) => callbacks.current.pick(s),
      move: (i) => callbacks.current.move(i),
      zoom: setZoom,
      room: (key, id) => {
        setCameraRoom(key)
        setAreaId(id)
      },
      message: toast,
      activity: (i, s) => callbacks.current.activity(i, s),
    })
    return () => world.current?.dispose()
  }, [])
  useLayoutEffect(() => {
    world.current?.update({
      c,
      period,
      build: isBuild,
      planning: inPlan,
      selected,
      focus: page === 'employee' ? employee : '',
    })
  }, [c, period, isBuild, inPlan, selected, page, employee])
  useEffect(() => {
    const check = () => {
      const tm = Date.now()
      tick(tm)
      duty?.check()
      const s = dataRef.current
      const demo = s.companies.some((g) =>
        g.tasks.some((v) => v.state === 'doing' && progress(v, tm) >= 1),
      )
      const agenda = s.companies.some((g) =>
        g.projects?.some((v) => v.stage === 'meeting' && !v.reply && tm >= v.next),
      )
      if (demo || agenda) {
        const fresh = structuredClone(s)
        fresh.companies.forEach((g) => advance(g, tm))
        save(fresh)
        if (demo) toast('演示任务已提交，打开项目验收')
        else if (
          fresh.companies
            .find((g) => g.id === fresh.active)
            ?.projects?.some((p) => p.stage === 'decision' && p.next === tm + turnTime)
        )
          toast('选题会等待你拍板')
      }
    }
    save(dataRef.current)
    check()
    const interval = setInterval(check, 1000)
    document.addEventListener('visibilitychange', check)
    return () => {
      queue.clear()
      collaboration.clear()
      revisions.clear()
      clearInterval(interval)
      clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  useEffect(() => {
    function key(evt: KeyboardEvent) {
      if (
        (evt.target instanceof Element && evt.target.matches('textarea,input,select')) ||
        modal ||
        evt.metaKey ||
        evt.ctrlKey ||
        evt.altKey
      )
        return
      const dirs: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      }
      if (inPlan) return
      if (isBuild && item && dirs[evt.key]) {
        evt.preventDefault()
        const [dx, dz] = dirs[evt.key]
        move({ ...item, x: item.x + dx * 0.25, z: item.z + dz * 0.25 })
      }
      if (evt.key === 'Escape') go('home')
      if (evt.key === '0') world.current?.control('reset')
      if (evt.key === '+' || evt.key === '=') world.current?.control('plus')
      if (evt.key === '-') world.current?.control('minus')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const val = (name: string) => String(form.get(name) || '').trim(),
      name = val('name')
    if (['create', 'rename', 'department', 'hire', 'edit'].includes(modal || '') && !name) {
      setError('名称不能为空')
      return
    }
    if (modal === 'create' || modal === 'rename') {
      if (data.companies.some((y) => y.name === name && (modal === 'create' || y.id !== c.id))) {
        setError('已有同名公司')
        return
      }
      if (modal === 'create') {
        switchTo(makeCompany(name, template), true)
        return
      }
      mutate((x) => {
        x.name = name
        log(x, '公司更名为「' + name + '」')
      }, '公司名称已更新')
      close()
      return
    }
    const ok = mutate((x) => {
      if (modal === 'department') {
        if (x.depts.includes(name)) throw Error('已有同名部门')
        x.depts.push(name)
        log(x, '成立了' + name)
        go('team')
        toast('部门已创建')
      } else if (modal === 'hire' || modal === 'edit') {
        const id = modal === 'edit' ? employee : uid()
        if (
          reserved(x, id) ||
          x.tasks.some((t) => (t.work?.plan || t.work?.delegation) && occupiedBy(t, id))
        )
          throw Error('请先结束该员工的协作项目')
        if (!val('role')) throw Error('请填写职位')
        if (x.staff.some((y) => y.name === name && y.id !== id)) throw Error('已有同名员工，请换个名字')
        let dept = val('dept')
        if (!dept && x.depts.length === 0) {
          dept = '总经办'
          x.depts.push(dept)
        }
        let seat = val('seat')
        if (!seat) {
          const next = newItem(x.items, 'desk', x.layout, dept)
          seat = next.id
          x.items.push(next)
        }
        if (x.staff.some((y) => y.seat === seat && y.id !== id)) throw Error('这个座位已有人使用')
        const boss = val('boss')
        if (!canManage(x, id, boss)) throw Error('汇报关系不能成环')
        const person: Staff = {
          id,
          name,
          dept,
          role: val('role'),
          boss,
          seat,
          look,
          grade: val('grade') as (typeof grades)[number],
          persona: (val('persona') || undefined) as Persona | undefined,
          agent: x.staff.find((y) => y.id === id)?.agent,
          memory: x.staff.find((y) => y.id === id)?.memory,
        }
        person.persona = personality(person)
        x.staff = x.staff.filter((y) => y.id !== id)
        if (modal === 'edit')
          x.staff.splice(
            c.staff.findIndex((y) => y.id === id),
            0,
            person,
          )
        else x.staff.push(person)
        log(x, modal === 'edit' ? '更新了' + name + '的档案' : name + ' 加入了' + dept)
        setHistory([])
        setFuture([])
        staffPage(id)
        toast(modal === 'edit' ? '员工档案已保存' : '欢迎 ' + name + ' 入职')
      } else if (modal === 'assign') {
        const title = val('title'),
          id = addTask(x, assignTo, title, Date.now())
        log(x, '已向' + x.staff.find((y) => y.id === assignTo)!.name + '派发「' + title + '」')
        taskPage(id)
        toast('已派发演示任务')
      } else if (modal === 'cancel') {
        transition(x, x.tasks.find((y) => y.id === task)!, 'cancel', Date.now())
        log(x, '取消了「' + t?.title + '」')
        go('projects')
      } else if (modal === 'remove' && item && !occupied(item.id)) {
        remember()
        x.items = x.items.filter((y) => y.id !== item.id)
        setSelected(x.items[0]?.id || '')
      }
    })
    if (ok) close()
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
  const staffRow = (p: Staff) => (
    <button key={p.id} className="row" onClick={() => staffPage(p.id)}>
      <Avatar look={p.look} />
      <div className="row-text">
        <strong>{p.name}</strong>
        <small>
          {p.role} · {personalities[personality(p)].name}
        </small>
      </div>
      <Status label={status(p.id)} />
      <ChevronRight size={15} className="faint" />
    </button>
  )
  const taskRow = (v: Task) => (
    <button key={v.id} className="task-row" onClick={() => taskPage(v.id)}>
      <div className="line">
        <strong>{v.title}</strong>
        <Status label={taskLabel(v)} />
      </div>
      <small>
        {c.staff.find((y) => y.id === v.owner)?.name} · {v.work?.name || '演示任务'} · {clock(v.created)}
      </small>
      {!v.work && v.state !== 'done' && meter(v, now)}
    </button>
  )
  function empty(text: string) {
    return (
      <div className="empty">
        <BriefcaseBusiness size={27} />
        <p>{text}</p>
      </div>
    )
  }
  const primary = c.staff.length ? (
    <div className="pair work-commands">
      <button className="secondary" aria-label="派发任务" onClick={() => assign()}>
        <Send />
        演示任务
      </button>
      <button className="primary" onClick={() => privateChat()}>
        <MessageCircle />
        私聊交付
      </button>
    </div>
  ) : (
    <button className="primary wide" onClick={() => hire()}>
      <UserRoundPlus />
      招聘第一位员工
    </button>
  )
  const title = {
    library: '文件中心',
    room: '协作项目',
    meeting: '会议室',
    home: '工作室概览',
    team: '员工与部门',
    projects: '项目进度',
    employee: '员工档案',
    task: '任务详情',
    build: '布置办公室',
    company: '我的公司',
  }[page]
  const navPage =
    page === 'employee'
      ? 'team'
      : page === 'task' || page === 'room' || page === 'library'
        ? 'projects'
        : page === 'company'
          ? 'home'
          : page
  const taskOwner = t && c.staff.find((p) => p.id === t.owner)
  const cardItem = selected && c.items.find((y) => y.id === selected)
  const editing = modal === 'edit' ? e : undefined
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
  function pin(e: Staff) {
    const s = status(e.id)
    return (
      <button
        key={e.id}
        data-pin={'e' + e.id}
        onClick={() => staffPage(e.id)}
        className={
          'pin ' +
          (s === '工作中' ? 'busy ' : '') +
          (page === 'employee' && employee === e.id ? 'chosen' : '')
        }
        aria-label={'查看' + e.name}
      >
        <i />
        {e.name}
        {s !== '在工位' && <span>{s}</span>}
      </button>
    )
  }
  return (
    <main data-period={period} className={'app ' + (hidden ? 'closed' : '')}>
      <header>
        <button
          className="brand glass"
          onClick={() => (page === 'company' && !hidden ? go('home') : go('company'))}
          title="公司管理与切换"
        >
          <Mark />
          <span>
            <b>{c.name}</b>
            <small>CONSORS</small>
          </span>
          <ChevronDown size={17} />
        </button>
        <LightPicker mode={mode} period={period} date={day} time={clock(now)} select={selectLight} />
        <div className="topright">
          <span className={'local ' + (volatile ? 'warn' : '')}>
            <SaveIcon size={14} />
            {volatile
              ? '存储不可用，请勿关闭'
              : duty
                ? dutyError
                  ? '服务已断开'
                  : '本机服务版'
                : '已在本地保存'}
          </span>
          <button
            className="glass icon"
            aria-label="使用指南"
            title="使用指南"
            onClick={() => open('help')}
          >
            <CircleHelp />
          </button>
          <button
            className="glass create"
            onClick={() => {
              setTemplate(true)
              open('create')
            }}
          >
            <Plus />
            创建公司
          </button>
        </div>
      </header>
      {!isBuild && (
        <FloorGuide
          key={c.id}
          room={cameraRoom}
          areas={c.layout?.areas ?? []}
          areaId={areaId}
          view={(key, id) => world.current?.view(key, id)}
          visit={(kind) => world.current?.visit(kind)}
          live={!!live}
          meeting={() => (live ? enterProject(live.id) : go('meeting'))}
        />
      )}
      <section className={inPlan ? 'world planning' : 'world'} aria-label="三维办公室">
        <canvas ref={canvas} aria-label="拖动空地平移，滚轮缩放，点击员工查看档案" />
        <div ref={board} className="plan-host" />
        <div className="pins" ref={pins}>
          {tags &&
            !isBuild &&
            c.layout?.areas.map((a) => (
              <button
                key={a.id}
                data-pin={'area' + a.id}
                className="pin area-pin"
                title={a.dept || a.name}
                onClick={() => world.current?.view('all', a.id)}
              >
                <i />
                {a.name}
              </button>
            ))}
          {tags && !isBuild && c.staff.map(pin)}
          {tags && !isBuild && (cameraRoom === 'tea' || cameraRoom === 'ceo') && (
            <span className="scene-line" data-pin="smalltalk" hidden />
          )}
          {!isBuild &&
            c.staff.map((e) => {
              const cue = deskSignal(c, e.id)
              if (!cue) return null
              const name = e.name + ' · ' + cue.label
              return (
                <button
                  type="button"
                  className="mail-hit"
                  data-pin={'mail' + e.id}
                  key={'mail' + e.id}
                  aria-label={name}
                  title={name}
                  onClick={() => inspect(cue)}
                />
              )
            })}
          {tags && !isBuild && (projects.length > 0 || c.tasks.some((t) => t.work?.body)) && (
            <button
              className="pin archive-pin"
              aria-label="打开档案柜"
              title="打开文件中心"
              onClick={() => go('library')}
              data-pin="archive"
            >
              <FileText size={14} />
              档案柜
            </button>
          )}
          {tags && live && !isBuild && (
            <button
              key={live.id}
              data-pin="meeting"
              aria-label="进入会议室"
              className="pin conference"
              onClick={() => enterProject(live.id)}
            >
              <MessagesSquare size={14} />4 人 · {live.stage === 'decision' ? '待拍板' : '选题会'}
            </button>
          )}
          {[0, 1].map((i) => (
            <span hidden key={'pet' + i} className="pet-heart" data-pin={'pet' + i}>
              <Heart size={21} fill="#f17b5c" stroke="white" />
            </span>
          ))}
          {isBuild &&
            c.items.map((i) => (
              <button
                className={'pin ' + (selected === i.id ? 'chosen' : '')}
                data-pin={'i' + i.id}
                key={i.id}
                onClick={() => setSelected(i.id)}
              >
                {i.kind === 'desk' ? i.id + ' · ' + (occupied(i.id)?.name || '空闲') : decor[i.kind]}
              </button>
            ))}
        </div>
        {isBuild && !inPlan && (
          <span className="build-tip">
            <Move size={15} />
            拖动家具摆放，方向键微调
          </span>
        )}
      </section>
      <div className="camera glass" hidden={inPlan}>
        <button
          className="icon"
          title="放大"
          aria-label="放大"
          onClick={() => world.current?.control('plus')}
        >
          <Plus />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          className="icon"
          title="缩小"
          aria-label="缩小"
          onClick={() => world.current?.control('minus')}
        >
          <Minus />
        </button>
        <hr />
        <button
          className="icon"
          title="切换视角"
          aria-label="切换视角"
          onClick={() => world.current?.control('rotate')}
        >
          <RotateCw />
        </button>
        <button
          className="icon"
          title="重置视角"
          aria-label="重置视角"
          onClick={() => world.current?.control('reset')}
        >
          <Maximize />
        </button>
        <button
          className={'icon tag-btn ' + (tags ? '' : 'dim')}
          title="姓名标签"
          aria-label="姓名标签"
          aria-pressed={tags}
          onClick={() => setTags(!tags)}
        >
          <Tags />
        </button>
      </div>
      <nav className="glass" aria-label="主导航">
        {nav.map(({ page: p, label, icon: Icon }) => (
          <button
            aria-label={label}
            aria-current={navPage === p && !hidden ? 'page' : undefined}
            key={p}
            onClick={() => go(p)}
          >
            <span>
              <Icon />
              {p === 'meeting' && live?.stage === 'decision' && <em>1</em>}
              {p === 'projects' && pending > 0 && <em>{pending}</em>}
            </span>
            {label}
          </button>
        ))}
      </nav>
      {hidden && (
        <button
          className="restore glass icon"
          onClick={() => hide(false)}
          title="展开侧栏"
          aria-label="展开侧栏"
        >
          <PanelRightOpen />
        </button>
      )}
      {!hidden && (
        <aside className="glass" aria-label={title}>
          <div className="titleline paneltitle">
            {['employee', 'task', 'company', 'room', 'library'].includes(page) && (
              <button
                className="icon back"
                title="返回"
                aria-label="返回"
                onClick={() => go(navPage as Page)}
              >
                <ArrowLeft />
              </button>
            )}
            <h2>{title}</h2>
            {duty && page !== 'home' && (
              <button className="link panel-brief" onClick={showBrief}>
                {dutyError
                  ? '连接中断'
                  : c.duty?.ledger?.jobs.some((x) => x.status === 'budget')
                    ? '等待额度'
                    : '秘书简报'}
              </button>
            )}
            <button className="icon" onClick={() => hide(true)} aria-label="收起侧栏" title="收起侧栏">
              <PanelRightClose />
            </button>
          </div>
          {isBuild && (
            <div className="build-controls">
              <div className="build-tabs">
                <button aria-pressed={!drawing} onClick={() => setDrawing(false)}>
                  <Box />
                  3D 布置
                </button>
                <button aria-pressed={drawing} onClick={() => setDrawing(true)}>
                  <PenTool />
                  平面建造
                </button>
              </div>
              <div className="build-log">
                <span>
                  {c.layout?.areas.length ?? 0} 个房间 ·{' '}
                  {c.items.filter((i) => i.kind === 'desk').length} 个工位
                </span>
                <button
                  disabled={!history.length}
                  aria-label="撤销"
                  title="撤销"
                  onClick={() => rewind()}
                >
                  <Undo2 />
                </button>
                <button
                  disabled={!future.length}
                  aria-label="重做"
                  title="重做"
                  onClick={() => rewind(true)}
                >
                  <Redo2 />
                </button>
              </div>
            </div>
          )}
          <div
            className={'scroller ' + (page === 'room' ? 'room-wrapper' : '')}
            key={page + c.id + String(inPlan)}
          >
            {page === 'room' && project && (
              <ProjectRoom
                c={c}
                key={project.id}
                status={runStatus(c, project.attempt || project.reply?.id)}
                p={project}
                now={now}
                ask={(q) => {
                  try {
                    collaboration.ask(workStore, projectId, q)
                    return true
                  } catch (err) {
                    toast((err as Error).message)
                    return false
                  }
                }}
                change={updateProject}
                cancel={() => open('stopProject')}
                decide={() => open('choice')}
                files={() => open('files')}
              />
            )}
            {page === 'meeting' && (
              <>
                <ProjectEntry p={live} start={startProject} open={enterProject} />
                <p className="description">
                  每场选题会都有四名成员。达到讨论上限后等 CEO 拍板，不会自动派工。
                </p>
                <div className="sub divider">
                  <h3>会议记录</h3>
                  <MessagesSquare size={16} />
                </div>
                {projects.map(renderProject)}
                {!projects.length && empty('创建一个项目，邀请团队到会议桌旁讨论')}
              </>
            )}
            {page === 'home' && (
              <>
                <div className="stats">
                  <button onClick={() => go('team')}>
                    <b>{c.staff.length}</b>员工
                  </button>
                  <button onClick={() => go('team')}>
                    <b>{c.depts.length}</b>部门
                  </button>
                  <button
                    onClick={() => {
                      go('projects')
                      setFilter('进行中')
                    }}
                  >
                    <b>{active}</b>进行中
                  </button>
                </div>
                {duty && <BriefButton c={c} error={dutyError} open={showBrief} />}
                <SupervisorInbox c={c} open={taskPage} />
                {c.staff.length >= 2 && (
                  <MissionEntry start={() => mission()} delegate={() => delegate()} />
                )}
                {c.staff.length >= 4 && (
                  <ProjectEntry p={featured} start={startProject} open={enterProject} />
                )}
                <div className="sub">
                  <h3>团队成员</h3>
                  <button className="link" onClick={() => hire()}>
                    <UserRoundPlus />
                    招聘员工
                  </button>
                </div>
                {c.staff.slice(0, 5).map(staffRow)}
                {c.staff.length > 5 && (
                  <button className="link" onClick={() => go('team')}>
                    查看全部 {c.staff.length} 人 <ChevronRight />
                  </button>
                )}
                {!c.staff.length && (
                  <div className="intro">
                    先成立部门，再招聘员工。你也可以先招一位直属 CEO 的员工。
                    <button className="link" onClick={() => open('department')}>
                      <Plus />
                      创建部门
                    </button>
                  </div>
                )}
                {((c.projects?.length || 0) > 0 || c.tasks.some((t) => t.work?.body)) && (
                  <button className="link shelf-link" onClick={() => go('library')}>
                    <FileText />
                    文件中心 <ChevronRight />
                  </button>
                )}
                {c.tasks.length > 0 && (
                  <>
                    <div className="sub divider">
                      <h3>最新项目</h3>
                      <button className="link" onClick={() => go('projects')}>
                        全部
                        <ChevronRight />
                      </button>
                    </div>
                    {taskRow(c.tasks.find((t) => t.state === 'review') || c.tasks[0])}
                  </>
                )}
                <div className="sub divider">
                  <h3>工作室动态</h3>
                  <Clock3 className="faint" size={16} />
                </div>
                {c.events.slice(0, 4).map((v, i) => (
                  <div className="event" key={i}>
                    <time>{clock(v.time)}</time>
                    <div>{v.text}</div>
                  </div>
                ))}
              </>
            )}
            {page === 'company' && (
              <>
                <div className="description">每家公司都有独立的员工、布局和项目记录。</div>
                {data.companies.map((y) => (
                  <button key={y.id} className="row company" onClick={() => switchTo(y)}>
                    <Building2 />
                    <div className="row-text">
                      <strong>{y.name}</strong>
                      <small>
                        {y.depts.length} 个部门 · {y.staff.length} 位员工
                      </small>
                    </div>
                    {y.id === c.id && <Check />}
                  </button>
                ))}
                <button className="secondary wide" onClick={() => open('rename')}>
                  <Pencil />
                  修改当前公司名称
                </button>
                <div className="sub divider">
                  <h3>本地存档</h3>
                </div>
                <div className="pair">
                  <button className="secondary" onClick={exportFile}>
                    <Download />
                    导出存档
                  </button>
                  <button className="secondary" onClick={() => importRef.current?.click()}>
                    <Upload />
                    导入存档
                  </button>
                </div>
                <input
                  type="file"
                  ref={importRef}
                  hidden
                  accept=".json,application/json"
                  aria-label="选择存档"
                  onChange={(ev) => {
                    importFile(ev.target.files?.[0])
                    ev.target.value = ''
                  }}
                />
                <p className="description">
                  导出当前公司的布局、员工与任务。导入时保留已有公司，重名时创建副本。
                </p>
                <div className="sub divider">
                  <h3>宠物伙伴</h3>
                </div>
                <div className="pair">
                  <button className="secondary" onClick={() => world.current?.play('0')}>
                    <Cat />
                    摸摸橘子
                  </button>
                  <button className="secondary" onClick={() => world.current?.play('1')}>
                    <Dog />
                    逗逗豆包
                  </button>
                </div>
                <p className="description">
                  公司存档保存在当前浏览器。请使用同一浏览器和同一路径打开。
                  {duty && '后台任务与费用记录仅在本机服务中保留，导入副本不会继续执行。'}
                </p>
              </>
            )}
            {page === 'team' && (
              <>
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
                      revoke={(id) =>
                        mutate((team) => revoke(team, id, Date.now()), '已撤销，新项目不再引用')
                      }
                    />
                    {c.staff.filter((y) => y.dept === d).map(staffRow)}
                    {!c.staff.some((y) => y.dept === d) && <p className="description">暂时没有成员</p>}
                  </div>
                ))}
                {!c.depts.length && empty('创建部门，组建你的第一支团队')}
              </>
            )}
            {page === 'employee' && e && (
              <>
                <div className="identity">
                  <Avatar look={e.look} size={74} />
                  <h2>{e.name}</h2>
                  <div>{e.role}</div>
                  <Status label={status(e.id)} />
                </div>
                <AgentEntry staff={e} open={() => open('agentSettings')} />
                <Career c={c} staff={e} change={mutate} view={taskPage} />
                <dl>
                  {[
                    ['部门', e.dept],
                    ['直属上级', c.staff.find((y) => y.id === e.boss)?.name || 'CEO · 你'],
                    ['专属工位', e.seat],
                  ].map(([a, b]) => (
                    <div key={a}>
                      <dt>{a}</dt>
                      <dd>{b}</dd>
                    </div>
                  ))}
                </dl>
                <div className="pair">
                  <button
                    className="secondary"
                    disabled={
                      !!sessionFor(e.id) ||
                      !!current(e.id)?.work?.plan ||
                      !!current(e.id)?.work?.delegation
                    }
                    onClick={() => {
                      setLook(e.look)
                      open('edit')
                    }}
                  >
                    <Pencil />
                    编辑档案
                  </button>
                  <button
                    className="secondary"
                    onClick={() => {
                      go('build')
                      setSelected(e.seat)
                    }}
                  >
                    <Move />
                    移动工位
                  </button>
                </div>
                <div className="sub divider">
                  <h3>任务记录</h3>
                </div>
                {projects.filter((p) => participant(p, e.id)).map(renderProject)}
                {c.tasks.filter((v) => involved(v, e.id)).map(taskRow)}
                {!projects.some((p) => participant(p, e.id)) &&
                  !c.tasks.some((v) => involved(v, e.id)) && (
                    <p className="description">点“私聊交付”发送资料，可以让员工生成 Markdown 文件。</p>
                  )}
              </>
            )}
            {page === 'library' && (
              <FileCenter
                c={c}
                demo={demo}
                demoExists={data.companies.some((y) => y.name === demoName)}
                loading={loadingDemo}
                open={viewProjectFiles}
                privateFile={(id) => {
                  setTask(id)
                  open('reader')
                }}
              />
            )}
            {page === 'projects' && (
              <>
                {c.staff.length >= 2 && (
                  <MissionEntry start={() => mission()} delegate={() => delegate()} />
                )}
                <ProjectEntry p={live} start={startProject} open={enterProject} />
                <button className="link shelf-link" onClick={() => go('library')}>
                  <FileText />
                  文件中心 <ChevronRight />
                </button>
                <div className="tabs">
                  {[
                    '全部',
                    '进行中',
                    '待验收',
                    '已完成',
                    '已暂停',
                    '待授权',
                    '待补资料',
                    '失败',
                    '已停止',
                  ].map((s) => (
                    <button
                      key={s}
                      className={filter === s ? 'active' : ''}
                      onClick={() => setFilter(s)}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="demo-note">
                  <Clock3 size={16} />
                  私聊任务按执行结果交付，演示任务每轮 45 秒
                </p>
                {projects.filter(match).map(renderProject)}
                {c.tasks.filter((v) => filter === '全部' || taskLabel(v) === filter).map(taskRow)}
                {!projects.some(match) &&
                  !c.tasks.some((v) => filter === '全部' || taskLabel(v) === filter) &&
                  empty(
                    filter === '全部'
                      ? '点击“私聊交付”，从一份参考资料开始'
                      : '暂无' + filter + '的任务',
                  )}
              </>
            )}
            {page === 'task' && t?.work && taskOwner && (
              <>
                {t.state === 'done' && (
                  <Teaching key={t.id} c={c} t={t} change={mutate} open={staffPage} />
                )}
                <Receipt
                  company={c}
                  task={t}
                  employee={taskOwner}
                  openFile={() => open('reader')}
                  listen={() => {
                    setTags(true)
                    world.current?.visit('brief', t.work!.attempt)
                  }}
                />
                {t.work.auto?.decision?.parts && (
                  <button className="secondary wide" onClick={() => mission('', t)}>
                    <UsersRound />
                    按建议派工
                  </button>
                )}
              </>
            )}
            {page === 'task' && t && !t.work && taskOwner && (
              <>
                <p className="demo-note">
                  <Clock3 size={16} />
                  本地演示 · 不调用模型或产生费用
                </p>
                <h2 className="taskname">{t.title}</h2>
                {staffRow(taskOwner)}
                <div className="task-progress">
                  <div className="line">
                    <Status label={taskLabel(t)} />
                    <small>
                      第 {t.round} 轮 · {clock(t.created)} 派发
                    </small>
                  </div>
                  {meter(t, now)}
                </div>
                <div className="steps">
                  {['接收任务', '整理需求', '模拟执行', '提交验收', '完成归档'].map((s, i) => {
                    const stage =
                      t.state === 'done'
                        ? 5
                        : t.state === 'review'
                          ? 3
                          : Math.min(2, Math.floor(progress(t, now) * 3))
                    return (
                      <div key={s} className={i < stage ? 'complete' : i === stage ? 'current' : ''}>
                        <i>{i < stage ? <Check size={12} /> : i + 1}</i>
                        {s}
                      </div>
                    )
                  })}
                </div>
                {['review', 'done'].includes(t.state) && (
                  <div className="intro">
                    <b>演示回执</b>
                    <p>
                      {taskOwner.name} 已完成「{t.title}
                      」的流程演示。此演示不生成文件，可在“私聊交付”中处理资料。
                    </p>
                  </div>
                )}
                {t.state !== 'done' && (
                  <button className="link danger" onClick={() => open('cancel')}>
                    取消任务
                  </button>
                )}
              </>
            )}
            {inPlan && board.current && (
              <Builder
                c={c}
                host={board.current}
                arrange={arrange}
                preview={() => setDrawing(false)}
                message={toast}
              />
            )}
            {isBuild && !inPlan && (
              <>
                <div className="sub">
                  <h3>添加家具</h3>
                </div>
                <div className="furniture">
                  {(Object.keys(decor) as Item['kind'][]).map((kind) => {
                    const Icon = itemIcons[kind]
                    return (
                      <button key={kind} onClick={() => add(kind)} aria-label={'添加' + decor[kind]}>
                        <Icon />
                        {decor[kind]}
                      </button>
                    )
                  })}
                </div>
                <div className="sub divider">
                  <h3>调整位置</h3>
                </div>
                {cardItem ? (
                  <>
                    <select
                      aria-label="选择家具"
                      value={cardItem.id}
                      onChange={(evt) => setSelected(evt.target.value)}
                    >
                      {c.items.map((v, n) => (
                        <option value={v.id} key={v.id}>
                          {v.kind === 'desk'
                            ? v.id + ' 工位 · ' + (occupied(v.id)?.name || '空闲')
                            : decor[v.kind] + ' ' + (n + 1)}
                        </option>
                      ))}
                    </select>
                    <button
                      className="secondary wide rotate-piece"
                      onClick={() => move({ ...cardItem, rotation: ((cardItem.rotation ?? 0) + 1) % 4 })}
                    >
                      <RotateCw />
                      旋转 90°
                    </button>
                    <div className="pad">
                      {(
                        [
                          ['向上', 0, -1, ArrowUp],
                          ['向左', -1, 0, ArrowLeft],
                          ['向下', 0, 1, ArrowDown],
                          ['向右', 1, 0, ArrowRight],
                        ] as const
                      ).map(([label, x, z, Icon]) => (
                        <button
                          className="secondary"
                          key={label}
                          aria-label={label}
                          title={label}
                          onClick={() =>
                            move({ ...cardItem, x: cardItem.x + 0.25 * x, z: cardItem.z + 0.25 * z })
                          }
                        >
                          <Icon />
                        </button>
                      ))}
                    </div>
                    <p className="description center">
                      选中后拖动家具，或按方向键微调。
                      <br />
                      绿色可放置，红色表示位置冲突。
                    </p>
                    {cardItem.kind === 'desk' &&
                      (occupied(cardItem.id) ? (
                        <button
                          className="secondary wide"
                          onClick={() => staffPage(occupied(cardItem.id)!.id)}
                        >
                          查看{occupied(cardItem.id)?.name}的档案
                          <ChevronRight />
                        </button>
                      ) : (
                        <button className="secondary wide" onClick={() => hire(cardItem.id)}>
                          <UserRoundPlus />
                          招聘到此工位
                        </button>
                      ))}
                    {!occupied(cardItem.id) && (
                      <button className="link danger" onClick={() => open('remove')}>
                        <Trash2 />
                        移除{decor[cardItem.kind]}
                      </button>
                    )}
                  </>
                ) : (
                  empty('先添加一件家具')
                )}
              </>
            )}
          </div>
          <footer>
            {['home', 'projects'].includes(page) && primary}
            {page === 'team' && (
              <button className="primary wide" onClick={() => hire()}>
                <UserRoundPlus />
                招聘员工
              </button>
            )}
            {page === 'company' && (
              <button
                className="primary wide"
                onClick={() => {
                  setTemplate(true)
                  open('create')
                }}
              >
                <Plus />
                创建公司
              </button>
            )}
            {page === 'employee' &&
              e &&
              (sessionFor(e.id) ? (
                <button className="primary wide" onClick={() => enterProject(sessionFor(e.id)!.id)}>
                  <MessagesSquare />
                  进入协作项目
                </button>
              ) : current(e.id) ? (
                <button className="primary wide" onClick={() => taskPage(current(e.id)!.id)}>
                  <FileText />
                  查看当前任务
                </button>
              ) : (
                <div className="pair work-commands">
                  <button
                    className="secondary"
                    aria-label={'给' + e.name + '派发任务'}
                    onClick={() => assign(e.id)}
                  >
                    <Send />
                    演示任务
                  </button>
                  <button className="primary" onClick={() => privateChat(e.id)}>
                    <MessageCircle />
                    私聊交付
                  </button>
                </div>
              ))}
            {page === 'task' && t?.work && (
              <WorkActions
                task={t}
                cancel={() =>
                  mutate((x) => queue.stop(x, x.tasks.find((y) => y.id === task)!), '授权已失效')
                }
                retry={() =>
                  t.work?.delegation
                    ? delegate(t.id)
                    : t.work?.plan
                      ? mission(t.id)
                      : privateChat(t.owner, t.id)
                }
                accept={() => action('accept')}
              />
            )}
            {page === 'task' &&
              t &&
              !t.work &&
              (t.state === 'review' ? (
                <div className="pair">
                  <button className="secondary" onClick={() => action('revise')}>
                    退回修改
                  </button>
                  <button className="primary" onClick={() => action('accept')}>
                    <CheckCheck />
                    验收通过
                  </button>
                </div>
              ) : t.state === 'done' ? (
                primary
              ) : t.state === 'paused' ? (
                <button className="primary wide" onClick={() => action('resume')}>
                  <Play />
                  继续任务
                </button>
              ) : (
                <button className="secondary wide" onClick={() => action('pause')}>
                  <Pause />
                  暂停任务
                </button>
              ))}
            {page === 'build' && (
              <button className="primary wide" onClick={() => go('home')}>
                <Check />
                完成布置
              </button>
            )}
          </footer>
        </aside>
      )}
      <div className={'toast ' + (notice ? 'show' : '')} role="status">
        {notice}
      </div>
      {modal && (
        <Modal title={dialogName[modal]} close={close}>
          {modal === 'agentSettings' ? (
            e && (
              <AgentSettings
                staff={e}
                error={error}
                save={(p) => {
                  if (
                    mutate(
                      (x) => {
                        const s = findEmployee(x, e.id)
                        if (!validAgent(p)) throw Error('请检查模型、权限和提示词')
                        s.agent = p
                        log(x, s.name + ' 更新了 AI 设置')
                      },
                      '已保存 ' + e.name + ' 的 AI 设置',
                    )
                  )
                    close()
                }}
              />
            )
          ) : modal === 'brief' ? (
            duty && (
              <DutyPanel
                c={c}
                error={dutyError}
                now={now}
                command={(cmd) => duty.request(c.id, cmd)}
                mark={() =>
                  mutate((x) => {
                    if (x.duty)
                      x.duty.seen = Math.max(0, ...(x.duty.ledger?.jobs || []).map((r) => r.updated))
                  })
                }
                jump={(target) => {
                  close()
                  const p = c.projects?.find((p) => p.id === target)
                  if (!p) taskPage(target)
                  else {
                    enterProject(target)
                    if (p.review) viewProjectFiles(target)
                  }
                }}
              />
            )
          ) : modal === 'proposal' ? (
            <>
              {duty && <BudgetNote c={c} />}
              <ProjectForm c={c} create={createProject} error={error} />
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
                compare={demoCompare}
                c={c}
                p={project}
                change={updateProject}
                error={error}
                clearError={() => setError('')}
                send={(parent, feedback, authorized) => {
                  try {
                    revisions.start(workStore, c.id, project.id, parent, feedback, authorized)
                    setError('')
                    return true
                  } catch (e) {
                    setError((e as Error).message)
                    return false
                  }
                }}
                stop={(id) => updateProject((x, y) => revisions.stop(x, y, id), '已撤回返工，原稿保留')}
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
                <button
                  className="primary"
                  onClick={() => {
                    if (updateProject((x, p) => collaboration.cancel(x, p), '项目已取消')) close()
                  }}
                >
                  确认取消项目
                </button>
              </div>
            </>
          ) : modal === 'mission' || modal === 'delegate' ? (
            <MissionForm
              supervised={modal === 'delegate'}
              suggestion={suggestion}
              c={c}
              retry={c.tasks.find((y) => y.id === retryId)}
              send={sendAssignment}
              error={error}
            />
          ) : modal === 'compose' ? (
            <Compose
              company={c}
              owner={assignTo}
              retry={c.tasks.find((y) => y.id === retryId)}
              pending={queue.pending(c.id, retryId)}
              send={sendAssignment}
              error={error}
            />
          ) : modal === 'reader' ? (
            <Reader task={t!} save={saveBody} />
          ) : modal === 'help' ? (
            <>
              <div className="guide">
                <p>
                  <LayoutGrid />
                  在「主管托管」中指定主管和允许调度的员工，主管会拆解目标、派工和汇报。也可以用「目标派工」逐项指定人选。
                  左上角「楼层导览」可切换房间、邀请两位空闲员工茶歇，或请员工到办公室汇报任务验收情况。日常活动随派工和开会中断，不消耗模型额度。
                </p>
                <p>
                  <Monitor />
                  在员工档案里打开「AI
                  设置」，选择模型和工具。在「私聊交付」中选「自主处理」，让员工选择一种做法或请求补资料。
                </p>
                <p>
                  <UsersRound />
                  点「目标派工」，写目标或载入示例。确认人选后派工，验收团队简报后可保存个人经验。
                </p>
                <p>
                  <FileText />
                  在“项目 →
                  文件中心”打开交付稿，点“批注返工”或“编辑正文”。选择要验收的版本后归档，再决定是否给部门记住写法。
                </p>
                <p>
                  <MessagesSquare />
                  点击“会议”，新建协作项目。秘书召集选题会，你可以在群聊中点名、要求反驳、拍板，最后打开项目文件验收。
                </p>
                <p>
                  <Building2 />
                  左上角切换或重命名公司。创建公司时可选工作室模板或空白公司。
                </p>
                <p>
                  <MousePointer2 />
                  点击员工，选择“私聊交付”。用示例或自己的文字，确认授权后发送，打开交付稿编辑或下载。演示任务保留
                  45 秒流程。
                </p>
                <p>
                  <Move />
                  拖动画面平移，滚轮缩放。按 0 重置视角，按 Esc 返回办公室。
                </p>
                <p>
                  <Armchair />
                  在「布置」里选择「平面建造」，画出房间、指定部门或添加隔断。切回 3D
                  可以拖动和旋转家具。布局自动保存。
                </p>
                <p>
                  <Clock3 />
                  点顶部时钟切换昼夜。工位上的信封表示待验收，感叹号表示需要你处理。
                </p>
                <p>
                  <FileText />
                  在员工私聊里选择「资料核查」，勾选授权后即可查找原文。没找到依据时，可以补充资料再试。
                </p>
                <p>
                  <PawPrint />
                  点击橘猫或柯基和它们玩。空闲时，员工会自己去茶水间或休息区。
                </p>
              </div>
              <p className="description">
                {duty
                  ? 'M10 · 私聊、会议发言、出稿与返工由本机后台执行。确认接单后可关页，保持服务运行。打开秘书简报核对预算和结果。'
                  : 'M10 · 当前为双击版，离线执行。需要关页工作和秘书简报时，在项目目录运行 npm start 打开本机服务。'}
              </p>
              <button className="primary wide" onClick={close}>
                回到办公室
              </button>
            </>
          ) : (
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
              {modal === 'create' && (
                <>
                  <h3>选择初始团队</h3>
                  <div className="templates">
                    {[true, false].map((v) => (
                      <button
                        type="button"
                        key={String(v)}
                        className={template === v ? 'picked' : ''}
                        onClick={() => setTemplate(v)}
                      >
                        {v ? <UsersRound /> : <LayoutGrid />}
                        <strong>{v ? '内容工作室' : '空白公司'}</strong>
                        <small>{v ? '4 名员工 · 3 个部门' : '从两个空工位开始'}</small>
                        {template === v && <Check size={16} />}
                      </button>
                    ))}
                  </div>
                  <p className="description">原有公司会保留。点击左上角的公司名称即可切换。</p>
                </>
              )}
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
                            {i.id} 工位{areaAt(c.layout, i) ? ' · ' + areaAt(c.layout, i)!.name : ''}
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
                    <select
                      name="owner"
                      value={assignTo}
                      onChange={(ev) => setAssignTo(ev.target.value)}
                    >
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
          )}
        </Modal>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
