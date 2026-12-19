import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// Node normally resolves the imported URL, while argv keeps the path the caller used.
// On macOS even a direct invocation under /var may go through a directory symlink.
export function isEntry(url, entry = process.argv[1]) {
  if (!entry) return false
  if (pathToFileURL(entry).href === url) return true
  try {
    return pathToFileURL(realpathSync(entry)).href === url
  } catch {
    // stdin and eval have no on-disk entry point.
    return false
  }
}
