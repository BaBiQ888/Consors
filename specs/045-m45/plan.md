# M45 浏览器助手 · 技术设计

## 职责与边界

在静态副本中按目标填写公开查询、推荐同源链接和提取选行。站点的脚本、隐藏字段及预填内容不参与执行。网络读取、提交、下载与转交分别由用户确认。

## 入口与依赖

[BrowserPanel.tsx](../../frontend/modules/tools/views/BrowserPanel.tsx) 负责步骤推进和预览失效。复用 M36 的 [webResearch.ts](../../frontend/modules/knowledge/application/webResearch.ts) 及本机读取网关。选中表格可转给 M44 核算，带列名的行摘录可送往 M43。M47 按运行号关联后续操作。

## 数据与接口

[browser.ts](../../frontend/modules/tools/application/browser.ts) 中 `inspect` 从 `Snapshot` 提取 `View`，其中包含 `Form`、`Link`、`Table` 与正文。`inputs` 按目标填充字段，`submission` 重建同源 GET 地址，`next` 给出下一项 `Step`，`extract` 生成预览和交付共用的 `Output`。

## 关键流程与设计取舍

目标驱动导航最多考察六页，多个同分候选交给用户选择。下拉查询只匹配明确搜索词，不能用目标中碰巧出现的选项标题代填。正文保留副本行号，表格按源行序导出。CSV 对疑似公式前置单引号，保留 M44 支持的纯负整数以便核算。编辑目标或选行使预览失效。

## 异常与验证

停止、存档过期或回执地址不匹配时丢弃结果。[m45.test.mjs](../../tests/m45.test.mjs) 覆盖受控查询、选行及公式防护，[automation.test.mjs](../../tests/automation.test.mjs) 验证转交后的核算与追踪。

## 跨层回归

- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

静态快照查询失败时提示先核对历史编号，不盲目重新访问。按目标推荐表格、查看表单与实际提交使用独立操作。线上验收通过隔离 HTTPS 站点核对文本与浏览器侧保存的文档，不依赖公开站点的内容稳定性。

只有一个搜索字段的公开 GET 表单可传单个 query。与 goal、values 互斥，仍使用同一字段校验、隐私过滤、同源检查和地址预览。多个字段继续使用原有方式。
