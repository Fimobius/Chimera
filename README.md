# Chimera 0.1.0

Windows 11 x64 多引擎工作台的首个发行版本。支持 Codex 原生会话、Claude Code 文字对话、DSH 专用对话、书签、项目笔记、文件阅读和任务委托。

[下载 Windows 版](https://github.com/Fimobius/Chimera/releases/tag/v0.1.0) · [版本说明](docs/版本说明.txt) · [操作说明](docs/使用说明.txt) · [新版源码](https://github.com/Fimobius/Chimera/tree/main)

## 版本存档

`app/` 逐字节取自已验收的 Windows ZIP 内的 `Chimera/resources/app/`，包含编译后的主进程、预加载脚本、界面及运行资源。首次接入 Git 时已无完整的 0.1.0 TypeScript 工程快照，因此本标签保留实际发行代码。可用 Electron 45.8.1 运行 `electron ./app`，日常使用建议下载完整 Windows ZIP，全部解压后打开 `Chimera.exe`。

这是历史版本。Codex 更新后程序路径可能失效。0.1.0 和 0.2.0 工作台资料分开保存，切换代码不会还原资料。请先备份，不要在两个版本里同时操作同一原生会话。使用外部模型需要相应客户端及账号，可能消耗额度。

## 许可

Chimera 原创代码采用 [Apache-2.0](LICENSE)。[第三方来源](app/licenses/UPSTREAM.md)和[运行依赖声明](app/licenses/NOTICE.txt)随包保留。
