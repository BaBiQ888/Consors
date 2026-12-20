# 办公室与经营工作台的前端分层

## 现状与目的

旧入口同时维护公司快照、授权回执、布局撤销、场景事件、任务操作和页面。工作台也同时决定可用入口、跨模块传参、项目切换、导航确认和渲染。修改一种表单或添加一个模块需要在多处核对相同假设。此次保留页面顺序、离线启动和现有存档格式，将业务操作与界面分开，直接测试跨模块动作。

## 职责和依赖

| 部分 | 拥有的职责 | 明确的边界 |
| --- | --- | --- |
| [应用入口](../../frontend/app/main.tsx) | 初始化工作区、挂载 React 根节点 | 不处理公司业务或拼装面板 |
| [应用控制](../../frontend/app/application) | 协调存档、定时推进、任务与项目队列、导航、公司切换、编辑命令 | 公司状态只通过统一提交路径发布，读取最新快照，切换公司后旧回调不能写入新公司 |
| [页面展示](../../frontend/app/views) | 场景、侧栏、表单与对话框 | 通过类型明确的输入获取渲染值和动作，表单提交后再触发导航 |
| [工作台宿主](../../frontend/app/Operations.tsx) | 组装工作台导航、面板和未保存提示 | 工作台没有独立的公司副本，沿用应用控制层的读写函数 |
| [工作台模块](../../frontend/app/workbench) | 登记模块及其组件、组装模块输入、处理资料转交和中途登录 | 只向允许接收的目标转交评审参考资料。切换普通模块中止该面板的模型请求，员工工作台的多页签复用同一宿主 |

## 调用关系

[OfficeShell](../../frontend/app/OfficeShell.tsx) 挂载场景、侧栏、弹窗与工作台。[useShell](../../frontend/app/hooks/useShell.ts) 组装各控制器，将可展示的数据和操作返回给页面。页面拿到值班状态和操作函数，底层存档引用、工作队列、返工队列和协作队列只留在控制器内。组件使用类型限定自己需要的字段。

```mermaid
flowchart TD
  A["启动工作区"] --> B["OfficeShell"]
  B --> C["useShell"]
  B --> D["侧栏和弹窗"]
  B --> E["经营工作台"]
  C --> F["快照与队列"]
  C --> G["导航与编辑命令"]
  C --> H["模块输入适配"]
  E --> I["模块注册表"]
  E --> J["转交与切换"]
  H --> J
  I --> K["面板宿主"]
  J --> K
```

| 修改目标 | 首先阅读 | 一起核对 |
| --- | --- | --- |
| 调整员工档案、招聘或派发规则 | [表单输入](../../frontend/app/hooks/useForms.ts)、[编辑命令](../../frontend/app/application/formCommands.ts) | [事务](../../frontend/app/application/transactions.ts)、[员工动作](../../frontend/app/application/employeeActions.ts) |
| 调整档案保存、切换、恢复 | [工作区](../../frontend/app/hooks/useSession.ts)、[公司切换](../../frontend/app/hooks/useCompanies.ts) | [备份恢复](../../frontend/app/application/backupActions.ts)、[工作台输入](../../frontend/app/workbench/bindings.ts) |
| 修改会议、项目交稿和返工 | [派发](../../frontend/app/hooks/useAssignments.ts)、[项目动作](../../frontend/app/application/projectActions.ts) | [项目弹窗](../../frontend/app/views/ProjectDialog.tsx)、[项目切换校验](../../frontend/app/workbench/portfolio.ts) |
| 调整场景交互与返回路径 | [场景事件](../../frontend/app/hooks/useScene.ts)、[布局历史](../../frontend/app/hooks/useLayout.ts) | [办公室导航](../../frontend/app/hooks/useNavigation.ts)、[页面映射](../../frontend/app/views/SidePanel.tsx) |
| 添加经营模块或接入工作流 | [注册表](../../frontend/app/workbench/registry.ts)、[工作台契约](../../frontend/app/workbench/contracts.ts) | [转交规则](../../frontend/app/workbench/navigation.ts)、[切换控制器](../../frontend/app/workbench/useWorkbench.ts)、[面板宿主](../../frontend/app/workbench/Panel.tsx) |

## 关键流程

1. 公司变更基于当前存档的副本。先检查所属公司，再执行具体命令。场景时钟不推进工作或生成会议发言。存储冲突时保留待导出的副本。需要持久化的业务必须等保存成功才切换界面。离线配额耗尽时仍保留原有临时工作模式。
2. 表单命令返回下一步动作。撤销历史、当前选项、页面跳转与成功提示均在提交后执行。布局历史跟随公司、员工和工位变更失效。
3. 工作台按稳定编号打开模块。员工页签之间保留当前会话，切到其他工作区时检查未保存编辑。交付项目切换时再次核对当前版本和执行状态，避免过时确认作用于新项目。
4. 模块转交首先核对是否有正文。需要登录时仅在当前页面保留允许转交的字段，登录后继续，离开相关页面或退出账号时清除。转交不会替员工执行任务或自动授权模型。
5. 关闭时移除事件监听、计时器，清理队列和场景。收到存档标签页变更、页面恢复与聚焦时重新核对写入资格。

## 跨模块物料与权限

| 起点和目标 | 允许传递的内容 | 中断处理 |
| --- | --- | --- |
| M39 到 M40、M41，M58 到 M60 | 已选择的正文、名称、目标、父运行标识。直接转交时可包含工作区引用 | 已连接但未登录时先到 M22，不保留工作区令牌或评审依据。M60 可经 M59 配置组织后返回，恢复时重新读取登录状态 |
| 进入 M51、M52、M57 | 常规字段另加评审参考原文与作者标识 | 没有正文时拒绝转交，其他模块不接收这两个附加字段 |
| M63 至 M67 之间切换项目 | 先核对项目编号、版本、执行中的步骤和目标存在性 | 有未保存编辑时先确认。确认后项目已经变化则取消切换 |
| M68 至 M72 之间切换页签 | 保持员工工作台实例，使用同一公司上下文 | 带新材料或离开员工工作台需要检查草稿。切换公司会重建工作台 |

页签实例和员工长期会话是不同概念。员工会话标识、串行决策和任务资料隔离由员工运行时负责。前端宿主只处理复用和页面切换。旧私聊、会议与项目返工按[员工会话协议](unified-sessions.md)选择执行人，切换页签不创建新会话。

## 验证与回退

使用[独立测试](../../tests/shell-layers.test.mjs)验证提交边界、模块路由和转交策略。先执行 `npm run check:types` 和 `npm run build:frontend`，再执行 `node --test --test-concurrency=1 tests/shell-layers.test.mjs`。真实浏览器的图形渲染仍需单独核对。此次不改变存档键、接口路径和数据表结构，出现回归时可恢复旧前端构建并复验既有存档。
