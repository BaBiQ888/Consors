import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Footprints,
  LayoutGrid, LocateFixed, Monitor, RefreshCw, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { Staff } from '../../../shared/domain/office/model'
import type { DeskFile } from '../../modules/office/application/deskWork'
import { paintCover } from '../../modules/projects/application/cover'
import type { Scene } from '../hooks/useScene'

type ControlProps = Pick<Scene, 'patrol'> & { people: Staff[] }
export function DeskTools({ patrol, people, inStudio }: ControlProps & Pick<Scene, 'inStudio'>) {
  return (
    <div className="desk-tools glass">
      {inStudio && <button type="button" className="walk-in" onClick={patrol.togglePatrol}
        aria-keyshortcuts="V" aria-label="第一人称巡视" title="第一人称巡视 (V)">
        <Footprints />巡视
      </button>}
      <button type="button" className="icon" aria-label="查看员工电脑" disabled={!people.length}
        onClick={() => patrol.inspectDesk(people[0].id)}
        title={inStudio ? '查看员工电脑' : '查看员工电脑，第一人称需要 WebGL 2'}>
        <Monitor />
      </button>
    </div>
  )
}

export function PatrolControls({ patrol, people, level, world }: ControlProps & Pick<Scene, 'world'> & { level: number }) {
  const nearby = people.find(p => p.id === patrol.nearby)
  const exit = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => { exit.current?.focus({ preventScroll: true }) }, [])
  return <>
    <div className="patrol-bar">
      <button ref={exit} type="button" onClick={patrol.togglePatrol} aria-keyshortcuts="V Escape">
        <LayoutGrid />返回俯视<kbd>V</kbd>
      </button>
      <div><Footprints size={17} />{level}F · 巡视</div>
      <button type="button" title="回到起点 (0)" aria-label="回到起点" onClick={() => world.current?.control('reset')}>
        <LocateFixed />
      </button>
    </div>
    <i className="patrol-dot" aria-hidden="true" />
    <div className="patrol-hint">
      <button type="button" disabled={!people.length} aria-keyshortcuts="E"
        onClick={() => patrol.inspectDesk(nearby?.id || people[0].id)}>
        <Monitor />{nearby ? '查看' + nearby.name + '的电脑' : '员工电脑'}{nearby && <kbd>E</kbd>}
      </button>
      <div className="patrol-help">WASD 移动　拖动环顾　← → 转向</div>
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

function DeskCover({ file }: { file: DeskFile }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const g = canvas.current?.getContext('2d')
    if (file.cover && g?.fillText) paintCover(g, file.body, file.cover)
  }, [file.cover, file.body])
  return <canvas ref={canvas} width={1200} height={512} aria-label={'封面 · ' + file.body} />
}

export function DeskReader({ patrol, people, openFile }: ControlProps & { openFile: (file: DeskFile) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const index = people.findIndex(p => p.id === patrol.viewing)
  const person = people[index]
  const { feed } = patrol
  const work = feed.screens.get(patrol.viewing)
  function change(step: number) {
    patrol.inspectDesk(people[(index + step + people.length) % people.length].id)
  }
  useLayoutEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  if (!person) return null
  const { active, result } = work ?? {}
  return (
    <dialog ref={dialog} className="desk-reader" aria-label="员工电脑"
      onCancel={e => { e.preventDefault(); patrol.closeDesk() }}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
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
      <div className="desk-content" key={person.id}>
        {feed.error && <p role="alert">无法核对后台工作单，当前仅显示本地记录。可点右上角刷新重试。</p>}
        {feed.pending && <p role="status">正在核对后台工作单…</p>}
        {active && <button className="desk-active" onClick={() => openFile(active)}>
          <span>当前工作 · {active.step}</span><strong>{active.title}</strong><ChevronRight />
        </button>}
        {result ? <>
          <div className="desk-meta">最近交稿 · {result.step}<time>{new Date(result.at).toLocaleString('zh-CN')}</time></div>
          <h3>{result.title}</h3>
          {result.cover ? <DeskCover file={result} /> : <pre>{result.body}</pre>}
        </> : !feed.pending && <p className="desk-empty">暂无可预览的交稿</p>}
      </div>
      <div className="desk-foot">
        <small>{result?.source === 'order' ? '工作单节选' : '只读预览'}</small>
        {result && <button className="primary" onClick={() => openFile(result)}>
          {result.source === 'order' ? '打开工作单' : result.source === 'project' ? '查看项目文件' : '打开交付文件'}
          <ChevronRight />
        </button>}
      </div>
    </dialog>
  )
}
