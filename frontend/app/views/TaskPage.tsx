import { Check, Clock3, UsersRound } from 'lucide-react'
import { Receipt } from '../../modules/employees/views/Delivery'
import { StaffRow } from './Rows'
import { Status, clock, meter, taskLabel } from './display'
import { Teaching } from '../../modules/employees/views/Career'
import { progress } from '../../../shared/domain/office/model'
import { type ShellState } from '../hooks/useShell'

export function TaskPage({
  c,
  former,
  mission,
  mutate,
  now,
  open,
  operate,
  page,
  setTags,
  staffPage,
  status,
  t,
  taskOwner,
  world,
}: Pick<
  ShellState,
  | 'c'
  | 'former'
  | 'mission'
  | 'mutate'
  | 'now'
  | 'open'
  | 'operate'
  | 'page'
  | 'setTags'
  | 'staffPage'
  | 'status'
  | 't'
  | 'taskOwner'
  | 'world'
>) {
  return (
    <>
      {page === 'task' && t?.work && taskOwner && (
        <>
          {former && <p className="description">原负责人已离岗，保留历史交付与来源。</p>}
          {t.state === 'done' && !former && (
            <Teaching key={t.id} c={c} t={t} change={mutate} open={staffPage} />
          )}
          <Receipt
            company={c}
            task={t}
            employee={taskOwner}
            openFile={() => open('reader')}
            listen={() => {
              setTags(true)
              world.current?.visit('brief', t.work!.attempt)
            }}
          />
          {t.work.body && (
            <div className="pair">
              <button
                className="secondary"
                onClick={() => operate(18, { name: t.title, text: t.work!.body! })}
              >
                转到专业办公
              </button>
              <button
                className="secondary"
                onClick={() => operate(15, { name: t.title, text: t.work!.body! })}
              >
                存入知识库
              </button>
            </div>
          )}
          {t.work.body && (t.state === 'review' || t.state === 'done') && (
            <div className="pair">
              <button
                className="secondary"
                onClick={() => operate(26, { name: '任务编号', text: t.id })}
              >
                工作复盘
              </button>
              {c.m27?.links.some((l) => l.task === t.id) && (
                <button
                  className="secondary"
                  onClick={() => operate(27, { name: '任务编号', text: t.id })}
                >
                  查看流程清单
                </button>
              )}
            </div>
          )}
          {!former && t.work.auto?.decision?.parts && (
            <button className="secondary wide" onClick={() => mission('', t)}>
              <UsersRound />
              按建议派工
            </button>
          )}
        </>
      )}
      {page === 'task' && t && !t.work && taskOwner && (
        <>
          <p className="demo-note">
            <Clock3 size={16} />
            本地演示 · 不调用模型或产生费用
          </p>
          <h2 className="taskname">{t.title}</h2>
          {former ? (
            <p className="description">{taskOwner.name} · 已离岗</p>
          ) : (
            <StaffRow p={taskOwner} status={status} staffPage={staffPage} />
          )}
          <div className="task-progress">
            <div className="line">
              <Status label={taskLabel(t)} />
              <small>
                第 {t.round} 轮 · {clock(t.created)} 派发
              </small>
            </div>
            {meter(t, now)}
          </div>
          <div className="steps">
            {['接收任务', '整理需求', '模拟执行', '提交验收', '完成归档'].map((s, i) => {
              const stage =
                t.state === 'done'
                  ? 5
                  : t.state === 'review'
                    ? 3
                    : Math.min(2, Math.floor(progress(t, now) * 3))
              return (
                <div key={s} className={i < stage ? 'complete' : i === stage ? 'current' : ''}>
                  <i>{i < stage ? <Check size={12} /> : i + 1}</i>
                  {s}
                </div>
              )
            })}
          </div>
          {['review', 'done'].includes(t.state) && (
            <div className="intro">
              <b>演示回执</b>
              <p>
                {taskOwner.name} 已完成「{t.title}
                」的流程演示。此演示不生成文件，可在“私聊交付”中处理资料。
              </p>
            </div>
          )}
          {t.state !== 'done' && (
            <button className="link danger" onClick={() => open('cancel')}>
              取消任务
            </button>
          )}
        </>
      )}
    </>
  )
}
