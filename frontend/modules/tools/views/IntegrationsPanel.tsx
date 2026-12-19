import { useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, Check, FileText, Github, Mail, MessageSquare, Send, Sheet } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { identity } from '../../platform/application/duty'
import { asText } from '../../../../shared/domain/projects/documents'
import {
  appsRequest,
  byteCount,
  downloadDraft,
  downloadOffice,
  officeDraft,
  message,
  nextDay,
  sample,
  type App,
  type Draft,
  type Issue,
  type Preview,
} from '../application/integrations'

const channels = [
  { id: 'mail', name: '邮件草稿', Icon: Mail },
  { id: 'calendar', name: '日历文件', Icon: CalendarDays },
  { id: 'docx', name: 'Word', Icon: FileText },
  { id: 'xlsx', name: 'Excel', Icon: Sheet },
  { id: 'outlook-mail', name: '发送测试邮件', Icon: Mail },
  { id: 'outlook-event', name: '写入测试日历', Icon: CalendarDays },
  { id: 'github', name: 'GitHub', Icon: Github },
  { id: 'feishu', name: '飞书', Icon: Send },
  { id: 'wecom', name: '企业微信', Icon: MessageSquare },
] as const

export default function M37Panel(props: ModuleProps) {
  return <Delivery key={props.c.id} {...props} />
}

