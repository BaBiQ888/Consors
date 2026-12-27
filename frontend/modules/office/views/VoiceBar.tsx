import { useState, useRef, useLayoutEffect, useSyncExternalStore } from 'react'
import { Mic, PhoneOff, Square, VolumeX } from 'lucide-react'
import type { Staff } from '../../../../shared/domain/office/model'
import { appearanceFor } from '../../../../shared/domain/office/appearance'
import { hasLocalService } from '../../../infrastructure/transport/http'
import { localVoiceHost } from '../application/voiceImport'
import { Microphone } from '../application/conversation/microphone'
import { resemblesPlayback } from '../application/conversation/gate'
import {
  takeFloor,
  releaseFloor,
  directionFor,
  type Focus,
} from '../application/conversation/focus'
import { narrate } from '../application/showroom/narration'
import { voiceFor } from '../application/showroom/phonemes'
import { roomSound } from '../application/showroom/roomSound'
import { preview } from '../application/showroom/preview'

type Props = {
  inScene?: boolean
  company: string
  person?: Staff
  room?: string
  listeners: string[]
  limit: number
  canSubmit: boolean
  replyApproved?: boolean
  interrupt?: () => void
  submit: (text: string, signal: AbortSignal) => Promise<string | undefined>
  draft: (text: string) => boolean
}
type Session = { close: (error?: string) => void; finish: () => void; cut: () => void }
function Portrait({ person, company }: { person: Staff; company: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (!canvas.current || !window.WebGL2RenderingContext) return
    try {
      const stage = preview(canvas.current, {
        look: person.look,
        value: person.appearance ?? appearanceFor(person.look),
        action: '站立',
        angle: 0,
        zoom: 1.92,
        detail: true,
        paused: false,
        direction: () => directionFor(company, person.id),
      })
      return () => stage?.dispose()
    } catch {
      /* Voice and captions do not depend on GPU support. */
    }
  }, [company, person.id])
  return <canvas ref={canvas} aria-label={person.name + '的实时形象'} />
}

