# M36 网页调研 · 技术设计

## 职责与边界

围绕目标挑选静态页面的可核对原文，为简报和演示提供来源。行号对应提取后的页面副本，无法证明网页陈述真实。示例和公开页面不能混合收集，面板卸载时清除临时内容。

## 入口与依赖

[WebResearchPanel.tsx](../../frontend/modules/knowledge/views/WebResearchPanel.tsx) 管理地址预览、返回历史及收集清单。可转给 M13 团队协作，或经 [research.ts](../../frontend/modules/knowledge/application/research.ts) 的 `research` 生成 M18 可编辑材料。M45 复用本模块的地址校验与读取服务。

## 数据与接口

[webResearch.ts](../../frontend/modules/knowledge/application/webResearch.ts) 的 `parsePage` 将 `Snapshot` 转成 `Page`，只保留文本、链接和搜索入口。`excerpt` 将选行存为 `ResearchSource`，`formatResearch` 与 `parseResearch` 约定来源序号、标题、网址及原始行号。

## 关键流程与设计取舍

搜索与点开公开链接均先预览目标，再逐次确认。[research.ts](../../backend/src/modules/tools/research.ts) 的 `handleBrowser` 复核站点、解析地址并绑定公开 IPv4，拒绝跳转。页面在分离的模板中解析。`selectRows` 按目标词匹配，每页最多选八行，同网址更新已有摘录。最多转交六份来源。

## 异常与验证

拒绝过大响应和地址不符的回包。[m36.test.mjs](../../tests/m36.test.mjs) 使用受控 DNS 和回环 HTTP 验证请求边界，[research.test.mjs](../../tests/research.test.mjs) 核对资料到文件的离线交付。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

纯文本页面缺少标题，沿链接打开时沿用经解析的链接标题，保留实际 URL、原文和行号。直接访问仍使用主机名。快照目录与调研交付相互提供字段说明，读写和清空均由本次工具决定。
