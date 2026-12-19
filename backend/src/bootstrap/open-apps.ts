import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { OpenApplications } from '../application/open-apps.ts'
import type { GatewaySettings } from '../application/gateway-ports.ts'

// Only used on startup and explicit local administrator reload. Avoid
// following a symlink or blocking on a FIFO. Never print a path or JSON.
export function reloadApplications(apps: OpenApplications, file: string) {
  try {
    if (!isAbsolute(file)) throw Error()
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const info = fstatSync(fd)
      if (!info.isFile() || info.size > 131072 || (info.mode & 0o077) ||
        (process.getuid && info.uid !== process.getuid())) throw Error()
      const data = Buffer.alloc(info.size + 1)
      if (readSync(fd, data) !== info.size) throw Error()
      apps.replace(new TextDecoder('utf8', { fatal: true }).decode(data.subarray(0, info.size)))
    } finally {
      closeSync(fd)
    }
  } catch {
    throw Error('请核对开放应用文件、权限与授权内容。')
  }
}

export function openApplications(settings: GatewaySettings, file: string) {
  const apps = new OpenApplications(settings.model, settings.openWork)
  reloadApplications(apps, file)
  return apps
}
