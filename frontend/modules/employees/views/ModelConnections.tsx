import { useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { isProtocol, modelEndpoint, protocols, validPrices, type Protocol } from '../../../../shared/contracts/model-protocols'
import { modelConnections, type ConnectionSummary } from '../../../infrastructure/transport/models'

export type Registry = Awaited<ReturnType<typeof modelConnections>>
const initial = { protocol: 'openai-chat' as Protocol, alias: '', model: '', baseURL: protocols['openai-chat'].base as string, input: '', output: '' }
const priceText = (prices: [number, number] | null) =>
  prices ? '输入 $' + prices[0] + ' · 输出 $' + prices[1] + ' / 百万 Token' : '未设置单价'
const origin = (url: string) => {
  try { return new URL(url).origin } catch { return '' }
}

// Connections are shared by every company on this machine. Keys are
// write-only: an edit leaves the address and key blank to keep them.
export default function ModelConnections({ first = false, onRegistry }: {
  first?: boolean
  onRegistry?: (list: Registry) => void
}) {
  const [list, update] = useState<Registry>()
  const [form, show] = useState(first)
  const [draft, set] = useState(initial)
  const [editing, edit] = useState<ConnectionSummary>()
  const [enteredKey, setEnteredKey] = useState(false)
  const [removing, remove] = useState('')
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [saved, finish] = useState('')
  const key = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const { protocol } = draft
  const alias = draft.alias.trim() || draft.model.trim()
  const model = draft.model.trim()
  const baseURL = draft.baseURL.trim()
  const keeps = !!editing && !!list?.keepUpdates
  // An older service cannot keep the stored address and key, but it can change
  // prices on their own. Leaving everything else untouched sends only prices.
  const legacyPrices = !!editing && !keeps && !!list?.priceUpdates && !baseURL && !enteredKey &&
    draft.model.trim() === editing.model && protocol === editing.protocol
  const prices = !draft.input.trim() && !draft.output.trim() ? null :
    [Number(draft.input || 'invalid'), Number(draft.output || 'invalid')]
  let preview = '', invalid = ''
  if (baseURL) {
    try {
      preview = modelEndpoint(baseURL, protocol, model).endpoint
    } catch (e) {
      invalid = e instanceof Error ? e.message : '请核对协议和地址。'
    }
  }

  function blocker() {
    if (!model) return '请填写模型 ID。'
    if (!(keeps && !baseURL) && !legacyPrices) {
      if (!baseURL) return editing ? '请重新填写完整的 Base URL。' : '请填写 Base URL。'
      if (!preview) return invalid
    }
    if (editing?.hasKey && !enteredKey && !legacyPrices) {
      if (!keeps) return '请重新输入 API Key，原密钥不会回填。'
      if (baseURL && origin(baseURL) !== editing.origin) return '换了服务地址，请重新填写 API Key。'
    }
    if (!editing && list?.connections.some(row => row.alias === alias)) return '已有同名连接，请修改原连接或换个名称。'
    if (prices !== null && !validPrices(prices)) return '请同时填写两项单价（0 至 100000），或都留空。'
    return ''
  }
  const blocked = blocker()

  async function run(command: object, done = '') {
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
      if (done) finish(done)
    } catch (e) {
      if (pending.current === controller)
        warn(e instanceof Error ? e.message : '无法更新模型配置，请刷新核对。')
    } finally {
      window.clearTimeout(timer)
      if (pending.current === controller) {
        pending.current = null
        working(false)
      }
    }
  }

  useEffect(() => {
    void run({ op: 'list' })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [])
  useEffect(() => {
    if (list) onRegistry?.(list)
  }, [list])

  function forgetKey() {
    if (key.current) key.current.value = ''
    setEnteredKey(false)
  }
  function open(row?: ConnectionSummary) {
    set(row ? { ...initial, baseURL: '', model: row.model, protocol: row.protocol, alias: row.alias,
      input: row.prices?.[0].toString() ?? '', output: row.prices?.[1].toString() ?? '' } : initial)
    forgetKey()
    edit(row)
    remove('')
    warn('')
    show(true)
  }
  function close() {
    set(initial)
    forgetKey()
    edit(undefined)
    warn('')
    show(first && !list?.connections.length)
  }
  function change(next: Partial<typeof initial>) {
    // A new protocol brings its own official address unless one was typed.
    if (next.protocol && !editing && (!baseURL || baseURL === protocols[protocol].base))
      next.baseURL = protocols[next.protocol].base
    set({ ...draft, ...next })
    // A key typed for one address never follows the form to another.
    if (next.baseURL !== undefined || next.protocol) forgetKey()
    warn('')
  }
  function save() {
    if (!list || blocked) return
    if (legacyPrices && editing)
      return void run({ op: 'prices', version: list.version, approved: true, alias: editing.alias, prices }, '模型单价已保存')
    const secret = key.current?.value.trim() || ''
    forgetKey()
    void run({ op: 'save', version: list.version, approved: true, replace: !!editing, ...(keeps ? { keep: true } : {}),
      entry: { alias, protocol, baseURL, model, key: secret, prices } }, '模型连接已保存')
  }

  if (saved && list) return (
    <section role="status" className="ws-card ws-stack m33-saved">
      <h3>{saved}</h3>
      <p>{list.restart ? '此服务使用独立工作进程或应用绑定。请重启服务，再刷新工作台。'
        : '配置已生效。刷新工作台后即可使用，旧页面的授权已失效。'}</p>
      <p className="ws-muted">保存没有调用模型。</p>
      <button className="ws-primary" onClick={() => window.location.reload()}>刷新工作台</button>
    </section>
  )
  return <section className="ws-card ws-stack m33-connections" aria-label="模型连接">
    <div className="ws-row m33-title">
      <h3>模型连接</h3>
      {!form && <button className="ws-btn" disabled={busy || !list} onClick={() => open()}>
        <Plus size={15} aria-hidden />添加模型
      </button>}
    </div>
    {list?.connections.map(row => (
      <div key={row.alias} className="m33-connection">
        <div>
          <strong>{row.alias}{list.defaultAlias === row.alias && <small className="m33-tag">默认</small>}</strong>
          <small>{protocols[row.protocol].name} · {row.model} · {row.origin} · {row.hasKey ? '已设置密钥' : '无密钥'}</small>
          <small>{priceText(row.prices)}</small>
        </div>
        {removing === row.alias ? <div className="ws-row">
          <small>移除后本机所有公司都不能再用它。</small>
          <button className="ws-btn" disabled={busy} onClick={() => remove('')}>取消</button>
          <button className="ws-primary" disabled={busy}
            onClick={() => run({ op: 'remove', alias: row.alias, approved: true, version: list.version }, '已移除「' + row.alias + '」')}>确认移除</button>
        </div> : <div className="ws-row">
          <button className="ws-btn" disabled={busy} onClick={() => open(row)}>修改</button>
          <button className="ws-btn" disabled={busy} onClick={() => { close(); remove(row.alias) }}>移除</button>
        </div>}
      </div>
    ))}
    {list?.fixedDefault && <p className="ws-muted">默认模型由服务器环境配置指定。</p>}
    {form && list && <div className="ws-stack m33-form">
      <strong>{editing ? '修改「' + editing.alias + '」' : '添加模型'}</strong>
      {editing && !keeps && <p className="ws-muted m33-legacy" role="note">
        本机服务还是旧版本，读不出也沿用不了原地址和密钥。{list.priceUpdates ? '只改单价可以直接保存；' : ''}改模型、地址或密钥需要重填两项。
        重启本机服务（桌面版请更新到最新构建）后，修改时留空即可沿用。
      </p>}
      <div className="m33-fields">
        <label className="ws-field">接口协议
          <select disabled={busy} value={protocol} onChange={e => {
            if (isProtocol(e.target.value)) change({ protocol: e.target.value })
          }}>
            {Object.entries(protocols).map(([id, p]) => <option key={id} value={id}>{p.name}</option>)}
          </select>
        </label>
        <label className="ws-field">模型 ID
          <input required value={draft.model} maxLength={128} disabled={busy} spellCheck={false}
            onChange={e => change({ model: e.target.value })} placeholder="服务商提供的模型名称" />
        </label>
        <label className="ws-field m33-span">Base URL
          <input value={draft.baseURL} maxLength={2048} disabled={busy} spellCheck={false} autoComplete="off"
            onChange={e => change({ baseURL: e.target.value })}
            placeholder={keeps ? '留空沿用 ' + editing!.origin
              : editing && list.priceUpdates ? '只改单价时留空，否则填写完整地址' : '例如 ' + protocols[protocol].base} />
        </label>
        <label className="ws-field m33-span">API Key
          <input ref={key} type="password" disabled={busy} autoComplete="new-password" maxLength={4096}
            onChange={e => setEnteredKey(!!e.target.value.trim())}
            placeholder={keeps && editing?.hasKey ? '留空沿用原密钥'
              : editing?.hasKey ? (list.priceUpdates ? '只改单价时留空，否则重新输入' : '请重新输入密钥') : '无鉴权的本地服务可留空'} />
        </label>
      </div>
      <small className="ws-muted m33-url">{preview ? <>实际请求地址 <code>{preview}</code></>
        : keeps && !baseURL ? '沿用原地址 ' + editing!.origin
        : legacyPrices ? '只改单价，保留原地址 ' + editing!.origin + ' 和密钥' : ''}</small>
      <details>
        <summary>更多设置 · 名称与单价</summary>
        <div className="m33-fields">
          <label className="ws-field">连接名称
            <input value={draft.alias} disabled={busy || !!editing} maxLength={128}
              onChange={e => change({ alias: e.target.value })} placeholder="默认使用模型 ID" />
          </label>
          {(['input', 'output'] as const).map(field => (
            <label className="ws-field" key={field}>{field === 'input' ? '输入单价' : '输出单价'}
              <input type="number" min={0} max={100000} step="any" value={draft[field]} disabled={busy}
                onChange={e => change({ [field]: e.target.value })} placeholder="美元 / 百万 Token" />
            </label>
          ))}
        </div>
      </details>
      {blocked && <p className="m33-blocker" role="status">{blocked}</p>}
      <div className="ws-row">
        <button className="ws-primary" disabled={busy || !!blocked} onClick={save}>保存模型连接</button>
        {!(first && !list.connections.length) && <button className="ws-btn" disabled={busy} onClick={close}>取消</button>}
      </div>
      <small className="ws-muted">密钥只存在本机服务的私有文件中，不会回显。所有公司共用这些连接，保存不发送模型请求。</small>
    </div>}
    {busy && <p role="status">正在核对本机配置…</p>}
    {error && <p role="alert" className="ws-alert">{error}</p>}
  </section>
}
