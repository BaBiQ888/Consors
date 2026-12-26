// Optional, explicit setup only. The running app never downloads voice data.
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
const base =
  'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/'
const clone =
  'https://huggingface.co/Hinotsuba/OpenVoice-ONNX-v2/resolve/74104c72661cc678d7ef1b743f05321d1756a5b4/'
const listen =
  'https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-zh-int8-2025-06-30/resolve/a65c41b60ff6b0a4da38b0e64eabf038861c2318/'
const folder = new URL('./node_modules/.voices/', import.meta.url)
const assets = {
  'listen/encoder.int8.onnx': '5ac51e27981bb4dab01bb9be4958453ba50c3b61c063ddda0eab23fd3671aa4f',
  'listen/decoder.onnx': '06522ad63cec0fdf6809f4e1db9bb4f7d710c34582e3b35db62ac60eccafac7e',
  'listen/joiner.int8.onnx': 'b34584dc6f561089e1d747fedebb3765f2caa72c927ef54d7ca55e5ae40a814b',
  'listen/tokens.txt': '6193c7ea1c96d0d9a1e9652789b40d13a8a913b434a5451e93158f5a09fd6652',
  'tone_extract.onnx': 'e91c2cb696e199d2519ed8b62ca6e3c8e42cb99ca13955dd6e188051486e681c',
  'tone_color.onnx': '896195b84b0cb87a828bb8cab06577e9c024356bc9727b1a8f4174154bc0affa',
  'voice.onnx': 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
  'zf_xiaobei.bin': '5dde6e1c9c4f12c8b327bc29c0cee361a23b52b952c04636858ba637ec66e640',
  'zf_xiaoni.bin': '08892b62a39af0a615cd0581238db7e19e44c578e8fa0bfd0e586e93327d9cba',
  'zf_xiaoxiao.bin': '03adb5d5e3ddd88b047954e974e651cb0a4b524c985057e5d872e962c7be1169',
  'zf_xiaoyi.bin': 'bc1555c5c486099196ac254bae5e0bb543c121952a3092f50b7d8724f1bc36b3',
  'zm_yunjian.bin': 'de48a00bdbf3649f07162269a2b6e0513604389bfac8a2e6c75cb34b323ad6fa',
  'zm_yunxi.bin': '7243892fb4e560d47014090ddf010f8b8b790f3c6b029ff82b2ac06aa4e27c8b',
  'zm_yunxia.bin': '6b2b8fc15b3df19a368daebe5c581c7fabf433ee5b8a17ffd6b3d723cff8936d',
  'zm_yunyang.bin': '261e2c89470534dbbcb8fd98b8fdc495ec94063d9bb6c8277f7be43cccba3f42',
}
await mkdir(folder, { recursive: true })
await mkdir(new URL('listen/', folder), { recursive: true })
for (const [file, hash] of Object.entries(assets)) {
  const url = file.startsWith('listen/')
    ? listen + file.slice(7)
    : file.startsWith('tone_')
      ? clone + file
      : base + (file === 'voice.onnx' ? 'onnx/model_quantized.onnx' : 'voices/' + file)
  console.log('获取本机语音资源', file)
  const result = spawnSync(
    'curl',
    [
      '-q',
      '--fail',
      '--silent',
      '--show-error',
      '--location',
      '--proto',
      '=https',
      '--retry',
      '2',
      '--max-time',
      '360',
      url,
    ],
    { maxBuffer: 168 * 1024 * 1024 },
  )
  if (result.status !== 0) throw Error('下载失败，请检查 curl 和网络连接。')
  if (createHash('sha256').update(result.stdout).digest('hex') !== hash)
    throw Error('资源校验失败。')
  await writeFile(new URL(file, folder), result.stdout)
}
console.log('已安装 8 个普通话音色、OpenVoice V2 和流式语音识别。')
