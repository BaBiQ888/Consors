# M26 工作复盘 · 技术设计

## 职责与边界

汇总工作单和文章项目的既有证据，回看分工、修改与交付。待验收成果允许回放，意见和清单只能绑定实际批准的版本。回放过程不生成新内容或执行任务。

## 入口与依赖

[RetrospectivePanel.tsx](../../frontend/modules/projects/views/RetrospectivePanel.tsx) 接收任务或项目编号。团队信息取自 M13 [协作记录](../../shared/domain/collaboration/teamwork.ts)，会议只选 M16 中决议指向该单的议题，文章批准版按 [review.ts](../../shared/domain/projects/review.ts) 解析。转交目标为 M15 知识库和 M27 部门流程。

## 数据与接口

[retrospective.ts](../../shared/domain/projects/retrospective.ts) 的 deliveries 枚举 Delivery，replay 汇集事件、成员与返工次数，changes 比较正文和来源版本。record 向 Company.m26.entries 追加 Recap，按来源类型、编号和验收轮次定位，每公司至多 300 份。

## 关键流程与设计取舍

优先使用保存的协作步骤，日志轮转后回退到交付回执。文章同时展示后续稿与历史批准记录。重新批准旧稿时恢复该版最新清单，用全项目最近复盘编号拒绝过期保存。transfer 按去向生成预览，流程只接收名称和步骤，知识库可带改进意见，确认转交后仍须在目标页保存。

## 异常与验证

提交时重查批准状态、本版轮次和最近复盘编号，阻止旧页重复保存。[m26.test.mjs](../../tests/m26.test.mjs) 验证批准 V2 后仍有 V3、会议关联、日志轮转、逐行对比和转交范围。

### 助手查询和复盘

交付清单标明页码、是否还有下一页、已验收版本和工作单所属部门。工作单接受复盘清单编号或本机任务材料编号，取当前公司内的同一份实际交付。记录前仍核对版本和上一次复盘编号。下载带上意见，转部门流程仅取清单。
