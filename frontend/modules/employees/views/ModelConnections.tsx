import { useEffect, useRef, useState } from 'react'
import { Plus, SlidersHorizontal } from 'lucide-react'
import { isProtocol, modelEndpoint, protocols, validPrices, type Protocol } from '../../../../shared/contracts/model-protocols'
import { modelConnections, type ConnectionSummary } from '../../../infrastructure/transport/models'

type Registry = Awaited<ReturnType<typeof modelConnections>>
const initial = { protocol: 'openai-chat' as Protocol, alias: '', model: '', baseURL: '', input: '', output: '' }
type Action = { op: 'remove' | 'default'; alias: string }

export default function ModelConnections({ first = false }: { first?: boolean }) {
  const [open, expand] = useState(first)
  const [list, update] = useState<Registry>()
  const [draft, set] = useState(initial)
  const [editing, edit] = useState(false)
  const [action, confirm] = useState<Action>()
  const [approved, approve] = useState(false)
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [saved, finish] = useState(false)
  const key = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const { protocol } = draft
  const alias = draft.alias.trim() || draft.model.trim()
  const model = draft.model.trim()
  const baseURL = draft.baseURL.trim()
  const prices = !draft.input.trim() && !draft.output.trim() ? null :
    [Number(draft.input || 'invalid'), Number(draft.output || 'invalid')]
  const priced = prices === null || validPrices(prices)
  let preview = '', invalid = ''
  if (baseURL) {
    try {
      preview = modelEndpoint(baseURL, protocol, model).endpoint
    } catch (e) {
      invalid = e instanceof Error ? e.message : '请核对协议和地址。'
    }
  }

  async function run(command: object, save = false) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    const timer = window.setTimeout(() => controller.abort(), 12000)
    working(true)
    warn('')
    try {
      const receipt = await modelConnections(command, controller.signal)
      if (controller.signal.aborted) return
      update(receipt)
      if (save) finish(true)
    } catch (e) {
      if (pending.current === controller)
        warn(e instanceof Error ? e.message : '无法更新模型配置，请刷新核对。')
    } finally {
      window.clearTimeout(timer)
      if (pending.current === controller) {
        pending.current = null
        working(false)
        approve(false)
      }
    }
  }

  useEffect(() => {
    if (open) void run({ op: 'list' })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [open])

  function reset(row?: ConnectionSummary) {
    set(row ? { ...initial, model: row.model, protocol: row.protocol, alias: row.alias,
      input: row.prices?.[0].toString() ?? '', output: row.prices?.[1].toString() ?? '' } : initial)
    if (key.current) key.current.value = ''
    edit(!!row)
    confirm(undefined)
    approve(false)
    warn('')
  }
  function change(next: Partial<typeof initial>) {
    set({ ...draft, ...next })
    if ((next.baseURL !== undefined || next.protocol) && key.current) key.current.value = ''
    approve(false)
    warn('')
  }

  if (saved && list) return (
    <section role="status" className="ws-card ws-stack m33-saved">
      <h3>模型连接已保存</h3>
      <p>{list.restart ? '此服务使用独立工作进程或应用绑定。请重启服务，再刷新工作台。'
        : '配置已生效。请刷新工作台后为员工选择模型，旧页面的授权已失效。'}</p>
      <p className="ws-muted">保存未调用模型。请在「秘书简报 → 预算与用量」设置额度，然后到「模型验收」试用。</p>
      <button className="ws-primary" onClick={() => window.location.reload()}>刷新工作台</button>
    </section>
  )
  return <section className="ws-card ws-stack m33-connections" aria-label="模型连接">
    <div className="ws-row">
      <SlidersHorizontal size={18} aria-hidden />
      <h3>模型连接</h3>
      {!first && <button className="ws-btn" disabled={busy} aria-expanded={open}
        onClick={() => { reset(); expand(!open) }}>{open ? '收起' : '添加或管理连接'}</button>}
    </div>
    {open && <>
      {list?.connections.map(row => (
        <div key={row.alias} className="m33-connection">
          <div><strong>{row.alias}{list.defaultAlias === row.alias ? ' · 默认' : ''}</strong>
            <small>{protocols[row.protocol].name} · {row.model} · {row.origin} · {row.hasKey ? '已设置密钥' : '无密钥'}</small>
          </div>
          <div className="ws-row">
            {!list.fixedDefault && list.defaultAlias !== row.alias &&
              <button className="ws-btn" disabled={busy} onClick={() => { reset(); confirm({ op: 'default', alias: row.alias }) }}>设为默认</button>}
            <button className="ws-btn" disabled={busy} onClick={() => reset(row)}>修改</button>
            <button className="ws-btn" disabled={busy} onClick={() => { reset(); confirm({ op: 'remove', alias: row.alias }) }}>移除</button>
          </div>
        </div>
      ))}
      {list?.fixedDefault && <p className="ws-muted">默认模型由服务器指定。可添加其他连接，按员工分配。</p>}
      {action && list ? <div className="ws-stack">
        <p>确认{action.op === 'remove' ? '移除' : '设为默认'}「{action.alias}」？变更影响本机所有公司，相关工作可能需要重新授权。</p>
        <div className="ws-row">
          <button className="ws-btn" disabled={busy} onClick={() => reset()}>取消</button>
          <button className="ws-primary" disabled={busy}
            onClick={() => run({ ...action, approved: true, version: list.version }, true)}>确认变更</button>
        </div>
      </div> : list && <>
        <div className="ws-row">
          <Plus size={16} aria-hidden /><strong>{editing ? '重新配置连接' : '添加模型'}</strong>
          {editing && <button className="ws-btn" disabled={busy} onClick={() => reset()}>取消修改</button>}
        </div>
        <div className="m33-fields">
          <label className="ws-field">接口协议
            <select disabled={busy} value={protocol} onChange={e => {
              const value = e.target.value
              if (isProtocol(value)) change({ protocol: value, baseURL: '' })
            }}>
              {Object.entries(protocols).map(([id, p]) => <option key={id} value={id}>{p.name}</option>)}
            </select>
          </label>
          <label className="ws-field">模型 ID
            <input value={draft.model} maxLength={128} disabled={busy} spellCheck={false}
              onChange={e => change({ model: e.target.value })} placeholder="服务商提供的模型名称" />
          </label>
          <label className="ws-field m33-span">Base URL
            <input value={draft.baseURL} maxLength={2048} disabled={busy} spellCheck={false} autoComplete="off"
              onChange={e => change({ baseURL: e.target.value })} placeholder={protocols[protocol].base} />
          </label>
          <label className="ws-field">API Key
            <input ref={key} type="password" disabled={busy} autoComplete="new-password" maxLength={4096}
              onChange={() => approve(false)} placeholder={editing ? '重新输入，留空会清除旧密钥' : '无鉴权的本地服务可留空'} />
          </label>
          <label className="ws-field">连接名称
            <input value={draft.alias} disabled={busy || editing} maxLength={128}
              onChange={e => change({ alias: e.target.value })} placeholder="默认使用模型 ID" />
          </label>
        </div>
        <div className="ws-row">
          <small className="ws-muted">兼容接口请按服务商文档选择协议。使用自建服务或代理时请填写自己的地址。</small>
          <button type="button" className="ws-btn" disabled={busy || baseURL === protocols[protocol].base}
            onClick={() => change({ baseURL: protocols[protocol].base })}>
            填入{protocol === 'ollama' ? '本机' : '官方'}地址
          </button>
        </div>
        <small className="ws-muted">Base URL 可含版本号或代理路径。修改地址或协议会清空密钥。{editing && '为保护原配置，请重新输入完整地址和密钥。'}</small>
        {invalid && <p className="ws-alert">{invalid}</p>}
        {preview && <div className="m33-url"><small>实际请求地址</small><code>{preview}</code></div>}
        <details>
          <summary>可选单价 · 美元 / 百万 Token</summary>
          <div className="m33-fields">
            {(['input', 'output'] as const).map(field => (
              <label className="ws-field" key={field}>{field === 'input' ? '输入单价' : '输出单价'}
                <input type="number" min={0} max={100000} step="any" value={draft[field]} disabled={busy}
                  onChange={e => change({ [field]: e.target.value })} placeholder="未知" />
              </label>
            ))}
          </div>
        </details>
        {!priced && <p className="ws-alert">请输入两项有效单价，或都留空。</p>}
        <label className="m33-approve"><input type="checkbox" disabled={busy || !preview || !model}
          checked={approved} onChange={e => approve(e.target.checked)} />
          我已核对接收地址和模型，同意在本机服务保存配置。所有公司共用连接，密钥以明文保存在服务用户的私有文件中。
        </label>
        <div className="ws-row">
          <button className="ws-primary" disabled={busy || !approved || !priced || !model || !preview}
            onClick={() => {
              const secret = key.current?.value.trim() || ''
              if (key.current) key.current.value = ''
              void run({ op: 'save', version: list.version, approved: true, replace: editing,
                entry: { alias, protocol, baseURL, model, key: secret, prices } }, true)
            }}>保存模型连接</button>
          <small className="ws-muted">{list.restart ? '重启服务后生效' : '保存后刷新工作台'} · 不发送模型请求</small>
        </div>
      </>}
      {busy && <p role="status">正在核对本机配置…</p>}
      {error && <p role="alert" className="ws-alert">{error}</p>}
    </>}
  </section>
}
