import { readFileSync, writeFileSync } from 'node:fs'
import { api, graph } from './architecture.mjs'
import { isEntry } from './is-entry.mjs'

const target = new URL('../docs/architecture/modules.md', import.meta.url)
const boundaries = [
  ['frontend/app', '前端 · 应用外壳', '组装页面、路由、公司切换、提交失败后的恢复。'],
  [
    'frontend/modules',
    '前端 · 业务模块',
    '办公室、员工、协作、项目、平台、知识、工具、组织和质量。',
  ],
  ['frontend/infrastructure', '前端 · 传输', '发起获准的请求，处理会话切换、取消和迟到回执。'],
  ['frontend', '前端 · 宿主与通用逻辑', '托管页面、限制转发路径，组织通用事件和演练。'],
  ['backend/src/http', '后端 · 协议', '校验来源、身份、请求体、路由和响应。'],
  ['backend/src/modules/runtime', '后端 · 统一运行时', '命令分发、执行权、版本与回执核对。'],
  ['backend/src/modules/evaluation', '后端 · 行为评测', '以隔离工作单运行受控和已授权模型，核对证据与用量并生成脱敏报告。'],
  ['backend/src/modules/employees', '后端 · 员工', '成员授权、决策互斥、委派、工具、异步回执及恢复。'],
  ['backend/src/modules/workforce', '后端 · 值班', '值班任务、团队、日程、计量和共用账本。'],
  ['backend/src/modules/organization', '后端 · 组织', '组织权限、同步、租约、订阅和支付通知。'],
  ['backend/src/modules/tools', '后端 · 工具', '连接器、桌面、工作区、浏览器和运行环境。'],
  ['backend/src/infrastructure', '后端 · 存储和资源接口', '数据库连接、版本、调度队列、检索与临时对象。'],
  ['backend', '后端 · 启动与用例装配', '资源生命周期、用例分派及模型适配。'],
  ['shared/contracts', '共享 · 契约', '路径、公开会话、材料、运行记录与引用。'],
  ['shared/domain', '共享 · 业务规则', '状态转换、约束、输入校验和可注入的决策逻辑。'],
  ['shared/application', '共享 · 执行', '组合规则、交接、回执和任务执行。'],
  ['shared/adapters', '共享 · 框架适配', '转换框架事件、工具回执与取消，保留平台的授权和步骤边界。'],
  ['shared', '共享 · SDK 与样例', '插件格式与演练数据。'],
  ['sdk', '开放平台 · 客户端', '封装 v1 请求、订阅、中止和错误，与平台内部模块隔离。'],
  ['examples', '开放平台 · 独立示例', '从应用侧调用 SDK，展示人工确认和单项观察。'],
]
export function moduleMap(catalog) {
  const { paths, edges, reverse, runtimeEdges } = graph()
  const layers = boundaries.map(([dir, label, description]) => ({
    dir,
    label,
    description,
    files: [],
  }))
  const files = {}
  for (const file of paths) {
    const layer = layers.findIndex((l) => file.startsWith(l.dir + '/'))
    if (layer < 0) throw Error('缺少分层 ' + file)
    layers[layer].files.push(file)
    files[file] = {
      layer,
      imports: [...edges.get(file)].sort(),
      runtime: [...runtimeEdges.get(file)].sort(),
      callers: [...(reverse.get(file) || [])].sort(),
      modules: Object.keys(catalog.modules).filter((id) =>
        catalog.modules[id].files.includes(file),
      ),
    }
  }
  return { layers, files, routes: api }
}
const link = (f) => '[' + f + '](../../' + f + ')'
export function indexText(catalog) {
  const { layers, files } = moduleMap(catalog)
  const lines = [
    '<!-- 由 npm run architecture 生成 -->',
    '# 业务分层与依赖索引',
    '[架构决策](../architecture.md) · [设计总表](../../specs/README.md)',
    '共 ' +
      Object.keys(files).length +
      ' 个源文件。表中的依赖包含静态导入、明确路径的动态导入和类型引用。当前端或服务注入函数、通过网络通信、收发事件时，请同时看模块设计。点击文件可进源码，使用 npm run impact -- 跟随文件路径查受影响的设计和回归。',
  ]
  for (const { label, description, files: members } of layers) {
    const table = ['| 源文件 | 直接依赖 / 被引用 | 设计引用 |', '| --- | ---: | --- |']
    for (const f of members) {
      const { imports, callers, modules } = files[f]
      table.push(
        '| ' +
          link(f) +
          ' | ' +
          imports.length +
          ' / ' +
          callers.length +
          ' | ' +
          (modules
            .map((id) => '[' + id + '](../../' + catalog.modules[id].folder + 'plan.md)')
            .join('、') || '—') +
          ' |',
      )
    }
    lines.push('## ' + label + ' · ' + members.length, description, table.join('\n'))
  }
  return lines.join('\n\n') + '\n'
}
if (isEntry(import.meta.url)) {
  const data = JSON.parse(readFileSync(new URL('../specs/catalog.json', import.meta.url), 'utf8'))
  const md = indexText(data)
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== md)
      throw Error('依赖索引已过期，运行 npm run architecture')
    console.log('代码依赖索引与当前模块一致')
  } else writeFileSync(target, md)
}