// A user gesture owns the device, speaker and currently authorized answer.
// No recognized text is routed to an editor after a change of topic or actor.
export function VoiceBar(props: Props) {
  const latest = useRef(props)
  const session = useRef<Session>(undefined)
  const [phase, status] = useState('')
  const [heard, show] = useState('')
  const [hint, notice] = useState('')
  const [review, check] = useState(false)
  const [answer, caption] = useState('')
  const [ready, pending] = useState('')
  const meter = useRef<HTMLMeterElement>(null)
  const room = useSyncExternalStore(roomSound.subscribe, roomSound.read)
  const person = props.person
  useLayoutEffect(() => {
    latest.current = props
  })
  useLayoutEffect(() => {
    const hide = () => {
      if (document.hidden) session.current?.close('页面已隐藏，麦克风已关闭。')
    }
    const leave = () => session.current?.close()
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [])
  if (!hasLocalService() || !localVoiceHost()) return null

  function connect() {
    if (session.current) return
    const auto = props.canSubmit && !review
    let live = true,
      serial = 0,
      echo = '',
      controller: AbortController | undefined
    let voice: ReturnType<typeof narrate> | undefined
    let ctx: AudioContext | undefined
    let connected = false,
      enabledHere = false
    const state: Focus = {
      company: props.company,
      person: person?.id,
      room: props.room,
      listeners: props.listeners,
      hearing: false,
      level: 0,
      thinking: false,
      stop: () => close(),
    }
    function cut() {
      serial++
      controller?.abort()
      controller = undefined
      state.thinking = false
      state.reply = undefined
      voice?.dispose()
      voice = undefined
      caption('')
      if (connected) roomSound.interrupt()
    }
    function close(message = '') {
      if (!live) return
      live = false
      device.close()
      cut()
      releaseFloor(state)
      if (ctx) void ctx.close().catch(() => {})
      if (enabledHere) roomSound.disable()
      session.current = undefined
      status('')
      notice(message)
    }
    function respond(line: string) {
      if (!person || !line || !ctx) return
      const play = () => {
        const owner = serial
        voice = narrate(
          line,
          voiceFor(person.look, person.appearance?.voice),
          (error) => {
            if (!live || owner !== serial) return
            voice?.dispose()
            voice = undefined
            state.reply = undefined
            caption('')
            status('请说话')
            if (error) notice(error)
          },
          ctx,
          undefined,
          undefined,
          undefined,
          person.appearance?.voiceprint,
          (line) => {
            if (live && owner === serial) {
              status('正在回答')
              caption(line)
            }
          },
        )
        state.reply = voice
      }
      try {
        status('准备回答')
        play()
      } catch {
        status('请说话')
        notice('暂时无法朗读，请查看文字回复。')
      }
    }
    async function finish(text: string) {
      state.hearing = false
      if (!text) {
        status('请说话')
        notice('没有听清，请再说一次。')
        return
      }
      const current = latest.current
      if (
        !auto ||
        !current.canSubmit ||
        text.length > current.limit ||
        resemblesPlayback(text, echo)
      ) {
        close(
          text.length > current.limit ? '转写过长，请缩短后再发送。' : '已暂停收音，请核对转写。',
        )
        pending(text)
        return
      }
      const turn = ++serial
      state.thinking = !!person
      status(person ? '等待回复' : '记录意见')
      controller = new AbortController()
      try {
        const answer = await current.submit(text, controller.signal)
        if (!live || serial !== turn) return
        controller = undefined
        state.thinking = false
        status('请说话')
        if (answer) respond(answer)
        else if (person) close('请检查聊天中的发送结果，未自动重试。')
      } catch {
        if (!live || serial !== turn) return
        close('未能提交，请核对转写和当前状态。')
        pending(text)
      }
    }
    const device = new Microphone({
      start() {
        if (!live) return
        echo = voice?.caption() || roomSound.read().line
        cut()
        latest.current.interrupt?.()
        state.hearing = true
        show('')
        notice('')
        status('正在听')
      },
      level(n) {
        state.level += 0.27 * (n - state.level)
        if (meter.current) meter.current.value = state.level
      },
      playing: () => !!(voice?.caption() || roomSound.read().line),
      transcript(text, final) {
        if (!live) return
        show(text)
        if (final) void finish(text)
      },
      error: close,
    })
    session.current = {
      close,
      finish: () => device.finish(),
      cut: () => {
        cut()
        status('请说话')
      },
    }
    show('')
    notice('')
    status('等待授权')
    try {
      if (person) {
        ctx = new AudioContext()
        void ctx.resume().catch(() => {})
      }
      void device
        .open()
        .then((ok) => {
          if (ok && live) {
            takeFloor(state)
            connected = true
            if (person) roomSound.interrupt()
            else if (props.room && !roomSound.read().enabled) {
              enabledHere = true
              roomSound.enable()
            }
            status('请说话')
          }
        })
        .catch((error: unknown) =>
          close(
            error instanceof DOMException && error.name === 'NotAllowedError'
              ? '未获麦克风权限，请在浏览器设置中允许后重试。'
              : '无法打开麦克风，请检查输入设备和浏览器权限。',
          ),
        )
    } catch {
      close('当前浏览器无法打开语音对话。')
    }
  }
  const label = person ? '语音对话' : '语音插话'
  const speaking = !!answer || !!(props.room && room.name)
  return (
    <div className={'live-voice' + (phase ? ' on' : '')} aria-label={label}>
      {!phase && !ready && (
        <>
          <div className="voice-buttons">
            <button type="button" className="voice-start" onClick={connect}>
              <Mic />
              {label}
            </button>
            {props.canSubmit && (
              <label>
                <input type="checkbox" checked={review} onChange={(e) => check(e.target.checked)} />
                先核对
              </label>
            )}
          </div>
          <small>
            本机转写 ·{' '}
            {review || !props.canSubmit
              ? '仅生成草稿'
              : person
                ? '停顿后自动发送，每次发送可能计费'
                : '开口暂停播报，停顿后写入会议'}
          </small>
        </>
      )}
      {phase && (
        <>
          <div className="voice-active">
            {person && !props.inScene && phase !== '等待授权' && <Portrait person={person} company={props.company} />}
            <div>
              <strong role="status">
                <i />
                {phase}
              </strong>
              <meter ref={meter} min="0" max="1" aria-label="麦克风音量" />
              <p>{heard || '请用普通话说话，建议戴耳机'}</p>
            </div>
          </div>
          {(answer || (props.room && room.line)) && (
            <p className="voice-reply">{answer || room.name + ' · ' + room.line}</p>
          )}
          <div className="voice-buttons">
            <button type="button" onClick={() => session.current?.close()}>
              <PhoneOff />
              结束语音
            </button>
            {phase === '正在听' && (
              <button type="button" onClick={() => session.current?.finish()}>
                <Square />
                说完了
              </button>
            )}
            {speaking && (
              <button type="button" onClick={() => session.current?.cut()}>
                <VolumeX />
                打断
              </button>
            )}
          </div>
        </>
      )}
      {props.room && props.replyApproved && !review && (
        <small>已授权模型，下一次语音插话会请求员工回应，可能计费。</small>
      )}
      {hint && <small role="status">{hint}</small>}
      {ready && (
        <>
          <textarea
            rows={2}
            value={ready}
            aria-label="核对转写"
            onChange={(e) => pending(e.target.value)}
          />
          <div className="voice-buttons">
            <button
              type="button"
              disabled={!ready.trim() || ready.length > props.limit}
              onClick={() => {
                if (props.draft(ready.trim())) {
                  pending('')
                  notice('已放入输入框，核对后可手动发送。')
                } else notice('请先处理原有草稿或等待本轮结束。')
              }}
            >
              放入输入框
            </button>
            <button
              type="button"
              onClick={() => {
                pending('')
                notice('')
              }}
            >
              舍弃
            </button>
          </div>
        </>
      )}
    </div>
  )
}
