import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Download, FilePlus, Play, Square, SquareTerminal, Trash2 } from 'lucide-react'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { gateway } from '../../employees/application/pi'
import { cloudToken } from '../../platform/application/cloud'
import { remaining } from '../../platform/application/duty'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  authored,
  current,
  execute,
  inspect,
  language,
  limits,
  sales,
  salesCode,
  summaryCode,
  type Job,
  type Preview,
  type Result,
  type VirtualFile,
} from '../application/sandbox'

export default function M39Panel(props: ModuleProps) {
  return <Sandbox key={props.c.id} {...props} />
}

const defaultText = '会议摘录（虚构）\n陈一周三前整理合同草案。\n吴桐复核意见。'
function save(file: VirtualFile) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain;charset=utf-8' }))
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Sandbox({ c, seed, share, canWrite, model, duty, openBudget }: ModuleProps) {
  const people = c.staff.filter((s) => profileOf(s).tools.includes('build_brief'))
  const [job, change] = useState<Job>(() => ({
    company: c.id,
    owner: people[0]?.id || '',
    code: summaryCode,
    inputs: [{ name: 'input.txt', text: seed?.text ?? defaultText }],
  }))
  const [previous, backup] = useState<Job>()
  const [preview, show] = useState<Preview>()
  const [confirmed, consent] = useState(false)
  const [result, setResult] = useState<Result & { ticket: Preview }>()
  const [selected, choose] = useState(0)
  const [error, warn] = useState('')
  const [notice, note] = useState('')
  const [mode, work] = useState<'' | 'run' | 'model' | 'read'>('')
  const [goal, aim] = useState('')
  const [approval, permit] = useState('')
  const [suggestion, suggest] = useState('')
  const active = useRef<AbortController | null>(null)
  const area = useRef<HTMLElement>(null)
  const host = people.find((s) => s.id === job.owner)
  const route = host && model && duty && gateway(host, 'draft_markdown')
  const signature = route
    ? JSON.stringify([
        c.id,
        host?.id,
        host?.role,
        route.model,
        route.destination,
        route.system,
        goal,
      ])
    : ''
  const live = useRef({ c, canWrite, signature })
  useLayoutEffect(() => {
    live.current = { c, canWrite, signature }
  })
  useLayoutEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  useLayoutEffect(() => {
    if (preview || result) area.current?.scrollIntoView?.({ block: 'nearest' })
  }, [preview, result])
  const busy = !!mode
  const editing = busy || !!preview
  const total = job.inputs.reduce((n, f) => n + f.text.length, 0)
  const file = result?.files[selected]
  const fresh = () => {
    if (live.current.canWrite && !live.current.canWrite())
      throw Error('存档已变化，请重新载入后再操作。')
  }
  function clear() {
    show(undefined)
    setResult(undefined)
    choose(0)
    consent(false)
    permit('')
    suggest('')
    warn('')
    note('')
  }
  function edit(fields: Partial<Job>) {
    clear()
    change({ ...job, ...fields })
  }
  function patch(i: number, fields: Partial<VirtualFile>) {
    edit({ inputs: job.inputs.map((f, n) => (i === n ? { ...f, ...fields } : f)) })
  }
  function stop() {
    const controller = active.current
    if (!controller) return
    active.current = null
    controller.abort()
    clear()
    work('')
    note(
      mode === 'model'
        ? '已停止等待，已发出的请求可能计费，请先核对回执。'
        : '已停止，本次未保留输出。',
    )
  }
  function check() {
    if (active.current) return
    clear()
    try {
      fresh()
      show(inspect(c, job))
    } catch (e) {
      warn((e as Error).message)
    }
  }
  async function run() {
    if (active.current || !preview || !confirmed) return
    const ticket = preview
    const ctrl = (active.current = new AbortController())
    work('run')
    clear()
    try {
      fresh()
      const value = await execute(c, job, ticket, confirmed, ctrl.signal)
      if (active.current !== ctrl) return
      fresh()
      if (!current(live.current.c, job, ticket)) throw Error('员工或权限发生变化，结果已丢弃。')
      if (seed)
        choose(
          Math.max(
            0,
            value.files.findIndex((f) => f.name === 'notes.txt'),
          ),
        )
      setResult({ ...value, ticket })
      note(value.files.length ? '本次运行结束，未写入公司存档。' : '程序已结束，未命中输出条件。')
    } catch (e) {
      if (active.current === ctrl) warn((e as Error).message)
    } finally {
      if (active.current === ctrl) {
        active.current = null
        work('')
      }
    }
  }
  async function writeCode() {
    if (active.current || !model || !route || !signature || signature !== approval || !goal.trim())
      return
    const ctrl = (active.current = new AbortController())
    work('model')
    clear()
    try {
      fresh()
      const code = await model(job.owner, language, goal.trim(), ctrl.signal, 'private')
      if (active.current !== ctrl) return
      fresh()
      if (live.current.signature !== signature) throw Error('员工配置已变化，已丢弃旧草稿。')
      suggest(authored(code))
      note('请检查草稿。采用后仍需检查程序和单次运行授权。')
    } catch (e) {
      if (active.current === ctrl) warn((e as Error).message)
    } finally {
      if (active.current === ctrl) {
        active.current = null
        work('')
      }
    }
  }
  async function load(file: File) {
    if (active.current || editing || job.inputs.length >= limits.files) return
    const ctrl = (active.current = new AbortController())
    work('read')
    clear()
    try {
      fresh()
      const ext = file.name.split('.').at(-1)?.toLowerCase()
      if (!ext || !['txt', 'csv', 'md'].includes(ext) || file.size > limits.input * 4)
        throw Error('请选择 UTF-8 编码的小型 TXT、Markdown 或 CSV 文件。')
      const data = await file.arrayBuffer()
      if (active.current !== ctrl) return
      fresh()
      let text
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(data)
      } catch {
        throw Error('请将文件保存为 UTF-8 文本。')
      }
      if (total + text.length > limits.input) throw Error('输入合计超过 30000 字符，请精简后重试。')
      let i = 1
      while (job.inputs.some((f) => f.name === 'file' + i + '.' + ext)) i++
      const name = 'file' + i + '.' + ext
      edit({ inputs: [...job.inputs, { name, text }] })
      note('已将副本挂载为 ' + name + '。请在程序中使用此名称。')
    } catch (e) {
      if (active.current === ctrl) warn((e as Error).message)
    } finally {
      if (active.current === ctrl) {
        active.current = null
        work('')
      }
    }
  }
  function transfer(id?: 40 | 13 | 43 | 44) {
    if (!file || busy || !result) return
    try {
      fresh()
      if (!current(live.current.c, job, result.ticket))
        throw Error('员工或权限发生变化，请重新检查。')
      if (!id) return save(file)
      if (id === 40 && !cloudToken())
        throw Error(
          '离线版未连接云端，已保留输出。请先下载当前输出，再从服务版或同步站登录云端任务。',
        )
      if (!file.text.trim() || (id !== 13 && file.text.length > 12000)) return
      share(id, file.name, file.text, '提取本次计算结果的要点，保留原文行号。')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <div className="m39 ws-stack">
      <section className="m39-header ws-card ws-stack">
        <div className="ws-row">
          <SquareTerminal size={21} />
          <h3>本机代码沙箱</h3>
          <span className="m39-badge">仅虚拟文件</span>
          <label>
            执行员工　
            <select
              aria-label="执行员工"
              disabled={editing}
              value={job.owner}
              onChange={(e) => edit({ owner: e.target.value })}
            >
              {!host && <option value="">请选择</option>}
              {people.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="ws-muted">
          每次创建独立的变量和文件。程序只能读取下方挂载的文本，不能联网、启动系统命令或访问磁盘。离开模块会清空草稿和输出，请先下载。
        </p>
        {!host && <p role="alert">请先选择有私聊摘录权限的员工。</p>}
        <div className="ws-row">
          <button
            className="ws-btn"
            disabled={editing}
            onClick={() => {
              backup(job)
              edit({ code: salesCode, inputs: [{ name: 'input.csv', text: sales }] })
            }}
          >
            载入 CSV 示例
          </button>
          <button
            className="ws-btn"
            disabled={editing}
            onClick={() => {
              backup(job)
              edit({
                code: summaryCode,
                inputs: [{ name: 'input.txt', text: seed?.text ?? defaultText }],
              })
            }}
          >
            {seed ? '重新载入转交原文' : '载入逐行摘录示例'}
          </button>
          {previous && (
            <button
              className="ws-btn"
              disabled={editing}
              onClick={() => {
                edit({ code: previous.code, inputs: previous.inputs })
                backup(undefined)
              }}
            >
              恢复上份草稿
            </button>
          )}
          <small>示例材料为虚构数据</small>
        </div>
      </section>
      <div className="m39-grid">
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>虚拟输入</h3>
            <small>
              {total} / {limits.input} 字符
            </small>
          </div>
          {seed && !previous && <small className="ws-muted">转交来源　{seed.name}</small>}
          {job.inputs.map((f, i) => (
            <div key={i} className="m39-file">
              <div className="ws-row">
                <input
                  value={f.name}
                  maxLength={46}
                  disabled={editing}
                  aria-label={'虚拟文件名 ' + (i + 1)}
                  onChange={(e) => patch(i, { name: e.target.value })}
                />
                <button
                  className="ws-btn"
                  aria-label={'移除文件 ' + (i + 1)}
                  disabled={editing || job.inputs.length === 1}
                  onClick={() => edit({ inputs: job.inputs.filter((_, n) => i !== n) })}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <textarea
                aria-label={'文件内容 ' + (i + 1)}
                rows={job.inputs.length === 1 ? 9 : 4}
                value={f.text}
                disabled={editing}
                onChange={(e) => patch(i, { text: e.target.value })}
              />
            </div>
          ))}
          <div className="ws-row">
            <button
              className="ws-btn"
              disabled={editing || job.inputs.length >= limits.files}
              onClick={() => {
                let n = 1
                while (job.inputs.some((f) => f.name === 'file' + n + '.txt')) n++
                edit({ inputs: [...job.inputs, { name: 'file' + n + '.txt', text: '' }] })
              }}
            >
              <FilePlus size={15} />
              新建输入
            </button>
          </div>
          <label className="ws-field">
            添加本机文本副本
            <input
              type="file"
              accept=".txt,.csv,.md"
              disabled={editing || job.inputs.length >= limits.files}
              onChange={(e) => {
                const item = e.target.files?.[0]
                e.target.value = ''
                if (item) void load(item)
              }}
            />
          </label>
          <small className="ws-muted">
            可挂载 1 至 4 份文本。只使用英文文件名，修改文件名后请同步修改程序。
          </small>
        </section>
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>程序源码</h3>
            <small>
              {job.code.length} / {limits.code} 字符
            </small>
          </div>
          <textarea
            className="m39-code"
            aria-label="程序源码"
            spellCheck={false}
            maxLength={limits.code}
            rows={18}
            disabled={editing}
            value={job.code}
            onChange={(e) => edit({ code: e.target.value })}
          />
          <details>
            <summary>语法和限额</summary>
            <pre>{language}</pre>
            <small>
              嵌套至多 8 层，单次最多 60000 步、5 秒、300 万文本处理单位。CSV 上限含表头 200 行、26
              列。数字运算使用浮点数，财务核算请用整分。
            </small>
          </details>
        </section>
      </div>
      {route && (
        <details className="ws-card">
          <summary>请员工用模型起草程序</summary>
          <div className="ws-stack">
            <p className="ws-muted">
              {host?.name} · {host?.role} · {route.model} · {route.destination}
              。只发送下方目标、固定语法说明、员工职位和系统提示，不自动发送上面的程序或文件。预计占用一次请求，可能产生费用。剩余{' '}
              {remaining(c)} 次。
            </p>
            <details>
              <summary>查看固定说明与员工提示</summary>
              <pre>{language}</pre>
              <pre>{route.system || '未自定义员工提示'}</pre>
            </details>
            <textarea
              aria-label="程序起草目标"
              maxLength={500}
              rows={3}
              disabled={editing}
              placeholder="例如，读取 input.csv，按部门汇总金额。只写列名和步骤，不含敏感数据。"
              value={goal}
              onChange={(e) => {
                aim(e.target.value)
                permit('')
                suggest('')
              }}
            />
            <label>
              <input
                aria-label="授权模型起草"
                type="checkbox"
                disabled={editing || !goal.trim()}
                checked={!!approval && approval === signature}
                onChange={(e) => permit(e.target.checked ? signature : '')}
              />
              仅允许上述模型按当前目标起草一次
            </label>
            <div className="ws-row">
              <button
                className="ws-btn"
                disabled={editing || !goal.trim() || approval !== signature || !remaining(c)}
                onClick={writeCode}
              >
                请求程序草稿
              </button>
              <button className="ws-btn" disabled={busy} onClick={openBudget}>
                检查额度
              </button>
            </div>
            {suggestion && (
              <>
                <pre>{suggestion}</pre>
                <button
                  className="ws-btn"
                  disabled={editing}
                  onClick={() => {
                    backup(job)
                    edit({ code: suggestion })
                  }}
                >
                  采用草稿，不运行
                </button>
              </>
            )}
          </div>
        </details>
      )}
      <section ref={area} className="ws-card ws-stack">
        <p className="ws-muted">
          检查程序只校验语法及文件范围。实际执行需要你核对并授权。合计最多 4 个输出文件、30000
          字符，使用纯文本格式。
        </p>
        {preview ? (
          <div className="m39-review ws-stack">
            <h3>确认本次运行</h3>
            <p>
              {preview.companyName} · {preview.employee}　读取{' '}
              {preview.inputs.map((f) => f.name).join('、')}　可写入 {preview.outputs.join('、')}
            </p>
            <label>
              <input
                type="checkbox"
                aria-label="仅授权本次运行"
                checked={confirmed}
                onChange={(e) => consent(e.target.checked)}
              />
              仅授权本次运行，已核对上方锁定的程序和文件
            </label>
            <div className="ws-row">
              <button className="ws-primary" disabled={!confirmed} onClick={run}>
                <Play size={15} />
                运行程序
              </button>
              <button className="ws-btn" onClick={clear}>
                返回修改
              </button>
            </div>
          </div>
        ) : busy ? (
          <div className="ws-row" role="status">
            {mode === 'model' ? '正在起草…' : mode === 'read' ? '正在读取副本…' : '正在本机计算…'}
            <button className="ws-btn" onClick={stop}>
              <Square size={13} />
              停止
            </button>
          </div>
        ) : (
          <button className="ws-primary" disabled={!host} onClick={check}>
            检查程序
          </button>
        )}
        {error && (
          <p role="alert" className="m39-error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {result && (
          <div className="m39-result ws-stack">
            <h3>运行结果</h3>
            <small>
              {result.steps} 步 · {result.files.length} 份输出 · 共 {result.characters} 字符
            </small>
            {!!file && (
              <>
                <div className="ws-row">
                  {result.files.map((item, i) => (
                    <button
                      key={item.name}
                      className="ws-btn"
                      aria-pressed={i === selected}
                      onClick={() => choose(i)}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
                <pre>{file.text}</pre>
                <div className="ws-row">
                  <button className="ws-primary" onClick={() => transfer()}>
                    <Download size={14} />
                    下载当前输出
                  </button>
                  <button
                    className="ws-btn"
                    disabled={!file.text.trim() || file.text.length > 12000}
                    onClick={() => transfer(40)}
                  >
                    交给云端任务 <ArrowRight size={14} />
                  </button>
                  <button
                    className="ws-btn"
                    disabled={!file.text.trim()}
                    onClick={() => transfer(13)}
                  >
                    交给团队协作
                  </button>
                  <button
                    className="ws-btn"
                    disabled={!file.text.trim() || file.text.length > 12000}
                    onClick={() => transfer(43)}
                  >
                    转交自主规划
                  </button>
                  <button
                    className="ws-btn"
                    disabled={!file.text.trim() || file.text.length > 12000}
                    onClick={() => transfer(44)}
                  >
                    转交代码运行
                  </button>
                </div>
                <small className="ws-muted">
                  只转交当前文件名和文字，接收方需要重新授权。云端任务、自主规划和代码运行接收最多
                  12000 字符。
                </small>
              </>
            )}
            <button className="ws-btn" onClick={clear}>
              清空输出
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
