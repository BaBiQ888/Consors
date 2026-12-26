import { useMemo } from 'react'
import type { WorkJob, workTimeline } from '../hooks/harnessClient'
import { toolActivity } from '../hooks/toolActivity'

const states = {
  approval: '等待确认',
  invalid: '请拒绝本次请求',
  running: '执行中',
  returned: '已返回',
  failed: '请求失败',
  rejected: '已拒绝',
  stopped: '已停止',
  uncertain: '回执待核对',
  resolved: '已核对并结束',
  unconfirmed: '缺少回执',
}
const families: Record<string, string> = {
  builtin: '内置工具',
  plugin: '本地插件',
  skill: '技能',
  mcp: 'MCP',
  team: '同事协作',
  memory: '长期记忆',
  experience: '工作经验',
  rework: '返工',
}
const risks: Record<string, string> = {
  read: '只读',
  guidance: '仅供参考',
  collaboration: '协作或提议',
  external: '外部操作',
}

export function ToolActivity({
  group,
  rows,
  names,
  toolName,
  stamp,
}: {
  group: WorkJob[]
  rows: ReturnType<typeof workTimeline>
  names: (id: string) => string
  toolName: (name: string) => string
  stamp: (at: number) => string
}) {
  const activity = useMemo(() => toolActivity(group, rows), [group, rows])
  if (!activity.items.length) return null
  return (
    <details className="ws-card hr-tool-activity">
      <summary>
        工具请求 · {activity.items.length} 次 · 已返回 {activity.returned} 次 · 共{' '}
        {activity.bytes.toLocaleString()} 字节
      </summary>
      <p className="ws-muted">
        按本单可见的请求编号计数。字节数只统计交给员工的结果，截断后按保留内容计算。
        {activity.incomplete && '部分记录缺少用量信息，未纳入统计。'}
      </p>
      <ol>
        {activity.items.map(({ key, at, call, owner, name, state, audit }) => (
          <li key={key}>
            <div className="hr-between">
              <b>{names(owner)} · {toolName(name)}</b>
              <span className={'hr-tag ' + state}>{states[state]}</span>
            </div>
            <p>
              {families[audit.family] ?? '未识别工具'}
              {audit.family !== 'unknown' && ' · 版本 ' + audit.version}
              {' · ' + (risks[audit.risk] ?? '风险未确认')}
              {audit.approval === 'each' && ' · 逐次审批'}
              {state === 'returned' && ' · ' + audit.bytes.toLocaleString() + ' 字节'}
              {audit.truncated && <strong> · 结果已截断</strong>}
              {state === 'failed' && ' · ' + audit.code}
            </p>
            <small className="hr-meta">
              <time>{stamp(at)}</time> · 请求编号 <code>{call}</code>
            </small>
          </li>
        ))}
      </ol>
    </details>
  )
}
