# Chimera 代码来源与修改说明

此版本保留引入代码的许可证和作者声明。文件名为 Chimera 工程内的相对路径。

| 上游与固定修订 | 使用位置 | 修改 |
|---|---|---|
| [Nimbalyst](https://github.com/nimbalyst/nimbalyst/tree/f1225a648275dc5b75964ce55583e05192b3977e) · MIT | src/main/adapters/codex/rpc.ts | 从 packages/runtime/src/ai/server/protocols/codexAppServer/jsonRpcClient.ts 提取标准输入输出的 JSON-RPC 客户端，保留错误码，补充断线、子进程关闭、超时处理及日志脱敏。 |
| Nimbalyst · 同一修订 | src/main/adapters/codex/events.ts、src/main/adapters/claude.ts | 调整 CodexAppServerProtocol.ts 和 claudeCliContextUsage.ts 的用量计算。采用最近一次报告，无可靠上限时显示未提供。 |
| [CodexFlow](https://github.com/lulu-sk/CodexFlow/tree/6759a4588d18aed97d692fa0737f310f7a0a1444) · Apache-2.0 | src/main/binding.ts | 改编 session-binding.ts 的精确编号匹配，增加工作目录、服务及账号校验，去除近似回退。Copyright (c) 2025 Lulu (GitHub: lulu-sk)。 |
| CodexFlow · 同一修订 | src/renderer/Column.tsx | 改编 app-sidebar-column.tsx 的调宽交互，调整宽度约束、键盘及持久化逻辑，改用本地样式。Copyright (c) 2026 Lulu (GitHub: lulu-sk)。 |
| [Open Science](https://github.com/ai4s-research/open-science/tree/a64b40f34385d059afd6ec89899ee2f62feaf24d) · MIT | src/main/continuation.ts、src/main/vault.ts、src/main/sources.ts | 参考 AcpRuntime.ts 的回放归并及 provenance.rs 的版本来源结构，以 TypeScript 和本地文件重写。没有引入整个 SDK 或 Rust 运行时。 |

[AP-Vibe](https://github.com/ginsonko/ap-vibe) 仅作项目知识、草稿、修订与纠错流程的设计参考，没有引入它的代码。

Nimbalyst、CodexFlow、Open Science 和 remark-math 的许可原文与此文件同目录。NOTICE.txt 由打包脚本根据已安装的运行依赖生成，包含可能经构建移除的间接依赖。Electron 和 Chromium 的许可在程序旁的 LICENSE 与 LICENSES.chromium.html。PDF.js 字符映射、标准字体的许可随资源一并提供。

Chimera 使用自行绘制的图标。本机 Codex、Claude Code、DSH、Gemini Bridge 和开发验证用的模型均不随包分发。
