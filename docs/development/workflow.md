# 开发、验证与打包

首次安装请按[贡献指南](../../CONTRIBUTING.md)准备源码。启动方式见[本机服务](../guides/start.md)。要找实现入口，请查[源码导览](../architecture/source-map.md)。以下命令均在源码根目录执行。

## 构建与分模块检查

测试入口不会自动构建。涉及单文件页面或 Node 执行模块时先独立运行 `npm run build`。请修改源文件后重建，避免手改生成的 HTML 和 `backend/dist/generated/worker.js`。

使用 `make frontend` 或 `make dev` 时，只改页面内容可执行 `npm run build:frontend`。构建成功后在原地址刷新，无需停止前端或 API。刷新前先保存草稿。若刚好读到未写完的页面，服务会暂时返回上一版，等写完后再刷新即可。修改独立网页服务程序、后端或运行中的共享契约后，仍需重启对应进程。单进程部署更新页面后也需要重启。[复验步骤](../acceptance/office-refresh.md)

安装依赖后，在项目根目录检查类型、分层及设计索引。

```sh
make check
```

当前宿主机只做[分模块回归](../../agent.md)。先确认改动影响，再单独运行相关用例。以下以员工会话为例。

```sh
make test FILE=tests/unified-sessions.test.mjs PATTERN='实际双端口'
```

根目录的 Consors.html 是构建产物，但仍随源码提交：首页的"下载后双击即可离线体验"和 [Mac 构建](../../scripts/build-mac.mjs)都直接读取它。每次改动网页源码都要重新构建并提交新的 Consors.html，构建结果可复现，提交前确认 `git status` 中它与源码改动成对出现。它目前约占仓库历史体积的六成；若改为只在发布包中提供，需要同时修改首页说明与 Mac 构建，并且不重写已有历史。

## 专项验收

每次只运行与本次改动相关的一项，避免与其他测试同时运行。下表列的是检查方法，已验证的范围和未覆盖项见[验收清单](../acceptance/README.md)。

| 入口 | 适用场景 |
| --- | --- |
| `make check-harness` 或 `node scripts/check-harness.mjs` | 需要 Node.js 22.13 或更高版本。验证会话复用、跨单隔离、两人复核、额度拦截和重启恢复，使用受控模型响应 |
| `make check-delivery` 或 `node scripts/check-delivery.mjs` | 需要 Node.js 22.13 或更高版本。在临时公司完成排期、交稿、退回、重算、审批、验包和回放，无需密钥 |
| `make check-market` 或 `node scripts/check-market.mjs` | 需要 Node.js 22.13 或更高版本。验证 Office 文件、组织隔离、节点接管、用量与模拟支付回调 |
| `make check-aftercare` 或 `node scripts/check-aftercare.mjs` | 需要 Node.js 22.13 或更高版本。核验售后原句、插件自检、低预算漏项、错误条件、工作流恢复及本机基准对比 |
| `make check-workflow` 或 `node scripts/check-workflow.mjs` | 使用内置数据和临时数据库验证采集、汇总、协商与评审四步（M48 页面决策已退役）。在 Node 命令后追加 `--browser` 可从独立浏览器实测采集开始。需要 Node.js 22.13 或更新版本 |
| `make check-agents` 或 `node scripts/check-agents.mjs` | 用虚构会展材料验证五个模块。需要 Node.js 22.13 或更新版本和 Python 3。自定义程序的 Docker 环境另用 `node backend/dist/modules/tools/runtime.js --self-test` 检查 |
| `make check-collaboration` 或 `node scripts/check-collaboration.mjs` | 用两个测试账号演练，临时数据库会在结束时清理。无需连接现有站点 |

仓库里有两套按编号分组的验收文档，用途不同，不要合并：根目录 `docs/MXX-MYY-验收.md` 是随运行包分发的试跑步骤，按版本分组，配合上表命令给运行包用户逐步操作；`docs/acceptance/` 下是规格脚本校验的验收证据表，按里程碑分组，记录 A 编号的状态、证据和未覆盖范围。功能变更时更新模块文档和证据表；试跑步骤只在对应流程变化时修改。

## 重建示例

下列脚本会写入示例文件。请在独立开发副本中按需运行，提交前检查生成内容。

| 命令 | 输出 |
| --- | --- |
| `node scripts/example.mjs` | 使用同一个 Pi 执行循环重建选题会原文和简报 |
| `node scripts/review-example.mjs` | 审阅存档和两份正文 |
| `node scripts/duty-example.mjs` | 从独立内存队列重建存档和正文，PNG 由项目文件预览中的模板绘制 |
| `node scripts/mission-example.mjs` | 在独立工作区重建成长示例存档和两份简报，不读取浏览器中的公司数据 |
| `node scripts/agent-example.mjs` | 使用独立公司和本地 Pi 重建两份回执与示例存档，不读取浏览器存档 |

以下命令依次生成示范分区、扩建前的办公室和茶水间近景。脚本通过与游戏相同的 Three.js 场景和软件渲染器输出 PNG，不需要模型密钥。

```sh
node scripts/office-preview.mjs
node scripts/office-preview.mjs docs/assets/office-m9.png all day
node scripts/office-preview.mjs docs/assets/office-m9-tea.png tea sunset chat
```

## 版本备份与分发

在源码目录运行 `make check-package` 先检查打包输入，`make pack` 构建并在 dist 生成前端、后端、完整运行包和源码包。四个包均含 Makefile 和 SHA256SUMS，排除 .env.local、.consors、浏览器存档、Git 元数据和依赖安装目录。同名归档与现有内容不同会停止写入。解压运行包后直接启动，无需安装 npm 依赖。迁移公司数据时请先导出公司存档。需保留本机服务账本与队列时，停机后另行备份原目录。

[返回文档目录](../README.md)
