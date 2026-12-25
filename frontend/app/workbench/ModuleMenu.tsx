import { useState } from 'react'
import { CircleDollarSign, Files, LayoutDashboard, MessageCircle } from 'lucide-react'
import type { WorkbenchProps } from './contracts'
import { modules, destinations, type ModuleEntry } from './registry'

const pinned = [76, 42, 33, 14]
const common = pinned.map((id) => modules.find((m) => m.id === id)!)
const rest = modules.filter((m) => !pinned.includes(m.id))

const shortcuts = [
  { target: 'team', label: '找员工聊天', keywords: '私聊 发消息 打招呼', Icon: MessageCircle },
  { target: 'library', label: '文件中心', keywords: '找成果 下载 文档 交付稿', Icon: Files },
  { target: 'budget', label: '预算与用量', keywords: '额度 费用 账单', Icon: CircleDollarSign },
] as const
const aliases: Record<number, string> = {
  76: '任务 进度 待办 交稿 验收 待我处理',
  42: '通知 提醒 未读',
  33: '设置模型 配置模型 接口 API 密钥 预算',
  71: '派任务 交代工作',
  69: '插件授权 技能权限',
}

export function ModuleMenu({
  current, change, openOffice, hasBudget,
}: {
  current: number
  change: (id: number) => void
  openOffice: WorkbenchProps['openOffice']
  hasBudget: boolean
}) {
  const [query, search] = useState('')
  const term = query.trim().toLowerCase()
  const matches = (m: ModuleEntry) =>
    m.name.toLowerCase().includes(term) || !!aliases[m.id]?.toLowerCase().includes(term)
  const actions = shortcuts.filter(({ target, label, keywords }) =>
    term && !!openOffice && (target !== 'budget' || hasBudget) && (label + ' ' + keywords).includes(term),
  )
  function item({ id, name, Icon }: ModuleEntry) {
    return (
      <button
        key={id}
        data-module={id}
        data-access={destinations.get(id)}
        aria-label={name}
        aria-current={current === id ? 'page' : undefined}
        onClick={() => change(id)}
      >
        <Icon size={17} />
        {name}
      </button>
    )
  }
  return (
    <div role="navigation" className="ws-menu" aria-label="经营模块">
      <button onClick={() => change(0)} aria-current={current === 0 ? 'page' : undefined}>
        <LayoutDashboard size={17} />
        工作概览
      </button>
      {common.map(item)}
      <details className="ws-directory">
        <summary>全部功能</summary>
        <input
          type="search"
          placeholder="搜索聊天、文件、任务等"
          aria-label="搜索工作台功能"
          value={query}
          onChange={(ev) => search(ev.target.value)}
        />
        {actions.map(({ target, label, Icon }) => (
          <button key={target} type="button" onClick={() => openOffice?.(target)}>
            <Icon size={17} />
            {label}
          </button>
        ))}
        {term && common.filter(matches).map(item)}
        {rest.filter(matches).map(item)}
        {!actions.length && !modules.some(matches) && <small>未找到功能</small>}
      </details>
    </div>
  )
}
