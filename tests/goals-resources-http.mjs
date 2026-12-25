import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { JSDOM } from 'jsdom'
import { createDynamic } from '../backend/dist/modules/tools/browser.js'
import { createWindow } from '../backend/dist/modules/tools/window.js'
import { handleBrowser } from '../backend/dist/modules/tools/research.js'

// Synthetic DNS and HTTPS are injected at the transport boundary. Requests
// still pass through the production origins, URL, consent and byte checks.
const dns = async () => ['93.184.216.34']
function transport(origin, render) {
  return (options, deliver) => {
    assert.equal(options.headers.Host, new URL(origin).host)
    assert.equal(options.hostname, '93.184.216.34')
    const { type, body } = render(options.path)
    deliver(Object.assign(Readable.from([Buffer.from(body)]), {
      headers: { 'content-type': type }, statusCode: 200, complete: true,
    }))
    return new EventEmitter()
  }
}

export function publicPages(origin, render) {
  return (cmd, signal) => handleBrowser(cmd, signal, {
    env: { CONSORS_BROWSER_ORIGINS: origin }, dns, request: transport(origin, render),
  })
}

// Simulate only the Chromium driver and site. Backend services still issue,
// exchange, invalidate and close their own tickets. The assistant receives
// no control over a personal login or the user's download event.
export function browserServices(origin) {
  const env = { CONSORS_DYNAMIC_ORIGINS: origin, CONSORS_WINDOW_ORIGINS: origin }
  const closed = []
  const tokens = {}
  let personal
  async function launch({ headless }) {
    const page = new EventEmitter()
    let route, url, dom
    if (!headless) personal = page
    page.url = () => url
    page.goto = async target => {
      url = target
      await route({
        request: () => ({ method: () => 'GET', resourceType: () => 'document', url: page.url }),
        continue: async () => assert.equal(target, origin + '/'),
        abort: async () => assert.fail('网页被拦截'),
        fulfill: async ({ body }) => {
          dom = new JSDOM(body, { url })
          const doc = dom.window.document
          const input = doc.querySelector('input')
          input.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
              doc.querySelector('output').textContent = input.value === '展厅' ? '展厅保留名额为 28' : '空'
            }
          })
        },
      })
    }
    page.waitForLoadState = async () => {}
    page.title = () => dom.window.document.title
    page.locator = selector => ({
      innerText: () => dom.window.document.querySelector(selector).textContent,
      elementHandles: () => Array.from(dom.window.document.querySelectorAll(selector), el => ({
        isEnabled: () => !el.disabled, isVisible: () => !el.hidden,
        evaluate: (fn, args) => fn(el, args),
        fill: value => { el.value = value },
        press: key => el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key })),
        dispose: async () => {},
      })),
    })
    return Object.assign(new EventEmitter(), {
      newContext: async () => ({
        setDefaultTimeout() {}, routeWebSocket() {}, on() {},
        route: (_, handler) => { route = handler }, newPage: () => page,
      }),
      close: async () => {
        dom?.window.close()
        page.removeAllListeners()
        closed.push(headless ? 'anonymous' : 'personal')
      },
    })
  }
  const request = transport(origin, () => ({
    type: 'text/html',
    body: '<meta charset="utf-8"><title>目录</title><input type="search" placeholder="搜索"><output>待查询</output>',
  }))
  const load = () => ({ chromium: { launch } })
  const anonymous = createDynamic({ env, dns, load, request })
  const trusted = createWindow({ env, lookup: dns, load })
  return {
    tokens, closed,
    async reply(cmd, signal) {
      const result = await (cmd.action === 'window' ? trusted : anonymous)(cmd, signal)
      if (result.session) tokens[cmd.action] = result.session
      if (result.ticket) tokens.personal = result.ticket
      return result
    },
    async download(csv) {
      const [receive] = personal.listeners('download')
      await receive({
        suggestedFilename: () => 'hours.csv', url: () => origin + '/hours.csv',
        createReadStream: async () => Readable.from([Buffer.from(csv)]),
        cancel: async () => {}, delete: async () => {},
      })
    },
  }
}
