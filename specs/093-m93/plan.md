# M93 可观测性、内存治理、性能分析与告警

[需求](spec.md) · [操作](../../docs/M93.md) · [验收](../../docs/acceptance/M93-M93.md)

## 职责与边界

管理员可从统一状态定位工单延迟和轮次错误。诊断不参与工具、计费或重试决策，不收集资料正文。业务轮次和采样分别计数。

## 入口与依赖

- [内核端口](../../backend/src/modules/runtime/kernel.ts)接收可选观测函数，[调度器](../../backend/src/modules/employees/application/scheduler.ts)标注转入核账等路径的模型异常。通过[装配](../../backend/src/bootstrap/wiring.ts)连接[监测核心](../../backend/src/infrastructure/observability/monitor.ts)与[采样输出](../../backend/src/bootstrap/diagnostics.ts)。[PostgreSQL 运行组](../../backend/src/bootstrap/postgres-services.ts)独立输出连接状态。
- [员工服务](../../backend/src/modules/employees/runtime.ts)给[状态查询](../../backend/src/modules/employees/application/work-status.ts)提供定位函数。[状态契约](../../backend/src/modules/employees/domain/work-status.ts)至[字段校验](../../frontend/modules/employees/hooks/useWorkStatus.ts)和[工作状态页](../../frontend/modules/employees/views/WorkStatus.tsx)仅增加可选诊断编号。

## 数据与接口

按来源、公司空间、员工和工单生成进程内短编号。启用时为分页版本引入随机代次，重启后旧版条件查询失效。每页最多 50 项，默认不开启。指标只留最近 256 轮、16 条明细和 32 次告警变化。采集不建表或写日志文件，输出流积压时可丢弃诊断行。SQLite 按固定文件列表采样，不扫描目录或业务表。远端磁盘未知，连接池按组报告。

## 关键流程与设计取舍

[监测器](../../docs/architecture/runtime-monitor.md)分别记录等待及含排队总耗时。到阈值告警，低于阈值的八成恢复。每个办公室最多一个非保活采样时钟，上一轮未结束时跳过。关闭时撤销计时并丢弃迟到采样。旧程序忽略诊断参数，移除环境变量并重启即可回退。

## 异常与验证

- A153 [实际装配](../../tests/office-diagnostics.test.mjs)、[状态页](../../tests/work-status-desk.test.mjs)验证诊断标识和业务隔离。
- A154 [指标](../../tests/runtime-monitor.test.mjs)与[短测](../../tests/monitor-soak.test.mjs)验证分位、容量、异常及恢复。
- A155 用[观测工具](../../scripts/monitor-soak.mjs)按[隔离方案](../../docs/architecture/monitor-soak.md)连续采样七天。短测、参数校验和主动中止均不能替代完整趋势。

## 本机复验

迟到的排空或结束样本会标记 `sampleGap`，完整性判断同时检查采样区间、批次、时长、取消和双时钟。短测不计为七天。 [验证记录](../../docs/acceptance/local-follow-up.md)
