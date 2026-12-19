import { Activity, Archive, ChevronRight, Cloud, Network, Puzzle, Stethoscope } from 'lucide-react'
import { type WorkbenchProps } from './contracts'
import { gateway } from '../../modules/employees/application/pi'

export function Connections({
  props,
  change,
}: {
  props: WorkbenchProps
  change: (id: number) => void
}) {
  const online = !!props.duty
  const sync = !!document.querySelector('meta[name="consors-cloud"]')
  const tools = !!document.querySelector('meta[name="consors-local-tools"]')
  const version = document.querySelector<HTMLMetaElement>('meta[name="consors-version"]')?.content
  const teams = props.c.duty?.ledger?.teams ?? []
  const routes = [
    { Icon: Archive, name: '版本备份', text: '保存或恢复公司副本', open: props.launchVersions },
    {
      Icon: Network,
      name: '后台协作',
      text: !online
        ? '当前需保持页面打开'
        : teams.length
          ? teams.length + ' 单待处理或执行中'
          : '接单后可关页',
      open: () => change(13),
    },
    {
      Icon: Stethoscope,
      name: '模型验收',
      text: !online ? '需本机服务' : gateway() ? '已配置，逐项授权' : '待配置模型',
      open: () => change(30),
    },
    {
      Icon: Cloud,
      name: '跨设备同步',
      text: !sync ? '需连接同步站' : online ? '本机快照库' : '核对两端连接码',
      open: () => change(22),
    },
    {
      Icon: Puzzle,
      name: '工具与应用',
      text: tools ? '本机工具已启用' : online ? '检查外部连接' : '本地技能可用',
      open: () => change(14),
    },
  ]
  return (
    <details className="ws-services">
      <summary>
        <Activity size={16} />
        <b>运行与连接</b>
        <span>
          {online ? (tools ? '工具版' : '本机服务版') : sync ? '独立同步站' : '离线版'}{' '}
          {version && '· v' + version}
        </span>
        <ChevronRight size={16} />
      </summary>
      <div>
        {routes.map(({ Icon, name, text, open }) => (
          <button key={name} onClick={open} aria-label={'打开' + name}>
            <Icon size={18} />
            <span>
              <b>{name}</b>
              <small>{text}</small>
            </span>
          </button>
        ))}
      </div>
    </details>
  )
}
