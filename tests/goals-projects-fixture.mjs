import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'
import { conversation } from './goals-fixture.mjs'

const { makeCompany } = await load('shared/domain/office/model.ts')

// Only the browser and the handoff to an external employee are test doubles.
// Resolve the actual object URL on click, before the download handler revokes it.
export function projectDialog(t, c = makeCompany('交付验收', true)) {
  const { window } = new JSDOM('<meta name="consors-duty" data-token="fixture">', { url: 'https://fixture.invalid/' })
  const { document, localStorage } = window
  const downloads = []
  const orders = []
  t.after(() => window.close())
  for (const [key, value] of Object.entries({ window, document, localStorage })) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, key, prev)
      else delete globalThis[key]
    })
  }
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', function () {
    const blob = resolveObjectURL(this.href)
    assert.ok(blob)
    downloads.push({ name: this.download, blob })
  })
  const ports = {
    current: () => true, read: () => c, write: edit => { edit(c); return true },
    models: ['fixture'], session: {}, storage: localStorage,
    dispatch: async (company, work, signal) => {
      signal.throwIfAborted()
      assert.equal(company.id, c.id)
      orders.push(structuredClone(work))
      return 'isolated-order-' + orders.length
    },
  }
  return { c, ports, ask: conversation(ports), downloads, orders, window }
}