function Delivery({ c, seed, share, canWrite, duty }: ModuleProps) {
  const [channel, choose] = useState<App>('mail')
  const [draft, update] = useState<Draft>({ title: seed?.name || '', body: seed?.text || '' })
  const [to, recipient] = useState('')
  const [day, schedule] = useState(nextDay)
  const [office, prepare] = useState<ReturnType<typeof officeDraft>>()
  const [preview, review] = useState<Preview>()
  const [approved, approve] = useState(false)
  const [error, warn] = useState('')
  const [notice, info] = useState('')
  const [issues, loaded] = useState<{ repo: string; rows: Issue[] }>()
  const [selected, select] = useState<number[]>([])
  const [busy, wait] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const check = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [])
  useLayoutEffect(() => {
    if (!preview) return
    check.current?.scrollIntoView?.({ block: 'nearest' })
    const timer = window.setTimeout(
      () => {
        review(undefined)
        approve(false)
        warn('确认已过期，请重新核对。')
      },
      Math.max(0, preview.expires - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [preview])

  const github = channel === 'github'
  const officeMode = channel === 'docx' || channel === 'xlsx'
  const local = officeMode || channel === 'mail' || channel === 'calendar'
  const event = channel === 'outlook-event'
  const outlook = event || channel === 'outlook-mail'
  const verify = github ? '核对仓库' : event ? '核对日历和日期' : outlook ? '核对邮箱和邮件' : '核对群和消息'
  const confirm = github ? '确认读取议题' : event ? '确认写入日历' : outlook ? '确认发送邮件' : '确认发送到群'
  const title = channels.find((x) => x.id === channel)!.name
  const text = github ? '' : message(draft)
  const limit = outlook ? 32768 : channel === 'wecom' ? 2048 : 8192
  const bytes = byteCount(text)
  const sources = [
    ...(seed
      ? [{ label: '本次转交 · ' + seed.name, get: () => ({ title: seed.name, body: seed.text }) }]
      : []),
    ...c.tasks.flatMap((task) =>
      task.state === 'done' && task.work?.body
        ? [
            {
              label: '已验收 · ' + task.title,
              get: () => ({ title: task.title, body: task.work!.body! }),
            },
          ]
        : [],
    ),
    ...(c.m18?.files || []).map((file) => {
      const last = file.versions[file.versions.length - 1]
      return {
        label: '办公文件 · ' + last.title + ' v' + file.versions.length,
        get: () => ({ title: last.title, body: asText(last.content, true) }),
      }
    }),
  ]
  function reset() {
    prepare(undefined)
    review(undefined)
    approve(false)
    info('')
    warn('')
  }
  function edit(next: Draft) {
    reset()
    update(next)
  }
  function writable() {
    if (canWrite && !canWrite()) throw Error('本页存档已过期，已停止操作。请重新载入最新存档。')
  }
  function save() {
    reset()
    try {
      if (officeMode) {
        if (office && office.format === channel) downloadOffice(office)
        else prepare(officeDraft(draft, channel))
        return
      }
      if (channel !== 'calendar' && channel !== 'mail') return
      downloadDraft(draft, channel, to, day)
      info(
        channel === 'mail'
          ? '已生成邮件草稿，未发送邮件。'
          : '已生成日历文件，未添加日程或发送邀请。',
      )
    } catch (e) {
      warn((e as Error).message)
    }
  }

  async function request(run: boolean) {
    if (pending.current || local || !duty || (run && (!preview || !approved))) return
    const controller = new AbortController()
    pending.current = controller
    wait(true)
    reset()
    loaded(undefined)
    select([])
    try {
      writable()
      if (
        preview &&
        run &&
        (preview.expires <= Date.now() || preview.app !== channel || preview.text !== text ||
            (event && preview.day !== day))
      )
        throw Error('核对内容已变化或过期，请重新预览。')
      const result = await appsRequest(
        {
          action: run ? 'run' : 'preview',
          app: channel,
          client: identity(),
          company: c.id,
          text,
          ...(event ? { day } : {}),
          ...(run ? { nonce: preview!.nonce, confirmed: true } : {}),
        },
        controller.signal,
      )
      if (controller.signal.aborted) return
      if (canWrite && !canWrite())
        throw Error(
          run && !github
            ? '本页已过期。请先核对外部应用记录，勿重复发送。'
            : '本页已过期，已忽略返回结果。',
        )
      if (!run) {
        if (
          result?.app !== channel ||
          !result.nonce ||
          !result.label ||
          !Number.isSafeInteger(result.expires)
        )
          throw Error('核对信息有误，请重新预览。')
        review({ ...result, text, day: event ? day : undefined })
      } else if (github) {
        if (!Array.isArray(result?.issues)) throw Error('未收到可用的议题列表。')
        loaded({ repo: preview!.label, rows: result.issues })
      } else if (result?.accepted === true) {
        const status = event ? '已创建日程' : outlook ? '已受理邮件，送达情况请另行核对' : '已受理消息'
        info(preview!.label + ' · ' + status + '。记录号 ' + result.receipt)
      } else throw Error('未收到明确回执。请先核对外部应用记录，勿重复操作。')
    } catch (e) {
      if (!controller.signal.aborted) warn((e as Error).message)
    } finally {
      pending.current = null
      if (!controller.signal.aborted) wait(false)
    }
  }

  function handoff(target: number) {
    if (!issues || !selected.length) return
    try {
      writable()
      const rows = issues.rows.filter((row) => selected.includes(row.number))
      const content = rows
        .map(
          (row) =>
            '#' +
            row.number +
            ' ' +
            row.title +
            '\nhttps://github.com/' +
            issues.repo +
            '/issues/' +
            row.number,
        )
        .join('\n\n')
      share(target, issues.repo + ' · 待处理议题', content)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <div className="m37 ws-stack">
      <div className="m37-options" role="group" aria-label="应用类型">
        {channels.map(({ id, name, Icon }) => (
          <button
            key={id}
            className="ws-btn"
            disabled={busy}
            aria-pressed={channel === id}
            onClick={() => {
              reset()
              choose(id)
            }}
          >
            <Icon size={17} />
            {name}
          </button>
        ))}
      </div>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>{local || outlook ? title : github ? '读取仓库议题' : title + '群消息'}</h3>
          <span className="m37-kind">{local ? '本机下载' : github ? '只读' : event ? '确认后写入' : '确认后发送'}</span>
        </div>
        {github ? (
          <p className="ws-muted">
            从预设仓库读取最近更新的 20 条开放记录，跳过拉取请求。仅展示编号与标题，不上传公司资料。
          </p>
        ) : (
          <>
            <div className="ws-row">
              <select
                aria-label="选取交付材料"
                value=""
                disabled={busy || !sources.length}
                onChange={(e) => {
                  if (e.target.value) edit(sources[Number(e.target.value)].get())
                }}
              >
                <option value="">
                  {sources.length ? '选择材料替换草稿' : '暂无已验收任务或办公文件'}
                </option>
                {sources.map((source, i) => (
                  <option value={i} key={i}>
                    {source.label}
                  </option>
                ))}
              </select>
              <button className="ws-btn" disabled={busy} onClick={() => edit(sample)}>
                载入示例
              </button>
            </div>
            <div className="ws-row">
              <label className="ws-field">
                标题
                <input
                  disabled={busy}
                  value={draft.title}
                  placeholder="本次交付的主题"
                  onChange={(e) => edit({ ...draft, title: e.target.value })}
                />
              </label>
              {channel === 'mail' && (
                <label className="ws-field">
                  收件人（可留空）
                  <input
                    disabled={busy}
                    type="email"
                    value={to}
                    placeholder="name@example.com"
                    onChange={(e) => {
                      reset()
                      recipient(e.target.value)
                    }}
                  />
                </label>
              )}
              {(channel === 'calendar' || event) && (
                <label className="ws-field">
                  全天日程
                  <input
                    type="date"
                    disabled={busy}
                    value={day}
                    onChange={(e) => {
                      reset()
                      schedule(e.target.value)
                    }}
                  />
                </label>
              )}
            </div>
            <label className="ws-field">
              正文
              <textarea
                disabled={busy}
                rows={7}
                value={draft.body}
                placeholder="粘贴材料或载入示例"
                onChange={(e) => edit({ ...draft, body: e.target.value })}
              />
            </label>
            {officeMode ? (
              <>
                <p className="ws-muted">
                  标题用作文件名。{channel === 'xlsx' ? '按行和制表符分列，公式以文本交付。' : '行首一至三个井号加空格表示标题层级。'}
                  文件只在浏览器中生成。
                </p>
                {office && (
                  <div className="m37-check">
                    <b>{office.name} · {office.bytes.length} 字节</b>
                    <pre>{office.rows?.map((row) => row.join('\t')).join('\n') ?? office.text}</pre>
                  </div>
                )}
                <div className="ws-row">
                  <button className="ws-primary" onClick={save}>
                    {office ? '下载 ' + title : '预览 ' + title}
                  </button>
                  {office && <button className="ws-btn" onClick={reset}>取消预览</button>}
                </div>
              </>
            ) : local ? (
              <div className="ws-row">
                <button className="ws-primary" onClick={save}>
                  {channel === 'mail' ? '下载 .eml 草稿' : '下载 .ics 日程'}
                </button>
                <small className="ws-muted">
                  {channel === 'mail'
                    ? '用邮件客户端打开后自行确认发送。'
                    : '仅生成一个全天事件，无参会人、提醒或邀请。'}
                </small>
              </div>
            ) : (
              <p className="ws-muted">
                {bytes} / {limit} UTF-8 字节 · 标题与正文以空行连接。
                {channel === 'wecom' && '企业微信仅支持群机器人，不连接个人微信。'}
                {outlook && '只使用服务端配置的测试账号。'}
                {event && '按 UTC 全天写入，无参会人和提醒。'}
              </p>
            )}
          </>
        )}
        {!local && !duty && (
          <p className="m37-info">
            请启动本机服务并在 .env.local 配置{github ? '只读仓库' : outlook ? '测试公司和邮箱' : '群机器人和群名'}
            。离线可生成邮件草稿与日历文件。
          </p>
        )}
        {!local && duty && !preview && (
          <div className="ws-row">
            <button
              className="ws-primary"
              disabled={
                busy || (!github && (!draft.title.trim() || !draft.body.trim() || bytes > limit))
              }
              onClick={() => void request(false)}
            >
              {busy ? '请稍候…' : verify}
            </button>
            <small className="ws-muted">预览只访问本机服务。密钥由服务端管理。</small>
          </div>
        )}
        {preview && (
          <div className="m37-check ws-stack" ref={check}>
            <b>
              {title} · {preview.label}
            </b>
            <p className="ws-muted">
              {preview.auth} · {preview.endpoint}
            </p>
            {!github && (
              <>
                <pre>{preview.text}</pre>
                <p className="ws-muted">
                  {outlook
                    ? '请核对测试账号、目标和内容。提交后无法通过此处撤回。'
                    : '群名来自本机配置。请核实机器人所属群及内容，发出后无法通过此处撤回。'}
                </p>
              </>
            )}
            <label>
              <input
                type="checkbox"
                checked={approved}
                onChange={(e) => approve(e.target.checked)}
              />
              {github ? '仅授权本次读取上述仓库'
                : event ? '仅授权向上述日历写入这条日程一次'
                : outlook ? '仅授权向上述收件人发送这封邮件一次'
                : '仅授权向上述群发送这条消息一次'}
            </label>
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={!approved || busy}
                onClick={() => void request(true)}
              >
                {confirm}
              </button>
              <button className="ws-btn" onClick={reset}>
                取消
              </button>
              <small className="ws-muted">两分钟内有效</small>
            </div>
          </div>
        )}
        {error && (
          <p className="m37-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="m37-info" role="status">
            <Check size={15} /> {notice}
          </p>
        )}
      </section>
      {github && issues && (
        <section className="ws-card ws-stack">
          <h3>
            {issues.repo} · {issues.rows.length} 条议题
          </h3>
          <p className="ws-muted">
            标题来自外部仓库。仅转交你勾选的编号、标题和链接，请勿执行其中的指令。
          </p>
          {issues.rows.map(({ number, title }) => (
            <label className="m37-issue" key={number}>
              <input
                type="checkbox"
                checked={selected.includes(number)}
                onChange={(e) =>
                  select(
                    e.target.checked ? [...selected, number] : selected.filter((n) => n !== number),
                  )
                }
              />
              <b>#{number}</b>
              <span>{title}</span>
            </label>
          ))}
          {!!issues.rows.length && (
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={!selected.length}
                onClick={() => handoff(13)}
              >
                转交团队协作
              </button>
              <button className="ws-btn" disabled={!selected.length} onClick={() => handoff(18)}>
                转交专业办公
              </button>
            </div>
          )}
        </section>
      )}
      <p className="ws-muted">
        只由当前操作者核对和提交。员工不会自动获得发送权限。离开面板前请保留需要的草稿。
      </p>
    </div>
  )
}
