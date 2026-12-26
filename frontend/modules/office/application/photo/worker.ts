import { detect, PhotoError, type Models, type Pixels } from './detect'
import { reconstruct } from './reconstruct'
import { measure } from './views'

declare const __FACE_MODELS__: Models

self.onmessage = ({ data }: MessageEvent<Pixels>) => {
  try {
    const scan = detect(data, __FACE_MODELS__)
    const result = measure(scan)
    if (result.angle === 'front') result.surface = reconstruct(scan, result.result)
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({
      message: error instanceof PhotoError ? error.message : '照片分析失败，请换一张照片重试。',
    })
  }
}
