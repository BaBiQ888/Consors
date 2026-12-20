# 工作台操作与交付文件复验

[聊天](../guides/personal.md) · [工作卡片](../M81.md#直接处理工作) · [服务端知识库](../M98.md#在工作台管理服务端知识库) · [文件版本](../guides/projects.md#查看交付文件的版本)

## 实际验证

使用临时公司、合成文本、受控模型回执、SQLite 和 JSDOM。每次运行一行，共 50 个不同用例。

```sh
npm run test:module -- tests/office-chat.test.mjs '本机续聊|同一标签页|本人近期交稿|最近六组'
npm run test:module -- tests/entry-private.test.mjs '私聊原地派工|项目批注原地|私聊原入口补齐|员工侧栏复用'
npm run test:module -- tests/entry-chat.test.mjs '目标项目'
npm run test:module -- tests/entry-consent.test.mjs
npm run test:module -- tests/entry-feedback-ui.test.mjs
npm run test:module -- tests/entry-query.test.mjs '原入口只预览|分项待审批'
npm run test:module -- tests/delivery-outcome.test.mjs '原入口补料|目标项目'
npm run test:module -- tests/continuation.test.mjs '新资料单|受控决策只得到|重启拒绝'
npm run test:module -- tests/delivery-review.test.mjs
npm run test:module -- tests/knowledge.test.mjs
npm run test:module -- tests/m15.test.mjs 'user path|filters by active'
npm run test:module -- tests/file-versions.test.mjs
npm run test:module -- tests/interface.test.mjs 'Pi private task: explicit grant'
```

- M88 首次打开默认不落长期记录。开启后，在新页面用同源本机副本恢复，不自动发送。换岗或清空后不再带入。本人交稿只按次引用。
- M77、M78、M81 私聊求助后明确补料，交稿后退回，再验收新稿。模拟重启核对同一来源记录、费用与版本。审批参数按需预览，错来源、过期调用、未确认核账与重复提交均受限制。
- M15、M98 原有台账继续独立使用。临时知识库由管理页授权并撤权，停用入口、错误管理凭据、错会话、过期版本和在途撤权均有覆盖。未用真实管理员凭据。
- M2、M4 旧稿首次编辑保留 V1，比较、恢复、重新批准与存档读回保留父版本。过期草稿、错误来源、伪造父版本与超限内容拒绝写入。

## 工作台复查

目标项目从工作卡片验收和保存文件，交接、归档及恢复仍保留原署名和预算约束。独立构建和合并工作区均通过类型、架构、需求索引和依赖检查。发布输入检查使用独立构建。重启本机服务后，工作台页面提供本轮新增入口。隔离编号下的普通工作状态、待办和项目交接均返回 HTTP 200。未配置管理凭据的本机服务拒绝管理命令，未向真实知识库写入内容。

## 限制与回退

未验证真实模型、第三方工具调用、跨设备同时编辑、真实浏览器触屏和 PostgreSQL。聊天保留只限当前浏览器与地址。文件冲突时保留已存稿并拒绝过期覆盖，未提交草稿请先下载。旧服务不支持带来源的续办或管理命令，更新页面和服务后再用。

回退前核对待审稿、未结费用和运行中工作，备份公司与服务数据。先在聊天页清空不再保留的记录。停用管理页可移除独立管理凭据并重启，无需删除知识库。旧版不理解带来源的后续单，也不会维护文件历史。降级请使用匹配版本的升级前备份，单独核对其后交付及费用，避免重复发单。
