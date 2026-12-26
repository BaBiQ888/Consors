import { useEffect, useRef, useState } from 'react'
import { AudioLines, Eye, FileAudio, Play, Square, Volume2 } from 'lucide-react'
import {
  demoLine,
  expressions,
  type Direction,
  type Expression,
} from '../application/showroom/performance'
import { recording, recite, type Playback } from '../application/showroom/voice'

import { hasLocalService } from '../../../infrastructure/transport/http'
import { narrate, type Meter } from '../application/showroom/narration'
import { voiceFor, voices } from '../application/showroom/phonemes'

import { VoiceImport } from './VoiceImport'
import type { Tone } from '../application/voiceStore'
export function useActing(
  active: boolean,
  look: number,
  selected?: number,
  voiceprint?: string,
  draft?: Tone,
) {
  const tone = voiceFor(look, selected)
  const [meter, mark] = useState<Meter>()
  const [expression, choose] = useState<Expression>('自然')
  const [blink, wink] = useState(0)
  const [text, edit] = useState(demoLine)
  const [error, warn] = useState('')
  const [voice, setVoice] = useState<SpeechSynthesisVoice>()
  const [playing, describe] = useState('')
  const [request, run] = useState(0)
  const current = useRef<Playback>(undefined)
  const id = useRef(0)
  const source = useRef<File>(undefined)
  function stop() {
    id.current++
    current.current?.dispose()
    current.current = undefined
    mark(undefined)
    describe('')
  }
  useEffect(() => {
    if (!active) return
    const synth = window.speechSynthesis
    const scan = () =>
      setVoice(synth?.getVoices?.().find((v) => v.localService && /^zh[-_](CN|Hans)/i.test(v.lang)))
    scan()
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    synth?.addEventListener('voiceschanged', scan)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      synth?.removeEventListener('voiceschanged', scan)
      stop()
      source.current = undefined
      choose('自然')
      warn('')
      edit(demoLine)
    }
  }, [active])
  useEffect(() => {
    stop()
  }, [tone, voiceprint])
  function play(mode: '员工试听' | '无声预演' | '本机朗读' | '语音文件', file?: File) {
    stop()
    warn('')
    const key = id.current
    const finish = (message = '') => {
      if (id.current !== key) return
      stop()
      warn(message)
    }
    try {
      if (mode === '员工试听')
        current.current = narrate(
          text,
          tone,
          finish,
          undefined,
          mark,
          undefined,
          undefined,
          draft ?? voiceprint,
        )
      else if (mode === '语音文件') {
        if (file) source.current = file
        if (!source.current) return
        current.current = recording(source.current, finish)
      } else current.current = recite(text.trim(), mode === '本机朗读' ? voice : undefined, finish)
      describe(mode)
      run((n) => n + 1)
    } catch (e) {
      finish(
        e instanceof Error && !(e instanceof DOMException) ? e.message : '此浏览器无法播放语音。',
      )
    }
  }
  const direction = (): Direction | undefined =>
    active
      ? { aligned: playing === '员工试听', expression, blink, mouth: current.current?.sample() }
      : undefined
  return {
    active,
    expression,
    choose: (m: Expression) => {
      choose(m)
      run((n) => n + 1)
    },
    text,
    edit,
    blink: () => {
      wink((n) => n + 1)
      run((n) => n + 1)
    },
    request,
    error,
    playing,
    play,
    voice,
    stop,
    direction,
    meter,
    tone,
    voiceprint,
    draft,
    selected,
    hasClip: !!source.current,
    pause: (p: boolean) => current.current?.pause(p),
  }
}

export type ActingState = ReturnType<typeof useActing>
export function ActingPanel({
  state: s,
  change,
  voiceChange,
}: {
  state: ActingState
  change: (n?: number) => void
  voiceChange: (tone?: Tone) => void
}) {
  const local = hasLocalService()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="acting-panel">
      <section>
        <h3>
          表情预览{' '}
          <button onClick={s.blink}>
            <Eye />
            眨眼
          </button>
        </h3>
        <div className="fitting-options" role="group" aria-label="预览表情">
          {expressions.map((m) => (
            <button key={m} aria-pressed={m === s.expression} onClick={() => s.choose(m)}>
              {m}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>
          {s.voiceprint ? '我的音色 · 基础声线' : '员工音色'}{' '}
          <span role="status">
            {s.playing === '员工试听'
              ? s.meter
                ? s.meter.mood + ' · 音素同步'
                : '正在合成…'
              : s.playing}
          </span>
        </h3>
        <select
          aria-label="员工音色"
          value={s.selected ?? 'auto'}
          onChange={(e) => {
            s.stop()
            change(e.target.value === 'auto' ? undefined : Number(e.target.value))
          }}
        >
          <option value="auto">默认 · {voices[s.tone]}</option>
          {voices.map((name, i) => (
            <option value={i} key={name}>
              {name}
            </option>
          ))}
        </select>
        <textarea
          aria-label="预演台词"
          maxLength={120}
          rows={2}
          value={s.text}
          onChange={(e) => {
            s.stop()
            s.edit(e.target.value)
          }}
        />
        <div className="acting-buttons">
          {local && (
            <button disabled={!s.text.trim()} onClick={() => s.play('员工试听')}>
              <Volume2 />
              试听音色
            </button>
          )}
          <button disabled={!s.text.trim()} onClick={() => s.play('无声预演')}>
            <Play />
            无声预演
          </button>
          {s.voice && (
            <button disabled={!s.text.trim()} onClick={() => s.play('本机朗读')}>
              <Volume2 />
              系统朗读
            </button>
          )}
          {s.playing && (
            <button onClick={s.stop}>
              <Square />
              停止
            </button>
          )}
        </div>
        {s.meter && (
          <div className="speech-meter">
            <progress max={1} value={s.meter.progress} aria-label="播放进度" />
            <span>
              {s.meter.phone} {s.meter.label}
            </span>
          </div>
        )}
        <p>
          {local
            ? '试听和会议共用音色。选「自然」随台词变换表情。'
            : '员工音色和音素同步需要本机服务。'}
          音色随形象保存。
        </p>
      </section>
      {local && (
        <VoiceImport id={s.voiceprint} draft={s.draft} change={voiceChange} stop={s.stop} />
      )}
      <section>
        <h3>跟随语音</h3>
        <div className="acting-buttons">
          <button onClick={() => input.current?.click()}>
            <FileAudio />
            {s.hasClip ? '更换语音' : '选择语音文件'}
          </button>
          {s.hasClip && (
            <button onClick={() => s.play('语音文件')}>
              <AudioLines />
              重播语音
            </button>
          )}
        </div>
        <input
          type="file"
          ref={input}
          hidden
          accept="audio/*"
          aria-label="选择本地语音"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) s.play('语音文件', file)
            e.target.value = ''
          }}
        />
        <p>播放时按音量和频谱实时调整口型。支持 MP3、WAV 等格式，最大 16 MB。仅在本机播放。</p>
      </section>
      {s.error && <div role="alert">{s.error}</div>}
      <small>表情、台词和跟随语音仅供预览，不随形象保存。</small>
    </div>
  )
}
