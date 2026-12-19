import type { Company, Staff } from '../office/model'
import { profileOf, validateAccess } from '../employees/agent'
import { authorizedLocalTools } from '../tools/skills'

// A round can lose rights as it runs, but never acquires new ones from later
// configuration edits. The durable runner supplies an isolated admitted company.
export function collaborationAccess(
  c: Company,
  manager: Staff,
  workers: Staff[],
  allowSkills: boolean,
) {
  const company = c.id,
    lead = manager.id
  const grants = new Map(
    [manager, ...workers].map((s) => {
      const profile = profileOf(s)
      return [
        s.id,
        {
          model: profile.model,
          system: profile.system,
          canRead: profile.tools.includes('cite_lines'),
          tools: new Set(
            allowSkills && s.id !== lead ? authorizedLocalTools(c, s.id).map((t) => t.id) : [],
          ),
        },
      ]
    }),
  )
  function current(s: Staff) {
    const approved = grants.get(s.id)
    const member = c.staff.find((m) => m.id === s.id)
    if (company !== c.id || !approved || !member) throw Error('协作成员已变更，请重新授权')
    const profile = profileOf(member)
    validateAccess(profile, 'private', 'model')
    if (
      profile.model !== approved.model ||
      profile.system !== approved.system ||
      !profile.tools.includes(s.id === lead ? 'plan_team' : 'build_brief')
    )
      throw Error('员工模型或权限已变更，请重新授权')
    return { approved, profile }
  }
  return {
    current,
    canRead(s: Staff) {
      const { approved, profile } = current(s)
      return approved.canRead && profile.tools.includes('cite_lines')
    },
    tools(s: Staff) {
      const { approved } = current(s)
      if (!approved.tools.size) return []
      return authorizedLocalTools(c, s.id).filter((t) => approved.tools.has(t.id))
    },
  }
}
