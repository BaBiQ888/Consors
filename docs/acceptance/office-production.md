# 0.99.0 正式页面与自主执行验收

2026-12-20 · [入口设计](../../specs/088-m88/plan.md) · [上手指南](../guides/start.md)

## 检查范围

- 在员工侧栏填写目标，核对同事、资料、模型、费用和工具。初始不附带私聊材料，未确认不发单。新自主单提交内部保护值 24，已保存的任务、会话和回执保持原有约束。进度保留等待原因及下一步操作。
- 工作台按名称导航。新建工作不注入合成资料。历史来源、真实环境说明、预算、用户停止、外部操作确认和待核账记录保留。开发编号留在工程内。[文案检查](../../tests/office-production.test.mjs)覆盖 TSX 文本和标签，跳过 SVG 路径。动态内容另由 DOM 用例覆盖。
- 人工填入材料，检查员工与团队派工、议题确认、文件版本、追溯、工具授权和停止。模型检查页只读取员工配置与回执。回归使用临时数据、受控模型、JSDOM 和本机适配器。未请求真实付费模型，未验证实机触屏、第三方投递或实际扣费。

## 分模块记录

Node.js 24.10.0。先执行 `make build`。下表每个名称分别对应一次 `make test FILE=tests/<名称>.test.mjs`，文件并发为 1。`interface` 仅运行下方指定场景。按各文件最后一次结果统计，77 个相关文件共通过 533 项，未做全量回归。

| 选择依据 | 通过 | 测试文件名（省略目录及扩展名） |
| --- | ---: | --- |
| 办公室、入口与会话 | 85 | `office-production`、`office-interaction`、`workspace`、`shell-layers`、`session-ui`、`work-transfer`、`work-status-desk`、`entry-chat`、`entry-consent`、`entry-feedback-ui`、`entry-goals`、`entry-mode`、`entry-private`、`entry-team`、`first-order`、`interface` |
| 员工授权、协作和交付 | 46 | `harness`、`continuation-desk`、`delivery-review-desk`、`dissent-desk`、`experience-desk`、`invitation-desk`、`negotiation-desk`、`parallel-desk`、`tool-desk`、`wake-desk` |
| 业务间流转 | 48 | `aftercare`、`automation`、`cover-export`、`delivery`、`expansion`、`market`、`relay`、`research`、`workflow` |
| 派工、会务、项目与资料 | 91 | `m12`、`m13`、`m14`、`m15`、`m16`、`m17`、`m18`、`m23`、`m26`、`m27`、`m29`、`m30` |
| 工具、模型与渠道 | 82 | `m32`、`m33`、`m34`、`m35`、`m36`、`m37`、`m38`、`m39`、`m40`、`m41` |
| 规划、工具执行与质量 | 97 | `m43`、`m44`、`m45`、`m46`、`m47`、`m48`、`m49`、`m50`、`m51`、`m52` |
| 工作流、支持与平台 | 84 | `m53`、`m54`、`m55`、`m56`、`m57`、`m58`、`m61`、`m62`、`m63`、`m97` |

```sh
make test FILE=tests/interface.test.mjs PATTERN='historical tasks|idle behaviour|M4 file centre|M9 tea|M10 furnished|M8 local autonomous|M11 supervisor|M3 a failed writing|3D ray|M7 |M11 an incomplete|M11 model planning'
```

## 抽查和修正

- 调换候选人的选择顺序可能改变派工编号。提交时按页面名单排序，核对实际收到任务的第二位员工。
- 工作区文件改名后保留来源，修改正文后不继承旧依据。核对汇总到计划的关联记录及脱敏导出。已删除的演练网站不再作为测试入口，改由用例向表格录入 CSV。
- MCP 网关联调时，JSDOM 的取消信号无法交给 Node 的 fetch。测试使用同一套取消信号，复验读取目录、授权、归档和失效窗口拒绝。
- 旧测试依赖预填、隐藏控件或旧版打包页面，改用真实输入行为并重新构建。聚焦失败场景复验后再核对相关模块。

## 兼容与回退

没有数据迁移或新增服务。保留 SDK、路由、存档和已授权工作的参数。现场验证时，确认页面版本与构建版本一致，核对服务状态，再打开已有员工查看历史工作。需要回退时，使用同一来源地址恢复 0.98.0 配套页面和服务，沿用原账本。不要重放已提交或待核对的请求。
