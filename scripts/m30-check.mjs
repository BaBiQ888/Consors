// Dry by default. Only a matching destination and explicit case authorize calls.
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { routeFor } from '../backend/dist/providers/model-routes.js'
import {
  checkModel,
  m30Steps as steps,
  m30Report as report,
  m30Cases as cases,
} from '../backend/dist/generated/worker.js'
import { randomBytes } from 'node:crypto'

async function main() {
  const args = new Map()
  for (const arg of process.argv.slice(2)) {
    const match = /^--(case|send-to|max-usd|model)=(.+)$/.exec(arg)
    if (!match || args.has(match[1]))
      throw Error('请使用 --case=、--send-to= 与可选的 --max-usd=、--model=，各项只填写一次。')
    args.set(match[1], match[2])
  }
  const settings = config(process.env, true)
  const model = args.get('model') || settings.model
  const route = model ? routeFor(settings, model) : settings
  const prices = route.prices
  const origin = new URL(route.endpoint).origin
  if (!args.size || (args.size === 1 && args.has('model'))) {
    console.log(
      JSON.stringify({
        mode: 'dry-run',
        configured: !!model,
        alias: model,
        model: route.model,
        origin,
        pricesPerMillion: prices,
        cases: steps,
        calls: 0,
      }),
    )
    return
  }
  if (!settings.model || args.get('send-to') !== origin)
    throw Error('模型未配置或确认的目的地与配置不符，未发送。')
  const key = args.get('case')
  if (key !== 'all' && !Object.hasOwn(cases, key))
    throw Error('请选择 draft、missing、verify 或 all。')
  const selected = key === 'all' ? steps : [key]
  const cap = args.get('max-usd')
  if (!route.local && !cap) throw Error('外部模型验收须用 --max-usd= 设置预估总额上限。')
  if (cap && (!prices || !/^\d{1,6}(\.\d{1,6})?$/.test(cap)))
    throw Error('请检查美元上限和两项模型单价。')
  const db = openDuty({ path: ':memory:', settings })
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  const company = 'modelAcceptance'
  const client = randomBytes(24).toString('hex')
  const request = async (command) => db.request({ client, company, ...command })
  const checks = []
  try {
    await request({
      action: 'limit',
      target: '',
      calls: selected.length,
      usd: cap ? Math.round(Number(cap) * 1e6) : null,
    })
    for (const step of selected) {
      const check = await checkModel(
        {
          company,
          owner: 'sample',
          model,
          profile: { model, system: '', tools: ['draft_markdown', 'cite_lines'] },
          step,
          authorized: true,
        },
        request,
        controller.signal,
      )
      checks.push(check)
      if (!check.passed) {
        console.error(check.detail)
        process.exitCode = 1
        break
      }
    }
    console.log(report(checks))
  } finally {
    process.removeListener('SIGINT', stop)
    db.close()
  }
}

main().catch((error) => {
  console.error(error instanceof TypeError ? '配置或服务异常，请检查模型接口。' : error.message)
  process.exitCode = 1
})
