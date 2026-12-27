# M34 长期记忆 · 技术设计

## 职责与边界

把已验收工作的经验转为员工可审阅、可检索的记录。候选未经确认不入库，个人经验不得转交。记忆库保留在本机当前公司，导出、历史副本和跨设备快照不携带。

## 入口与依赖

[MemoryPanel.tsx](../../frontend/modules/knowledge/views/MemoryPanel.tsx) 接受 M26 [工作复盘](../../shared/domain/projects/retrospective.ts) 的来源编号。M17 [人事管理](../../shared/domain/office/talent.ts) 在员工离岗时停用私人条目。共享内容可转入 M13 协作或汇集 M36 网页资料的[调研交付](../../frontend/modules/knowledge/application/research.ts)，执行仍需另行授权。

## 数据与接口

[memory.ts](../../shared/domain/knowledge/memory.ts) 的 M34Data 记录公司编号、Memory 条目及被忽略的来源键。suggestions 按负责人、验收版本和原文行号提取候选，remember 复查来源并保存。每公司上限 160 条，修订会替换编号。

## 关键流程与设计取舍

recall 先检查在职状态、原文核查权限、范围、停用与到期时间，再按关键词和中文相邻字对排序。memoryMaterial 在转交时重新查验至多五条共享记忆，只提供标题和引文。retire 遗忘时移除正文，保留来源键以避免重新推荐。

## 异常与验证

旧选择、跨公司、过期和撤权都应阻断转交，已写入报告的内容仍由报告保管。[m34.test.mjs](../../tests/m34.test.mjs) 核对候选真实性、离岗复职、范围变更、本机重载和导出隔离。

### 对话中的候选

用户只提取候选时，返回候选编号和分类，不写入经验。采纳将稿件来源、摘句、适用范围和有效期提交本人核准，忽略则确认后仅记录来源标记。尚未核准的候选不能进入检索和新单。两个决定都要核对当前公司、员工与来源版本。
