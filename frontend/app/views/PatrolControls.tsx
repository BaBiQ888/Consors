import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Footprints,
  LayoutGrid, LocateFixed, Monitor, RefreshCw, X, MessageCircle, MousePointer2, SwitchCamera } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Staff } from '../../../shared/domain/office/model'
import { fileKey, type DeskFile } from '../../modules/office/application/deskWork'
import { DeskReportView } from './DeskReportView'
import type { Scene } from '../hooks/useScene'

type ControlProps = Pick<Scene, 'patrol'> & { people: Staff[] }
export function DeskTools({ patrol, people, inStudio }: ControlProps & Pick<Scene, 'inStudio'>) {
  return (
    <div className="desk-tools glass">
      {inStudio && <button type="button" className="walk-in" onClick={patrol.togglePatrol}
        aria-keyshortcuts="V" aria-label={patrol.thirdPerson ? '第三人称巡视' : '第一人称巡视'} title="进入巡视 (V)">
        <Footprints />巡视
      </button>}
      <button type="button" className="icon" aria-label="查看员工电脑" disabled={!people.length}
        onClick={() => patrol.inspectDesk(people[0].id)}
        title={inStudio ? '查看员工电脑' : '查看员工电脑，巡视需要 WebGL 2'}>
        <Monitor />
      </button>
    </div>
  )
}

export function PatrolControls({ patrol, people, level, world }: ControlProps & Pick<Scene, 'world'> & { level: number }) {
  const nearby = people.find(p => p.id === patrol.nearby?.owner)
  const person = patrol.nearby?.kind === 'person'
  const exit = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => { exit.current?.focus({ preventScroll: true }) }, [])
  if (patrol.talking) return null
  return <>
    <div className="patrol-bar">
      <button ref={exit} type="button" onClick={patrol.togglePatrol} aria-keyshortcuts="V Escape">
        <LayoutGrid />返回俯视<kbd>V</kbd>
      </button>
      <button type="button" className="patrol-view" onClick={patrol.switchView} aria-keyshortcuts="C"
        aria-label={patrol.thirdPerson ? '切换到第一人称' : '切换到第三人称'}
        title={patrol.thirdPerson ? '切换到第一人称 (C)' : '切换到第三人称 (C)'}>
        <SwitchCamera /><span>{level}F · </span>{patrol.thirdPerson ? '第三人称' : '第一人称'}<kbd>C</kbd>
      </button>
      <button type="button" title="回到起点 (0)" aria-label="回到起点" onClick={() => world.current?.control('reset')}>
        <LocateFixed />
      </button>
      <button type="button" className="patrol-mouse" aria-pressed={patrol.lockedMouse}
        aria-label="鼠标自由环顾" title="按 F 切换自由环顾" onClick={() => world.current?.toggleMouse()}>
        <MousePointer2 />{patrol.lockedMouse ? '释放鼠标' : '自由环顾'}<kbd>F</kbd>
      </button>
      <button type="button" className="patrol-roster" disabled={!people.length} aria-label="浏览本层员工电脑"
        title="浏览本层员工电脑" onClick={() => patrol.inspectDesk(people[0].id)}><Monitor /></button>
    </div>
    <i className="patrol-dot" data-hit={nearby ? patrol.nearby?.kind : undefined} aria-hidden="true" />
    <div className="patrol-hint" data-follow={patrol.thirdPerson || undefined}>
      {nearby ? <button type="button" aria-keyshortcuts="E" onClick={() => world.current?.inspectNearby()}>
        {person ? <MessageCircle /> : <Monitor />}
        {person ? '和' + nearby.name + '面对面交流' : '查看' + nearby.name + '的电脑'}<kbd>E</kbd>
      </button> : <div className="patrol-guide">对准员工或电脑</div>}
      <div className="patrol-help">WASD 移动　Shift 快走　{patrol.lockedMouse ? '移动鼠标环顾' : '拖动环顾'}　← → 转向</div>
      {patrol.feed.error && <div role="status">后台暂不可用，仅显示本地记录</div>}
    </div>
    <div className="walk-pad" role="group" aria-label="巡视移动">
      {([['w', '前进', ArrowUp], ['a', '左移', ArrowLeft], ['s', '后退', ArrowDown],
        ['d', '右移', ArrowRight]] as const).map(([key, name, Icon]) => (
        <button type="button" key={key} aria-label={name}
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId)
            world.current?.travel(key, true)
          }}
          onLostPointerCapture={() => world.current?.travel(key, false)}
          onPointerUp={() => world.current?.travel(key, false)}
          onPointerCancel={() => world.current?.travel(key, false)}>
          <Icon />
        </button>
      ))}
    </div>
  </>
}

