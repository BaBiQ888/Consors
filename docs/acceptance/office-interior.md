# 室内家具与会议动线验收

[操作说明](../guides/office.md#布置内部家具) · [内部布置设计](../../specs/010-m10/plan.md) · [动作设计](../../specs/009-m09/plan.md)

## 一层实机

在 macOS 的隔离 Chrome 会话打开本地 Consors.html，使用合成员工和办公室。未接入账号或模型。

1. 以七人旧档进入布置。先试围坐，拖动、旋转、删除、添加一把椅子，再换六人长桌。检查平面动线和 WebGL 2 近景。茶水间对调咖啡机和冰箱后一次应用。核对六人进场、坐下、讨论和散会，另邀一人前往移动后的咖啡机。
2. 下载 JSON 再导入，确认有七名员工、十件会议室家具、九件茶水间家具。在 390 × 844 视口切换房间并应用围坐布局，刷新后核对员工、工位、椅子、茶水间覆盖。检查编辑器没有水平溢出。
3. 无 WebGL 2 的场景通过浏览器夹具验证。真实选题会和智能会议使用隔离状态与领域操作验证成员和中断，不发出网络请求。

## 复验范围

在隔离源码副本复用项目已安装的依赖，执行 `npm ls --depth=0` 和 `npm run build`。按单模块、单文件运行，每个命令独立执行。

| 命令 | 核对内容 |
| --- | --- |
| `npm run test:module -- tests/office-interior.test.mjs '^M10 '` | 八区存档、恶意或损坏布局、堵门、姿态、不可达座位、跨房间草稿和整次撤销 |
| `npm run test:module -- tests/office-interior.test.mjs '^M9 '` | 旋转后模型与员工对齐、桌面避障、会议中断、缺椅站位、冲咖啡、茶歇和沙发返程 |
| `npm run test:module -- tests/office-interior.test.mjs '^M16 '` | 新议程与旧会议读取的区别，检查参会成员及存档不变 |
| `npm run test:module -- tests/office-floor.test.mjs '^M10 '` | 设施搬迁、四向扩建、收回和旧档 |
| `npm run test:module -- tests/office-floor.test.mjs '^M9 '` | 门口、朝向、转向后的茶歇及宠物垫 |
| `npm run test:module -- tests/layout.test.mjs '^M10 \|^A2[67] '` | 原有隔断、工位、部门和通行规则 |
| `npm run test:module -- tests/showroom.test.mjs '^M9 '` | Blender 资源、打字、真实任务打断 |
| `npm run test:module -- tests/showroom.test.mjs '^M10 '` | 工位、扩建、招聘与重新布置 |
| `npm run test:module -- tests/rooms.test.mjs '^M9 \|^A23 '` | 旧活动点、结伴等待、汇报、宠物 |
| `npm run test:module -- tests/interface.test.mjs '^M9 '` | 导览、活动中断、空公司 |
| `npm run test:module -- tests/interface.test.mjs '^M10 '` | 平面图、隔断、示例布局与招聘 |
| `npm run test:module -- tests/m16.test.mjs '^M16 '` | 智能会议授权、参会和纪要 |
| `npm run test:module -- tests/office-production.test.mjs '^正式'` | 成品无模拟发言或计费入口 |

## 限制与回退

场地外部仍按整间设施占地。室内移动仅在对应区域内。参会画面优先显示选题会，单间最多显示六人，空间不足的其余人员仍可在业务中参与。走路按固定障碍规划，过门时间错开，不模拟人群挤压。楼上仍用楼层图。没有进行全量回归、触屏真机或极限人数性能测试。依赖锁定文件保持原状，未验证跨平台全新安装。

回退前先导出公司。分别在改动过的区域点「恢复本区默认」并应用，导出兼容副本。还原对应提交后重新执行 `npm run build`。旧版不读取自定义室内家具。
