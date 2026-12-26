# M15 企业知识库 · 技术设计

## 职责与边界

公司独立保存已确认的原文。员工依资料授权检索，CEO 可修订正文、撤销或移除资料。已转出的副本归接收模块管理，撤销只阻止后续取用。

## 入口与依赖

[LibraryPanel.tsx](../../frontend/modules/knowledge/views/LibraryPanel.tsx) 支持手写、导入和从文件中心选材。M8 [agent.ts](../../shared/domain/employees/agent.ts) 检查员工原文核查和模型写稿权限。M21 图书馆复用 retrieve，M38 复用 lexical。

## 数据与接口

[library.ts](../../shared/domain/knowledge/library.ts) 的 Entry 按 Audience 指定全公司、部门或个人。remember 保存副本，updateText 生成新编号并停用旧版，reviseAccess 调整权限。Search 绑定公司与检索人，Excerpt 保留资料编号、行、列和原文。

## 关键流程与设计取舍

先过滤权限，再由 chunks 分出保留行列的重叠片段，并按可见语料计算 BM25。最多保留六处摘引。打开原文时定位并标出命中片段，转交和模型问答只使用勾选的片段。evidence 复核当前权限、位置和文字。

## 异常与验证

权限改变时隐藏旧结果，停用后才可永久移除。模型答复须附有效编号。[m15.test.mjs](../../tests/m15.test.mjs) 验证跨公司、调岗、原文定位、撤权及迟到答复。

[管理页](../../frontend/modules/knowledge/views/ServerLibrary.tsx)在独立标签挂载，切换公司或离开时中止请求并丢弃凭据。浏览器台账不参与服务端授权。见[M98](../098-m98/plan.md)。

助手通过目录按标题查询资料编号、读者及停用状态。员工按关键词检索只返回命中位置和序号。另存问答时核对同一会话、员工、关键词和所选的当前引文，保持原授权、时效和全公司可读限制。线上验收比较存档中的回答和实际收到的引文。
