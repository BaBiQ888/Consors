# 短任务框架边界

## 范围与入口

M2 单人摘编或写稿、M6 核查、M7 本地分项和 M8 单步工具决策沿用 [runPi](../../shared/domain/employees/pi.ts)。[浏览器](../../frontend/modules/employees/application/pi.ts)和[值班执行](../../shared/application/execution.ts)仍负责注入生成器。[M7 分项](../../shared/domain/employees/runMission.ts)继续复用同一个入口。员工会话、尝试编号、计费和重试由上层维护。一次调用创建的框架对象只活到本次短任务退出。

常规任务先读取授权资料，再交付。核查和单步工具任务中间多一次选择与执行，实际选择可根据资料变化。最多请求一次模型，根据信息不足返回补料。需要同事协商、外部工具或持续判断时，用户另行授权[自主工作单](../../backend/src/modules/employees/runtime.ts)。替换驱动不会自动把已有私聊、项目或群聊迁入新流程。

## 接口与状态

[StepDriver v1](../../shared/contracts/runtime/step-driver.ts) 限可信进程内适配器使用。保留单参数调用和默认 [Pi 适配器](../../shared/adapters/pi.ts)，也可向 `runPi(job, driver)` 传入替代实现。驱动拿到名称、要求、信号、裁剪后的工具说明和两个回调。工具执行成功时返回本任务的授权文本，驱动不得外发或留存。模型请求、完整员工配置、授权对象和公司状态由平台保管。

1. 框架调用 `next()`，平台在等待模型前关闭下一步入口。每次只返回一个动作或终态。
2. 动作由 `invoke` 核对编号、名称与参数，使用平台原有参数执行。当前工具只用零个或一个顶层参数。回执只能消费一次，成功后才可继续。工具目录和动作都是副本。
3. 工作正文、决策、用量和步骤以平台记录为准。框架无法用结束消息伪造交付。错误或不完整执行会结束本次尝试，已发模型请求依原有回执核账，无自动重发。

[固定依赖 Pi 0.80.3](../../vendor/pi/README.md) 的事件流、工具异常、停止原因和取消函数只在适配器内转换。外层中止时，调用信号同时通知框架和生成器。退出移除监听、关闭回调并撤销授权。网络超时沿用生成器策略。驱动须响应取消，进程内接口不能强制终止拒绝退出的第三方代码。没有新增后台轮询、数据库、文件或依赖。

## 0.79.0 撤权检查

适配边界拆出后，受控驱动可以在读取与生成之间暂停。如果此时只撤销资料授权而没有发出取消信号，已有快照仍可能被用于发送请求。主 Agent 在修复前单独执行下方用例，复现了预期拒绝却返回成功的问题。

```sh
node --test --test-concurrency=1 --test-name-pattern='^M2 撤销资料授权' tests/pi-boundary.test.mjs
```

工作步骤回调、模型返回和交付前重新校验[授权快照](../../shared/domain/platform/work.ts)。授权检查只访问同一个冻结对象，既不重新加载资料，也不增加工具调用或模型轮次。发送前撤权时阻止请求。发送后撤权时拒绝交付，已经发出的请求仍需核对费用，不能撤回已发出的正文。修正归属平台，未修改第三方源码。后续更换授权机制时，只有新的机制通过三处撤销时机的用例才能移除这些检查。

## 回归与回退

[驱动契约](../../tests/pi-boundary.test.mjs)用受控生成器比较两个驱动，核对改参、错序、并发重入、授权和迟到回执。[原入口](../../tests/pi.test.mjs)核对读取、计量、取消和授权范围。构建后分别选测 [M6](../../tests/audit.test.mjs) 和 [M8](../../tests/agent.test.mjs)。各命令独立运行，顺序如下。

```sh
node --test --test-concurrency=1 tests/pi-boundary.test.mjs
node --test --test-concurrency=1 tests/pi.test.mjs
npm run build
node --test --test-concurrency=1 --test-name-pattern='^M6 provider' tests/audit.test.mjs
node --test --test-concurrency=1 --test-name-pattern='^M8 (local Pi|scoped model|revoked tool)' tests/agent.test.mjs
```

主 Agent 在修复前运行首批驱动契约 5 例、原入口 6 例、M6 选测 1 例、M8 选测 3 例，均通过。增加撤权用例后先复现失败，修复后该例单独复验通过，再按文件分别复测驱动契约 6 例和原入口 6 例，均通过。重建后的关联模块结果以[本次验收](../acceptance/README.md)为准。

升级框架时复核事件转换、工具校验、取消与结果一致性。替代驱动异常时撤掉注入，恢复默认 Pi。回退整版代码须同时恢复旧入口与构建产物，需重新检查撤权保护。存档和接口均无需迁移。用例未覆盖真实供应商和长期负载。
