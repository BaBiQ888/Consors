# 0.76.0 协作规范与历史回执复验

2026-12-19 · [项目全局规范](../../agent.md) · [参与开发](../../CONTRIBUTING.md) · [验收总表](README.md)

## 维护与发布

- 工作区和仓库入口均引导 Agent 阅读仓库内的规范正文。源码包保留贡献流程、敏感问题的私下报告方式、第三方声明及 Issue 和 PR 模板。未选定项目级许可证、未对外发布。
- [测试入口](../../scripts/test-module.mjs)要求显式选择一个测试文件，固定文件并发为 1。取消自动构建。已更正代码运行与动态浏览器检查脚本的入口，本轮未接入外部 Docker 或独立浏览器。
- 发现锁文件中的 scheduler 0.42.0 与 React DOM 的依赖范围不符。按本机安装清单及实际包核对为 0.27.0。在单独临时目录仅复制清单与锁文件，执行 `npm ci --dry-run --ignore-scripts --offline --no-audit --no-fund --logs-max=0`。原锁文件在解析 scheduler 时需要未缓存的元数据，修复后可离线解析 67 个包。未验证网络下载、跨平台安装或所有依赖的完整性摘要。
- [打包输入检查](../../scripts/release-inputs.mjs)逐级检查文件路径，拒绝软链接、运行数据库和本机配置。示例的常见敏感字段必须为空。图片和示例由[发布脚本](../../scripts/release.mjs)逐项列出，放进同一目录的其他样本不会自动打包。构建本地快照前执行 `npm run check:package`。打包使用当前工作树，检查不能替代对来源、脱敏、许可和 Git 差异的人工审阅。

## 业务观察

[历史回执](../architecture/ledger-history.md)在 20,000 条旧回执和 1 条待收件下返回首屏 20 条摘要，正文 2,883 字节。续页用 duty_history 范围索引，团队补账保持入队顺序。进入[秘书简报](../architecture/ledger-history-ui.md)后按需读取，前端每页展示 20 条。原有完整同步、账期合计和浏览器存档仍依赖全历史。查看历史不会确认收件。

[员工会话持续检查](../architecture/session-soak.md)在 macOS ARM64、Node.js 23.8.0 和临时 SQLite 中独立执行。

```sh
node --expose-gc scripts/session-soak.mjs --batches=512 --pause-ms=140 --seconds=120
```

实际耗时约 75.1 秒。8 名员工共 12,288 轮，取消 4,096 个排队操作，处理 4,096 次重复会议回执。并发峰值 8，等待峰值 32。每批结束后运行数、等待数和取消监听残留均为 0。最终保留 1,024 条发言去重记录，每人 128 条。

| 采样时点 | 进程常驻内存 B | 主动回收后 JS 堆 B | 外部内存 B | 主库 B | 写前日志 B |
| --- | ---: | ---: | ---: | ---: | ---: |
| 建库后 | 52,461,568 | 4,698,872 | 2,066,762 | 4,096 | 41,232 |
| 第 128 批 | 62,521,344 | 5,165,136 | 2,065,953 | 249,856 | 4,140,632 |
| 第 256 批 | 66,863,104 | 5,202,312 | 2,065,953 | 266,240 | 4,140,632 |
| 第 512 批 | 67,239,936 | 5,254,112 | 2,065,953 | 266,240 | 4,144,752 |

后 256 批 JS 堆增加 51,800 B。关闭连接后主库 65 页，写前日志 0 B。此短测未覆盖数日运行、真实模型、网页进程及工具负载，不能据此排除长期内存泄漏。

## 按模块串行复验

本轮 11 批共 28 个用例通过，未执行全量回归。首次界面测试错误地用 pending 标记停止票据，触发已有授权校验。更正测试夹具为 ack 后，单独复测失败场景，再复测该界面文件。复跑仅计一次，服务端校验保持原样。

| 模块与选择依据 | 实际命令 | 通过 |
| --- | --- | ---: |
| M68、M72 会话检查与退出清理 | `node --test --test-concurrency=1 tests/session-soak.test.mjs` | 3 |
| M5 历史接口 | `node --test --test-concurrency=1 --test-name-pattern='^M5 ' tests/ledger-history.test.mjs` | 4 |
| M29 协作回执排序 | `node --test --test-concurrency=1 --test-name-pattern='^M29 ' tests/ledger-history.test.mjs` | 1 |
| M5 历史界面、费用和取消 | `node --test --test-concurrency=1 tests/ledger-history-ui.test.mjs` | 3 |
| M5 关页核账 | `node --test --test-concurrency=1 --test-name-pattern='^M5 private model work' tests/interface.test.mjs` | 1 |
| M29 并发、预算与恢复 | `node --test --test-concurrency=1 --test-name-pattern='^M29 · (A 和 B\|项目预算\|请求中途)' tests/m29.test.mjs` | 3 |
| 值班账本增量与计费 | `node --test --test-concurrency=1 --test-name-pattern='^预算\|^增量写入\|^单票\|^同步版本' tests/ledger-performance.test.mjs` | 4 |
| 协作指南、选测入口和依赖 | `npm run test:module -- tests/project-conventions.test.mjs` | 2 |
| 打包输入和敏感字段 | `node --test --test-concurrency=1 tests/release-inputs.test.mjs` | 3 |
| 离线设计手册与性能样本 | `node --test --test-concurrency=1 tests/design-index.test.mjs` | 3 |
| 模块设计生成和文档保护 | `node --test --test-concurrency=1 tests/specs.test.mjs` | 1 |

版本与配置兼容性详见各模块设计。0.76.0 无新增数据库表。回退时先停服，使用与目标版本相匹配的备份与前后端，历史游标在重启后须从首页重新读取。
