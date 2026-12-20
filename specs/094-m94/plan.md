# M94 Token 成本、上下文缓存与模型路由优化

[需求](spec.md) · [操作与回退](../../docs/M94.md) · [验收](../../docs/acceptance/M94-M94.md)

## 职责与边界

用户在同一组开馆通知任务上比较路由及前缀缓存策略。质量由 M87 的证据评分给出，预算、授权、工具执行与状态归原有平台。建议只用于人工选型，不改员工默认模型，不从长期记忆复制上下文。仅发送合成材料，禁止把受控用量、缓存提示或录入金额当作供应商实证。

## 入口与依赖

- [命令行](../../scripts/route-evaluation.mjs)接入[路由控制器](../../backend/src/modules/evaluation/route-controller.ts)。路由解析沿用[模型配置](../../backend/src/providers/model-routes.ts)。控制器复用[评测入口](../../backend/src/modules/evaluation/controller.ts)与[临时办公室](../../backend/src/modules/evaluation/adapters/office.ts)。
- [前缀适配器](../../backend/src/modules/evaluation/adapters/cache.ts)装饰[员工模型编解码器](../../backend/src/modules/employees/adapters/decision-model.ts)，只增加可选缓存提示并观测回执。原有[轮次授权](../../backend/src/modules/employees/adapters/models.ts)和[账本](../../backend/src/modules/workforce/application/duty-service.ts)继续逐轮执行。
- [离线输入服务](../../backend/src/modules/evaluation/application/evidence.ts)校验报告和人工登记的实账。[比较规则](../../backend/src/modules/evaluation/domain/comparison.ts)不依赖模型协议或存储。

## 数据与接口

独立报告版本 1，评测集 opening-v1，每次只运行 confirmed、missing、review 中的一项。报告仅含运行及路由编号、启动时间、场景、缓存策略、工作阶段、评分是否通过、失败原因代码、调用数、用量、命中与未知、微美元估价和毫秒耗时。编号绑定配置摘要，密钥和原文不出现在报告里。命令行预览另展示本机别名、来源和单价。M87 报告契约不变。

离线输入上限 64 KiB、72 例、30 秒。每组由路由编号和缓存模式确定，同组每个场景恰好一次，每组覆盖相同场景。实账按运行编号与路由一对一核对，缺少任一例就不计算该组实扣合计或差额。估价仍使用原账本的全量输入价。无新增持久表、索引、定时任务或共享缓存，临时 SQLite 沿用原事务。报告由用户在仓库外保管和清理。

## 关键流程与设计取舍

1. 预览不发请求。每次发送须指定单例、别名、来源、路由编号、隐私、缓存策略、调用及金额限制。按实际端点与价格复核路由，外部接收方需显式允许。每次出站前重查配置与凭据，禁止重定向、自动改用备用模型或重发。
2. 每例独立办公室和适配器。scoped 模式依照合成员工、模型、系统指令和工具目录生成索引，仅保留摘要和随机键，最多 12 项，退出清空。两个合成员工具有固定且不同的名称。每轮仍按本轮授权和最新观察构造请求，不复用回复。供应商服务内部的隔离需独立核实。
3. 读取 prompt_tokens_details.cached_tokens 或 prompt_cache_hit_tokens，冲突、越界、缺失和未取得回执都记未知。明示为零才记已知未命中。比较时按每例是否通过、用量可信度、时限、预算和当前路由过滤，再按用户指定的总估价、实账或耗时排序。建议不会自动触发调用。

## 异常与验证

- A156 同集评测与用量、缓存、账单对照。用[对照和 CLI 测试](../../tests/route-evaluation.test.mjs)核对缺例、重复、账单错配、隐私过滤及已知和未知用量。真实供应商发票与人工录入差异须独立复验。
- A157 隔离上下文缓存与命中观测。用[本机回环与适配器测试](../../tests/route-evaluation.test.mjs)核对跨办公室、员工及前缀变化，确认动态输入不会被旧值覆盖。回环响应只能验证读数。
- A158 预算和隐私约束路由及接收方复核。用[发送边界](../../tests/route-evaluation.test.mjs)和[原评测入口](../../tests/evaluation-service.test.mjs)核对授权、凭据轮换、预算不足和兼容性。取消与超时停止当前工作，未决请求先核账。关闭新入口即可回退，无需恢复业务库。

## 跨协议比较

路由证据绑定所选协议。原生路由使用默认缓存策略，拒绝 Chat 专有的 scoped 缓存参数。没有可信的命中回执时记未知，估算仍按已确认单价。[回归](../../tests/route-evaluation.test.mjs)覆盖两轮 Messages 决策和旧授权失效。
