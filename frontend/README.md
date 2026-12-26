# 前端

- [app](app) 负责页面挂载、路由、控制器和工作台组装。[main.tsx](app/main.tsx) 只挂载应用并传入存储，表单与布局状态在 [hooks](app/hooks)，可独立测试的命令在 [application](app/application)。
- [modules](modules) 按业务归属组织九个目录。views 展示与接收输入，application 处理用例，hooks 管理界面状态，styles 保存该域样式。跨域转交由工作台的 [navigation.ts](app/workbench/navigation.ts) 校验。
- [infrastructure/transport](infrastructure/transport) 是唯一网页 HTTP 入口。面板和用例不读取令牌，不自行拼接服务路径。
- [infrastructure/files.ts](infrastructure/files.ts) 的 `downloadFile` 是把文件交给浏览器的唯一入口。面板只给文件名、内容和类型，不自行创建下载链接或回收对象地址，以后桌面端接系统另存也只改这一处。
- [host](host) 是独立进程的网页宿主。它不参与浏览器打包，只接收回环请求并访问配置好的本机 API，页面地址和业务请求同源。

在仓库或前端运行包根目录用 `make frontend` 或 `node frontend/start.mjs` 启动网页。源码也可在本目录运行 npm run build 与 npm start。使用仓库根目录的锁文件安装依赖，构建不依赖后端源码。直接运行独立网页包只需 Node.js。网页端口使用 CONSORS_PORT，目标端口使用 CONSORS_API_PORT，默认分别为 4399 和 4398。网页单独运行不会加载供应商密钥。详见[运行约定](../docs/architecture.md)。
