# 公共设施与四向扩建验收

覆盖 M1 入口、M9 活动、M10 自由建造和 M21 一层预览，重点是 A22–A27。[操作说明](../guides/office.md#搬迁公共设施与四向扩建) · [设计与兼容性](../../specs/010-m10/plan.md) · [九人办公室实机截图](../assets/office-atelier.png)

## 浏览器实机

在 macOS 使用独立 Chrome 配置打开本地 Consors.html，使用 WebGL 2。只加载合成公司，没有连接真实账号、模型或外部服务。

1. 从内置四人公司向北扩建。在三维画布拖动会议室，再在平面图把茶水间向北平移 6 米。核对会议室中心为 (−4.1, −9.75)，茶水间中心为 (1.65, −10.82)。完成布置后邀请两人茶歇，观察二人走到新柜台并进入「聊近况」。刷新后逐项比对设施、家具和员工。
2. 导入上版七人南区示例，依次扩建西、北、东、南，检查已有家具与员工保持原位。将会议室拖到西区并旋转 90°，收回西区被拒。核对撤销、重做及刷新后的朝向。
3. 再导入九人公司。一层向北、向东各扩建 6 米，主区 20 × 17 米，含设计室与 22 件家具。核对三维场景、平面图、搬迁后的两人茶歇、夜景与 390 × 844 窄视口。刷新仍有九名员工，布局和人员一致。以上流程未出现页面或控制台错误。

## 分模块命令

在干净的源码副本使用现有项目已安装的依赖，执行 `npm ls --depth=0`、`npm run build`，再逐个执行下列范围。当前 npm 11 的 `npm ci` 会报告锁文件缺少其他系统的 esbuild 平台包，本次未改锁文件，未验证跨平台全新安装。

| 命令 | 已通过 |
| --- | --- |
| `npm run test:module -- tests/office-floor.test.mjs '^M10 '` | 6 项。独立增减、最大范围四角、十一组设施、非法存档、原支点与跨视图键盘布置。 |
| `npm run test:module -- tests/office-floor.test.mjs '^M9 '` | 2 项。旋转后的椅子、入口、会议往返、两人站位与宠物垫。 |
| `npm run test:module -- tests/layout.test.mjs '^M10 \|^A26 \|^A27 '` | 9 项。旧档、南区、隔断和入口通行。 |
| `npm run test:module -- tests/rooms.test.mjs '^M9 \|^A23 '` | 7 项。活动、任务中断、宠物与汇报。 |
| `npm run test:module -- tests/showroom.test.mjs '^M9 '` | 4 项。资源释放、演示、打字和参会。 |
| `npm run test:module -- tests/showroom.test.mjs '^M10 '` | 5 项。旋转、招聘、扩建与软件渲染兼容。 |
| `npm run test:module -- tests/interface.test.mjs '^M9 '` | 3 项。导览、近景与派工。 |
| `npm run test:module -- tests/interface.test.mjs '^M10 '` | 3 项。建造、跨视图撤销、招聘。 |
| `npm run test:module -- tests/interface.test.mjs '^desk collision\|^3D ray picks\|^create a blank company'` | 3 项。空公司、家具碰撞、拾取和镜头。 |
| `npm run test:module -- tests/m21.test.mjs '^M21 一层主题\|^M21 楼层独立装修\|^M21 面板可从一层'` | 3 项。楼层独立性、一层配色和管理入口。 |
| `npm run test:module -- tests/office-production.test.mjs '^正式'` | 2 项。正式界面和成品内容。 |

## 发现与修正

独立向北扩建时，原来的柜台和会议室会封住入口。靠墙书架单独建模后随北墙外移，腾出通道。直线拖动曾将非整数支点横向吸附到相邻物件，现改为对齐拖动距离。上述两项均有回归用例。

未进行全量回归、触屏真机或极限人数性能测试。会议状态通过隔离数据驱动动画验证。二至八层沿用原楼层图。当前会话可撤销布局操作。回退旧版前先导出当前公司，并另存恢复原位且收回北、东、西及第二段南区的兼容副本。旧版无法识别新设施位置或扩建范围。还原本次提交后执行 `npm run build`。
