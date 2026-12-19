import assert from 'node:assert/strict'
import { test } from 'node:test'
import { list, memoryChoice, memoryDesk, until } from './memory-ui-fixture.mjs'

test('M90 仅在本人清单内检索，更正使用新来源，人工压缩后保留依据，遗忘移除条目', async (t) => {
  const { ui, field, panel, set, press, calls } = await memoryDesk(t)
  await press('查看长期记忆')
  await until(() => panel().includes('暂无已确认'))
  await press('新增记忆')
  await set('记忆标题', '开馆日')
  await set('记忆摘要', '每周五开放。')
  await set('记忆类别', 'preference')
  await press('核对记忆')
  await set('记忆类别', 'organization')
  assert.doesNotMatch(panel(), /确认保存记忆/)
  await press('核对记忆')
  await press('确认保存记忆')
  await until(() => panel().includes('已保存长期记忆'))
  assert.match(panel(), /组织知识 · 开馆日/)
  assert.equal(calls[1].layer, 'organization')
  await set('筛选记忆类别', 'preference')
  assert.match(panel(), /没有匹配/)
  assert.doesNotMatch(panel(), /每周五/)
  await set('筛选记忆类别', 'organization')
  await set('搜索本人记忆', '周三')
  assert.match(panel(), /没有匹配/)
  await set('搜索本人记忆', '周五')
  assert.match(panel(), /每周五/)
  assert.equal(calls.length, 2)

  await press('更正记忆')
  const source = field('更换记忆来源').options[1].value
  await set('更换记忆来源', source)
  await set('记忆摘要', '依据最新公告，调整为每周三开放。')
  await press('核对记忆')
  assert.ok(panel().includes('采用工作单 ' + source))
  await press('确认更正记忆')
  await until(() => panel().includes('已更正长期记忆'))
  assert.doesNotMatch(panel(), /周五/)
  assert.equal(calls[2].source, source)
  assert.equal(field('搜索本人记忆').value, '')
  await set('搜索本人记忆', source.slice(-6))
  await press('压缩记忆')
  assert.equal(field('记忆标题').readOnly, true)
  assert.equal(field('记忆类别').disabled, true)
  assert.ok(!field('更换记忆来源'))
  assert.ok(ui.btn('核对记忆').disabled)
  await set('记忆摘要', '每周三开放。')
  await press('核对记忆')
  assert.match(panel(), /停止.*工作单/)
  await press('确认压缩记忆')
  await until(() => panel().includes('已压缩长期记忆'))
  assert.match(panel(), /组织知识 · 开馆日每周三开放/)
  assert.ok(panel().includes('来自工作单 ' + source))
  assert.equal(calls[3].id, calls[2].id)
  assert.equal(calls[3].compress, true)
  assert.equal(calls[3].source, undefined)
  assert.equal(calls[3].layer, undefined)
  await press('遗忘记忆')
  await press('确认遗忘记忆')
  await until(() => panel().includes('暂无已确认'))
  assert.doesNotMatch(panel(), /每周三/)
  assert.doesNotMatch(JSON.stringify(ui.state()), /每周三|每周五/)
})

test('M90 变更回执若擅改其他记忆的类别，隐藏目录并要求刷新', async (t) => {
  const one = { id: 'a'.repeat(32), title: '样式', text: '默认分栏。', updated: 1 }
  const two = { id: 'b'.repeat(32), title: '时区', text: '使用北京时间。', updated: 2 }
  const { panel, press, set, calls } = await memoryDesk(t, (d) => d.op === 'memory'
    ? list(d, [one, two], 1)
    : list(d, [{ ...one, layer: d.layer }, { ...two, layer: 'organization' }], 2))
  await press('查看长期记忆')
  await until(() => panel().includes('个人摘要 · 样式'))
  await press('更正记忆 样式')
  await set('记忆类别', 'preference')
  await press('核对记忆')
  await press('确认更正记忆')
  await until(() => panel().includes('无法核对本次记忆变更'))
  assert.equal(calls[1].layer, 'preference')
  assert.doesNotMatch(panel(), /默认分栏|使用北京时间/)
})

test('M90 派工按人显示分层目录，错位类别阻止授权，重读后仅提交版本', async (t) => {
  const revision = 'c'.repeat(32)
  const { text, consent, press, memory, tick, orders, queries } =
    await memoryChoice(t, ({ members }, n) => ({
      items: members.map((member, i) => i
        ? { ...member, revision, titles: [] }
        : {
            ...member, revision, titles: ['字号', '值班表'],
            layers: n === 1 ? ['preference'] : ['preference', 'organization'],
          }),
    }))
  await until(() => text().includes('不匹配'))
  assert.ok(consent().disabled)
  assert.doesNotMatch(text(), /值班表/)
  await press('重试读取记忆目录')
  await until(() => memory(0)?.checked)
  assert.match(text(), /用户偏好 · 字号.*组织知识 · 值班表/)
  assert.match(text(), /不会自动共享/)
  await tick(consent())
  await press('授权并派工')
  await until(() => orders.length === 1)
  assert.deepEqual(orders[0].memories, [{ ...queries[1].members[0], revision }])
  assert.doesNotMatch(JSON.stringify(orders[0]), /字号|值班表/)
})

test('M90 另一窗口遗忘后刷新，隐藏已改写的压缩稿并撤销确认', async (t) => {
  const item = {
    id: 'b'.repeat(32), layer: 'organization', title: '开馆日', text: '每周三开放。', updated: 1,
  }
  let forgotten = false
  const { panel, field, press, set, calls } = await memoryDesk(t, (d) =>
    forgotten ? list(d, [], 2) : list(d, [item], 1))
  await press('查看长期记忆')
  await until(() => panel().includes('组织知识 · 开馆日'))
  await press('压缩记忆')
  await set('记忆摘要', '周三开馆')
  await press('核对记忆')
  assert.match(panel(), /确认压缩记忆/)
  forgotten = true
  await press('刷新长期记忆')
  await until(() => panel().includes('目录已变化'))
  assert.equal(field('记忆摘要').value, '')
  assert.doesNotMatch(panel(), /周三|确认压缩记忆/)
  assert.deepEqual(calls.map((d) => d.op), ['memory', 'memory'])
})
