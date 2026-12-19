import { config } from '../providers/settings.mjs'

// Remote mode deliberately has no model, duty or connector routes. It listens
// on loopback. A TLS reverse proxy forwards the original Host and Origin.
export function cloudSettings(env) {
  const settings = config({ CONSORS_PORT: env.CONSORS_CLOUD_PORT || '4400' }, true)
  settings.cloudOnly = true
  if (env.CONSORS_CLOUD_ORIGIN) {
    const url = new URL(env.CONSORS_CLOUD_ORIGIN)
    if (url.protocol !== 'https:' || url.origin !== env.CONSORS_CLOUD_ORIGIN)
      throw Error('同步站点须为 HTTPS 源地址，不含路径、账号和末尾斜杠。')
    if ((env.CONSORS_CLOUD_INVITE?.trim().length || 0) < 16)
      throw Error('独立站点须设置至少 16 位的 CONSORS_CLOUD_INVITE 注册码。')
    settings.origin = url.origin
  }
  return settings
}
