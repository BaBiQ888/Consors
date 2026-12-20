import { useState } from 'react'
import { LayoutDashboard } from 'lucide-react'
import { badge, modules, type ModuleEntry } from './registry'

const pinned = [76, 42, 33, 14]
const common = pinned.map((id) => modules.find((m) => m.id === id)!)
const rest = modules.filter((m) => !pinned.includes(m.id))

export function ModuleMenu({ current, change }: { current: number; change: (id: number) => void }) {
  const [query, search] = useState('')
  const term = query.trim().toLowerCase()
  const matches = (m: ModuleEntry) =>
    m.name.toLowerCase().includes(term) || badge(m.id).toLowerCase().includes(term)
  function item({ id, name, Icon }: ModuleEntry) {
    return (
      <button
        key={id}
        data-module={id}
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
          placeholder="搜索功能或编号"
          aria-label="搜索工作台功能"
          value={query}
          onChange={(ev) => search(ev.target.value)}
        />
        {rest.filter(matches).map(item)}
        {term && common.some(matches) && <small>匹配的常用功能在上方</small>}
        {!modules.some(matches) && <small>未找到功能</small>}
      </details>
    </div>
  )
}
