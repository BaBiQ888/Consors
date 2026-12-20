import { lstat, readFile } from 'node:fs/promises'

// Cache only the build, never a page containing a user's session.
export async function pageSource(file) {
  let cached
  let pending
  const stamp = async () => {
    const info = await lstat(file, { bigint: true })
    if (!info.isFile()) throw Error('网页构建文件不可用')
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
  }

  async function refresh() {
    const version = await stamp()
    if (version === cached?.version) return cached.html
    const html = await readFile(file, 'utf8')
    // A browser refresh may land between truncation and the last build write.
    if (
      !html.startsWith('<!doctype html>') ||
      !html.includes('<meta name="consors-version"') ||
      !html.trimEnd().endsWith('</body></html>') ||
      (await stamp()) !== version
    ) throw Error('网页构建尚未完成')
    cached = { version, html }
    return html
  }

  await refresh()
  return () => {
    pending ??= refresh()
      .catch(() => cached.html)
      .finally(() => { pending = undefined })
    return pending
  }
}
