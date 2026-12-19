import type { Company } from './model'
import { makeCompany } from './identity'
import type { Persona } from './people'
import { sampleText } from '../platform/work'

// Template metadata is a pointer to a built-in example. Never reconstruct a company's
// staff on load, as hiring, transfers and edits after creation belong to the player.
export const templateIds = [
  'content',
  'empty',
  'software',
  'design',
  'consulting',
  'assistant',
] as const
export type TemplateId = (typeof templateIds)[number]
export type M25Data = { template: TemplateId }
type Order = { name: string; goal: string; text: string }
type Role = readonly [name: string, role: string, persona: Persona]
type Team = {
  departments: [string, string]
  // An independent coordinator, the line manager, then two direct reports.
  members: [Role, Role, Role, Role]
}
type Template = { title: string; summary: string; order?: Order; team?: Team }

const templates: Record<TemplateId, Template> = {
  content: {
    title: '内容工作室',
    summary: '4 名员工 · 3 个部门',
    order: {
      name: '产品首发选题会（示例）.md',
      goal: '整理首发文章的要点、行动分工和引语授权风险，拟两个备选标题并标明原文行号。',
      text: sampleText.replace('# 小满工作室选题会记录', '# 产品首发选题会（示例）'),
    },
  },
  empty: { title: '空白公司', summary: '从两个空工位开始' },
  software: {
    title: '软件公司',
    summary: '研发 · 测试 · 发布',
    team: {
      departments: ['产品部', '研发部'],
      members: [
        ['叶青', '发布协调员', 'driver'],
        ['顾远', '研发主管', 'analyst'],
        ['陈一', '后端工程师', 'analyst'],
        ['吴桐', '测试工程师', 'careful'],
      ],
    },
    order: {
      name: '版本上线评审（示例）.md',
      goal: '整理本次上线的要点、行动分工与风险。列清负责人、截止时间和回退条件，每项引用原文行号。',
      text: [
        '# 云笺 2.1 上线评审（示例）',
        '本次更新为团队笔记加入离线编辑，首批仅对 10% 的试用团队开放。',
        '上线后若同步失败率连续五分钟超过 1%，立即关闭新功能并退回旧版。',
        '陈一负责周三下午五点前提交离线草稿合并方案。',
        '吴桐负责周四中午前完成断网恢复和双端编辑测试。',
        '叶青负责周四下午四点前整理试用名单并向顾远提交检查结果。',
        '旧版客户端重复提交草稿的问题尚未复现，发布决定待顾远确认。',
      ].join('\n'),
    },
  },
  design: {
    title: '设计工作室',
    summary: '创意 · 视觉 · 审稿',
    team: {
      departments: ['客户部', '创意部'],
      members: [
        ['江澜', '客户协调员', 'driver'],
        ['程曦', '创意总监', 'inventive'],
        ['林墨', '视觉设计师', 'inventive'],
        ['纪宁', '印前审核员', 'careful'],
      ],
    },
    order: {
      name: '市集海报设计简报（示例）.md',
      goal: '提炼海报设计要点，拟两个主标题，列出打样行动、期限与印刷风险，逐项标注原文行号。',
      text: [
        '# 周末河岸市集海报（示例）',
        '河岸市集主打旧物交换，现场入口海报面向带孩子逛市集的家庭。',
        '主视觉采用靛蓝与杏黄，两种成品分别为 A2 竖版海报和方形社交配图。',
        '江澜负责周二上午十点前确认摊主名单与入场时间。',
        '林墨负责周三中午前提交两版草图。',
        '纪宁负责周四下午四点前完成印前打样。',
        '插画的印刷授权尚未取得，缺少书面许可时改用团队原创图形。',
      ].join('\n'),
    },
  },
  consulting: {
    title: '咨询公司',
    summary: '访谈 · 数据 · 复核',
    team: {
      departments: ['项目部', '研究部'],
      members: [
        ['罗晞', '项目协调员', 'driver'],
        ['杨帆', '咨询主管', 'analyst'],
        ['许禾', '行业分析师', 'analyst'],
        ['白棠', '数据审核员', 'careful'],
      ],
    },
    order: {
      name: '门店试点复盘（示例）.md',
      goal: '归纳门店试点要点、补访行动与样本风险。注明样本范围、负责人、截止时间和原文行号。',
      text: [
        '# 预约取货试点复盘（示例）',
        '本轮只调研了三家社区店，共收到 42 份有效问卷。',
        '其中 27 名顾客提到缩短排队时间，另有 9 名顾客希望增加夜间取货时间。',
        '许禾负责周二中午前整理三家门店的原始问卷。',
        '白棠负责周三下午五点前核对去重规则和样本数量。',
        '罗晞负责周四上午十点前安排商圈门店的补充访谈。',
        '样本缺少商圈店和未下单顾客，不能据此推算所有门店的需求。',
      ].join('\n'),
    },
  },
  assistant: {
    title: '个人助理团队',
    summary: '日程 · 差旅 · 核对',
    team: {
      departments: ['秘书室', '事务组'],
      members: [
        ['陆遥', '行政助理', 'driver'],
        ['许安', '事务主管', 'driver'],
        ['周岚', '行程规划师', 'analyst'],
        ['黎舟', '行程审核员', 'careful'],
      ],
    },
    order: {
      name: '客户拜访行程（示例）.md',
      goal: '整理拜访行程要点、会前行动和时间风险。注明负责人、各项期限和原文行号，仅供内部核对。',
      text: [
        '# 周五客户拜访（示例）',
        '周五上午十点在海棠路展厅看样，下午两点在河畔园区参加需求会。',
        '两地车程约四十分钟，午间预留三十分钟机动时间。',
        '周岚负责周三下午三点前提交两条转场路线。',
        '陆遥负责周四中午前整理参会名单和演示文件。',
        '黎舟负责周四下午五点前核对访客登记状态和备用会议室。',
        '园区访客通行证尚未确认，如周四仍无回执，保留线上会议方案。',
        '本轮只制作内部行程单，不代订车票，不发送邀请。',
      ].join('\n'),
    },
  },
}

