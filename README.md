# Chimera · 多 Agent 桌面工作台

[关于 Chimera](ABOUT.md) · [当前源码许可 GPL-3.0](LICENSE)

在 Windows 上用一个窗口继续 Codex 和 Claude Code 会话、连接本机 DSH / Gemini、整理项目资料。每条对话有独立草稿，项目笔记按次选择，模型和文件权限由当前客户端提供。

[下载 Windows x64](https://github.com/Fimobius/Chimera/releases/download/v0.2.0/Chimera-0.2.0-Windows-x64.zip) · [21 页中文手册](output/pdf/Chimera-0.2.0-使用手册.pdf) · [上手图解](docs/14-上手图解.md) · [更新记录](docs/12-版本说明.md) · [历史版本](https://github.com/Fimobius/Chimera/releases)

![左侧按项目和书签整理对话，中间阅读回答，右侧操作交互图解。画面采用隔离示例数据](docs/截图/工作台.png)

## 第一次使用

1. 在 Windows 11 x64 上下载 Release 中的 `Chimera-0.2.0-Windows-x64.zip`，选择“全部解压”，双击其中的 `Chimera.exe`。GitHub 自动生成的 Source code 压缩包用于开发。应用未签名，请核对来源和同页的 SHA-256 校验文件。
2. 使用前先安装并登录需要的原生客户端。在左下角“设置”里检查引擎，按 Ctrl+N 新建对话，或直接从左栏打开原有记录。
3. 在输入框下方确认项目、模型、思考强度与权限。空闲时 Enter 发送，运行时 Enter 换行。点击“插入”补充当前轮，或点击“下一轮发送”排队。按 F1 查帮助。

## 引擎支持

| 客户端 | 可以做什么 | 使用条件与限制 |
|---|---|---|
| Codex | 恢复原生会话、流式对话、图片、工具进度、归档、批准和修改范围 | 通过 Windows 应用注册信息或 PATH 查找 codex.exe。仅支持当前窗口持有的可插入轮次。persistent 取决于模型 |
| Claude Code | 切换模型和思考强度、回答问题卡片、批准编辑、使用个人和项目技能 | 当前检测 Claude-3p 目录中的 Claude Code。部分技能需要确认切换到仅对话。未接入 Cowork |
| DeepSeek Harness / Gemini | 使用已有本机连接建立专用对话，读写受限的文本文件 | 适配 `D:\Harnesses\DSH+Gemini` 的本机启动器及 Bridge，需要原 DSH 和 Gemini 网页就绪。原桌面历史只读，能核对本机回执，无法确认网页会话编号 |

应用不附带原生客户端、Bridge、登录凭据、模型或服务额度。不同版本的客户端可能提供不同选项。发送、工具回传、模型审核及额外委托可能消耗服务额度。

## 日常操作

- **继续原话题**　优先沿用原生编号。遇到占用时保留草稿，释放后自己点发送。投递未知时先核对记录。Codex 确认原记录失效后，续聊会在原页标出分界。
- **整理会话**　拖到文件夹或加号即可收纳或新建。按 Ctrl 拖动可保留多个入口。跨项目只添加快捷方式。工作台归档和回收站可恢复，Codex 原生归档需要单独确认。
- **调用工具**　输入 `@` 或 `/` 选择插件与技能，Codex 也支持 `$`。管理页可搜索、置顶、停用和恢复。安装与卸载由原客户端管理。带标签的补充请排到下一轮。
- **处理项目资料**　在项目工作区选择方向模板、自定义栏目，阅读 PDF、Word 或代码，保存证据、Markdown 笔记与交互图解。发送前手动勾选要提供的笔记。
- **协作和提醒**　可手动委托、独立复核或并排查看会诊结果。Codex 自动派活默认关闭。等待回答、批准和完成的提示音可以在设置中试听和调整。

更多操作见[完整说明](docs/11-使用说明.md)。

## 数据和隐私

有 D 盘时，工作台使用 `D:\Chimera\本地数据` 和 `D:\Chimera\.runtime`。没有 D 盘时使用程序所在目录，请选择可写位置。多份程序可能共用同一个数据目录。工作台资料与本机备份没有额外加密。

从 0.1.0 升级前请先关闭旧版并备份。首次打开会复制并校验旧版资料，保留原件。两个版本之后各自保存。已绑定的旧工作目录、原生登录、聊天和 Bridge 保持原位，请勿删除。项目隔离控制工作台提供的资料，已发送的内容仍会保留在对应原生历史中。

提交问题时请使用虚构示例，移除个人目录、账号、访问码和聊天内容。不要分享整个工作目录、数据库或原始日志。

## 开发和验证

使用 Windows x64、Node.js 24 和 pnpm 11。请在独立目录构建，避免覆盖日常运行的程序。

```powershell
git clone https://github.com/Fimobius/Chimera.git
cd Chimera
pnpm install --frozen-lockfile
pnpm check
pnpm build
pnpm package
```

构建产物位于 `release\Chimera-0.2.0`。`pnpm start` 使用本机正式配置。开发副本与安装版可能共享数据，自动化测试请使用仓库内的隔离测试入口。

`src/main` 管理客户端、会话和项目资料，`src/preload` 定义桌面通信入口，`src/renderer` 实现界面。`tests` 和 `scripts` 提供协议探针与桌面验收。

0.2.0 发布前在 Windows 11 上通过了 89 项核心与集成测试、42 组打包窗口验收。原生客户端使用隔离配置、本机模拟接口及离线模型。没有测试正式云端账号或真实 Gemini 网页往返。`pnpm test` 和 `pnpm verify` 的完整覆盖依赖三种客户端、旧版程序、本机 Bridge、Python 环境、llama.cpp 和离线模型，不随源码分发。

## 版本与回退

| 标签 | 保存的内容 |
|---|---|
| [v0.2.0](https://github.com/Fimobius/Chimera/tree/v0.2.0) | TypeScript / React 源码、依赖锁文件、构建脚本、测试和手册 |
| [v0.1.0](https://github.com/Fimobius/Chimera/tree/v0.1.0) | 从原发行包逐字节提取的 Electron 应用代码和资源。未保留当时完整的 TypeScript 源码快照 |

查看旧版时，推荐在单独目录检出，保留当前工作区的未提交修改。

```powershell
git worktree add --detach ../Chimera-review-v0.2.0 v0.2.0
```

如需撤销某次已发布的代码修改，可用 `git revert <提交号>` 生成反向提交。Git 只管理代码，无法恢复会话、草稿、项目笔记或文件修改。运行旧版请使用对应 Release 并先备份数据。

## 许可证

主分支的 Chimera 原创代码采用 [GNU 通用公共许可证第 3 版](LICENSE)（`GPL-3.0-only`）。允许商用、修改和收费分发。仅在本地使用和修改无需公开源码。向他人分发受 GPL 覆盖的改版时，须按 GPL 第 3 版授权、保留声明并标明修改。分发二进制程序时，须按许可证第 6 条向接收者提供完整对应源码或合规的获取方式。

已发布的 [v0.1.0](https://github.com/Fimobius/Chimera/blob/v0.1.0/LICENSE) 和 [v0.2.0](https://github.com/Fimobius/Chimera/blob/v0.2.0/LICENSE) 仍按当时的 Apache-2.0 许可提供。第三方组件保留各自许可，详见 [NOTICE](NOTICE) 和[上游来源与改动记录](licenses/UPSTREAM.md)。外部客户端、模型和服务另受各自条款约束。
