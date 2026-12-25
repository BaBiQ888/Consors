import { desktopClient } from './desktop'

// Installation identity persists across service restarts. Page credentials never go to storage.
export function identity() {
  if (desktopClient) return desktopClient.identity()
  const key = 'consors:duty:v1'
  let id = localStorage.getItem(key)
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join('')
    localStorage.setItem(key, id)
  }
  return id
}