function isTemplate(id: unknown): id is TemplateId {
  return typeof id === 'string' && Object.hasOwn(templates, id)
}
export function validM25(value: unknown, _company: Company): value is M25Data {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    Object.hasOwn(value, 'template') &&
    isTemplate((value as M25Data).template)
  )
}

export function templateTitle(id: TemplateId) {
  return templates[id].title
}
export function templatePreview(id: TemplateId) {
  const entry = templates[id]
  return {
    summary: entry.summary,
    title: entry.order?.name.replace('（示例）.md', ''),
    goal: entry.order?.goal,
    roles:
      entry.team?.members.map(([, role]) => role) ??
      (id === 'content' ? ['CEO 秘书', '内容主管', '内容编辑', '视觉设计师'] : []),
  }
}

export function createFromTemplate(name: string, id: TemplateId): Company {
  if (!isTemplate(id)) throw Error('请选择有效的公司模板。')
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 24 ||
    /[\x00-\x1f\x7f]/.test(name)
  )
    throw Error('公司名称请填写 1 至 24 个字符。')
  const c = makeCompany(name.trim(), id !== 'empty')
  c.m25 = { template: id }
  const { team, title } = templates[id]
  if (!team) return c
  c.depts = [...team.departments]
  const manager = c.staff[1].id
  c.staff = c.staff.map((member, i) => {
    const [name, role, persona] = team.members[i]
    return {
      ...member,
      name,
      role,
      persona,
      dept: c.depts[i === 0 ? 0 : 1],
      boss: i > 1 ? manager : '',
      grade: i === 1 ? (role.endsWith('总监') ? '总监' : '主管') : '专员',
    }
  })
  c.events[0].text = title + '开业，' + c.staff[1].name + '带队，四位成员已就位'
  return c
}

export function firstOrder(c: Company): Order | undefined {
  if (!validM25(c.m25, c)) return
  const order = templates[c.m25.template].order
  return order && { ...order }
}
