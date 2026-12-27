import {
  ArrowUp,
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
import { PatrolControls, DeskReader, DeskTools } from './PatrolControls'
import { HeadActions } from './HeadActions'
import { facilities, staffLevel } from '../../../shared/domain/office/expansion'
import { projectRooms, roomCapacity } from '../../../shared/domain/office/projectRooms'
import { neighbor } from '../../modules/office/application/floorStack'
import { FloorRail } from '../../modules/office/views/FloorRail'
import { FloorGuide } from '../../modules/office/views/FloorGuide'
import { type Staff, decor } from '../../../shared/domain/office/model'
import { deskSignal } from '../../modules/office/application/studio'
import { type ShellState } from '../hooks/useShell'

export function OfficeStage({
  patrol,
  viewProjectFiles,
  operate,
  setTask,
  taskPage,
  areaId,
  board,
  c,
  cameraRoom,
  canvas,
  current,
  employee,
  employeePanel,
  floors,
  meetingLevel,
  switchLevel,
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
  | 'patrol'
  | 'viewProjectFiles'
  | 'operate'
  | 'setTask'
  | 'taskPage'
  | 'areaId'
  | 'board'
  | 'c'
  | 'cameraRoom'
  | 'canvas'
  | 'current'
  | 'employee'
  | 'employeePanel'
  | 'floors'
  | 'meetingLevel'
  | 'switchLevel'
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
  const level = floors.level
  const floor = c.m21?.floors[level - 2]
  const stacked = !isBuild && !inPlan && !patrol.walking
  const expandedEmployee = employeePanel && !employeeMinimized ? employee : undefined
  const currentFloor = meetingLevel ? 'meeting' : level
  const top = 1 + (c.m21?.floors.length ?? 0)
  const people = isBuild ? c.staff : c.staff.filter(s => staffLevel(c, s.id) === level)
  function pin(e: Staff) {
    const s = status(e.id)
    return (
      <button
        key={e.id}
        data-pin={'e' + e.id}
        data-office-owner={e.id}
        aria-haspopup="dialog"
        aria-expanded={expandedEmployee === e.id}
        aria-keyshortcuts="ArrowDown Space M"
        aria-description="点击聊天，拖给同事准备协作。长按拖动换座，拖至屏幕顶部进入会议室层，或按 M 选择空座。"
        onKeyDown={ev => {
          if (ev.key.toLowerCase() !== 'm' || ev.ctrlKey || ev.metaKey || ev.altKey) return
          ev.preventDefault()
          world.current?.beginSeating(e.id, ev.currentTarget)
        }}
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
      {interaction.carried && !meetingLevel && (
        <div className="meeting-edge"><ArrowUp size={16} />拖到顶部进入会议室层</div>
      )}
      {interaction.carried && !meetingLevel && projectRooms(c).length > 0 && (
        <div className="room-drops glass" aria-label="拖入会议室加入项目组">
          <strong><MessagesSquare size={15} />会议室层</strong>
          {projectRooms(c).map(r => (
            <span key={r.id} data-room-drop={r.id}
              aria-disabled={r.members.includes(interaction.carried) || r.members.length >= roomCapacity}>
              {r.name}<small>{r.members.includes(interaction.carried) ? '已加入' : r.members.length + '/' + roomCapacity}</small>
            </span>
          ))}
        </div>
      )}
      {!isBuild && !meetingLevel && !patrol.walking && (
        <FloorGuide
          key={c.id + level}
          enterRooms={() => switchLevel(true)}
          room={cameraRoom}
          areas={c.layout?.areas ?? []}
          concise={daily}
          inStudio={inStudio && !floor}
          layout={c.layout}
          demoPhase={demoPhase}
          previewMeeting={() => world.current?.control('meeting-preview')}
          rehearse={() => world.current?.control('preview')}
          areaId={areaId}
          view={(key, id) => world.current?.view(key, id)}
          visit={(kind) => world.current?.visit(kind)}
          live={!!live}
          c={c}
          floors={floors}
          countHere={people.length}
          expand={() => floors.manage()}
          meeting={() => (live ? enterProject(live.id) : go('meeting'))}
        />
      )}
      <section
        onDrop={interaction.drop}
        onDragOver={interaction.drop}
        inert={meetingLevel}
        data-meetings={meetingLevel || undefined}
        className={inPlan ? 'world planning' : inStudio ? 'world showroom' : 'world'}
        data-level={level}
        data-stack={stacked || undefined}
        aria-label="三维办公室"
      >
        <canvas
          ref={canvas}
          aria-label={patrol.walking ? (patrol.thirdPerson ? '第三人称' : '第一人称') + '巡视，C 切换人称，WASD 移动，Shift 快走，F 自由环顾，E 交流或查看电脑，V 返回俯视' : stacked && !floors.locked
            ? '滚轮或上下滑动切换楼层，按住 Ctrl 滚轮缩放，点击员工聊天'
            : '拖动空地平移，滚轮缩放，悬停查看员工操作，点击聊天，拖给同事准备协作'}
        />
        {stacked && (
          <>
            <canvas className="floor-preview above" aria-hidden="true" hidden={!neighbor(currentFloor, 1, top)} />
            <canvas className="floor-preview below" aria-hidden="true" hidden={!neighbor(currentFloor, -1, top)} />
            {!meetingLevel && <FloorRail c={c} floors={floors} />}
          </>
        )}
        <div ref={board} className="plan-host" />
        {patrol.walking && <PatrolControls {...{ patrol, world, people, level }} />}
        <div className="pins" ref={pins} hidden={patrol.walking}>
          {tags &&
            !floor && !isBuild &&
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
          {tags && !isBuild && people.map(pin)}
          {tags && floor?.rooms.map((r, i) => (
            <button type="button" key={i} className="pin area-pin floor-room" data-pin={'room' + i}
              aria-label={'管理房间 ' + 'ABCD'[i] + ' · ' + facilities[r.kind].title}
              onClick={() => floors.manage(i)}>
              {'ABCD'[i]}<span>{facilities[r.kind].title}</span>
            </button>
          ))}
          {tags && !isBuild && !floor && (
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
            people.map((e) => {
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
          {tags && !isBuild && !floor && (projects.length > 0 || c.tasks.some((t) => t.work?.body)) && (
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
          {tags && live && !isBuild && !floor && (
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
          {!floor && [0, 1].map((i) => (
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
      {patrol.viewing && <DeskReader {...{ patrol, people }} activeProject={c.portfolio?.active} openFile={file => {
        patrol.closeDesk()
        if (file.source === 'order') operate(72, { name: '工作单编号', text: '', workRoot: file.id })
        else if (file.source === 'project') viewProjectFiles(file.id)
        else if (file.source === 'step') operate(65)
        else if (file.body) { setTask(file.id); open('reader') }
        else {
          if (patrol.walking) patrol.togglePatrol()
          taskPage(file.id)
        }
      }} />}
      {!patrol.walking && !patrol.viewing && !meetingLevel && !isBuild && !modal && !workspace && !showVersions && (
        <HeadActions
          key={JSON.stringify([
            c.id,
            level,
            page,
            employee,
            expandedEmployee,
            hidden,
            tags,
            inStudio,
            areaId,
            cameraRoom,
            !!managerPanel && !managerPanel.minimized,
            zoom,
          ])}
          c={c}
          expandedEmployee={expandedEmployee}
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
      <div className="camera glass" hidden={inPlan || meetingLevel || patrol.walking}>
        {!isBuild && !meetingLevel && <DeskTools {...{ patrol, people, inStudio }} />}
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
