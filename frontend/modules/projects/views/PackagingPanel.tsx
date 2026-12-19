import { useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Download, FileArchive, History, ShieldCheck } from 'lucide-react'
import {
  activeProject,
  approved,
  editProject,
  latest,
  record,
  type DeliveryProject,
} from '../../../../shared/domain/projects/deliveryProject'
import { maxZip66, pack66, verify66, type Package66 } from '../application/packaging'
import type { ModuleProps } from '../../platform/application/workspace'

const size = (n: number) => n.toLocaleString('zh-CN') + ' 字节'
const scope = (source: boolean) => (source ? '含完整来源' : '不含来源文件')
const issue = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请重试。')
type Verified = Awaited<ReturnType<typeof verify66>>

function Viewer({ manifest, sha256 }: Verified) {
  return (
    <>
      <div className="m66-manifest">
        {manifest.tasks.map((task) => (
          <div key={task.id}>
            <b>
              {task.title} · v{task.version}
            </b>
            <span>
              {task.markdown}　{task.word}
            </span>
          </div>
        ))}
        {manifest.source && (
          <div>
            <b>完整来源材料</b>
            <span>source.txt</span>
          </div>
        )}
        <div>
          <b>文件清单与校验值</b>
          <span>manifest.json　SHA256SUMS</span>
        </div>
      </div>
      <details>
        <summary>查看文件大小与 SHA-256</summary>
        {manifest.files.map((f) => (
          <p className="m66-hash" key={f.name}>
            {f.name} · {size(f.size)}
            <code>{f.sha256}</code>
          </p>
        ))}
      </details>
      <div className="m66-hash">
        整包 SHA-256<code>{sha256}</code>
      </div>
    </>
  )
}

