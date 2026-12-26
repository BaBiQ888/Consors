import { action, change, type BusinessModule } from './contracts'
import { byName, inspect } from '../companyTools'
import { flag, positive } from './projectSupport'
import { approval, appendCompany, currentWorkspace, key, pick } from './orgSupport'
import { localDay } from '../../../../../shared/domain/organization/finance'
import { availability, priorTemplates, products, reviewTemplate } from '../../../../../shared/domain/organization/marketplace'
import { cards, cardKey, story, saveLife, preferences, temperaments, corners, drinks, interact, bonds, reward } from '../../../../../shared/domain/office/social'
import { addFloor, beginFloorVisit, decorate, endFloorVisit, facilities, fitRoom, removeTop, renameFloor, themes, visiting, type Facility } from '../../../../../shared/domain/office/expansion'
import { createFromTemplate, firstOrder, templateIds, templatePreview, templateTitle } from '../../../../../shared/domain/office/industries'
import { freeSeats, train } from '../../../../../shared/domain/office/talent'
import { personalities } from '../../../../../shared/domain/office/people'
import type { Company } from '../../../../../shared/domain/office/model'
import { retrieve, cite } from '../../../../../shared/domain/knowledge/library'

const life: BusinessModule = {
  id: 20, name: '员工生活', actions: {
    calendar: action('员工生活偏好、关系、今日生日节日和日常场景、最近十次互动', 'name', ({ c }, { name }) => {
      const person = byName(c, name)
      const history = c.m20?.memories ?? []
      const day = localDay(Date.now())
      return { observation: { day, profile: preferences(c, person),
        today: cards(c, person, day).map(card => ({ scene: card.scene, title: story(card).title,
          done: history.some(m => cardKey(m) === cardKey(card)) })),
        bonds: bonds(c, person.id).map(({ s, work, visits, points }) => ({ name: s.name, work, visits, points })),
        history: history.filter(m => m.staff === person.id || m.peer === person.id).slice(0, 10)
          .map(m => ({ day: m.day, scene: m.scene, choice: m.choice, ...reward(m) })) } }
    }),
    preferences: action('修改生日 MM-DD 或 clear，风格 auto/sunny/maker/calm/quiet，饮料桂花茶/拿铁/热可可/柠檬水，地点窗边/茶水间/宠物区/书架旁',
      'name birthday? style? drink? corner?', ({ c, draft }, { name, birthday, style, drink, corner }) => {
        if (!birthday && !style && !drink && !corner) throw Error('请指定要更新的偏好。')
        const p = preferences(c, byName(c, name))
        const next = { ...p, birthday: birthday === 'clear' ? '' : birthday ?? p.birthday,
          style: style === 'auto' ? 'auto' as const : style ? key(temperaments, style) : p.style,
          drink: drink ? pick(drinks, drink) : p.drink, corner: corner ? pick(corners, corner) : p.corner }
        saveLife(c, next)
        return change(draft, name + ' · 更新生活偏好', [next.birthday || '无生日', next.style, next.drink, next.corner], undefined, 'local')
      }),
    interact: action('按今日场景互动。choice 选 together 或 note，可邀请一位同事 peer', 'name scene choice peer?',
      ({ c, draft }, { name, scene, peer, choice }) => {
        const now = Date.now()
        const card = cards(c, byName(c, name), localDay(now)).find(row => row.scene === scene)
        if (!card) throw Error('今日没有此活动，请重新查询。')
        const memory = interact(c, card, peer ? byName(c, peer).id : '', pick(['together', 'note'] as const, choice), now)
        return { ...change(draft, name + ' · ' + story(card).title + ' · ' + (peer ?? 'CEO') + ' · ' + choice, [],
          { staged: true, ...reward(memory) }, 'local'), verify: async () => {
          if (localDay(Date.now()) !== card.day) throw Error('日期已变化，请重新查询。')
        } }
      }),
  },
}

function visitor(c: Company, name: string, kind: Facility) {
  const person = byName(c, name)
  const at = visiting(c, person.id)
  if (!at || c.m21?.floors[at.level - 2].rooms[at.slot].kind !== kind)
    throw Error(name + ' 尚未登记到 ' + facilities[kind].title)
  return person
}

