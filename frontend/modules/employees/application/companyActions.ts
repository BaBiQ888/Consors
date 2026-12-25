import { parseCompanyCall } from '../../../../shared/contracts/company-assistant'
import type { ManagementPorts } from './companyAssistant'
import { businessCatalog, runBusiness } from './business'
import { stageTool, type CompanyDraft } from './companyTools'
import { hiringPolicy, planTeam } from './companyTeam'
import { budgetTool, financeEntry, reportCompany } from './companyFinance'
import { acceptedWork, companyOrders, followWork, intervene, orderSummary, type Prepared } from './companyOrders'
import { meetingTool, projectTool, scheduleTool } from './companyOperations'
import { officeTool } from './companyOffice'
import { knowledgeTool } from './companyKnowledge'

export async function prepareAction(old: CompanyDraft, call: ReturnType<typeof parseCompanyCall>,
  ports: ManagementPorts, signal: AbortSignal): Promise<{draft: CompanyDraft; plan: Prepared}> {
  const { name, args } = call
  const draft = structuredClone(old)
  const c = draft.company
  const original = ports.read()
  c.duty = structuredClone(original.duty)
  let plan: Prepared
  switch (name) {
    case 'business_catalog':
      plan = { observation: businessCatalog(args.module) }
      break
    case 'business_execute':
      plan = await runBusiness({ c, draft, signal, ports }, args)
      break
    case 'hiring_policy':
      plan = { observation: hiringPolicy(draft, args) }
      break
    case 'team_plan':
      plan = { observation: await planTeam(draft, original, args, ports.models, ports.decide, signal) }
      break
    case 'project_manage':
      plan = await projectTool(draft, args, signal)
      break
    case 'meeting_manage':
      plan = meetingTool(draft, args)
      break
    case 'work_list':
      plan = { observation: orderSummary(c, await companyOrders(c, signal), args) }
      break
    case 'work_intervene':
      plan = await intervene(c, args, signal)
      break
    case 'work_follow':
      plan = await followWork(draft, args, signal)
      break
    case 'schedule_manage':
      plan = await scheduleTool(draft, args, signal, ports.request)
      break
    case 'business_report':
      plan = { observation: reportCompany(c, await companyOrders(c, signal), args) }
      break
    case 'finance_entry':
      plan = { observation: financeEntry(draft, args) }
      break
    case 'budget_manage':
      plan = budgetTool(c, args, ports.request)
      break
    case 'knowledge_list':
    case 'knowledge_manage':
      plan = await knowledgeTool(c, name, args, signal, ports.credential)
      break
    case 'office_catalog':
    case 'office_deliver':
    case 'office_receipts':
      plan = await officeTool(c, name, args, signal, (id, active) => acceptedWork(c, id, active))
      break
    default: {
      const result = stageTool(old, call, ports.models)
      return { draft: result.draft, plan: { observation: result.observation } }
    }
  }
  return { draft, plan }
}
