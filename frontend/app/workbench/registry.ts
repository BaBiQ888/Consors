import {
  BadgeCheck,
  Bell,
  Blocks,
  BookOpenText,
  Brain,
  BrainCircuit,
  AppWindowMac as BrowserWindow,
  Building,
  Building2,
  CalendarClock,
  CalendarRange,
  ChartNoAxesCombined,
  ClipboardCheck,
  Cloud,
  CloudCog,
  CodeXml,
  DatabaseZap,
  Factory,
  FilePenLine,
  FlaskConical,
  FolderKanban,
  GalleryHorizontalEnd,
  GitCompareArrows,
  GitFork,
  Globe,
  Handshake,
  HeartHandshake,
  History,
  Laptop,
  ListChecks,
  ListTodo,
  MessagesSquare,
  MonitorCog,
  Network,
  PackageCheck,
  AppWindow as PageIcon,
  PlayCircle,
  Presentation,
  Puzzle,
  ReceiptText,
  ScanSearch,
  Send,
  ServerCog,
  Shrink,
  SlidersHorizontal,
  SquareTerminal,
  Stethoscope,
  Store,
  ChartGantt as TraceIcon,
  UserRoundPlus,
  UsersRound,
  Workflow,
} from 'lucide-react'
import { WorkStatusPanel } from '../../modules/employees/views/WorkStatusPanel'
import { HarnessDesk } from '../../modules/employees/views/HarnessDesk'
import M12 from '../../modules/employees/views/OperationsPanel'
import M13 from '../../modules/collaboration/views/TeamworkPanel'
import M14 from '../../modules/tools/views/SkillsPanel'
import M15 from '../../modules/knowledge/views/LibraryPanel'
import M16 from '../../modules/collaboration/views/MeetingsPanel'
import M17 from '../../modules/office/views/TalentPanel'
import M18 from '../../modules/projects/views/DocumentsPanel'
import M19 from '../../modules/organization/views/FinancePanel'
import M20 from '../../modules/office/views/SocialPanel'
import M21 from '../../modules/office/views/ExpansionPanel'
import M22 from '../../modules/platform/views/CloudPanel'
import M23 from '../../modules/collaboration/views/PartnershipsPanel'
import M24 from '../../modules/organization/views/MarketplacePanel'
import M25 from '../../modules/office/views/Industry'
import M26 from '../../modules/projects/views/RetrospectivePanel'
import M27 from '../../modules/projects/views/ProceduresPanel'
import M30 from '../../modules/quality/views/ModelCheckPanel'
import M33 from '../../modules/employees/views/ModelsPanel'
import M34 from '../../modules/knowledge/views/MemoryPanel'
import M35 from '../../modules/employees/views/SchedulingPanel'
import M36 from '../../modules/knowledge/views/WebResearchPanel'
import M37 from '../../modules/tools/views/IntegrationsPanel'
import M38 from '../../modules/knowledge/views/RetrievalPanel'
import M39 from '../../modules/tools/views/SandboxPanel'
import M40 from '../../modules/platform/views/CloudTasksPanel'
import M41 from '../../modules/collaboration/views/CollaborationPanel'
import M42 from '../../modules/collaboration/views/InboxPanel'
import M43 from '../../modules/employees/views/PlanningPanel'
import M44 from '../../modules/tools/views/RuntimePanel'
import M45 from '../../modules/tools/views/BrowserPanel'
import M46 from '../../modules/knowledge/views/LearningPanel'
import M47 from '../../modules/quality/views/TracesPanel'
import M48 from '../../modules/employees/views/DecisionsPanel'
import M49 from '../../modules/tools/views/DynamicBrowserPanel'
import M50 from '../../modules/platform/views/PersistentWorkspacePanel'
import M51 from '../../modules/collaboration/views/NegotiationPanel'
import M52 from '../../modules/quality/views/ReviewPanel'
import M53 from '../../modules/knowledge/views/ContextPanel'
import M54 from '../../modules/knowledge/views/MemoryStorePanel'
import M55 from '../../modules/tools/views/PluginsPanel'
import M56 from '../../modules/projects/views/WorkflowPanel'
import M57 from '../../modules/quality/views/EvaluationPanel'
import M58 from '../../modules/projects/views/DesktopActionsPanel'
import M59 from '../../modules/organization/views/TenantsPanel'
import M60 from '../../modules/platform/views/WorkersPanel'
import M61 from '../../modules/organization/views/BillingPanel'
import { desktopClient } from '../../infrastructure/transport/desktop'
import M62 from '../../modules/office/views/MacHostPanel'
import M63 from '../../modules/projects/views/SchedulingPanel'
import M64 from '../../modules/projects/views/ExecutionPanel'
import M65 from '../../modules/projects/views/ApprovalPanel'
import M66 from '../../modules/projects/views/PackagingPanel'
import M67 from '../../modules/quality/views/PlaybackPanel'
import Research from '../../modules/knowledge/views/ResearchPanel'
import { moduleDestinations } from './destinations'
import { researchRoute } from '../../contracts/navigation'

