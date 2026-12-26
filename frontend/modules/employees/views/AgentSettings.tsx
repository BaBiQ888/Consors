import { useMemo, useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronRight,
  FilePenLine,
  FileSearch,
  ListTree,
  MessagesSquare,
  SlidersHorizontal,
  ShieldCheck,
} from 'lucide-react'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import { abilities, access, chatSwitch, profileOf, defaults, type Profile } from '../../../../shared/domain/employees/agent'
import { autonomousSwitch } from '../../../../shared/contracts/work-order'
import { gateway } from '../application/pi'
import { importedGrants, useToolRevision } from '../hooks/harnessClient'
import { personality, personalities } from '../../../../shared/domain/office/people'
import Avatar from '../../office/views/Avatar'

const switches = { chat: chatSwitch, autonomous: autonomousSwitch }

const hints = {
  build_brief: '摘录原文，或在主管托管中处理分给自己的摘录',
  cite_lines: '选取原文行号并核对出处',
  plan_team: '私聊时只提建议，主管托管时按本次授权派工',
  draft_markdown: '用模型交付私聊稿、项目正文和修改稿',
  meeting: '在选题会上用模型回答提问',
}
const icons = {
  build_brief: BookOpen,
  cite_lines: FileSearch,
  plan_team: ListTree,
  draft_markdown: FilePenLine,
  meeting: MessagesSquare,
}

function permissionCount(p: Profile) {
  return p.tools.length + Number(chatSwitch(p)) + Number(autonomousSwitch(p))
}

export function AgentEntry({ staff, open }: { staff: Staff; open: () => void }) {
  const p = profileOf(staff)
  return (
    <button className="agent-entry" aria-label="AI 设置" onClick={open}>
      <SlidersHorizontal size={17} />
      <span>
        <b>AI 设置</b>
        <small>
          {p.model === null
            ? '仅限本地'
            : gateway(staff)?.model || (p.model ? '模型不可用' : '本地 Pi')}{' '}
          · {permissionCount(p)} 项权限
        </small>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
export function AgentSettings({
  c,
  staff,
  save,
  error,
}: {
  c: Company
  staff: Staff
  save: (p: Profile) => void
  error: string
}) {
  const [p, update] = useState(() => profileOf(staff))
  const revision = useToolRevision(c.id)
  const extensions = useMemo(() => {
    try {
      return importedGrants(c).filter((g) => g.owners.includes(staff.id))
    } catch {
      return undefined
    }
  }, [c, staff.id, revision])
  const info = gateway()
  const chosen = info?.routes.find((r) => r.alias === (p.model || info.model))
  const fixed = p.model !== null && !!p.model
  const missing = fixed && !info?.models.includes(p.model!)
  const blocked = p.model === null
  const seed =
    '你是' +
    staff.dept +
    '的' +
    staff.role +
    '。' +
    personalities[personality(staff)].habit +
    '请用简短、可核对的中文回答。遇到不确定的事实，说明还缺什么资料。'
  return (
    <form
      className="agent-settings"
      onSubmit={(ev) => {
        ev.preventDefault()
        save({ ...p, system: p.system.trim() })
      }}
    >
      <div className="agent-columns">
        <section>
          <div className="agent-id">
            <Avatar look={staff.look} appearance={staff.appearance} size={47} />
            <div>
              <strong>{staff.name}</strong>
              <small>
                {staff.dept} · {staff.role}
              </small>
            </div>
          </div>
          <label>
            模型选择
            <select
              aria-label="员工模型"
              value={blocked ? 'local' : fixed ? 'model:' + p.model : 'default'}
              onChange={(e) =>
                update({
                  ...p,
                  model:
                    e.target.value === 'local'
                      ? null
                      : e.target.value === 'default'
                        ? ''
                        : e.target.value.slice(6),
                })
              }
            >
              <option value="default">跟随公司 · {info?.model || '未配置模型'}</option>
              <option value="local">仅限本地 Pi · 禁止调用模型</option>
              {missing && <option value={'model:' + p.model}>不可用 · {p.model}</option>}
              {info?.models.map((m) => (
                <option key={m} value={'model:' + m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <small className={missing ? 'error' : ''}>
            {blocked
              ? '保留本地工具，停用该员工的全部模型调用。'
              : missing
                ? '该模型已移除。重新选择前只可本地处理。'
                : chosen
                  ? '模型请求将发往 ' + chosen.destination + ' · ' + chosen.model
                  : '请先在「经营工作台 → 模型中心」选择协议并填写 Base URL，然后在这里分配模型。'}
          </small>
          <div className="line">
            <b>系统提示词</b>
            <button type="button" className="link" onClick={() => update({ ...p, system: seed })}>
              使用岗位模板
            </button>
          </div>
          <textarea
            rows={5}
            aria-label="系统提示词"
            maxLength={1200}
            value={p.system}
            placeholder="例如，先写结论，再标出依据。资料不足时向我提问。"
            onChange={(e) => update({ ...p, system: e.target.value })}
          />
          <small>
            仅在授权模型调用时发送，随公司存档导出。请勿填写密钥。{p.system.length} / 1,200
          </small>
        </section>
        <section className="agent-tools">
          <div className="line">
            <b>基础工具权限</b>
            <small>
              已开启 {permissionCount(p)} / {abilities.length + 2}
            </small>
          </div>
          {(['chat', 'autonomous'] as const).map((key) => (
            <label key={key} className={switches[key](p) ? 'enabled' : ''}>
              {key === 'chat' ? <MessagesSquare size={17} /> : <ShieldCheck size={17} />}
              <span>{key === 'chat' ? '模型聊天' : '自主接单'}<small>未单独设置时沿用写稿权限</small></span>
              <input type="checkbox" checked={switches[key](p)}
                onChange={(ev) => update({ ...p, [key]: ev.target.checked })} />
            </label>
          ))}
          {abilities.map((key) => {
            const Icon = icons[key]
            const on = p.tools.includes(key)
            return (
              <label key={key} className={on ? 'enabled' : ''}>
                <Icon size={17} />
                <span>
                  {access[key]}
                  <small>{hints[key]}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={access[key]}
                  checked={on}
                  onChange={() =>
                    update({
                      ...p,
                      ...(key === 'draft_markdown' ? { chat: p.chat ?? on, autonomous: p.autonomous ?? on } : {}),
                      tools: on ? p.tools.filter((v) => v !== key) : [...p.tools, key],
                    })
                  }
                />
              </label>
            )
          })}
          <details>
            <summary>可选扩展工具 · {extensions?.length ?? '读取失败'}</summary>
            {extensions?.map((g) => <p key={g.id}>{g.item.name}</p>)}
            <small>
              可以告诉公司助手持续选用哪些工具，也可以在派工时按单选择。
              修改权限可能停止进行中的工作。
            </small>
          </details>
        </section>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="line agent-save">
        <button className="link" type="button" onClick={() => update(defaults())}>
          恢复默认
        </button>
        <button className="primary" type="submit">
          <Check />
          保存 AI 设置
        </button>
      </div>
    </form>
  )
}

export function SystemNotice({ system }: { system?: string }) {
  return system ? (
    <details className="system-note">
      <summary>
        <ShieldCheck size={14} />
        本次将发送员工系统提示词
      </summary>
      <p>{system}</p>
    </details>
  ) : null
}
