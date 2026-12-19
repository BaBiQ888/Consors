import { useEffect, useState } from 'react'
import {
  ArrowRightLeft,
  Check,
  Download,
  FileSignature,
  Handshake,
  KeyRound,
  Plus,
} from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { uid } from '../../../../shared/domain/office/journal'
import type { ModuleProps } from '../../platform/application/workspace'
import { fileName } from '../../../../shared/domain/platform/work'
import {
  actions,
  canExtract,
  closeRequest,
  contractText,
  deliver,
  grantSource,
  phase,
  phases,
  postRequest,
  preview,
  quote,
  review,
  revokeSource,
  sampleRequest,
  sampleSource,
  sign,
  type Order,
} from '../../../../shared/domain/collaboration/partnerships'

type Apply = (run: (self: Company, partner: Company) => void, message: string) => boolean
type ActionProps = { c: Company; o: Order; apply: Apply; live: boolean }
const when = (time: number) =>
  new Date(time).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName(name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function NewRequest({
  c,
  partners = [],
  exchange,
  createPartner,
  open,
  seed,
}: ModuleProps & { open: (id: string) => void }) {
  const [partner, setPartner] = useState(partners[0]?.id || '')
  const [name, setName] = useState('纸舟设计社')
  const [title, setTitle] = useState(seed?.name === '合同号' ? '' : seed?.name.slice(0, 80) || '')
  const [brief, setBrief] = useState('')
  const [key] = useState(uid)
  function create() {
    const id = createPartner?.(name.trim())
    if (id) {
      setPartner(id)
      setName('')
    }
  }
  function send() {
    if (
      exchange?.(
        partner,
        (client, provider) => postRequest(client, provider, { title, brief }, Date.now(), key),
        '已发送需求，请切到合作公司报价。',
      )
    )
      open(key)
  }
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row m23-spread">
        <h3>发起委托</h3>
        <button
          className="ws-btn"
          onClick={() => {
            setTitle(sampleRequest.title)
            setBrief(sampleRequest.brief)
          }}
        >
          载入示例需求
        </button>
      </div>
      <div className="ws-grid">
        <label className="ws-field">
          承接方
          <select
            value={partner}
            onChange={(e) => setPartner(e.target.value)}
            disabled={!partners.length}
          >
            {!partners.length && <option value="">先在本机新建一家合作公司</option>}
            {partners.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {item.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </label>
        <div className="ws-field">
          <label htmlFor="m23-new">或建立独立的四人工作室</label>
          <div className="m23-create">
            <input
              id="m23-new"
              maxLength={24}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="ws-btn" disabled={!createPartner || !name.trim()} onClick={create}>
              新建合作公司
            </button>
          </div>
        </div>
      </div>
      <label className="ws-field">
        项目名称
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          placeholder="例如，审核新品发布计划"
        />
      </label>
      <label className="ws-field">
        交付与验收要求
        <textarea
          rows={4}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          maxLength={1500}
          placeholder="只写对方可见的工作要求。签约后可单独授权资料。"
        />
      </label>
      <p className="ws-muted">
        以「{c.name}
        」的名义向所选公司发送项目名称和要求。双方都会保留这些内容，请勿填写密钥或私密资料。
      </p>
      <div>
        <button
          className="ws-primary"
          onClick={send}
          disabled={
            !exchange || !title.trim() || !brief.trim() || !partners.some((p) => p.id === partner)
          }
        >
          发送需求
        </button>
      </div>
    </section>
  )
}

function Negotiate({ c, o, apply }: ActionProps) {
  const [amount, setAmount] = useState('80.00')
  const [due, setDue] = useState('签约后两个工作日内')
  const client = c.id === o.client
  return (
    <section className="ws-card ws-stack">
      {!client && !o.offer ? (
        <>
          <h3>提交承接条件</h3>
          <div className="ws-grid">
            <label className="ws-field">
              合同报价（美元）
              <input
                inputMode="decimal"
                value={amount}
                maxLength={12}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label className="ws-field">
              约定交付时间
              <input value={due} maxLength={80} onChange={(e) => setDue(e.target.value)} />
            </label>
          </div>
        </>
      ) : (
        <h3>
          {!o.offer
            ? '已发送，等待对方报价'
            : client
              ? '核对报价与交期后签约'
              : '已报价，等待委托方签约'}
        </h3>
      )}
      <p className="ws-muted">
        报价和合同仅用作游戏内记录。签约不自动授权资料、不产生真实付款或记账。
      </p>
      <div className="ws-row">
        {!client && !o.offer && (
          <button
            className="ws-primary"
            onClick={() =>
              apply((self, peer) => quote(self, peer, o.id, { amount, due }), '报价已发出。')
            }
          >
            提交报价
          </button>
        )}
        {client && o.offer && (
          <button
            className="ws-primary"
            onClick={() =>
              apply((self, peer) => sign(self, peer, o.id), '合同已生效，可单独授权材料。')
            }
          >
            <FileSignature size={16} />
            确认签约
          </button>
        )}
        <button
          className="ws-btn"
          onClick={() => apply((self, peer) => closeRequest(self, peer, o.id), '已关闭本次需求。')}
        >
          {client ? '撤回需求' : '婉拒需求'}
        </button>
      </div>
    </section>
  )
}

function Source({ o, apply, live }: ActionProps) {
  const [name, setName] = useState('项目资料')
  const [source, setSource] = useState('')
  const [minutes, setMinutes] = useState(60)
  const grant = o.permission
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row m23-spread">
        <h3>
          <KeyRound size={17} /> 限时资料
        </h3>
        {grant && (
          <button
            className="ws-btn"
            onClick={() =>
              apply(
                (self, peer) => revokeSource(self, peer, o.id, grant.id),
                '授权已撤销，委托方的临时原文已移除。',
              )
            }
          >
            {live ? '撤销授权' : '清除过期资料'}
          </button>
        )}
      </div>
      {grant && (
        <p className="m23-note">
          {grant.name} · {live ? '有效至' : '授权已过期'} {when(grant.end)}
          。撤销或到期后，已提交的版本仍保存在双方台账。
        </p>
      )}
      {!live && phase(o) === 'active' && (
        <>
          <div className="ws-grid">
            <label className="ws-field">
              资料名称
              <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="ws-field">
              可用时长
              <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {[1, 15, 60, 1440, 10080].map((v, i) => (
                  <option key={v} value={v}>
                    {['1 分钟', '15 分钟', '1 小时', '1 天', '7 天'][i]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="ws-field">
            指定原文 · 仅限本工作单
            <textarea
              rows={4}
              maxLength={12000}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="粘贴允许对方处理的片段。保留换行便于核对。"
            />
          </label>
          <p className="ws-muted">
            可选。授权后对方能用本机员工按行摘录。原文仅保存在本公司，已提交的摘录会成为交付正文。对方也可直接手写交付。
          </p>
          <div className="ws-row">
            <button
              className="ws-btn"
              onClick={() => {
                setName(sampleSource.name)
                setSource(sampleSource.text)
              }}
            >
              载入示例资料
            </button>
            <button
              className="ws-primary"
              disabled={!source.trim() || !name.trim()}
              onClick={() => {
                if (
                  apply(
                    (self, peer) => grantSource(self, peer, o.id, { name, text: source, minutes }),
                    '本次授权已开始。',
                  )
                )
                  setSource('')
              }}
            >
              授权资料
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function Produce({ c, o, apply, live }: ActionProps) {
  const p = o.permission
  const people = c.staff.filter((s) => canExtract(c, s.id))
  const [worker, setWorker] = useState(people[0]?.id || '')
  const [body, setBody] = useState('')
  const [note, setNote] = useState('')
  const [draft, setDraft] = useState('')
  const readable = !!p && live && people.some((x) => x.id === worker)
  const using = !!draft && readable
  useEffect(() => {
    if (!readable) setDraft('')
  }, [readable])
  const next = o.versions.length + 1
  function read() {
    if (!p || !readable) return
    let result = ''
    if (
      apply((self, peer) => {
        result = preview(self, peer, o.id, worker, p.id)
      }, '已在本机摘录，请核对内容后再提交。')
    )
      setDraft(result)
  }
  function submit() {
    if (using) {
      if (!readable || !p) return
      apply(
        (self, peer) =>
          deliver(self, peer, o.id, next, { mode: 'extract', worker, grant: p.id, note }),
        '摘录已提交，等待委托方验收。',
      )
    } else {
      apply(
        (self, peer) => deliver(self, peer, o.id, next, { mode: 'manual', body }),
        '已交稿，等待委托方验收。',
      )
    }
  }
  return (
    <section className="ws-card ws-stack">
      <h3>准备交付 · v{next}</h3>
      {o.versions.at(-1)?.change && (
        <p className="m23-note">上次修改意见　{o.versions.at(-1)!.change!.note}</p>
      )}
      {p && live ? (
        <div className="m23-grant ws-stack">
          <b>
            {p.name} · 有效至 {when(p.end)}
          </b>
          <div className="ws-row">
            <select
              aria-label="承接员工"
              value={worker}
              onChange={(e) => {
                setWorker(e.target.value)
                setDraft('')
              }}
              disabled={!people.length}
            >
              {!people.some((s) => s.id === worker) && <option value="">请选择可用员工</option>}
              {people.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
            <button className="ws-btn" disabled={!readable} onClick={read}>
              按行摘录
            </button>
            {using && (
              <button className="ws-btn" onClick={() => setDraft('')}>
                改为自撰
              </button>
            )}
          </div>
          <p className="ws-muted">
            {people.length
              ? '摘录仅临时显示。交稿会向委托方公开摘录和员工姓名，双方均保留交付版本。'
              : '暂无空闲且开启「私聊摘录」的员工，可改用自撰正文。'}
          </p>
          {using && readable && <pre>{draft}</pre>}
        </div>
      ) : (
        <p className="ws-muted">
          {p ? '资料已过期。' : '当前未授权原文。'}可自撰正文，或切回委托方增加授权。
        </p>
      )}
      {using ? (
        <label className="ws-field">
          补充说明（可选）
          <textarea
            rows={3}
            value={note}
            maxLength={3000}
            onChange={(e) => setNote(e.target.value)}
            placeholder="补充检查结果或回应修改意见"
          />
        </label>
      ) : (
        <label className="ws-field">
          自撰正文
          <textarea
            rows={5}
            value={body}
            maxLength={8000}
            onChange={(e) => setBody(e.target.value)}
            placeholder="手写本次交付。只提交可由双方长期保存的内容。"
          />
        </label>
      )}
      <div className="ws-row">
        <button className="ws-primary" disabled={using ? !readable : !body.trim()} onClick={submit}>
          提交交付
        </button>
        <span className="ws-muted">只提交当前版本，不对外发布。</span>
      </div>
    </section>
  )
}

function Inspect({ c, o, apply, share }: ActionProps & Pick<ModuleProps, 'share'>) {
  const [note, setNote] = useState('')
  const current = o.versions.length
  const v = o.versions.at(-1)!
  const state = phase(o)
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row m23-spread">
        <h3>
          交付 v{current} · {v.author}
        </h3>
        <small className="ws-muted">{when(v.at)}</small>
      </div>
      <pre className="m23-output">{v.body}</pre>
      {state === 'review' && c.id === o.client && (
        <>
          <label className="ws-field">
            退回时填写修改意见
            <textarea
              maxLength={600}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="写清需要重做的部分，之前的版本会保留。"
            />
          </label>
          <div className="ws-row">
            <button
              className="ws-primary"
              onClick={() =>
                apply(
                  (self, peer) => review(self, peer, o.id, current, { kind: 'accept' }),
                  '已验收当前版本，停止资料授权。',
                )
              }
            >
              <Check size={16} />
              验收通过
            </button>
            {current < 20 && (
              <button
                className="ws-btn"
                disabled={!note.trim()}
                onClick={() =>
                  apply(
                    (self, peer) => review(self, peer, o.id, current, { kind: 'revise', note }),
                    '修改意见已送达。',
                  )
                }
              >
                退回修改
              </button>
            )}
          </div>
        </>
      )}
      {state === 'review' && c.id === o.provider && (
        <p className="ws-muted">等待委托方验收此版本。</p>
      )}
      {v.change && (
        <p className="m23-note">
          v{current} 修改意见　{v.change.note}
        </p>
      )}
      {state === 'done' && (
        <>
          <p className="m23-note">
            双方已留存 v{current}，授权已结束。请按实际收付款另行记账。转交时只带入已验收正文。
          </p>
          <div className="ws-row">
            <button className="ws-primary" onClick={() => share(18, o.title, v.body)}>
              转到专业办公
            </button>
            <button className="ws-btn" onClick={() => share(15, o.title, v.body)}>
              送到知识库
            </button>
            <button className="ws-btn" onClick={() => download(o.title, v.body)}>
              <Download size={15} />
              下载交付
            </button>
          </div>
        </>
      )}
      {current > 1 && (
        <details>
          <summary>此前 {current - 1} 个版本</summary>
          {o.versions.slice(0, -1).map((item, i) => (
            <div key={i} className="m23-history">
              <b>
                v{i + 1} · {item.author}　{when(item.at)}
              </b>
              <pre>{item.body}</pre>
              <p>退回意见　{item.change?.note}</p>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

function Detail({
  o,
  c,
  partners = [],
  exchange,
  visitCompany,
  share,
}: ModuleProps & { o: Order }) {
  const state = phase(o)
  const client = c.id === o.client
  const partner = partners.find((p) => p.id === (client ? o.provider : o.client))
  const p = o.permission
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (!p || p.end <= Date.now()) {
      setClock(Date.now())
      return
    }
    const check = () => setClock(Date.now())
    const timer = setTimeout(check, Math.max(1, p.end - Date.now() + 5))
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', check)
    }
  }, [p?.id, p?.end])
  const live = !!p && p.start <= Date.now() && p.end > Math.max(clock, Date.now())
  const apply: Apply = (run, message) => !!partner && !!exchange?.(partner.id, run, message)
  const action = { c, o, live, apply }
  const peerName = partner?.name || '合作公司已移除'
  const active = state === 'active'
  const steps = ['需求', '报价', '签约', '交付', '验收']
  const progress = { open: 1, priced: 2, active: 3, review: 4, done: 5, closed: 0 }[state]
  return (
    <div className="ws-stack">
      <section className="m23-header ws-stack">
        <div className="m23-spread ws-row">
          <div>
            <small>
              {client ? '我方委托' : '我方承接'} · {peerName}
            </small>
            <h3>{o.title}</h3>
          </div>
          {partner && visitCompany && (
            <button
              className="ws-btn"
              onClick={() => visitCompany(partner.id, 23, { name: '合同号', text: o.id })}
            >
              <ArrowRightLeft size={16} />
              切到合作公司
            </button>
          )}
        </div>
        {progress > 0 && (
          <ol aria-label="合同进度" className="m23-steps">
            {steps.map((label, i) => (
              <li key={i} className={i < progress ? 'complete' : ''}>
                {label}
                {i < progress && <Check size={13} />}
              </li>
            ))}
          </ol>
        )}
        <div className="ws-row m23-meta">
          <strong>{phases[state]}</strong>
          {o.offer && (
            <>
              <b>USD {(o.offer.cents / 100).toFixed(2)}</b>
              <span>{o.offer.due}</span>
            </>
          )}
        </div>
        <p>{o.brief}</p>
        {!partner && <p>找不到原公司。保留历史版本，无法新增授权或提交交付。</p>}
      </section>
      {partner && (state === 'open' || state === 'priced') && <Negotiate {...action} />}
      {partner && active && !client && (
        <Produce key={String(p?.id) + o.versions.length} {...action} />
      )}
      {o.versions.length > 0 && <Inspect key={o.versions.length} {...action} share={share} />}
      {partner && client && (active || (state === 'review' && p)) && <Source {...action} />}
      <details className="ws-card">
        <summary>合同与往来记录 · {o.trail.length} 条</summary>
        <p className="ws-muted">
          合同号 {o.id}　委托方 {o.client}　承接方 {o.provider}
        </p>
        <p className="ws-muted">
          记录按公司编号关联。跨公司台账仅在当前浏览器保存，不随公司备份或云端同步。
        </p>
        <button
          className="ws-btn m23-download"
          onClick={() =>
            download(
              '合同-' + o.title,
              contractText(o, client ? c.name : peerName, client ? peerName : c.name),
            )
          }
        >
          <Download size={16} />
          下载合同与版本
        </button>
        <ol className="m23-log">
          {[...o.trail].reverse().map((item, i) => (
            <li key={i}>
              <span>{actions[item.kind]}</span>
              <small>{when(item.at)}</small>
            </li>
          ))}
        </ol>
      </details>
    </div>
  )
}

export default function M23Panel(props: ModuleProps) {
  const orders = props.c.m23?.orders ?? []
  const [selected, setSelected] = useState(() =>
    props.seed?.name === '合同号' ? props.seed.text : orders[0]?.id || '',
  )
  const current = orders.find((o) => o.id === selected)
  const waiting = orders.filter((o) =>
    o.client === props.c.id
      ? ['priced', 'review'].includes(phase(o))
      : ['open', 'active'].includes(phase(o)),
  ).length
  return (
    <div className="m23 ws-stack">
      <div className="ws-row m23-spread">
        <div className="ws-row">
          <Handshake size={22} />
          <b>本机协作台账</b>
          <small className="ws-muted">
            {orders.length} 单 · 待我处理 {waiting} 单
          </small>
        </div>
        {(orders.length > 0 || selected) && (
          <button className="ws-btn" onClick={() => setSelected('')}>
            <Plus size={15} />
            发起新委托
          </button>
        )}
      </div>
      {orders.length > 0 && (
        <select
          aria-label="选择外包工作单"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          {!current && <option value="">发起新委托</option>}
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.client === props.c.id ? '委托' : '承接'} · {phases[phase(o)]} · {o.title} ·{' '}
              {o.id.slice(0, 6)}
            </option>
          ))}
        </select>
      )}
      {current ? (
        <Detail key={current.id} o={current} {...props} />
      ) : selected ? (
        <p className="m23-note">当前公司没有这份合同。请选择本公司已有的工作单，或发起新委托。</p>
      ) : (
        <NewRequest {...props} open={setSelected} />
      )}
    </div>
  )
}
