import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Download, FileUp, Play, ShieldCheck } from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import type { ModuleProps } from '../../platform/application/workspace'
import { linkTrace, trace } from '../../quality/application/trace'
import { trialInput } from '../../../application/pipeline'
import { validateSource56 } from '../../projects/application/workflow'
import {
  example55,
  key55,
  maxInputLength,
  maxPackageBytes,
  open55,
  pluginMarket,
  permissions55,
  status55,
  type Center55,
  type Change55,
} from '../application/plugins'

type Inspection = ReturnType<Center55['inspect']>
type Permit = ReturnType<Center55['authorize']>
type Result = ReturnType<Permit> & { run: string }

function load(company: string) {
  try {
    return { center: open55(company) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : '无法读取本机插件记录。' }
  }
}
function download(name: string, text: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(
    new Blob([text], {
      type: name.endsWith('.json') ? 'application/json' : 'text/plain;charset=utf-8',
    }),
  )
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Manifest({
  plugin,
  added = [],
}: Pick<Inspection, 'plugin'> & Partial<Pick<Inspection, 'added'>>) {
  return (
    <div className="m55-manifest">
      <strong>
        {plugin.name} · v{plugin.version}
      </strong>
      <p className="ws-muted">
        {plugin.id} · API {plugin.api} · 已通过 {plugin.tests.length} 项包内自检 · 本地免费
      </p>
      {plugin.api === 2 && (
        <p className="ws-muted">
          每次 {plugin.cost.perRunMicros} 微美元 · 依赖
          {plugin.dependencies.map((d) => d.id + ' v' + d.version).join('、') || '无'}
        </p>
      )}
      <ol>
        {plugin.steps.map((step, i) => (
          <li key={i}>
            {step.op === 'unique'
              ? '去重，保留第一次出现的行'
              : step.op === 'limit'
                ? '取前 ' + step.count + ' 行'
                : (step.op === 'keepAny' ? '保留' : '排除') +
                  '含任一词的行 · ' +
                  step.words.join('、')}
          </li>
        ))}
      </ol>
      {plugin.permissions.map((p) => (
        <p key={p}>
          {added.includes(p) && <b>新增 · </b>}
          {permissions55[p]}
        </p>
      ))}
    </div>
  )
}

function WorkAccess({
  roster,
  owners,
  save,
}: {
  roster: ModuleProps['c']['staff']
  owners?: string[]
  save: (selected: string[]) => void
}) {
  const permitted = roster.filter((p) => !owners || owners.includes(p.id))
  const [selected, select] = useState(() => permitted.map((p) => p.id))
  return (
    <details className="m55-access">
      <summary>工作单可用员工 · {permitted.length} / {roster.length}</summary>
      <div className="ws-stack">
        <p className="ws-muted">
          {!owners && '旧版插件允许所有在职员工候选，保存后仅限勾选的员工。'}
          加入名单后仍须逐单选用。移除员工会收紧在途工作单的权限。
        </p>
        <fieldset>
          <legend>允许选用此版本的员工</legend>
          {roster.map(({ id, name, role }) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={selected.includes(id)}
                onChange={(e) =>
                  select(e.target.checked ? [...selected, id] : selected.filter((s) => s !== id))
                }
              />
              {name} · {role}
            </label>
          ))}
          {!roster.length && <p className="ws-muted">暂无在职员工。</p>}
        </fieldset>
        <div className="ws-row">
          <button className="ws-btn" onClick={() => save(selected)}>
            保存员工名单
          </button>
          <span className="ws-muted">已选 {selected.length} 人</span>
        </div>
      </div>
    </details>
  )
}

export default function M55Panel(props: ModuleProps) {
  return <PluginDesk key={props.c.id} {...props} />
}

