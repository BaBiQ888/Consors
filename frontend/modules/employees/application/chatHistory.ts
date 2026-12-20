export type ChatExchange = { message: string; reply: string; quoted?: true }
const prefix = 'consors:chat:v1:'
export const chatSlot = (company: string, owner: string) => prefix + JSON.stringify([company, owner])

// Only explicitly retained ordinary exchanges can outlive the tab.
export function forgetChat(slot: string, local = false) {
  try {
    if (local) localStorage.removeItem(slot)
    sessionStorage.removeItem(slot)
    return true
  } catch {
    return false
  }
}

export function forgetCompanyChats() {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      if (key?.startsWith(prefix)) forgetChat(key)
    }
  } catch {
    // Browser storage disabled. In-memory threads are discarded separately.
  }
}

function validText(text: unknown, max: number): text is string {
  return typeof text === 'string' && text.length <= max && !!text.trim() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]/u.test(text)
}

export function restoreChat(slot: string, scope: string) {
  const retained = localStorage.getItem(slot)
  const raw = retained ?? sessionStorage.getItem(slot)
  if (!raw) return { log: [] as ChatExchange[], retained: null }
  try {
    const row = raw.length <= 200000 && JSON.parse(raw)
    if (
      row?.scope === scope && Array.isArray(row.log) && row.log.length <= 12 &&
      row.log.every((x: unknown) =>
        !!x && typeof x === 'object' && Object.keys(x).length === 2 && 'message' in x && 'reply' in x &&
        validText(x.message, 1200) && validText(x.reply, 12000))
    ) {
      if (retained !== null) sessionStorage.removeItem(slot)
      const log: ChatExchange[] = row.log.map(({ message, reply }: ChatExchange) => ({ message, reply }))
      return { log, retained }
    }
  } catch {
    // A damaged, old or mismatched tab cache never enters a model request.
  }
  forgetChat(slot, true)
  return { log: [] as ChatExchange[], retained: null }
}

export function storeChat(slot: string, scope: string, exchanges: ChatExchange[], keep: boolean) {
  try {
    const log = exchanges.filter((row) => !row.quoted)
    const raw = JSON.stringify({ scope, log })
    if (raw.length <= 200000) {
      if (keep) {
        sessionStorage.removeItem(slot)
        localStorage.setItem(slot, raw)
      } else {
        localStorage.removeItem(slot)
        sessionStorage.setItem(slot, raw)
      }
      return keep ? raw : null
    }
  } catch {
    // Avoid restoring an older conversation if the new one exceeded quota.
  }
  forgetChat(slot, true)
  return undefined
}
