# 本机照片捏脸模型

使用 Google 发布的 [@mediapipe/face_mesh 0.4.1633559619](https://www.npmjs.com/package/@mediapipe/face_mesh/v/0.4.1633559619) 中的单人检测和基础网格模型。固定这一旧版解决方案的两个静态文件以便在无网络、无服务的网页中推理。两者合计 1,470,928 字节。包内 package.json 标注 Apache-2.0。保留[许可](LICENSE)与[来源](NOTICE)，网页及桌面前端构建时嵌入。原包没有独立的 NOTICE。项目级许可另见[清单](../../THIRD_PARTY_NOTICES.md)。

| 原文件 | 打包数据的起止字节，左闭右开 | SHA-256 |
| --- | --- | --- |
| face_detection_short_range.tflite | 3757224 至 3986256 | `3bc182eb9f33925d9e58b5c8d59308a760f4adea8f282370e428c51212c26633` |
| face_landmark.tflite | 2495952 至 3737848 | `c603fa6149219a3e9487dc9abd7a0c24474c77263273d24868378cdf40aa26d1` |

## 复核

在临时目录下载 [npm 原包](https://registry.npmjs.org/@mediapipe/face_mesh/-/face_mesh-0.4.1633559619.tgz)。先核对压缩包的 npm 完整性值，再解包。

```text
sha512-Vc8cdjxS5+O2gnjWH9KncYpUCVXT0h714KlWAsyqJvJbIgUJBqpppbIx8yWcAzBDxm/5cYSuBI5p5ySIPxzcEg==
```

按 `package/face_mesh_solution_packed_assets_loader.js` 的区间，从 `package/face_mesh_solution_packed_assets.data` 逐字节取出以上两段。模型和参数均未修改。未引入原包的 JS、WASM、注意力模型或运行时依赖。[构建检查](../../scripts/photo-models.mjs)按文件校验，变更会中止构建。

此版按冻结资源维护。图结构、输入尺寸、算子、锚点及输出顺序均与[本机推理](../../frontend/modules/office/application/photo/inference.ts)配套。升级时重新核对许可与摘要，用独立 LiteRT 对照固定输入并重复[端到端验收](../../docs/acceptance/office-photo.md)。不接受用户提供的推理模型。
