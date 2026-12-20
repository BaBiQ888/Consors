import { UsersRound } from 'lucide-react'
import { Receipt } from '../../modules/employees/views/Delivery'
import { clock, states } from './display'
import { Teaching } from '../../modules/employees/views/Career'
import { type ShellState } from '../hooks/useShell'

export function TaskPage({
  c,
  former,
  mission,
  mutate,
  open,
  operate,
  page,
  setTags,
  staffPage,
  t,
  taskOwner,
  world,
}: Pick<
  ShellState,
  | 'c'
  | 'former'
  | 'mission'
  | 'mutate'
  | 'open'
  | 'operate'
  | 'page'
  | 'setTags'
  | 'staffPage'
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
          {t.state === 'done' && t.fileVersions?.at(-1)?.approved === false && (
            <button className="secondary wide" onClick={() => open('reader')}>
              查看待审文件 V{t.fileVersions.length} · 当前下载仍为已批准稿
            </button>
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
      {page === 'task' && t && !t.work && (
        <>
          <h2 className="taskname">{t.title}</h2>
          <p className="description">
            {taskOwner?.name || '原负责人'} · {clock(t.created)} · 当时状态为{states[t.state]}
          </p>
          <p className="intro">旧版记录仅供查看，没有实际交付内容，不会继续执行。</p>
        </>
      )}
    </>
  )
}