function Packing({
  project: p,
  mutate,
  canWrite,
}: Pick<ModuleProps, 'mutate' | 'canWrite'> & { project: DeliveryProject }) {
  const [ids, choose] = useState(() => p.steps.map((s) => s.id))
  const [source, include] = useState(false)
  const [output, show] = useState<Package66 & { snapshot: string }>()
  const [consent, confirm] = useState(false)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const spent = useRef(false)

  function reset() {
    confirm(false)
    show(undefined)
    warn('')
  }
  async function preview() {
    if (busy || !ids.length) return
    reset()
    wait(true)
    try {
      const snapshot = JSON.stringify(p)
      const result = await pack66(p, { ids, source })
      await verify66(result.bytes, p)
      spent.current = false
      show({ ...result, snapshot })
    } catch (e) {
      warn(issue(e))
    } finally {
      wait(false)
    }
  }
  function download() {
    if (!output || !consent || spent.current) return
    spent.current = true
    confirm(false)
    let requested = false
    let url = ''
    try {
      if ((canWrite && !canWrite()) || !approved(p))
        throw Error('公司或审批版本已变化，请刷新后重新预览。')
      const a = document.createElement('a')
      url = URL.createObjectURL(
        new Blob([new Uint8Array(output.bytes)], { type: 'application/zip' }),
      )
      a.href = url
      a.download = output.name
      const { manifest, sha256 } = output
      const note =
        manifest.tasks.length +
        ' 项交付 · ' +
        (manifest.files.length + 2) +
        ' 个文件 · ' +
        scope(source) +
        ' · SHA-256 ' +
        sha256
      // Recheck the active project revision at the same user gesture as the download.
      // A failed dispatch throws before the draft can be saved as an export.
      const saved = mutate((c) => {
        editProject(c, p, (draft) => {
          if (!approved(draft) || JSON.stringify(draft) !== output.snapshot)
            throw Error('请重新核对审批版本。')
          record(draft, { type: 'export', at: Date.now(), note })
        })
        a.click()
        requested = true
      }, '已请求下载，请核对浏览器的下载列表。')
      if (!saved)
        throw Error(
          requested
            ? '已请求下载，但记录未保存，请先检查本机存档。'
            : '未发起下载，请核对存档与审批版本后重试。',
        )
      warn('')
    } catch (e) {
      warn(issue(e))
    } finally {
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      show(undefined)
    }
  }
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row">
        <h3>
          <FileArchive size={18} />
          选择交付内容
        </h3>
        <span className="m66-count">
          已选 {ids.length} / {p.steps.length} 项
        </span>
        <button
          className="ws-btn"
          disabled={busy}
          onClick={() => {
            reset()
            choose(ids.length === p.steps.length ? [] : p.steps.map((s) => s.id))
          }}
        >
          {ids.length === p.steps.length ? '取消全选' : '全选任务'}
        </button>
      </div>
      <p className="ws-muted">
        每项生成 Markdown 原稿和可编辑的 Word 文档。展开正文，核对获批的版本。
      </p>
      <div className="m66-list">
        {p.steps.map((s) => {
          const v = latest(p, s.id)!
          return (
            <div key={s.id} className="m66-item">
              <label>
                <input
                  type="checkbox"
                  checked={ids.includes(s.id)}
                  disabled={busy}
                  aria-label={'打包 ' + s.title}
                  onChange={(e) => {
                    reset()
                    choose(e.target.checked ? [...ids, s.id] : ids.filter((id) => id !== s.id))
                  }}
                />
                <strong>{s.title}</strong>
                <span>
                  v{v.number} · {v.body.length} 字符
                </span>
              </label>
              <details>
                <summary>查看正文</summary>
                <pre>{v.body}</pre>
              </details>
            </div>
          )
        })}
      </div>
      <div className={source ? 'm66-source m66-sensitive' : 'm66-source'}>
        <label>
          <input
            type="checkbox"
            checked={source}
            aria-label="附带完整来源材料"
            disabled={busy}
            onChange={(e) => {
              reset()
              include(e.target.checked)
            }}
          />
          附带完整来源材料（{p.source.length} 字符）
        </label>
        {source && (
          <details>
            <summary>核对来源全文</summary>
            <pre>{p.source}</pre>
          </details>
        )}
      </div>
      <p className="ws-muted">
        清单包含项目和所选任务的名称、编号及版本。正文可能含来源摘录，勾选完整来源还会附上未被引用的材料。审批意见、历史稿和员工配置不会另外打包。
      </p>
      {!output && (
        <div className="ws-row">
          <button className="ws-primary" onClick={preview} disabled={busy || !ids.length}>
            {busy ? '生成并核验中…' : '预览交付包'}
          </button>
          {!ids.length && <small>请至少选择一项。</small>}
        </div>
      )}
      {output && (
        <div className="m66-preview ws-stack">
          <div className="ws-row">
            <h3>交付包预览</h3>
            <span className="m66-ready">
              <CheckCircle2 size={15} />
              自检通过
            </span>
          </div>
          <p>
            {output.name} · {size(output.bytes.length)} · {scope(source)}
          </p>
          <Viewer manifest={output.manifest} sha256={output.sha256} />
          <label>
            <input
              type="checkbox"
              checked={consent}
              aria-label="确认本次下载"
              onChange={(e) => confirm(e.target.checked)}
            />
            已核对版本、正文和来源范围，确认仅下载本次 ZIP 到本机
          </label>
          <div className="ws-row">
            <button className="ws-primary" disabled={!consent} onClick={download}>
              <Download size={15} />
              下载交付包
            </button>
            <button className="ws-btn" onClick={reset}>
              取消预览
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

function Checker({ project: p }: { project?: DeliveryProject }) {
  const [compare, toggle] = useState(!!p)
  const [result, setResult] = useState<Verified>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [expected, enter] = useState('')
  function clear() {
    warn('')
    setResult(undefined)
  }
  async function inspect(file: File) {
    clear()
    wait(true)
    try {
      if (file.size > maxZip66) throw Error('请选择不超过 2 MB 的交付 ZIP。')
      const digest = expected.trim().toLowerCase()
      if (digest && !/^[0-9a-f]{64}$/.test(digest))
        throw Error('请输入 64 位十六进制校验值，或留空。')
      const check = await verify66(
        new Uint8Array(await file.arrayBuffer()),
        compare ? p : undefined,
      )
      if (digest && check.sha256 !== digest) throw Error('整包 SHA-256 与提供的校验值不符。')
      setResult(check)
    } catch (e) {
      warn(issue(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="ws-card ws-stack">
      <h3>
        <ShieldCheck size={18} />
        离线核验 ZIP
      </h3>
      <p className="ws-muted">
        只读取本版生成的原包，最大 2
        MB。核验在本页完成，不上传、不执行包内文件。单独核验完整性无法证明交付人身份。
      </p>
      {p && (
        <label>
          <input
            type="checkbox"
            checked={compare}
            disabled={busy}
            onChange={(e) => {
              clear()
              toggle(e.target.checked)
            }}
          />
          同时核对包内所选任务与当前项目的审批版本
        </label>
      )}
      <label>
        可信渠道取得的整包 SHA-256（选填）
        <input
          type="text"
          aria-label="预期整包校验值"
          value={expected}
          disabled={busy}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            clear()
            enter(e.target.value)
          }}
        />
      </label>
      <label>
        选择文件后自动核验
        <input
          type="file"
          aria-label="选择交付包核验"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void inspect(file)
          }}
        />
      </label>
      {busy && <p role="status">核验中…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="m66-preview ws-stack">
          <strong role="status">
            {compare ? '完整性与审批版本核对通过' : '包内完整性核验通过'}
            {expected.trim() ? ' · 整包校验值匹配' : ''}
          </strong>
          <p>
            {result.manifest.project.title} · {result.manifest.tasks.length} 项 ·{' '}
            {scope(result.manifest.source)}
          </p>
          <Viewer {...result} />
        </div>
      )}
    </section>
  )
}

export default function M66Panel({ c, mutate, navigate, canWrite }: ModuleProps) {
  const project = activeProject(c)
  const ready = project && approved(project)
  const key = [c.id, project?.id, project?.rev].join('/')
  const last = project?.events.at(-1)
  return (
    <div className="m66 ws-stack" key={key}>
      {project && last?.type === 'export' && (
        <section className="m66-receipt ws-stack">
          <div className="ws-row">
            <strong role="status">
              <CheckCircle2 size={16} />
              上次已请求下载 · {new Date(last.at).toLocaleString('zh-CN')}
            </strong>
            <button className="ws-btn" onClick={() => navigate?.(67)}>
              <History size={15} />
              查看项目回放
            </button>
          </div>
          <code>{last.note}</code>
        </section>
      )}
      {project && ready ? (
        <Packing project={project} mutate={mutate} canWrite={canWrite} />
      ) : (
        <section className="ws-card ws-stack">
          <h3>
            <FileArchive size={18} />
            {project ? '等待全项目审批通过' : '从项目创建交付包'}
          </h3>
          <p>
            {project
              ? '全部任务的最新版本通过审批后，才可按任务选择交付内容。'
              : '先安排项目、执行任务并审批版本。已有交付包可直接在下方离线核验。'}
          </p>
          <div className="ws-row">
            <button className="ws-primary" onClick={() => navigate?.(project ? 65 : 63)}>
              {project ? '前往版本审批' : '前往项目排期'}
              <ArrowRight size={14} />
            </button>
          </div>
        </section>
      )}
      <Checker project={project} />
    </div>
  )
}