const slot = (room: string) => 'ABCD'.indexOf(pick(['A', 'B', 'C', 'D'], room))
const floors: BusinessModule = {
  id: 21, name: '公司扩张', scope: 'add 启用并命名办公楼层、remove 关闭楼层、decorate 楼层装修、fit 设置房间用途、visit 到访登记、train 培训来访员工、图书馆检索、机房权限查询', actions: {
    list: action('查询装修主题、楼层、房间及访客', '', ({ c }) => ({ observation: {
      themes: Object.entries(themes).map(([id, t]) => ({ id, name: t.name })), ground: c.m21?.ground ?? 'oak',
      floors: c.m21?.floors.map((f, i) => ({ level: i + 2, name: f.name, theme: f.theme, rooms: f.rooms.map(
        (r, j) => ({ room: 'ABCD'[j], kind: r.kind, visitors: r.visitors.map(id => c.staff.find(s => s.id === id)?.name) })) })) ?? [],
    } })),
    add: action('启用下一楼层并可指定楼层名 name。无需创建组织部门。', 'name?', ({ c, draft }, { name }) => {
      const level = addFloor(c)
      if (name) renameFloor(c, level, name)
      return change(draft, '启用 ' + level + 'F ' + (name ?? ''), [], { staged: true, level }, 'local')
    }),
    rename: action('重命名楼层', 'level name', ({ c, draft }, { level, name }) => {
      renameFloor(c, positive(level, 8), name)
      return change(draft, level + 'F 改名 · ' + name, [], undefined, 'local')
    }),
    decorate: action('分层装修 oak 暖木、tea 茶山、sea 潮汐、rose 陶土', 'level theme', ({ c, draft }, { level, theme }) => {
      decorate(c, positive(level, 8), key(themes, theme))
      return change(draft, level + 'F 装修 · ' + theme, [], undefined, 'local')
    }),
    fit: action('改变房间用途。level 是二楼及以上的楼层号。room 按位置依次为 A/B/C/D。kind 可选 training 培训室、library 图书馆、server 机房、empty 待规划', 'level room kind', ({ c, draft }, a) => {
      fitRoom(c, positive(a.level, 8), slot(a.room), key(facilities, a.kind))
      return change(draft, a.level + 'F ' + a.room + ' 用途 · ' + a.kind, [], undefined, 'local')
    }),
    remove: action('关闭无访客的顶层', 'level', ({ c, draft }, { level }) => {
      removeTop(c, positive(level, 8))
      // The floor's name, theme and rooms are dropped.
      return change(draft, '关闭楼层 ' + level + 'F', [], undefined, 'delete')
    }),
    visit: action('登记员工到访。level 是二楼及以上的楼层号，根据 list 中的 kind 与房间用途核对 room，按位置依次为 A/B/C/D。', 'level room name', ({ c, draft }, { level, room, name }) => {
      beginFloorVisit(c, positive(level, 8), slot(room), byName(c, name).id)
      return change(draft, name + ' 到访 ' + level + 'F ' + room, [], undefined, 'local')
    }),
    leave: action('结束来访', 'name', ({ c, draft }, { name }) => {
      const id = byName(c, name).id
      if (!visiting(c, id)) throw Error('员工未在楼上。')
      endFloorVisit(c, id)
      return change(draft, name + ' 结束楼上来访', [], undefined, 'local')
    }),
    train: action('只为正在培训室的员工培训，style 可选 analyst 分析、careful 谨慎、driver 执行、inventive 创意。房间改造请用 fit。', 'name style', ({ c, draft }, { name, style }) => {
      train(c, visitor(c, name, 'training').id, key(personalities, style))
      return change(draft, name + ' · 培训 ' + style, [], undefined, 'local')
    }),
    search: action('图书馆来访员工按权限检索，正文只给本人核对', 'name query', ({ c }, { name, query }) => {
      const hits = retrieve(c, visitor(c, name, 'library').id, query).hits.slice(0, 2)
      return hits.length ? approval([name + ' · 图书馆检索', ...hits.map(hit => cite(hit) + '\n' + hit.text)],
        async () => '已核对图书馆摘录 ' + hits.length + ' 条', 'read') : { observation: { hits: 0 } }
    }),
    tools: action('机房来访员工可用模型和工具', 'name', ({ c, draft, ports }, { name }) => ({
      observation: inspect(draft, visitor(c, name, 'server'), ports.models),
    })),
  },
}

