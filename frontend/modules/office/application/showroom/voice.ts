import { clamp, smooth } from '../photo/surface'
import { script, silence, type Mouth } from './performance'

// Short analysis frames from the actual playback chain. Low harmonics
// favour rounding, higher formant energy favours lip spreading. Gate the
// whole pose on RMS so quiet intervals close the mouth.
export function articulation(wave: Float32Array, bins: Uint8Array, hz: number): Mouth {
  let energy = 0,
    low = 0,
    middle = 0,
    high = 0
  for (const n of wave) energy += n * n
  const rms = Math.sqrt(energy / Math.max(1, wave.length))
  if (rms < 0.005) return silence
  for (let i = 1; i < bins.length && i * hz < 4200; i++) {
    const power = (bins[i] / 255) ** 4
    if (i * hz < 650) low += power
    else if (i * hz < 1650) middle += power
    else high += power
  }
  const sum = low + middle + high + 0.001
  const strength = smooth((Math.sqrt(rms) - 0.065) * 3.5)
  return {
    open: strength * clamp(0.55 + (middle / sum) * 0.85 - (high / sum) * 0.34),
    round: strength * smooth((low / sum - 0.4) * 1.85),
    wide: strength * smooth((high / sum - 0.12) * 2),
  }
}

export type Playback = {
  sample: () => Mouth
  pause: (paused: boolean) => void
  dispose: () => void
}
type Done = (error?: string) => void
export function recording(file: File, done: Done): Playback {
  if (file.size > 16 * 1024 * 1024 || !file.size) throw Error('请选择 16 MB 以内的语音文件。')
  const context = new AudioContext()
  const player = new Audio()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  analyser.smoothingTimeConstant = 0.38
  const wave = new Float32Array(analyser.fftSize)
  const bins = new Uint8Array(analyser.frequencyBinCount)
  const source = context.createMediaElementSource(player)
  source.connect(analyser)
  analyser.connect(context.destination)
  const url = URL.createObjectURL(file)
  let disposed = false
  const failed = () => {
    if (!disposed) done('无法播放，请换用浏览器支持的语音格式。')
  }
  player.onerror = failed
  player.onended = () => done()
  player.src = url
  const play = () => {
    void context.resume().catch(failed)
    void player.play().catch((error) => {
      if (error.name !== 'AbortError') failed()
    })
  }
  play()
  return {
    sample() {
      if (player.paused || player.ended) return silence
      analyser.getFloatTimeDomainData(wave)
      analyser.getByteFrequencyData(bins)
      return articulation(wave, bins, context.sampleRate / analyser.fftSize)
    },
    pause(paused) {
      if (paused) player.pause()
      else play()
    },
    dispose() {
      disposed = true
      player.onerror = player.onended = null
      player.pause()
      player.removeAttribute('src')
      player.load()
      source.disconnect()
      analyser.disconnect()
      URL.revokeObjectURL(url)
      void context.close().catch(() => {})
    },
  }
}

// Use an installed voice only on explicit playback. The browser does not
// expose the synthesized waveform, so speech events anchor a text clock.
export function recite(
  text: string,
  voice: SpeechSynthesisVoice | undefined,
  done: Done,
): Playback {
  const line = script(text)
  let offset = 0,
    anchor = performance.now(),
    paused = 0,
    started = !voice
  let disposed = false
  let ended = false
  const now = () => offset + ((paused || performance.now()) - anchor) / 1000
  if (voice) {
    if (!voice.localService || speechSynthesis.speaking || speechSynthesis.pending)
      throw Error('本机语音正在使用中，请稍后重试。')
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.onstart = () => {
      started = true
      anchor = performance.now()
    }
    utterance.onboundary = (e) => {
      if (disposed || paused) return
      offset = line.atIndex(e.charIndex)
      anchor = performance.now()
    }
    utterance.onend = () => {
      ended = true
      if (!disposed) done()
    }
    utterance.onerror = () => {
      ended = true
      if (!disposed) done('本机朗读不可用，可改用无声预演或语音文件。')
    }
    speechSynthesis.speak(utterance)
  }
  let timer = window.setTimeout(() => done(), voice ? 60000 : line.duration * 1000)
  return {
    sample() {
      if (!started) return silence
      return line.sample(now())
    },
    pause(next) {
      if (next && !paused) {
        paused = performance.now()
        window.clearTimeout(timer)
        if (voice) speechSynthesis.pause()
      } else if (!next && paused) {
        anchor += performance.now() - paused
        paused = 0
        timer = window.setTimeout(
          () => done(),
          voice ? 60000 : Math.max(0, line.duration - now()) * 1000,
        )
        if (voice) speechSynthesis.resume()
      }
    },
    dispose() {
      disposed = true
      window.clearTimeout(timer)
      if (voice && !ended) {
        if (paused) speechSynthesis.resume()
        speechSynthesis.cancel()
      }
    },
  }
}
