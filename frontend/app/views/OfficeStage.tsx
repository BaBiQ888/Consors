import {
  BriefcaseBusiness,
  FileText,
  Heart,
  Maximize,
  MessagesSquare,
  Minus,
  Move,
  Plus,
  RotateCw,
  Tags,
} from 'lucide-react'
import { useContext } from 'react'
import { DailyView } from '../hooks/useCompanySurface'
import { HeadActions } from './HeadActions'
import { FloorGuide } from '../../modules/office/views/FloorGuide'
import { type Staff, decor } from '../../../shared/domain/office/model'
import { deskSignal } from '../../modules/office/application/studio'
import { type ShellState } from '../hooks/useShell'

export function OfficeStage({
  areaId,
  board,
  c,
  cameraRoom,
  canvas,
  current,
  employee,
  employeePanel,
  employeeMinimized,
  enterProject,
  go,
  hidden,
  inPlan,
  inStudio,
  demoPhase,
  inspect,
  interaction,
  isBuild,
  live,
  modal,
  managerPanel,
  occupied,
  open,
  operate,
  page,
  pins,
  projects,
  selected,
  setSelected,
  setTags,
  sessionFor,
  showVersions,
  status,
  tags,
  workspace,
  world,
  zoom,
}: Pick<
  ShellState,
  | 'areaId'
  | 'board'
  | 'c'
  | 'cameraRoom'
  | 'canvas'
  | 'current'
  | 'employee'
  | 'employeePanel'
  | 'employeeMinimized'
  | 'enterProject'
  | 'go'
  | 'hidden'
  | 'inPlan'
  | 'inStudio'
  | 'demoPhase'
  | 'inspect'
  | 'interaction'
  | 'isBuild'
  | 'live'
  | 'modal'
  | 'managerPanel'
  | 'occupied'
  | 'open'
  | 'operate'
  | 'page'
  | 'pins'
  | 'projects'
  | 'selected'
  | 'setSelected'
  | 'setTags'
  | 'sessionFor'
  | 'showVersions'
  | 'status'
  | 'tags'
  | 'workspace'
  | 'world'
  | 'zoom'
>) {
  const daily = useContext(DailyView)
  function pin(e: Staff) {
    const s = status(e.id)
    return (
      <button
        key={e.id}
        data-pin={'e' + e.id}
        data-office-owner={e.id}
        aria-haspopup="dialog"
        aria-expanded={employeePanel && employee === e.id && !employeeMinimized}
        aria-keyshortcuts="ArrowDown Space"
        aria-description="悬停或按向下键查看操作。点击聊天，拖给同事准备协作。"
        onPointerDown={(ev) => interaction.begin(ev.nativeEvent, e.id)}
        onClick={(ev) => interaction.click(ev, () => interaction.visit(e.id))}
        className={
          'pin ' +
          (s === '工作中' ? 'busy ' : '') +
          (page === 'employee' && employee === e.id ? 'chosen' : '')
        }
        aria-label={'查看' + e.name}
      >
        <i />
        {e.name}
        {s !== '在工位' && <span>{s}</span>}
      </button>
    )
  }

  return (
    <>
      <div ref={interaction.ghost} className="office-ghost" hidden />
      {!isBuild && (
        <FloorGuide
          key={c.id}
          room={cameraRoom}
          areas={c.layout?.areas ?? []}
          concise={daily}
          inStudio={inStudio}
          layout={c.layout}
          demoPhase={demoPhase}
          previewMeeting={() => world.current?.control('meeting-preview')}
          rehearse={() => world.current?.control('preview')}
          areaId={areaId}
          view={(key, id) => world.current?.view(key, id)}
          visit={(kind) => world.current?.visit(kind)}
          live={!!live}
          floors={1 + (c.m21?.floors.length || 0)}
          expand={() => operate(21)}
          meeting={() => (live ? enterProject(live.id) : go('meeting'))}
        />
      )}
      <section
        onDrop={interaction.drop}
        onDragOver={interaction.drop}
        className={inPlan ? 'world planning' : inStudio ? 'world showroom' : 'world'}
        aria-label="三维办公室"
      >
        <canvas
          ref={canvas}
          aria-label="拖动空地平移，滚轮缩放，悬停查看员工操作，点击聊天，拖给同事准备协作"
        />
        <div ref={board} className="plan-host" />
        <div className="pins" ref={pins}>
          {tags &&
            !isBuild &&
            c.layout?.areas.map((a) => (
              <button
                key={a.id}
                data-pin={'area' + a.id}
                className="pin area-pin"
                title={a.dept || a.name}
                onClick={() => world.current?.view('all', a.id)}
              >
                <i />
                {a.name}
              </button>
            ))}
          {tags && !isBuild && c.staff.map(pin)}
          {tags && !isBuild && (
            <button
              type="button"
              className="pin manager-pin"
              data-pin="manager"
              aria-label="和总经理聊天"
              aria-keyshortcuts="ArrowDown Space"
              aria-description="悬停或按向下键选择聊天、交代工作。点击直接聊天。"
              aria-haspopup="dialog"
              aria-expanded={!!managerPanel && !managerPanel.minimized}
              onClick={() => open('managerChat')}
            >
              <BriefcaseBusiness size={14} />
              总经理
            </button>
          )}
          {tags && !isBuild && cameraRoom === 'ceo' && (
            <span className="scene-line" data-pin="smalltalk" hidden />
          )}
          {!isBuild &&
            c.staff.map((e) => {
              const cue = deskSignal(c, e.id)
              if (!cue) return null
              const name = e.name + ' · ' + cue.label
              return (
                <button
                  type="button"
                  className="mail-hit"
                  data-pin={'mail' + e.id}
                  key={'mail' + e.id}
                  aria-label={name}
                  title={name}
                  onClick={() => inspect(cue)}
                />
              )
            })}
          {tags && !isBuild && (projects.length > 0 || c.tasks.some((t) => t.work?.body)) && (
            <button
              className="pin archive-pin"
              aria-label="打开档案柜"
              title="打开文件中心"
              onClick={() => go('library')}
              data-pin="archive"
            >
              <FileText size={14} />
              档案柜
            </button>
          )}
          {tags && live && !isBuild && (
            <button
              key={live.id}
              data-pin="meeting"
              aria-label="进入会议室"
              className="pin conference"
              onClick={() => enterProject(live.id)}
            >
              <MessagesSquare size={14} />4 人 · {live.stage === 'decision' ? '待拍板' : '选题会'}
            </button>
          )}
          {[0, 1].map((i) => (
            <span hidden key={'pet' + i} className="pet-heart" data-pin={'pet' + i}>
              <Heart size={21} fill="#f17b5c" stroke="white" />
            </span>
          ))}
          {isBuild &&
            c.items.map((i) => (
              <button
                className={'pin ' + (selected === i.id ? 'chosen' : '')}
                data-pin={'i' + i.id}
                key={i.id}
                onClick={() => setSelected(i.id)}
              >
                {i.kind === 'desk'
                  ? i.id + ' · ' + (occupied(i.id)?.name || '空闲')
                  : decor[i.kind]}
              </button>
            ))}
        </div>
        {isBuild && !inPlan && (
          <span className="build-tip">
            <Move size={15} />
            拖动家具或公共设施，方向键微调
          </span>
        )}
      </section>
      {!isBuild && !modal && !workspace && !showVersions && (
        <HeadActions
          key={JSON.stringify([
            c.id,
            page,
            employee,
            hidden,
            tags,
            inStudio,
            areaId,
            cameraRoom,
            !!managerPanel && !managerPanel.minimized,
            zoom,
          ])}
          c={c}
          canvas={canvas}
          current={current}
          open={open}
          managerPanel={managerPanel}
          inspect={inspect}
          interaction={interaction}
          pins={pins}
          sessionFor={sessionFor}
          status={status}
          world={world}
        />
      )}
      <div className="camera glass" hidden={inPlan}>
        <button
          className="icon"
          title="放大"
          aria-label="放大"
          onClick={() => world.current?.control('plus')}
        >
          <Plus />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          className="icon"
          title="缩小"
          aria-label="缩小"
          onClick={() => world.current?.control('minus')}
        >
          <Minus />
        </button>
        <hr />
        <button
          className="icon"
          title="切换视角"
          aria-label="切换视角"
          onClick={() => world.current?.control('rotate')}
        >
          <RotateCw />
        </button>
        <button
          className="icon"
          title="重置视角"
          aria-label="重置视角"
          onClick={() => world.current?.control('reset')}
        >
          <Maximize />
        </button>
        <button
          className={'icon tag-btn ' + (tags ? '' : 'dim')}
          title="姓名标签"
          aria-label="姓名标签"
          aria-pressed={tags}
          onClick={() => setTags(!tags)}
        >
          <Tags />
        </button>
      </div>
    </>
  )
}