const market: BusinessModule = {
  id: 24, name: '员工与技能', scope: '商店与模板录用', actions: {
    list: action('查询候选员工、技能模板、可用性、工位和最近使用记录', '', ({ c }) => ({ observation: {
      templates: Object.entries(products).map(([sku, { name, about, kind }]) => ({
        sku, name, about, kind, reason: availability(c, key(products, sku)).reason })),
      freeSeats: freeSeats(c).map(item => item.id), history: priorTemplates(c).slice(-20),
    } })),
    hire: action('按商店模板录用。只需 sku。未指定时沿用模板姓名、公司首个部门、首个空工位及默认评价 3 分。无空工位时可省略 seat，在现有空间增设工位。仅用户明确同意扩建时使用 expand=yes', 'sku name? department? seat? rating? expand?',
      ({ c, draft }, a) => {
        const sku = key(products, a.sku)
        const item = products[sku]
        if (item.kind !== 'staff') throw Error('请指定员工模板。')
        const expand = flag(a.expand)
        const name = a.name ?? item.name
        const dept = a.department ?? (c.depts[0] || '总经办')
        const rating = positive(a.rating ?? '3', 5)
        const seat = a.seat ?? (expand ? '' : freeSeats(c)[0]?.id ?? '')
        reviewTemplate(c, sku).apply(c, true, { name, dept, rating, expand, seat })
        return change(draft, '录用 ' + name + ' · ' + dept + ' · ' + item.role,
          ['面试评价 ' + rating + '/5', expand ? '向南扩建并增设工位' : seat || '增设工位', '默认不启用模型'], undefined, 'local')
      }),
    install: action('预览及安装技能模板，不自动授权', 'sku', ({ c, draft }, a) => {
      const sku = key(products, a.sku)
      const item = products[sku]
      if (item.kind !== 'skill') throw Error('请指定技能模板。')
      reviewTemplate(c, sku).apply(c, true)
      // Installing a skill widens what employees can be granted.
      return change(draft, '安装技能 ' + item.name, [item.body], undefined, 'authority')
    }),
  },
}

const industry: BusinessModule = {
  id: 25, name: '行业模板',
  scope: '创建独立本机公司用 create，name 为公司名，template 为模板编号（' +
    templateIds.map(id => templateTitle(id) + '=' + id).join('、') + '）。switch 用本机公司完整名称 name，保留同步站登录，单独确认后切换工作区。切换云端企业组织另见企业组织模块', actions: {
    list: action('查询行业模板岗位、首单及当前公司示例草稿', '', ({ c }) => ({ observation: {
      templates: templateIds.map(id => ({ id, label: templateTitle(id), ...templatePreview(id) })), example: firstOrder(c),
    } })),
    switch: action('按完整名称单独切换本机公司，后续操作需用新公司的会话', 'name', ({ c, ports, draft }, { name }) => {
      if (draft.assignment || draft.changes.length) throw Error('请单独确认公司切换。')
      const workspace = currentWorkspace(ports, c.id)
      if (!workspace.switchTo) throw Error('当前会话无法切换公司。')
      const target = () => {
        const matches = currentWorkspace(ports, c.id).current().companies.filter(company => company.name === name)
        if (matches.length !== 1 || matches[0].id === c.id) throw Error('请提供唯一的其他本机公司名称。')
        return matches[0]
      }
      const id = target().id
      // No effect: the session then acts as another company. The owner is asked.
      return approval(['从 ' + c.name + ' 切换到 ' + name, '确认后离开本会话，后续请求按新的公司身份执行。'], async () => {
        const next = target()
        if (next.id !== id || !workspace.switchTo?.(next) || workspace.current().active !== id)
          throw Error('目标公司已变化或切换未确认。')
        return '已进入 ' + name
      })
    }),
    create: action('按模板创建独立本机公司，保留当前会话公司，不派发示例', 'name template', ({ c, ports }, a) => {
      currentWorkspace(ports, c.id)
      const id = pick(templateIds, a.template)
      const next = createFromTemplate(a.name, id)
      // No effect: this adds another company to the save, outside this company's records.
      return approval(['新建公司 · ' + next.name, templateTitle(id), templatePreview(id).summary], async () => {
        appendCompany(ports, c.id, next)
        return '已新建 ' + next.name + '，当前公司未切换。'
      })
    }),
  },
}

export const orgOffice = [life, floors, market, industry]
