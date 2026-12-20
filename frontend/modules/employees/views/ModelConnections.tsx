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
  const [editing, edit] = useState<ConnectionSummary>()
  const [priceOnly, setPriceOnly] = useState(false)
  const [enteredKey, setEnteredKey] = useState(false)
  const [clearKey, setClearKey] = useState(false)
  const [action, confirm] = useState<Action>()
  const [approved, approve] = useState(false)
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [saved, finish] = useState(false)
  const key = useRef<HTMLInputElement>(null)
  const modelField = useRef<HTMLInputElement>(null)
  const addressField = useRef<HTMLInputElement>(null)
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

  const needsKey = editing?.hasKey && !enteredKey && !clearKey
  function blocker() {
    if (!priceOnly) {
      if (!model) return { text: '请填写模型 ID。', field: modelField }
      if (!baseURL) return { text: editing ? '请重新填写完整的 Base URL。' : '请填写 Base URL 或点击上方按钮填入地址。', field: addressField }
      if (!preview) return { text: invalid, field: addressField }
      if (needsKey) return { text: '请重新输入 API Key，原密钥不会回填。', field: key }
      if (!editing && list?.connections.some(row => row.alias === alias))
        return { text: '已有同名连接，请从上方选择修改，或更换连接名称。' }
    }
    if (!priced) return { text: '请同时填写两项单价（0 至 100000），或都留空。' }
    if (priceOnly && !prices && !editing?.prices) return { text: '请填写两项单价。' }
    return undefined
  }
  const blocked = blocker()
  const priceFields = (
    <div className="m33-fields">
      {(['input', 'output'] as const).map(field => (
        <label className="ws-field" key={field}>{field === 'input' ? '输入单价' : '输出单价'}
          <input type="number" min={0} max={100000} step="any" value={draft[field]} disabled={busy}
            onChange={e => change({ [field]: e.target.value })} placeholder="未知" />
        </label>
      ))}
    </div>
  )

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

  function forgetKey() {
    if (key.current) key.current.value = ''
    setEnteredKey(false)
    setClearKey(false)
  }
  function reset(row?: ConnectionSummary, onlyPrices = false) {
    set(row ? { ...initial, model: row.model, protocol: row.protocol, alias: row.alias,
      input: row.prices?.[0].toString() ?? '', output: row.prices?.[1].toString() ?? '' } : initial)
    forgetKey()
    edit(row)
    setPriceOnly(onlyPrices)
    confirm(undefined)
    approve(false)
    warn('')
  }
  function change(next: Partial<typeof initial>) {
    set({ ...draft, ...next })
    if (next.baseURL !== undefined || next.protocol) forgetKey()
    approve(false)
    warn('')
  }

  if (saved && list) return (
    <section role="status" className="ws-card ws-stack m33-saved">
      <h3>{priceOnly ? '模型单价已保存' : '模型连接已保存'}</h3>
      <p>{list.restart ? '此服务使用独立工作进程或应用绑定。请重启服务，再刷新工作台。'
        : priceOnly ? '请刷新工作台使用新单价。原连接和历史费用保持不变。'
        : '配置已生效。请刷新工作台后为员工选择模型，旧页面的授权已失效。'}</p>
      <p className="ws-muted">保存未调用模型。{!priceOnly && '请在「秘书简报 → 预算与用量」设置额度。'}</p>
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
            <small>{row.prices ? '输入 $' + row.prices[0] + ' · 输出 $' + row.prices[1] + ' / 百万 Token' : '未设置单价'}</small>
          </div>
          <div className="ws-row">
            {list.priceUpdates && <button className="ws-btn" disabled={busy}
              onClick={() => reset(row, true)}>修改单价</button>}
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
          {!editing && <Plus size={16} aria-hidden />}
          <strong>{priceOnly ? '修改单价 · ' + alias : editing ? '重新配置连接' : '添加模型'}</strong>
          {editing && <button className="ws-btn" disabled={busy} onClick={() => reset()}>取消修改</button>}
        </div>
        {priceOnly ? <>
          <small className="ws-muted">美元 / 百万 Token。保留原模型、协议、完整地址和密钥。两项留空可清除已有单价。</small>
          {priceFields}
        </> : <>
          {editing && !list.priceUpdates && <p className="ws-muted">
            当前后端需要重新填写完整地址和密钥。重启新版 API 并刷新后，可在连接旁单独修改单价。
          </p>}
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
              <input ref={modelField} required value={draft.model} maxLength={128} disabled={busy} spellCheck={false}
                onChange={e => change({ model: e.target.value })} placeholder="服务商提供的模型名称" />
            </label>
            <label className="ws-field m33-span">Base URL
              <input ref={addressField} required value={draft.baseURL} maxLength={2048} disabled={busy} spellCheck={false} autoComplete="off"
                onChange={e => change({ baseURL: e.target.value })} placeholder={editing ? '重新填写完整地址' : '例如 ' + protocols[protocol].base} />
            </label>
            <label className="ws-field">API Key
              <input ref={key} type="password" disabled={busy || clearKey} autoComplete="new-password" maxLength={4096}
                onChange={e => { setEnteredKey(!!e.target.value.trim()); approve(false) }}
                placeholder={clearKey ? '保存后清除原密钥' : editing?.hasKey ? '请重新输入密钥' : '无鉴权的本地服务可留空'} />
            </label>
            <label className="ws-field">连接名称
              <input value={draft.alias} disabled={busy || !!editing} maxLength={128}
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
          <small className="ws-muted">Base URL 可含版本号或代理路径。修改地址或协议会清空密钥输入框。</small>
          {editing?.hasKey && !enteredKey && <label className="ws-muted">
            <input type="checkbox" disabled={busy} checked={clearKey}
              onChange={e => { setClearKey(e.target.checked); approve(false) }} />
            保存时移除原密钥，仅适用于无需认证的服务
          </label>}
          {preview && <div className="m33-url"><small>实际请求地址</small><code>{preview}</code></div>}
          <details>
            <summary>可选单价 · 美元 / 百万 Token</summary>
            {priceFields}
          </details>
        </>}
        {blocked && <div className="m33-blocker" role="status">
          <span>{blocked.text}</span>
          {blocked.field && <button type="button" className="link" disabled={busy}
            onClick={() => blocked.field?.current?.focus()}>去填写</button>}
          {editing && !priceOnly && list.priceUpdates && !baseURL && model === editing.model &&
            protocol === editing.protocol && !enteredKey && !clearKey &&
            <button type="button" className="link" disabled={busy} onClick={() => {
              setPriceOnly(true)
              approve(false)
              warn('')
            }}>只改单价，沿用原连接</button>}
        </div>}
        <label className="m33-approve">
          <input type="checkbox" disabled={busy || !!blocked} checked={approved}
            onChange={e => approve(e.target.checked)} />
          <span>{priceOnly
            ? prices ? '我已核对单价，同意更新所有公司共用的报价。' : '我确认清除所有公司共用的单价。'
            : '我已核对接收地址和模型，同意在本机服务保存配置。所有公司共用连接，密钥以明文保存在服务用户的私有文件中。'}</span>
        </label>
        <div className="ws-row">
          <button className="ws-primary" disabled={busy || !approved || !!blocked}
            onClick={() => {
              if (priceOnly) {
                if (editing && list.priceUpdates)
                  void run({ op: 'prices', version: list.version, approved: true, alias: editing.alias, prices }, true)
                return
              }
              const secret = clearKey ? '' : key.current?.value.trim() || ''
              if (editing?.hasKey && !secret && !clearKey) {
                setEnteredKey(false)
                approve(false)
                return
              }
              forgetKey()
              void run({ op: 'save', version: list.version, approved: true, replace: !!editing,
                entry: { alias, protocol, baseURL, model, key: secret, prices } }, true)
            }}>{priceOnly ? '保存单价' : '保存模型连接'}</button>
          <small className="ws-muted">{list.restart ? '重启服务后生效' : '保存后刷新工作台'} · 不发送模型请求</small>
        </div>
      </>}
      {busy && <p role="status">正在核对本机配置…</p>}
      {error && <p role="alert" className="ws-alert">{error}</p>}
    </>}
  </section>
}
