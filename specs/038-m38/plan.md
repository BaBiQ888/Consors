# M38 混合检索 · 技术设计

## 职责与边界

在当前员工可见范围内寻找原文，展示排名依据与行列位置。限定范围的知识可由有权员工回看，仅全公司范围的选中摘录能够转交或进入可选的本机向量批次。

## 入口与依赖

[RetrievalPanel.tsx](../../frontend/modules/knowledge/views/RetrievalPanel.tsx) 负责检索、对照原文及两类独立确认。复用 M15 [library.ts](../../shared/domain/knowledge/library.ts) 的 `reader`、`allowedFor`、`chunks` 和 `lexical`，可将摘录送往 M39 代码沙箱。

## 数据与接口

[retrieval.ts](../../frontend/modules/knowledge/application/retrieval.ts) 的 `hybrid` 返回 `Hybrid`，包含 `Ranked` 命中项和各路计数。`prepareBatch` 生成 `Batch`，含脱敏问题及至多 24 个候选。服务端 [embeddings.ts](../../backend/src/modules/tools/embeddings.ts) 的 `handleEmbeddings` 仅对配置的本机回环服务发送经预览确认的输入。

## 关键流程与设计取舍

先按权限过滤，再计算 BM25 和概念向量余弦分。按名次融合、字面匹配加权，再去除相同片段与重叠窗口，最多显示六条。`current` 校验内存中绑定的公司、员工和可见资料，`handoff` 转交前重新核实摘录位置。

## 异常与验证

修订、撤权或切换员工会使旧结果失效。向量不可用时保留本地结果。[m38.test.mjs](../../tests/m38.test.mjs) 覆盖权限变化、迟到回包、索引位置及受控回环请求。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
