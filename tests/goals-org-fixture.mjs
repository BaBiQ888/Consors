import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { load } from './load.mjs'
import { conversation } from './goals-fixture.mjs'

const { makeCompany } = await load('shared/domain/office/model.ts')
export function replace(t, name, value) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, configurable: true })
  t.after(() => prior ? Object.defineProperty(globalThis, name, prior) : Reflect.deleteProperty(globalThis, name))
}

// The host captures generated files and links. No files are saved and no
// browser navigation or payments take place. Requests never go to a network.
export function office(t, extra = {}) {
  const initial = makeCompany('合成组织', true)
  let state = { active: initial.id, companies: [initial] }
  const read = () => state.companies.find(c => c.id === state.active)
  const values = new Map()
  const storage = { getItem:key => values.get(key) ?? null,
    setItem:(key, value) => values.set(key, value), removeItem:key => values.delete(key) }
  const workspace = {
    current: () => state,
    save(next) { state = next },
    switchTo(company) { state.active = company.id; return true },
  }
  const ports = {
    read, workspace, storage, current: () => true, models: ['fixture'], ...extra,
    write(edit) { edit(read()); return true },
  }
  replace(t, 'localStorage', storage)
  const files = [], links = []
  replace(t, 'document', {
    querySelector: () => ({ dataset: { token: 'fixture' }, content: 'sample' }),
    createElement(tag) {
      assert.equal(tag, 'a')
      return { click() {
        if (!this.download) links.push(this.href)
        else {
          const blob = resolveObjectURL(this.href)
          assert.ok(blob?.size)
          files.push({ name: this.download, blob })
        }
      }, remove() {} }
    },
  })
  return { ask: conversation(ports), read, workspace, ports, files, links }
}

export function station(t, options = {}, device) {
  const hub = openHub({ path: ':memory:', ...options })
  t.after(() => hub.close())
  const credentials = { username: '沙盒甲', password: 'synthetic-station-example' }
  const officeState = office(t, { cloudAuth: () => credentials })
  let session
  replace(t, 'fetch', async (_, { body }) => {
    const command = JSON.parse(body)
    try {
      const reply = device && (command.action === 'deviceWork' || command.op?.startsWith('device') || command.source === 'harness')
        ? await device(command) : await hub.request(command)
      if (command.action === 'register' || command.action === 'login') session = reply.session
      return Response.json(reply)
    } catch (error) {
      return Response.json({ error: error.message }, { status: error.status || 400 })
    }
  })
  const request = data => hub.request({ ...data, session })
  return { ...officeState, hub, request, credentials }
}
