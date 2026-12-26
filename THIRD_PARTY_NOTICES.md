# 第三方来源与声明

Consors 自有代码的项目级许可证尚未选定。此页记录随仓库和构建物提供的第三方材料。维护者在对外分发前还需核对项目及素材授权。

| 组成 | 来源与版本 | 声明位置 |
| --- | --- | --- |
| 本地 Pi 运行子集 | @earendil-works/pi-agent-core 和 pi-ai 0.80.3 | [来源及本地适配](vendor/pi/README.md)、[MIT 原文](vendor/pi/LICENSE) |
| 浏览器运行子集 | playwright-core 1.62.1 | [LICENSE](vendor/playwright-core/LICENSE)、[NOTICE](vendor/playwright-core/NOTICE)、[其他声明](vendor/playwright-core/ThirdPartyNotices.txt)、[逐文件摘要](vendor/playwright-checksums.json) |
| React、React DOM、scheduler、Three.js、fflate、TypeBox | npm 包及固定版本见 [package-lock.json](package-lock.json) | 随使用这些依赖的构建物嵌入许可原文 |
| PostgreSQL 客户端 | [node-postgres](https://github.com/brianc/node-postgres) 的 [pg 8.16.3](https://www.npmjs.com/package/pg/v/8.16.3)，MIT，未修改，npm 发行包解压 88,242 字节，不含依赖 | 按 [锁文件](package-lock.json) 安装，许可保留在各包内。仅 PostgreSQL 模式动态加载，不进入网页。升级后复验连接池、事务、数值和关停 |
| 后端开发类型 | npm 官方源的 [@types/node 26.1.1](https://www.npmjs.com/package/@types/node/v/26.1.1) 与 [undici-types 8.3.0](https://www.npmjs.com/package/undici-types/v/8.3.0)，均为 MIT | 仅类型检查，解压分别为 2,445,010 与 118,441 字节。保留 npm 包内 LICENSE，锁文件固定来源和完整性。类型由 DefinitelyTyped 和 Undici 维护，版本高于最低 Node 运行版本，新增 API 须另核对 Node 22.13 兼容性。 |
| 人脸定位和面部网格 | [@mediapipe/face_mesh 0.4.1633559619](https://www.npmjs.com/package/@mediapipe/face_mesh/v/0.4.1633559619) 中两个未修改的 TFLite 文件，共 1,470,928 字节 | [来源和摘要](vendor/mediapipe/README.md)、[Apache 2.0](vendor/mediapipe/LICENSE)、[声明](vendor/mediapipe/NOTICE)，网页内嵌模型及声明 |
| 可选本机合成语音 | [Kokoro 82M v1.0 ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231)，Apache-2.0。量化模型 92,361,116 字节、普通话音色 8 × 522,240 字节。运行时在内存额外输出时长 | [安装来源及 SHA-256](scripts/speech/install.mjs)。安装时获取，仓库和运行包不分发权重。输入编号参考 [Kokoro 配置](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/config.json)，中文音标参考 [Misaki](https://github.com/hexgrad/misaki) |
| 可选音色克隆 | [MyShell OpenVoice V2](https://github.com/myshell-ai/OpenVoice) 及 [Hinotsuba ONNX 导出](https://huggingface.co/Hinotsuba/OpenVoice-ONNX-v2/tree/74104c72661cc678d7ef1b743f05321d1756a5b4)，MIT，Copyright 2024 MyShell.ai | [许可原文](https://huggingface.co/Hinotsuba/OpenVoice-ONNX-v2/blob/74104c72661cc678d7ef1b743f05321d1756a5b4/LICENSE)。提取器 3,364,792 字节，转换器 157,196,170 字节。仅[显式安装并校验](scripts/speech/install.mjs)，不随源码、网页或运行包分发权重。导出者未提供原始检查点修订号 |
| 本机听写可选依赖 | [sherpa-onnx-node 2.0.4](https://www.npmjs.com/package/sherpa-onnx-node/v/2.0.4) 和适配当前平台的原生包、[普通话流式 Zipformer 模型及词表](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-zh-int8-2025-06-30/tree/a65c41b60ff6b0a4da38b0e64eabf038861c2318) | Apache-2.0。按需安装，保留上游许可及随包依赖声明。版本和摘要见 [锁文件](scripts/speech/package-lock.json)与[安装脚本](scripts/speech/install.mjs)。不随离线页分发。 |
| 本机语音可选依赖 | [onnxruntime-node 1.22.0](https://www.npmjs.com/package/onnxruntime-node/v/1.22.0) 与 [pinyin-pro 3.27.0](https://www.npmjs.com/package/pinyin-pro/v/3.27.0) 均为 MIT，npm 解压约 247 MB 和 927 KB | [独立锁文件](scripts/speech/package-lock.json)。按需安装到本机，未修改和打包二进制。传递依赖 boolean 3.2.0 已被作者标记为停止维护，安装时禁用依赖脚本 |
| Lucide React 图标 | npm 包 lucide-react，含 Feather 来源部分 | 网页内嵌该包的完整许可声明 |

## Mac 桌面试用版

[桌面构建](scripts/build-desktop.mjs)使用 Tauri 2.11.2、tauri-build 2.6.2、Tokio 1.52.3、Serde 1.0.228、serde_json 1.0.149 和 uuid 1.23.1。分别用于 WebView 与构建、异步回执、消息校验和实例标识。由 crates.io 提供，依赖版本、来源和校验值见 [Cargo.lock](desktop/Cargo.lock)。Mac 原子交换应用目录使用 libc 0.2.186，Windows 启动安装器前使用 sha2 0.10.9 复核摘要。二者原已锁定，采用 MIT 或 Apache-2.0 许可。Rust 工具链仅用于开发。本机开发包约 143 MiB，未优化体积。构建时汇总当前架构的包名、版本、许可标识、来源和包根目录中的许可声明到 `Rust-NOTICES.txt`。未附完整许可文本的依赖和再分发条件仍需逐项核对，限本机试用。

内置 [Node.js 24.10.0](https://nodejs.org/dist/v24.10.0/) 的 macOS arm64 二进制，许可及第三方声明保存在 `Node-LICENSE.txt`。[官方清单](https://nodejs.org/dist/v24.10.0/SHASUMS256.txt)中 darwin-arm64.tar.xz 的 SHA-256 为 `0ba4910a69a256798729d5a3a42539d0b72670c052b67519b5f79f246121084a`，本机构建在临时签名前另核对可执行文件和许可的摘要。使用原网页与内置工具的许可声明。正式分发前须检查运行时安全更新，独立重验后才更换锁定版本。

## Windows 桌面试用包

- 内置同版 [Node.js Windows x64 压缩包](https://nodejs.org/dist/v24.10.0/node-v24.10.0-win-x64.zip)中的原始程序和许可，构建时分别验证摘要。安装包内约 86 MiB 来自该运行时。补全锁文件中 esbuild 0.27.2 同版本平台可选包的 npm 摘要，仅用于构建。
- 直接使用 Cargo 锁内的 [windows-sys 0.61.2](https://crates.io/crates/windows-sys/0.61.2) 调用系统托盘、对话框及作业对象。MIT 或 Apache-2.0，解压源码约 18 MiB，按需编译。通过 [webview2-com-sys 0.38.2](https://crates.io/crates/webview2-com-sys/0.38.2) 使用 WebView2 加载器。GNU 目标附带原始 x64 DLL，160320 字节，MSVC 目标静态链接。Edge WebView2 运行时由系统提供。[微软 SDK 和运行时分发条款](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)需在对外分发前单独复核。
- [NSIS](https://nsis.sourceforge.io/License) 用于生成当前用户安装器，交叉构建使用 3.13 的 Unicode 引导程序、系统插件和 zlib 压缩。通过 Homebrew 核对工具来源与瓶装包摘要。安装器限本地验证，未发布。Windows 验证任务使用固定提交的 [actions/checkout](https://github.com/actions/checkout) 读取源码，无产物上传。

## 维护

[构建脚本](scripts/build-meta.mjs)从本机已安装依赖及仓库读取原文，保留现有版权与许可标记。[发布脚本](scripts/release.mjs)校验浏览器子集并随适用包保留相关声明。源码构建依赖见 [package.json](package.json)。更新第三方组件时同步核对来源、固定版本、适配差异、上游声明及校验值，禁止仅为绕过检查改写摘要。
