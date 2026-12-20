# 目标项目与派工授权复验

[项目操作](../guides/projects.md#核对预算和交接) · [本单记忆和经验](../M81.md#只给本单开放记忆和经验) · [交接设计](../../specs/003-m03/plan.md) · [预算归集](../../specs/005-m05/plan.md)

## 分模块结果

一次只运行一行。用临时公司、受控模型回执、进程内服务和临时存储检验业务行为。

| 单模块命令 | 已核对 |
| --- | --- |
| `npm run test:module -- tests/project.test.mjs '目标项目'` | 旧项目兼容、日期与总长度、交接版本、文件归属与存档校验 |
| `npm run test:module -- tests/entry-chat.test.mjs` | 截止日期与验收条件进入目标，设置两次额度后用尽，待验收时禁止交接和归档，另存后交接保留原作者，归档和恢复不派工 |
| `npm run test:module -- tests/delivery-outcome.test.mjs` | 同项目跨单、补料和返工共用上限，普通团队单独记账 |
| `npm run test:module -- tests/entry-client.test.mjs` | 项目查询范围、结果校验、旧服务兼容边界 |
| `npm run test:module -- tests/entry-consent.test.mjs` | 默认关闭，明确选择才读目录，提交本人引用，换人和刷新撤销，周期计划独立 |
| `npm run test:module -- tests/memory-choice.test.mjs` | 员工后台原有记忆选择和撤权 |
| `npm run test:module -- tests/memory-commands.test.mjs '本人管理清单\|版本加入授权指纹\|同事撤回本人目录'` | 身份隔离、版本变更与同事撤回目录后停止工作 |
| `npm run test:module -- tests/entry-team.test.mjs '团队从原入口邀请'` | 受邀人同意后才读取资料，采用不重复计费 |
| `npm run test:module -- tests/duty.test.mjs 'company and project reservations'` | 公司与项目额度同时约束预留 |
| `npm run test:module -- tests/continuation.test.mjs '受控决策只得到补料标记\|重启拒绝丢失'` | 补料信息范围与恢复校验 |
| `npm run test:module -- tests/delivery-review.test.mjs '同稿竞争\|损坏的版本链'` | 验收竞争与返工链校验 |
| `npm run test:module -- tests/work-status-desk.test.mjs '工作状态拒绝'` | 状态查询异常处理 |

## 独立服务与限制

旧进程能读普通工作状态，但带 `attention: true` 的待办查询返回 HTTP 400。重新构建并在原服务目录重启后，使用隔离的公司和项目编号分别查询普通状态、工作待办和项目交接，直连 API 和通过工作台访问时三项均返回 HTTP 200。交接返回空清单，未发起模型工作。旧服务如果未返回匹配的项目预算编号，新页面会阻止目标项目派工。

本次没有核验真实供应商费用、跨设备并发交接或 PostgreSQL 运行环境。交接在确认时再次读取服务状态，随后更新本地存档，两步之间没有跨存储事务。已登记的历史费用保留原归属。

## 回退

停止新派工，核对运行中、待核账和待验收工作，备份公司存档与服务数据。需要回退时一并回退页面和服务，重建并在原目录重启。旧版未必能识别新项目字段和续单预算，请先用备份副本核对兼容性，保留新版数据和账本。
