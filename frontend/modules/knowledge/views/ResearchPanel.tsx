import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Globe,
  Presentation,
} from 'lucide-react'
import { candidates, localAssignments, supervisors } from '../../../../shared/domain/employees/supervision'
import { skills } from '../../../../shared/domain/office/people'
import { type Draft } from '../../../../shared/domain/projects/documents'
import { writeOffice, mimeType } from '../../../../shared/domain/projects/documentsWrite'
import { recall } from '../../../../shared/domain/knowledge/memory'
import { demoResearch, defaultGoal } from '../application/webResearch'
import { prepare, research, type Product, type Request } from '../application/research'
import type { ModuleProps } from '../../platform/application/workspace'

function download(file: Draft) {
  const kind = file.content.kind
  const data = writeOffice(file)
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([data], { type: mimeType[kind] }))
  link.href = url
  link.download = file.title.replace(/[\\/:*?"<>|]/g, '-') + '.' + kind
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Outputs({ item, props, reset }: { item: Product; props: ModuleProps; reset: () => void }) {
  const [index, setIndex] = useState(0)
  const { report, deck, run } = item
  if (deck.content.kind !== 'pptx' || report.content.kind !== 'docx') return null
  const { slides } = deck.content,
    text = report.content.text
  return (
    <section className="ws-stack">
      <div className="ws-row research-saved" role="status">
        <Check size={20} />
        <strong>报告和演示已存入「专业办公」</strong>
        <button className="ws-btn" onClick={() => props.openTask(run.run.id)}>
          验收团队工作单
        </button>
      </div>
      <div className="research-preview">
        <div className="research-page" aria-live="polite">
          <small>
            CONSORS　 /　调研交付　 ·　{index + 1} / {slides.length}
          </small>
          <h3>{slides[index].title}</h3>
          {slides[index].body.split('\n').map((line, n) => (
            <p key={n}>{line}</p>
          ))}
        </div>
        <div className="ws-stack">
          <div className="ws-row">
            <button
              className="ws-btn"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
              aria-label="上一页"
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              {index + 1} / {slides.length}
            </span>
            <button
              className="ws-btn"
              disabled={index === slides.length - 1}
              onClick={() => setIndex(index + 1)}
              aria-label="下一页"
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <button className="ws-primary" onClick={() => download(deck)}>
            <Download size={16} />
            下载 PPTX
          </button>
          <button className="ws-btn" onClick={() => download(report)}>
            <Download size={16} />
            下载 DOCX
          </button>
          <button className="ws-btn" onClick={() => props.navigate?.(18)}>
            编辑与批注
          </button>
        </div>
      </div>
      <details className="ws-card">
        <summary>查看完整报告与原文</summary>
        <pre>{text}</pre>
      </details>
      <div className="ws-card ws-stack">
        <h3>准备交付</h3>
        <p className="ws-muted">
          提要只带演示页文字。报告全文含原始材料、工作单和本次选择的公司记忆。进入应用交付后核对内容，未确认前不会发送。
        </p>
        <div className="ws-row">
          <button
            className="ws-primary"
            onClick={() =>
              props.share(37, report.title, slides.map((s) => s.title + '\n' + s.body).join('\n\n'))
            }
          >
            用提要起草邮件 <ArrowRight size={15} />
          </button>
          <button className="ws-btn" onClick={() => props.share(37, report.title, text)}>
            带全文去应用交付
          </button>
          <button className="ws-btn" onClick={reset}>
            新建一份调研
          </button>
        </div>
      </div>
    </section>
  )
}

export default function Research(props: ModuleProps) {
  const { c, seed, canWrite, mutate, share, navigate } = props
  const leads = supervisors(c)
  const fromMemory = seed?.name === '公司记忆编号'
  const fresh = (initial: boolean): Request => {
    const lead = leads[0]
    return {
      company: c.id,
      lead: lead?.id || '',
      pool: lead
        ? candidates(c, lead)
            .filter((p) => p.relation !== 'partner')
            .slice(0, 6)
            .map((p) => p.member.id)
        : [],
      name: (initial && !fromMemory && seed?.name) || '调研材料',
      text: (initial && !fromMemory && seed?.text) || '',
      goal: (initial && seed?.goal) || defaultGoal,
      seats: 10,
      memories: initial && fromMemory && seed ? [seed.text] : [],
    }
  }
  const [req, update] = useState<Request>(() => fresh(true))
  const [beforeDemo, backup] = useState<Pick<Request, 'text' | 'name' | 'goal'>>()
  const [failure, fail] = useState('')
  const [busy, wait] = useState(false)
  const [item, show] = useState<Product>()
  const controller = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => controller.current?.abort(), [])
  const lead = leads.find((l) => l.id === req.lead)
  const pool = lead ? candidates(c, lead) : []
  const memories = recall(c, req.lead).filter((m) => m.scope === 'company')
  const missing = req.memories.some((id) => !memories.some((m) => m.id === id))
  function change(fields: Partial<Request>) {
    fail('')
    update({ ...req, ...fields })
  }
  let problem = ''
  let plan = ''
  if (req.text.trim() && !missing && lead) {
    try {
      const { delegation, order } = prepare(c, req)
      plan = localAssignments(delegation, order.goal)
        .map((a) => {
          const who = delegation.pool[a.candidate - 1].member.name
          return who + ' · ' + skills[a.kind]
        })
        .join('　/　')
    } catch (e) {
      problem = (e as Error).message
    }
  }
  async function run() {
    if (controller.current || !plan) return
    if (canWrite && !canWrite()) return fail('当前页面只读，请载入最新存档。')
    const token = (controller.current = new AbortController())
    wait(true)
    fail('')
    try {
      const { product, commit } = await research(c, req, token.signal)
      token.signal.throwIfAborted()
      if (canWrite && !canWrite()) throw Error('工作区已变更，未写入文件。')
      if (!mutate(commit)) throw Error('写入未确认，请核对存档状态和办公文件容量，再决定是否重试。')
      show(product)
    } catch (e) {
      if (!token.signal.aborted) fail((e as Error).message)
    } finally {
      controller.current = null
      if (!token.signal.aborted) wait(false)
    }
  }
  if (item)
    return (
      <Outputs
        item={item}
        props={props}
        reset={() => {
          show(undefined)
          update(fresh(false))
          backup(undefined)
          fail('')
        }}
      />
    )
  return (
    <div className="research-form ws-stack">
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>调研目标</h3>
          <button
            className="ws-btn research-right"
            disabled={busy}
            onClick={() => {
              if (req.text.trim() && req.text !== demoResearch())
                backup({ text: req.text, goal: req.goal, name: req.name })
              change({ text: demoResearch(), name: '两家协作软件 · 虚构示例', goal: defaultGoal })
            }}
          >
            载入两家虚构竞品
          </button>
          {beforeDemo && (
            <button
              className="ws-btn"
              disabled={busy}
              onClick={() => {
                change(beforeDemo)
                backup(undefined)
              }}
            >
              恢复原材料
            </button>
          )}
          <button className="ws-btn" disabled={busy} onClick={() => navigate?.(36)}>
            <Globe size={15} />
            从网页取材
          </button>
        </div>
        <div className="research-options">
          <label className="ws-field">
            希望团队查清什么
            <input
              aria-label="调研目标"
              value={req.goal}
              disabled={busy}
              maxLength={180}
              onChange={(e) => change({ goal: e.target.value })}
            />
          </label>
          <label className="ws-field">
            预计人数
            <input
              aria-label="预计人数"
              type="number"
              min={1}
              max={100000}
              disabled={busy}
              value={req.seats || ''}
              onChange={(e) => change({ seats: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="ws-field">
          <span>
            {req.name} · {req.text.length.toLocaleString()} / 12,000 字
          </span>
          <textarea
            aria-label="调研原文"
            rows={7}
            disabled={busy}
            value={req.text}
            placeholder="粘贴一份材料，或在网页调研中勾选原文并转交。单份材料将生成简报。"
            onChange={(e) => change({ text: e.target.value, name: '调研材料（手工编辑）' })}
          />
        </label>
        <p className="ws-muted">
          按关键词提取报价、协作、导出和限制。仅对能确认每人每月标价和付款周期的报价估算全年费用。可编辑文件保留原始材料。离开前请生成或另存原文。
        </p>
      </section>
      <section className="ws-card ws-stack">
        <h3>本次团队与授权</h3>
        <div className="ws-row">
          <label>
            主管　
            <select
              aria-label="调研主管"
              disabled={busy}
              value={req.lead}
              onChange={(e) => {
                const person = leads.find((s) => s.id === e.target.value)
                if (person)
                  change({
                    lead: person.id,
                    pool: candidates(c, person)
                      .filter((p) => p.relation !== 'partner')
                      .slice(0, 6)
                      .map((p) => p.member.id),
                    memories: [],
                  })
              }}
            >
              {!lead && <option value="">请选择</option>}
              {leads.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {pool.map((p) => (
            <label key={p.member.id}>
              <input
                type="checkbox"
                disabled={busy || (!req.pool.includes(p.member.id) && req.pool.length >= 6)}
                checked={req.pool.includes(p.member.id)}
                onChange={(e) =>
                  change({
                    pool: e.target.checked
                      ? [...req.pool, p.member.id]
                      : req.pool.filter((id) => id !== p.member.id),
                  })
                }
              />
              {p.member.name} · {p.member.dept}
              {p.relation === 'partner' ? '（跨部门）' : ''}
            </label>
          ))}
        </div>
        {!pool.length && (
          <p className="ws-muted">
            需要一名有分工权限的空闲主管和至少一名具备摘录权限的员工。可先在「行业模板」创建示例团队。
          </p>
        )}
        {!!memories.length && (
          <details open={req.memories.length > 0 || undefined}>
            <summary>附加公司记忆 · 已选 {req.memories.length} / 5</summary>
            <div className="ws-stack">
              {memories.map((m) => (
                <label key={m.id}>
                  <input
                    type="checkbox"
                    disabled={busy || (!req.memories.includes(m.id) && req.memories.length >= 5)}
                    checked={req.memories.includes(m.id)}
                    onChange={(e) =>
                      change({
                        memories: e.target.checked
                          ? [...req.memories, m.id]
                          : req.memories.filter((id) => id !== m.id),
                      })
                    }
                  />
                  <b>{m.title}</b>　{m.text}
                </label>
              ))}
              <small>
                选中内容作为内部参考写入工作单资料和报告。已交付的副本不会随遗忘自动删除。
              </small>
            </div>
          </details>
        )}
        {missing && (
          <div className="ws-row" role="alert">
            有记忆已过期或主管无权使用。
            <button className="ws-btn" onClick={() => change({ memories: [] })}>
              移除所选记忆
            </button>
          </div>
        )}
        {plan && <p className="research-plan">{plan}</p>}
        <p className="ws-muted">
          仅限本机 Pi 摘录。授权所选团队读取本次材料，将工作单、DOCX 和 PPTX
          一起保存。没有模型请求或消息外发，生成期间请保持此页打开。
        </p>
        {(failure || problem) && (
          <p role="alert" className="research-error">
            {failure || problem}
          </p>
        )}
        <div className="ws-row">
          <button className="ws-primary" disabled={busy || !plan} onClick={run}>
            <Presentation size={16} />
            {busy ? '正在整理材料' : '授权本地团队并生成'}
          </button>
          <button
            className="ws-btn"
            disabled={busy || !req.text.trim() || !!problem}
            onClick={() => share(35, req.name, req.text, req.goal)}
          >
            原文交给自主调度
          </button>
          <button
            className="ws-btn"
            disabled={busy || !req.text.trim() || !!problem}
            onClick={() => share(13, req.name, req.text, req.goal)}
          >
            原文转交模型协作
          </button>
        </div>
        <small className="ws-muted">
          转交只带目标和原文，不含此处勾选的记忆。新页面需另选模式并确认授权。
        </small>
      </section>
    </div>
  )
}
