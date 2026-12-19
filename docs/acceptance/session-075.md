# 0.75.0 员工会话与本机交付复验

2026-12-19 · [验收总表](README.md) · [M1–M11](M01-M11.md) · [架构总览](../architecture.md) · [分模块回归规范](../../agent.md)

## 两次浏览器下载

A08 在 Chrome 的文件中心载入隔离的审阅示例。关闭比较窗口后打开「让灵感走到首稿」。三版正文中批准的是 V2，标题未改，引用 V1 封面。下载的 PNG 显示「让灵感走到首稿 · 上手指南」，没有使用未批准的 V3 标题。

A12 在独立临时公司输入「明早九点之前，为我们的 Agent 平台准备一篇公众号首发文章。要有真实案例，配一张封面。先给我审核，不要发布。」资料使用上面可核验的内部下载记录。选择案例前确认派工不可用。选择后经过选题会、本地 Pi 派工、初稿、第 3 行批注、改为问题开场、批准 V2 和下载。正文与封面标题均为「正文改了三次，封面该用哪一版？」。另用 M5 缺案例用例验证拒绝虚构材料、要求补出处和更改范围须确认。

| 原始下载内容 | 文件大小 | 核验结果 |
| --- | ---: | --- |
| [M4-批准沿用封面-V1.png](../examples/M4-批准沿用封面-V1.png) | 75,974 B | PNG，1200 × 512，沿用封面 |
| [M5-首单复验正文-V2.md](../examples/M5-首单复验正文-V2.md) | 835 B | 包含内部实测案例和出处 |
| [M5-首单复验封面-V2.png](../examples/M5-首单复验封面-V2.png) | 74,858 B | PNG，1200 × 512，更新标题 |

两个 PNG 均已独立解码并核对标题。副本仅重命名。只读核对临时 SQLite 回执，写稿和返工均完成，编辑沿用同一会话的第 2、3 轮，设计师使用独立会话。没有调用付费模型或向外发布。内测记录不代表外部客户评价。

## 调度和存储

- [值班队列](../architecture/duty-concurrency.md)跳过其他入口占用的员工。四名员工忙碌时，第五名空闲员工可以先工作。排队资料留在 SQLite，释放会话后再领取。
- [主管分项](../architecture/mission-turns.md)原先在成员等待时仍阻塞主管私聊。复现后把占用缩短到每个实际步骤。验证主管先摘录、第 2 轮回复私聊、第 3 轮汇总。停止或分项失败时撤销其余等待操作。
- [会话容量](../architecture/session-capacity.md)覆盖 64 名在职和 512 名离岗员工。已清除任务编号按空间与编号组成主键，迁移后按键查重，避免在快照里反复装载。该表会随清除单数增加，删除空间时级联释放。
- [账本接口](../architecture/ledger-performance.md)在 2 万条合成回执下，完整响应 2,762,815 B，无变化 97 B，单笔补账响应 440 B，单票查询 149 B。无有效基线、待收件编号变化等情况仍需完整同步。浏览器仍持有历史存档。
- 1 万次无变化轮询前后主动回收，JS 堆增加 37,088 B。短时样本不能证明长期运行不会泄漏。进程常驻内存、SQLite 页缓存、磁盘增长和浏览器存档容量仍需持续观察。[封面下载](../architecture/cover-export.md)另行核对链接和临时画布回收。

## 分模块记录

本轮按改动及直接调用关系，逐批执行 58 个产品用例，全部通过。表中每行代表一次独立运行，修复后的复跑只计一次。未做全量回归，其他模块沿用原证据。构建、类型、设计索引和分层校验单独统计。

| 选择依据 | 实际命令 | 通过 |
| --- | --- | ---: |
| 跨入口调度 | `node --test --test-concurrency=1 tests/duty-concurrency.test.mjs` | 9 |
| 员工上下文隔离 | `node --test --test-concurrency=1 tests/unified-sessions.test.mjs` | 4 |
| M3 切换及 M4 示例隔离 | `node --test --test-concurrency=1 --test-name-pattern='切回到期\|服务版审阅示例' tests/local-sessions.test.mjs` | 2 |
| M4 批准版及回调 | `node --test --test-concurrency=1 --test-name-pattern='^M4 (comment directly\|built-in demo)\|^A08 approved cover' tests/interface.test.mjs` | 3 |
| M4 下载生命周期 | `node --test --test-concurrency=1 --test-name-pattern='^M4 ' tests/cover-export.test.mjs` | 2 |
| M5 首单及缺资料 | `node --test --test-concurrency=1 --test-name-pattern='^M5 PRD' tests/interface.test.mjs` | 2 |
| M7 分工与取消 | `node --test --test-concurrency=1 --test-name-pattern='^M7 ' tests/mission-turns.test.mjs` | 4 |
| M11 托管与预算 | `node --test --test-concurrency=1 --test-name-pattern='^M11 ' tests/mission-turns.test.mjs` | 2 |
| M16 账本读写 | `node --expose-gc --test --test-concurrency=1 tests/ledger-performance.test.mjs` | 8 |
| M18 附件画布释放 | `node --test --test-concurrency=1 --test-name-pattern='^M18 ' tests/cover-export.test.mjs` | 1 |
| M30 模型检查和偏好隔离 | `node --test --test-concurrency=1 tests/m30.test.mjs` | 8 |
| M68 容量和迁移 | `node --test --test-concurrency=1 tests/session-capacity.test.mjs` | 5 |
| M72 快照和恢复 | `node --test --test-concurrency=1 --test-name-pattern='快照\|回执仅计\|空间损坏\|恢复\|重启' tests/m72.test.mjs` | 8 |

## 设计工具复验

本轮同时修正模块任务页、离线手册和影响分析中的命令示例。三处均先列候选文件，再按 [agent.md](../../agent.md) 选择单模块场景。以下 5 个用例与产品用例分开计数。

| 检查项 | 实际命令 | 通过 |
| --- | --- | ---: |
| 规格生成和手写文件保护 | `node --test --test-concurrency=1 tests/specs.test.mjs` | 1 |
| 离线手册导航和统计 | `node --test --test-concurrency=1 tests/design-index.test.mjs` | 3 |
| 影响分析与模块索引 | `node --test --test-concurrency=1 --test-name-pattern='模块索引涵盖' tests/architecture.test.mjs` | 1 |
