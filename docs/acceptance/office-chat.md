# 0.100.0 员工聊天和头顶操作验收

2026-12-20 · [入口设计](../../specs/088-m88/plan.md) · [会话归属](../../specs/068-m68/plan.md) · [使用说明](../guides/personal.md)

## 复现与验收

原员工页将问候送入派工核对。公司默认调用额度为零时，派工授权禁用，无法打招呼。现在悬停只显示可选操作。直接点击员工时先进入聊天，带便签或已有工作草稿时可从头顶明确选择聊天。需要交付时，用户另行核对并授权派工。

- **问候与预算**。在没有调用额度的临时公司向林夏发送「你好」，核对标明本机来源、模型请求数为零、没有工单。发送其他问题保留输入。由用户手动保存额度后，检查无自动补发。再次点击发送后，受控模型接到一次请求，没有本机话术或未授权资料。
- **会话与失败**。预先创建会议会话并写入工作偏好，聊天检查会话身份、员工风格、历史窗口与清空操作。林夏等待时阿禾可以回复。双击不重复，中文输入法与换行不提交。取消或遇到账单不明时保留核账路径，不接收迟到回复，不自动重试。
- **头顶操作**。检查姓名牌与三维场景命中、关闭标签后的选择、悬停切换、移入菜单、触屏轻点和按键、焦点恢复、文件选择与编辑档案归属。普通聊天不展示工作表单。原工作流程继续使用独立授权。
- **抽查与修正**。已有测试假定点员工直接出现派工与档案，已按新导航修订并保留权限、材料隔离与任务状态断言。发送期间禁用原按钮，停止按钮放在等待信息旁，避免双击误停。预算入口直接打开「预算与用量」。

## 模块回归

Node.js 24.10.0。运行 `make build` 后，每个名称独立执行 `make test FILE=tests/<名称>.test.mjs`，文件并发为 1。最后两行仅执行下方筛选场景。共 12 个相关文件、74 项通过，未执行全量回归。

| 验证范围 | 文件名 | 通过 |
| --- | --- | ---: |
| 聊天与头顶菜单 | `office-chat`、`head-actions` | 10 |
| 便签、拖放与可见文案 | `office-interaction`、`office-production` | 6 |
| 原私聊授权与执行方式 | `entry-private`、`entry-mode` | 8 |
| 员工会话、工作状态 | `session-ui`、`work-status-desk` | 12 |
| 场景、导航与工作台 | `shell-layers`、`workspace` | 13 |
| 预算预留、未知价格与失效授权 | `duty` | 3 |
| 档案、私聊、场景手势与历史工作 | `interface` | 22 |

```sh
make test FILE=tests/duty.test.mjs PATTERN='company and project reservations|unknown price blocks|stale consent'
make test FILE=tests/interface.test.mjs PATTERN='create a blank company|historical tasks|idle behaviour|Pi private task|served HTML|M3 a failed writing|M6 |M7 automatic|M7 model style|M8 |M9 tea|3D ray|M11 supervisor|M11 an incomplete|M11 model planning'
```

## 边界与回退

页面行为通过打包后的 HTML、JSDOM 与模拟指针事件验证。模型路径使用真实本机网关、临时 SQLite 和受控提供方。没有发送用户资料，未验证付费模型的表达质量或真实账单。宿主机限制阻止了无头 Chromium 启动，实际悬停位置、移动端触摸与系统文件选择器仍需在设备上确认。

本次没有数据库迁移或新服务，不改变员工授权、模型路由或历史任务。回退可恢复 0.99.0 配套前端，在同一地址重启并刷新。刷新会清除本页聊天和草稿，已发出的请求先核对回执再处理。