function PluginDesk({ c, seed, canWrite, share }: ModuleProps) {
  const [data, setData] = useState(() => load(c.id))
  const { center } = data
  const [id, select] = useState('')
  const active = center?.entries.find((x) => x.plugin.id === id) ?? center?.entries[0]
  const plugin = active?.plugin
  const roster = (c.staff ?? []).filter((p) => !c.m17?.suspended.includes(p.id))
  const [source, write] = useState('')
  const [query, search] = useState('')
  const [discard, confirmDiscard] = useState(false)
  const offers = pluginMarket.filter(({ plugin }) =>
    (plugin.name + ' ' + plugin.id).includes(query.trim().toLowerCase()))
  const [editing, edit] = useState(false)
  const [review, show] = useState<Inspection>()
  const [agreed, agree] = useState(false)
  const [removing, remove] = useState(false)
  const [permit, authorize] = useState<Permit>()
  const [result, display] = useState<Result>()
  const [error, warn] = useState('')
  const [message, say] = useState('')
  const [text, setText] = useState(seed?.text ?? trialInput.text)
  const file = useRef<HTMLInputElement>(null)
  const reader = useRef<FileReader | null>(null)
  const [name, setName] = useState(seed?.name ?? trialInput.name)
  const [goal, setGoal] = useState(seed ? seed.goal : trialInput.goal)
  const invalidText = !text.trim() || text.length > maxInputLength
  const transferIssue =
    result?.text && plugin?.permissions.includes('result.transfer')
      ? validateSource56({ name, goal, text: result.text })
      : ''

  function clear() {
    authorize(undefined)
    display(undefined)
    confirmDiscard(false)
    remove(false)
    warn('')
    say('')
  }
  function draft(value: string) {
    reader.current?.abort()
    reader.current = null
    clear()
    show(undefined)
    agree(false)
    write(value)
    edit(true)
  }
  function sync(next = '', message = '') {
    draft('')
    edit(false)
    setData(load(c.id))
    select(next)
    say(message)
  }
  useEffect(() => {
    function invalidate(event: StorageEvent) {
      if (!event.key || event.key === key55(c.id)) sync('', '插件记录已变更。请重新检查并授权。')
    }
    window.addEventListener('storage', invalidate)
    return () => {
      window.removeEventListener('storage', invalidate)
      reader.current?.abort()
    }
  }, [c.id])
  function attempt(action: () => void) {
    warn('')
    say('')
    try {
      if (canWrite?.() === false) throw Error('当前工作台只读，操作已取消。')
      action()
    } catch (e) {
      clear()
      agree(false)
      warn(e instanceof Error ? e.message : '操作未完成。')
    }
  }
  function readFile(f: File) {
    draft('')
    if (!/\.json$/i.test(f.name) || f.size > maxPackageBytes)
      throw Error('请选择不超过 16 KiB 的 JSON 插件。')
    const task = new FileReader()
    reader.current = task
    task.onerror = () => warn('文件读取失败。')
    task.onload = () => {
      if (reader.current !== task) return
      reader.current = null
      attempt(() => draft(String(task.result)))
    }
    task.readAsText(f, 'utf-8')
  }

  if (!center)
    return (
      <section className="ws-stack ws-card">
        <p role="alert">{data.error}</p>
        <button className="ws-btn" onClick={() => sync()}>
          重新读取插件
        </button>
      </section>
    )

  function manage(action: Change55) {
    if (!plugin || !center) return
    attempt(() => {
      center.change(plugin.id, action)
      sync(
        plugin.id,
        {
          disable: '已停用插件。',
          enable: '已启用插件。',
          revoke: '已撤销权限。如需恢复，请重新检查并授权。',
          remove: '已卸载插件。',
        }[action],
      )
    })
  }
  function run() {
    if (!permit) return
    authorize(undefined)
    display(undefined)
    const run = uid(),
      start = Date.now()
    linkTrace(c.id, run, seed?.parentRun)
    const record = (status: 'done' | 'failed') =>
      trace(c.id, { module: 55, run, start, end: Date.now(), step: '执行已授权的本地插件', status })
    try {
      const output = permit()
      record('done')
      display({ ...output, run })
    } catch (e) {
      record('failed')
      throw e
    }
  }

  return (
    <div className="m55 ws-stack">
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <ShieldCheck size={19} />
          <h3>本地插件</h3>
          <span className="ws-muted">{center.entries.length} / 24 已安装 · 无需密钥</span>
        </div>
        <p className="ws-muted">
          本地按行处理选定文本或获准的工作单资料。插件无法联网、访问本机文件或执行脚本。请核对来源与筛选规则，包内自检无法验证作者身份。
        </p>
        {center.isolated > 0 && (
          <div className="ws-row">
            <span role="alert">已隔离 {center.isolated} 条损坏或重名记录。清除前请确认有本机备份。</span>
            <label>
              <input type="checkbox" checked={discard} onChange={(e) => confirmDiscard(e.target.checked)} />
              确认永久移除隔离记录
            </label>
            <button className="ws-btn" disabled={!discard} onClick={() => attempt(() => {
              center.clearIsolated(discard)
              sync(id, '已清除隔离记录。')
            })}>清除隔离记录</button>
          </div>
        )}
        <details>
          <summary>本地插件市场 · {pluginMarket.length} 个内置示例</summary>
          <div className="ws-stack">
            <label className="ws-field">
              搜索插件
              <input value={query} placeholder="名称或标识" onChange={(e) => search(e.target.value)} />
            </label>
            <p className="ws-muted">
              所有插件均在本机免费执行。模型费用另计。依赖须逐个安装并授权，插件不能自动调用其他工具。
            </p>
            {!offers.length && <span role="status">没有匹配的插件。</span>}
            {offers.map(({ plugin: offer, source: manifest }) => {
              const installed = center.entries.find((item) => item.plugin.id === offer.id)
              return (
                <div className="ws-stack" key={offer.id}>
                  <strong>{offer.name} · v{offer.version} · API {offer.api}</strong>
                  <span className="ws-muted">
                    {offer.id} · {offer.permissions.map((p) => permissions55[p]).join('、')}
                    {offer.api === 2 && offer.dependencies.map((d) => ' · 依赖 ' + d.id + ' v' + d.version).join('')}
                  </span>
                  <div className="ws-row">
                    <button className="ws-btn" onClick={() => attempt(() => {
                      draft(manifest)
                      show(center.inspect(manifest))
                    })}>
                      检查「{offer.name}」
                    </button>
                    <span className="ws-muted">
                      {installed ? status55[installed.status] + ' v' + installed.plugin.version : '未安装'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </details>
        <div className="ws-row">
          <button className="ws-btn" onClick={() => draft(example55)}>
            载入售后插件
          </button>
          <input
            hidden
            ref={file}
            type="file"
            aria-label="插件 JSON 文件"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (f) attempt(() => readFile(f))
            }}
          />
          <button className="ws-btn" onClick={() => file.current?.click()}>
            <FileUp size={15} /> 导入插件
          </button>
          <button className="ws-btn" onClick={() => draft('')}>
            粘贴 JSON
          </button>
        </div>
        {editing && (
          <>
            {review?.mode !== '回退' && (
              <label className="ws-field">
                插件清单 · UTF-8，最大 16 KiB
                <textarea
                  aria-label="插件清单"
                  className="m55-json"
                  spellCheck={false}
                  rows={6}
                  value={source}
                  onChange={(e) => draft(e.target.value)}
                  placeholder="粘贴 API 1 或 2 插件，或在本地市场选择示例"
                />
              </label>
            )}
            <div className="ws-row">
              {review?.mode !== '回退' && (
                <button
                  className="ws-primary"
                  disabled={!source.trim()}
                  onClick={() =>
                    attempt(() => {
                      agree(false)
                      show(center.inspect(source))
                    })
                  }
                >
                  检查插件
                </button>
              )}
              <button
                className="ws-btn"
                onClick={() => {
                  draft('')
                  edit(false)
                }}
              >
                {review?.mode === '回退' ? '取消回退' : '取消编辑'}
              </button>
            </div>
            {review && (
              <>
                <h4>
                  {review.mode}
                  {review.previous && ' · 当前版本 ' + review.previous}
                </h4>
                <Manifest plugin={review.plugin} added={review.previous ? review.added : []} />
                {review.removed.map((p) => (
                  <p key={p}>移除 · {permissions55[p]}</p>
                ))}
                {(review.mode === '回退' || review.mode === '升级') && (
                  <p className="ws-muted">
                    {!review.added.length && !review.removed.length && '声明权限无变化。'}
                    {review.mode === '回退'
                      ? '本次回退将替换当前版本。若需恢复，请先导出当前插件。'
                      : '本机只保留升级前的一个版本供回退。'}
                    原有员工名单与运行许可将清空，请重新授权。
                  </p>
                )}
                {review.mode !== '已安装' && (
                  <label>
                    <input
                      type="checkbox"
                      aria-label="同意本版权限"
                      checked={agreed}
                      onChange={(e) => agree(e.target.checked)}
                    />
                    同意本版列明的权限并启用插件
                  </label>
                )}
                <div className="ws-row">
                  <button
                    className="ws-primary"
                    disabled={!agreed && review.mode !== '已安装'}
                    onClick={() =>
                      attempt(() =>
                        sync(
                          review.confirm(agreed),
                          review.mode === '已安装'
                            ? '已定位原有插件，启停状态未更改。'
                            : '已' + review.mode + '并启用插件。' +
                              (review.plugin.permissions.includes('result.transfer')
                                ? '如需在工作单中使用，请设置员工名单。'
                                : ''),
                        ),
                      )
                    }
                  >
                    {review.mode === '已安装' ? '查看已安装插件' : '确认' + review.mode}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </section>
      {error && (
        <div role="alert" className="m55-error ws-row">
          {error}
          <button className="ws-btn" onClick={() => sync(id)}>
            重新读取插件
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="ws-muted">
          {message}
        </p>
      )}
      <div className="m55-grid">
        {!editing && plugin && active && (
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <h3>已安装</h3>
              <span className="ws-kicker">{status55[active.status]}</span>
            </div>
            <select
              aria-label="当前插件"
              value={plugin.id}
              onChange={(e) => {
                clear()
                select(e.target.value)
              }}
            >
              {center.entries.map((entry) => (
                <option key={entry.plugin.id} value={entry.plugin.id}>
                  {entry.plugin.name} · {entry.plugin.id}
                </option>
              ))}
            </select>
            <Manifest plugin={plugin} />
            {active.blocked && <p role="alert">{active.blocked}。此插件暂不可用。</p>}
            {center.entries.some((e) => e.status === 'enabled' && e.plugin.api === 2 &&
              e.plugin.dependencies.some((dep) => dep.id === plugin.id)) && (
              <p className="ws-muted">停用、撤权或卸载将同步停用依赖此版本的插件并清空关联插件员工名单。</p>
            )}
            {active.status === 'enabled' && !active.blocked && plugin.permissions.includes('result.transfer') && !removing && (
              <WorkAccess
                key={JSON.stringify([plugin.id, plugin.version, active.owners, roster.map((p) => p.id)])}
                roster={roster}
                owners={active.owners}
                save={(owners) =>
                  attempt(() => {
                    center.setOwners(plugin.id, owners, roster.map((p) => p.id))
                    sync(plugin.id, '已保存员工名单，派工时仍须逐单选用插件。')
                  })
                }
              />
            )}
            <div className="ws-row">
              {active.previous && (
                <button
                  className="ws-btn"
                  onClick={() =>
                    attempt(() => {
                      const target = center.rollback(plugin.id)
                      draft('')
                      show(target)
                    })
                  }
                >
                  回退至 v{active.previous}
                </button>
              )}
              {active.status === 'enabled' && (
                <button className="ws-btn" onClick={() => manage('disable')}>
                  停用插件
                </button>
              )}
              {active.status === 'disabled' && (
                <button className="ws-btn" onClick={() => manage('enable')}>
                  启用插件
                </button>
              )}
              {active.status === 'revoked' ? (
                <button
                  className="ws-btn"
                  onClick={() => attempt(() => draft(center.exportPlugin(plugin.id)))}
                >
                  重新授权
                </button>
              ) : (
                <button className="ws-btn" onClick={() => manage('revoke')}>
                  撤销权限
                </button>
              )}
              <button
                className="ws-btn"
                onClick={() =>
                  attempt(() => download(plugin.id + '.json', center.exportPlugin(plugin.id)))
                }
              >
                导出插件
              </button>
              <button
                className="ws-btn"
                onClick={() => {
                  clear()
                  remove(true)
                }}
              >
                卸载插件
              </button>
            </div>
            {removing && (
              <div className="ws-row">
                <span>卸载 {plugin.id} 并清除授权？</span>
                <button className="ws-btn" onClick={() => manage('remove')}>
                  确认卸载
                </button>
                <button className="ws-btn" onClick={() => remove(false)}>
                  取消卸载
                </button>
              </div>
            )}
          </section>
        )}
        <section className="ws-card ws-stack">
          <h3>选定文本</h3>
          <p className="ws-muted">
            {name} · {text.length} / {maxInputLength}
          </p>
          <details>
            <summary>资料名与转交目标</summary>
            <div className="ws-stack">
              <label className="ws-field">
                资料名
                <input
                  value={name}
                  onChange={(e) => {
                    clear()
                    setName(e.target.value)
                  }}
                />
              </label>
              <label className="ws-field">
                目标（可选）
                <input
                  value={goal ?? ''}
                  onChange={(e) => {
                    clear()
                    setGoal(e.target.value)
                  }}
                />
              </label>
              <p className="ws-muted">仅随结果转交给下一步，插件只读取选定文本。</p>
            </div>
          </details>
          <textarea
            aria-label="选定文本"
            rows={7}
            value={text}
            onChange={(e) => {
              clear()
              setText(e.target.value)
            }}
          />
          {invalidText && (
            <p role="alert" className="m55-error">
              请提供 1 至 64,000 字的非空文本。
            </p>
          )}
          {!editing && active?.status === 'enabled' && !active.blocked && plugin && !removing ? (
            <>
              <label>
                <input
                  type="checkbox"
                  aria-label="授权本次插件"
                  disabled={invalidText}
                  checked={!!permit}
                  onChange={(e) => {
                    const checked = e.target.checked
                    clear()
                    if (checked)
                      attempt(() => {
                        const once = center.authorize(plugin.id, text, true)
                        authorize(() => once)
                      })
                  }}
                />
                仅授权「{plugin.name}」本次读取上方文本
              </label>
              <div className="ws-row">
                <button
                  className="ws-primary"
                  disabled={!permit || invalidText}
                  onClick={() => attempt(run)}
                >
                  <Play size={14} /> 运行插件
                </button>
              </div>
            </>
          ) : (
            <span className="ws-muted">
              {editing
                ? '检查并确认插件后可运行。'
                : removing
                  ? '卸载确认期间暂停运行。'
                  : '请先安装并启用插件。'}
            </span>
          )}
        </section>
      </div>
      {result && plugin && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>处理结果</h3>
            <span className="ws-muted">
              保留 {result.lines.length} / {result.inputCount} 个非空行
            </span>
          </div>
          {result.text ? (
            <>
              <pre className="m55-output">{result.text}</pre>
              <p className="ws-muted">
                选定文本原行号 · {result.lines.slice(0, 32).join('、')}
                {result.lines.length > 32 ? '…' : ''}。请核对条件是否完整。
              </p>
            </>
          ) : (
            <p>没有符合规则的行，已阻止下载与转交。</p>
          )}
          {transferIssue && <p className="m55-error">转交前需调整资料。{transferIssue}</p>}
          <div className="ws-row">
            {!!result.text && plugin.permissions.includes('result.transfer') && (
              <button
                className="ws-primary"
                disabled={!!transferIssue}
                onClick={() =>
                  attempt(() =>
                    share(56, name, result.release('result.transfer'), goal, undefined, result.run),
                  )
                }
              >
                转交可视化工作流 <ArrowRight size={15} />
              </button>
            )}
            {!!result.text && plugin.permissions.includes('result.download') && (
              <button
                className="ws-btn"
                onClick={() =>
                  attempt(() => download('consors-result.txt', result.release('result.download')))
                }
              >
                <Download size={15} /> 下载结果
              </button>
            )}
            <button
              className="ws-btn"
              onClick={() => attempt(() => share(47, '执行链路', result.run))}
            >
              查看执行链路
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
