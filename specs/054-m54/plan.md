# M54 企业记忆 · 技术设计

## 职责与边界

员工跨任务检索个人资料和可读的知识库引用。检索与排序留在本机，正式记忆只转交本人选中的依据。演练全文选项仅用于虚构样例。

## 入口与依赖

[MemoryStorePanel.tsx](../../frontend/modules/knowledge/views/MemoryStorePanel.tsx) 可临时检索 M38 转来的摘录，或保存个人资料与 M15 文档引用。读取前用 [library.ts](../../shared/domain/knowledge/library.ts) 核查员工和文档权限，选择结果后转给 M53。

## 数据与接口

[memoryStore.ts](../../frontend/modules/knowledge/application/memoryStore.ts) 中 MemoryRecord 按公司和员工划分。indexMemoryStore 建索引，readMemoryStore 和 writeMemoryStore 校验本地记录。resolveMemoryStore 将当前有效来源还原为 MemoryEvidence，queryMemoryStore 返回带得分、匹配原因与行号的 MemoryHit。

## 关键流程与设计取舍

先排除过期、撤权与原文版本不符的资料，随后比较词组特征或同空间同维度向量，并沿明确实体关系扩展一跳。转交前重读存档和权限，packMemoryHits 核对命中行的编号、名称和文字，按原序拼接。

## 异常与验证

来源变化时要求重新召回，存储损坏或冲突时不覆盖已有记录。[m54.test.mjs](../../tests/m54.test.mjs) 验证员工隔离、关系检索、向量维度、过期和撤权后阻止转交。

助手将只返回排名、行号和得分的临时检索与写入本机的员工索引分开提供。检索已有条目时用实时命中编号。撤回后再次查询必须保留索引、清空内容，原文只能按当前授权核对。
