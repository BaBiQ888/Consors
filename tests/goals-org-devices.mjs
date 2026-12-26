import assert from 'node:assert/strict'
import { deviceWorkGateway } from '../backend/dist/application/device-work.js'
import { grantedToolName } from '../backend/dist/modules/employees/application/tools.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import { call, fixture, key, people, settings } from './work-order-fixture.mjs'
import { station } from './goals-org-fixture.mjs'

// A temporary work-order store and the actual capability gateway. Only the
// employee's model transport and the remote reservation server are doubles.
export async function deviceStation(t) {
  const service = { id:'booking', type:'mcp', label:'预约登记', tools:['reserve'], url:'https://booking.invalid/mcp' }
  const env = { CONSORS_CONNECTORS:JSON.stringify([service]) }
  const catalog = await handleTools({action:'catalog'}, undefined, undefined, env)
  const connector = catalog.connectors.find(c => c.id === service.id)
  const inputSchema = { type:'object', properties:{}, additionalProperties:false }
  const item = {
    id:service.id + '/reserve/' + connector.key, type:'mcp', name:'预约', about:'登记预约。',
    connector:service.id, tool:'reserve', key:connector.key, schema:JSON.stringify(inputSchema,null,2),
  }
  const grant = { kind:'mcp', id:item.id, item, owners:['lin'] }
  const bookings = [], received = []
  const work = fixture(t,async (url,{body}) => {
    if (url === settings.endpoint) {
      const {history} = JSON.parse(JSON.parse(body).messages.at(-1).content)
      if (!history.length) return call('wait_for_event',{reason:'核实开放日',timeoutSeconds:120})
      if (history.at(-1).type === 'wake') {
        received.push(history.at(-1).text)
        return call(grantedToolName(grant))
      }
      return call('finish',{text:history.at(-1).text})
    }
    assert.equal(url,service.url)
    const { method, id, params } = JSON.parse(body)
    const reply = result => Response.json({ jsonrpc:'2.0',id,result })
    if (method === 'initialize') return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}}})
    if (method === 'notifications/initialized') return new Response(null,{status:202})
    if (method === 'tools/list') return reply({tools:[{name:item.tool,inputSchema}]})
    assert.equal(method,'tools/call')
    bookings.push(params.name)
    return reply({content:[{type:'text',text:'预约已登记。'}]})
  },{env})
  const [client,company] = JSON.parse(key)
  const state = station(t,{}, cmd => cmd.action === 'deviceWork' ? gateway.cloud(cmd) : gateway.local.request(cmd))
  const gateway = deviceWorkGateway(state.hub,work)
  const current = state.read()
  current.id = state.workspace.current().active = company
  state.ports.storage.setItem('consors:duty:v1',client)
  work.ledger({action:'limit',target:'',calls:8,usd:null})
  const id = 'opening'
  await work.request({
    op:'submit', id, owner:'lin', engine:'model', approved:true, goal:'确定开放日并登记预约',
    source:'开放日期待定。', employees:people.slice(0,1), grants:[grant], limit:6,
    routes:[{owner:'lin',model:settings.model,alias:settings.model,destination:new URL(settings.endpoint).origin}],
  })
  await work.read(([row]) => row.phase === 'listening')
  return { ...state,id,work,bookings,received }
}