export const modules = [
  { id: 12, name: '自主经营', Icon: CalendarClock, Panel: M12 },
  { id: 13, name: '团队协作', Icon: Network, Panel: M13 },
  { id: 14, name: '技能市场', Icon: Puzzle, Panel: M14 },
  { id: 15, name: '企业知识库', Icon: BookOpenText, Panel: M15 },
  { id: 16, name: '智能会议', Icon: MessagesSquare, Panel: M16 },
  { id: 17, name: '人才管理', Icon: UserRoundPlus, Panel: M17 },
  { id: 18, name: '专业办公', Icon: FilePenLine, Panel: M18 },
  { id: 19, name: '经营分析', Icon: ChartNoAxesCombined, Panel: M19 },
  { id: 20, name: '员工生活', Icon: HeartHandshake, Panel: M20 },
  { id: 21, name: '公司扩张', Icon: Building2, Panel: M21 },
  { id: 22, name: '云端同步', Icon: Cloud, Panel: M22 },
  { id: 23, name: '公司间协作', Icon: Handshake, Panel: M23 },
  { id: 24, name: '员工与技能', Icon: Store, Panel: M24 },
  { id: 25, name: '行业模板', Icon: Factory, Panel: M25 },
  { id: 26, name: '工作复盘', Icon: History, Panel: M26 },
  { id: 27, name: '部门流程', Icon: ListChecks, Panel: M27 },
  { id: 30, name: '模型验收', Icon: Stethoscope, Panel: M30 },
  { id: 33, name: '模型中心', Icon: SlidersHorizontal, Panel: M33 },
  { id: 34, name: '长期记忆', Icon: Brain, Panel: M34 },
  { id: 35, name: '自主调度', Icon: ListTodo, Panel: M35 },
  { id: 36, name: '网页调研', Icon: Globe, Panel: M36 },
  { id: 37, name: '应用交付', Icon: Send, Panel: M37 },
  { id: 38, name: '混合检索', Icon: ScanSearch, Panel: M38 },
  { id: 39, name: '代码沙箱', Icon: SquareTerminal, Panel: M39 },
  { id: 40, name: '云端任务', Icon: CloudCog, Panel: M40 },
  { id: 41, name: '多人协作', Icon: UsersRound, Panel: M41 },
  { id: 42, name: '消息中心', Icon: Bell, Panel: M42 },
  { id: 43, name: '自主规划', Icon: Workflow, Panel: M43 },
  { id: 44, name: '代码运行', Icon: CodeXml, Panel: M44 },
  { id: 45, name: '浏览器助手', Icon: PageIcon, Panel: M45 },
  { id: 46, name: '技能进化', Icon: GitCompareArrows, Panel: M46 },
  { id: 47, name: '执行观测', Icon: TraceIcon, Panel: M47 },
  { id: 48, name: '模型决策', Icon: BrainCircuit, Panel: M48 },
  { id: 49, name: '动态浏览器', Icon: BrowserWindow, Panel: M49 },
  { id: 50, name: '持久工作区', Icon: FolderKanban, Panel: M50 },
  { id: 51, name: '团队通信', Icon: MessagesSquare, Panel: M51 },
  { id: 52, name: '质量评估', Icon: ClipboardCheck, Panel: M52 },
  { id: 53, name: '上下文引擎', Icon: Shrink, Panel: M53 },
  { id: 54, name: '企业记忆', Icon: DatabaseZap, Panel: M54 },
  { id: 55, name: '插件中心', Icon: Blocks, Panel: M55 },
  { id: 56, name: '可视化工作流', Icon: GitFork, Panel: M56 },
  { id: 57, name: 'Agent 评测', Icon: FlaskConical, Panel: M57 },
  { id: 58, name: '桌面操作', Icon: MonitorCog, Panel: M58 },
  { id: 59, name: '企业组织', Icon: Building, Panel: M59 },
  { id: 60, name: '分布式调度', Icon: ServerCog, Panel: M60 },
  { id: 61, name: '订阅与计费', Icon: ReceiptText, Panel: M61 },
  { id: 62, name: desktopClient?.platform === 'windows' ? 'Windows 客户端' : 'Mac 客户端', Icon: Laptop, Panel: M62 },
  { id: 63, name: '项目排期', Icon: CalendarRange, Panel: M63 },
  { id: 64, name: '并行执行', Icon: PlayCircle, Panel: M64 },
  { id: 65, name: '版本审批', Icon: BadgeCheck, Panel: M65 },
  { id: 66, name: '交付打包', Icon: PackageCheck, Panel: M66 },
  { id: 67, name: '项目回放', Icon: GalleryHorizontalEnd, Panel: M67 },
  { id: 68, name: '员工会话', Icon: UserRoundPlus, Panel: HarnessDesk },
  { id: 69, name: '工具授权', Icon: Blocks, Panel: HarnessDesk },
  { id: 70, name: '同事协作', Icon: MessagesSquare, Panel: HarnessDesk },
  { id: 71, name: '自主派工', Icon: Send, Panel: HarnessDesk },
  { id: 72, name: '员工后台', Icon: ServerCog, Panel: HarnessDesk },
  { id: 76, name: '工作状态', Icon: MonitorCog, Panel: WorkStatusPanel },
  { id: researchRoute, name: '调研交付', Icon: Presentation, Panel: Research },
]

export const destinations = moduleDestinations(modules)
export type ModuleEntry = (typeof modules)[number]
const byId = new Map(modules.map((m) => [m.id, m]))
if (byId.size !== modules.length) throw Error('经营工作台模块编号重复')
export const lookupModule = (id: number) => byId.get(id)
