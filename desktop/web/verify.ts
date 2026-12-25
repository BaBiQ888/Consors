// Only the native --self-test process enables this isolated local extraction.
import { post } from '../../frontend/infrastructure/transport/http'
import { action } from './client'

const pause = () => new Promise(resolve => setTimeout(resolve, 100))

export async function verifyOffice() {
  for (let i = 0; i < 120 && !document.querySelector('#root canvas'); i++) await pause()
  const canvas = document.querySelector<HTMLCanvasElement>('#root canvas')
  if (!canvas?.getContext('webgl2') || !canvas.width) throw Error('办公室未就绪。')
  const company = 'sample', target = 'taskone'
  const request = async (payload: object) => {
    const response = await post('duty', { company, client: 'a'.repeat(48), ...payload }, undefined, '未连接')
    if (!response.ok) throw Error('服务自检失败。')
    return response.json()
  }
  const queued = await request({ action: 'submit', ticket: {
    id: 'one', kind: 'private', engine: 'extract', name: '本地摘录',
    target, role: '秘书', prompt: '整理主要信息',
    source: { id: 'doc', name: '记录.md', text: '书店开放日最终确认名额为二十八人。' },
    scope: { company, owner: 'secretary', source: 'doc', task: target },
  } })
  if (queued.jobs[0]?.status !== 'queued') throw Error('未接单。')
  await action('hide')
  for (let i = 0; i < 80; i++) {
    await pause()
    const { jobs } = await request({ action: 'sync', pending: ['one'] })
    if (jobs.length === 1 && jobs[0].status === 'done' && jobs[0].result.output.body.includes('二十八人')) return
  }
  throw Error('未收到交稿。')
}
