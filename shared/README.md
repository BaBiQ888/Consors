# 共享代码

浏览器构建直接引用 contracts 下的 TypeScript。Node 进程加载 shared/dist/contracts 下的 ESM。源码和构建产物分开存放，只提交源码。

[contracts](contracts) 保存网页与服务共用的 API、会话渲染协议、材料和回执引用。运行时契约不执行应用逻辑。[domain](domain) 保存按业务域组织的规则，公司身份、任务状态和快照各自维护。[application](application) 组合交接、授权和结果回收逻辑。[plugins](plugins) 保存双方使用的插件 SDK、声明与演练包。

共享规则不读取页面存档或凭据，不主动发起网络请求。M14 的网页转换从调用方显式接收文档环境。外部模型调用由执行端注入，M13 取授权快照和当前权限的交集。值班任务在服务端使用已确认快照，撤销在途任务需停止对应工作单。

从根目录运行 npm run check:architecture 查看依赖边界检查，npm run impact -- shared/domain/office/model.ts 反查代码影响。

## 0.79.0 框架与共享校验

[经验契约](contracts/experience.ts)统一工作单来源与方法格式，后端独立复核身份、授权和交付记录。[短任务驱动](contracts/runtime/step-driver.ts)由[适配器](adapters/pi.ts)实现，框架事件不进入业务规则。变更时核对[升级与回退](../docs/architecture/pi-boundary.md)。
