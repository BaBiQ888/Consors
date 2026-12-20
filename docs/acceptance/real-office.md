# 0.100.2 员工发言和办公室交互复验

2026-12-20。目标是让聊天、项目讨论与会议里的新员工发言都能追溯到实际模型回复。旧记录继续可读，离线时仍可自行记意见、摘录、核查和排版。

## Chrome 与模型

在独立前端通过员工菜单进入聊天。确认可用次数后仅发送了一次问候，未修改次数或金额上限。页面显示连接失败并保留草稿。账本增加一条待核对记录，已用次数增加一，预留回到零。没有本机代答或自动重发。**Chrome 这次未收到回复，费用未知。** 仅据客户端报错无法判断上游是否收到请求。

无凭据的连通性检查发现，启动命令结束后临时代理端口拒绝连接，新进程可以收到服务域名根路径的 HTTP 响应。这不能证明常驻后端具备可用连接，也不能证明模型接口、协议和密钥均正确。下一次验证前应先核对供应商用量和常驻服务的网络环境。不得自动补发待核对请求。

## 独立真实模型验证

另获一次授权后，在同一进程装配现有模型连接和 `openDuty`，使用独立内存库、虚构员工和一条新便签。核对服务的模型别名、协议、来源和目标后，将该实例上限设为一次。请求仅允许发往已配置的 HTTPS 接口，禁止重定向和第二次请求。

实际发出 1 次请求，服务返回 HTTP 200。工作单状态为 `done`，返回正文的开头与便签中指定的六个汉字相符。回执记录输入 152、输出 68 个 token。没有重发浏览器的问候，也没有写原公司账本。该结果验证当前连接配置和单次执行通路，常驻服务经浏览器回复仍待复验。

## 代码复核

- [聊天](../../frontend/modules/employees/hooks/useStaffChat.ts)与[姓名牌](../../frontend/app/views/HeadActions.tsx)覆盖模型权限、预算、发送防重、停止以及原位置悬停。员工走动不会让原本静止的指针立即失去菜单。
- [项目](../../shared/domain/collaboration/project.ts)与[多议题会议](../../shared/domain/collaboration/meetings.ts)只在收到有效回执后写入员工发言。复核留言不代答、暂停与撤权、迟到回执和派工去重。原模型调用仍由员工会话和公司预算管理。
- [历史任务](../../shared/domain/office/tasks.ts)不占用员工、不模拟进度或提交。[场景](../../frontend/modules/office/application/life.ts)保留活动动作，移除茶歇台词。[员工与技能](../M24.md)保留入职、安装和权限管理，不再生成模拟订单。
- 分工检查了菜单、旧任务、项目、智能会议和其他演示入口。集成时复查了发言成功与中断两条路径，并检查发行页面中的预设文案。

## 分模块复验

先执行 `npm run build`。按下表逐个运行 `make test FILE=tests/文件名.test.mjs`，有限定的项目再加 `PATTERN='表达式'`，一次只执行一个文件。模型成功路径使用受控上游。共 32 个业务测试文件，140 项通过。另行运行项目规范检查。未执行全量回归。

| 文件名 | 范围 | 通过 |
| --- | --- | ---: |
| office-chat、head-actions、office-interaction、entry-private、office-production | 各文件全部用例 | 24 |
| project、entry-chat、m16、local-sessions、work-transfer | 各文件全部用例 | 40 |
| model、shell-layers、m24、rooms | 各文件全部用例 | 33 |
| interface | `^M3 \|^M5 \|^M8 \|^M9 \|historical tasks\|Pi private task\|^M11 supervisor\|^M11 an incomplete\|^M11 model planning` | 23 |
| expansion、entry-mode、session-ui、workspace | 依次为 `M20–M24`、`会议`、`智能会议`、`M12–M19` | 4 |
| m42 | `离线双入口\|发行页\|拒绝通知` | 3 |
| m17、audit、m13、m20、m23、m27 | 依次为 `未完成任务`、`time of day`、`拒绝过期权限`、`全员忙碌`、`private source stays`、`a handoff contains` | 6 |
| mission、research、supervision | 依次为 `skips busy\|demo tasks`、`all-or-nothing`、`eligibility requires` | 4 |
| m43、m51、m63 | 依次为 `尊重员工权限`、`本地任务、值班预留`、`跳过忙碌员工` | 3 |

另执行 `npm run specs:sync`、`npm run architecture`、`make check`、`npm run design:index`、`make check-package` 和 `make test FILE=tests/project-conventions.test.mjs`。未覆盖触屏真机、真实多人模型讨论或供应商账单核对。

## 恢复

升级前导出公司存档并备份运行数据。回退时先保存当前版本的数据和回执，再恢复上一版配套的页面与服务。新建项目允许零轮开场，旧版可能拒绝此类存档或再次启动模拟计时。先在隔离目录验证升级前的备份，避免覆盖现有账本。回退页面不能撤销已提交的模型请求。