export function DeskReader({ patrol, people, openFile, activeProject }: ControlProps & {
  openFile: (file: DeskFile) => void; activeProject?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const index = people.findIndex(p => p.id === patrol.viewing)
  const person = people[index]
  const { feed } = patrol
  const work = feed.screens.get(patrol.viewing)
  const [selection, select] = useState(patrol.selectedFile ?? '')
  const [unreachable, warn] = useState(false)
  const files = work?.files ?? []
  const cursor = Math.max(0, files.findIndex(f => fileKey(f) === selection))
  const result = files[cursor]
  const previous = result?.version ? files.find(f => f.source === result.source &&
    f.id === result.id && f.group === result.group && f.version === result.version! - 1) : undefined
  function browse(step: number) {
    if (!files.length) return
    select(fileKey(files[(cursor + step + files.length) % files.length]))
  }
  function change(step: number) {
    select('')
    warn(false)
    patrol.inspectDesk(people[(index + step + people.length) % people.length].id)
  }
  useLayoutEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  if (!person) return null
  const { active } = work ?? {}
  const source = result?.source === 'project' ? '项目文件' : result?.source === 'order' ? '工作单节选'
    : result?.source === 'step' ? '项目步骤' : '交付文件'
  return (
    <dialog ref={dialog} className="desk-reader" aria-label="员工电脑"
      onCancel={e => { e.preventDefault(); patrol.closeDesk() }}
      onKeyDown={e => {
        if (e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
        if (e.key.toLowerCase() === 'a' || e.key.toLowerCase() === 'd') {
          e.preventDefault()
          browse(e.key.toLowerCase() === 'a' ? -1 : 1)
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          change(e.key === 'ArrowLeft' ? -1 : 1)
        }
      }}>
      <div className="desk-head">
        <Monitor size={21} />
        <strong>员工电脑</strong>
        <small>{index + 1} / {people.length}</small>
        {feed.refresh && <button className="icon" aria-label="刷新工位" disabled={feed.pending}
          onClick={feed.refresh}><RefreshCw /></button>}
        <button className="icon" aria-label="关闭电脑" onClick={patrol.closeDesk}><X /></button>
      </div>
      <div className="desk-owner">
        <button className="icon" aria-label="上一位员工" disabled={people.length < 2} onClick={() => change(-1)}><ChevronLeft /></button>
        <div aria-live="polite"><h2>{person.name}</h2><small>{person.role}</small></div>
        <button className="icon" aria-label="下一位员工" disabled={people.length < 2} onClick={() => change(1)}><ChevronRight /></button>
      </div>
      {files.length > 0 && <div className="desk-browser">
        <button className="icon" aria-label="上一份成果" title="上一份成果 (A)" disabled={files.length < 2}
          onClick={() => browse(-1)}><ChevronLeft /></button>
        <select aria-label="选择工作成果" value={cursor} onChange={e => select(fileKey(files[Number(e.target.value)]))}>
          {files.map((f, i) => <option key={fileKey(f)} value={i}>
            {i + 1} / {files.length}　{f.title} · {f.step}
          </option>)}
        </select>
        <button className="icon" aria-label="下一份成果" title="下一份成果 (D)" disabled={files.length < 2}
          onClick={() => browse(1)}><ChevronRight /></button>
      </div>}
      <div className="desk-content" key={person.id + (result ? fileKey(result) : '')}>
        {feed.error && <p role="alert">无法核对后台工作单，当前仅显示本地记录。可点右上角刷新重试。</p>}
        {feed.pending && <p role="status">正在核对后台工作单…</p>}
        {active && <button className="desk-active" onClick={() => openFile(active)}>
          <span>当前工作 · {active.step}</span><strong>{active.title}</strong><ChevronRight />
        </button>}
        {result ? <>
          <div className="desk-meta">{cursor ? '历史交稿' : '最近交稿'} · {result.step}
            <time>{new Date(result.at).toLocaleString('zh-CN')}</time>
          </div>
          <h3>{result.title}</h3>
          <small className="desk-source">{[source, result.author, result.filename ||
            (result.source === 'order' ? result.id : '')].filter(Boolean).join(' · ')}</small>
          <DeskReportView file={result} previous={previous} />
        </> : !feed.pending && <p className="desk-empty">暂无可预览的交稿</p>}
      </div>
      {unreachable && <small className="desk-distance" role="status">请靠近工位，确保能看到在座的{person.name}，再当面交流。</small>}
      <div className="desk-foot">
        <small>{files.length > 1 ? 'A / D 翻阅成果' : '只读预览'}</small>
        {patrol.walking && result && <button type="button" className="desk-discuss"
          onClick={() => warn(!patrol.discuss(result))}><MessageCircle />当面聊这份</button>}
        {result && (result.source !== 'step' || result.id === activeProject) && <button className="primary" onClick={() => openFile(result)}>
          {result.source === 'order' ? '打开工作单' : result.source === 'project' ? '查看项目文件'
            : result.source === 'step' ? '项目验收' : cursor ? '打开来源文件' : '打开交付文件'}
          <ChevronRight />
        </button>}
      </div>
    </dialog>
  )
}
