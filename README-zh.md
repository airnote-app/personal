<div align="center">
  <img src="public/icon-512.png" width="80" alt="AirNote Personal Logo" />
  <h1>AirNote Personal</h1>
  <p><strong>轻盈、私密、完全离线的 macOS / Windows 单机桌面记事本，支持本地应用锁与 SQLite 全文检索</strong></p>
  <p>
    <a href="https://www.electronjs.org/" target="_blank">
      <img src="https://img.shields.io/badge/Electron-35-47848F?logo=electron&logoColor=white" alt="Electron 35" />
    </a>
    <a href="https://github.com/airnote-app/personal/releases/latest" target="_blank">
      <img src="https://img.shields.io/badge/macOS-Apple%20Silicon-000000?logo=apple&logoColor=white" alt="macOS Apple Silicon" />
    </a>
    <a href="https://github.com/airnote-app/personal/releases/latest" target="_blank">
      <img src="https://img.shields.io/badge/Windows-x64-0078D6?logo=windows&logoColor=white" alt="Windows x64" />
    </a>
    <a href="https://www.sqlite.org/" target="_blank">
      <img src="https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5-003B57?logo=sqlite&logoColor=white" alt="SQLite WAL + FTS5" />
    </a>
    <a href="https://github.com/airnote-app/personal/releases" target="_blank">
      <img src="https://img.shields.io/github/v/release/airnote-app/personal?logo=github&logoColor=white" alt="GitHub Release" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-AGPL--3.0-blue" alt="License: AGPL-3.0" />
    </a>
  </p>
  <p>
    <a href="https://airnote.uk/personal/">官方网站</a> ·
    <a href="https://github.com/airnote-app/personal/releases/latest">下载 macOS (.dmg) / Windows (.exe)</a> ·
    <a href="https://airnote.uk/compare/">版本对比</a> ·
    <a href="./README.md">English</a> | <strong>简体中文</strong>
  </p>
</div>

## 项目简介

**AirNote Personal** 是一款面向 **macOS 与 Windows** 的纯离线单机桌面记事本，采用类 OneNote 三级结构（`笔记本 → 彩晶分区 → 页面/子页面`）与液态琉璃双主题。零账号、零网络请求、零本地 HTTP 端口监听，全部笔记、附件与全文索引均留在你的本机磁盘中，同时与 AirNote Cloud 共用同构 SQLite 表结构，并支持单向导入单用户 Cloud 实例导出的单文件 `.airnote` 备份。

> 可前往 [AirNote 官网首页](https://airnote.uk/#stageWrap) 在线体验交互式界面预览。

### AirNote 产品家族

| 版本 | 仓库地址 | 定位说明 |
| :--- | :--- | :--- |
| **AirNote Personal（本仓库 · 单机个人版）** | [airnote-app/personal](https://github.com/airnote-app/personal) | 纯离线 macOS / Windows 桌面应用，本地 SQLite + 本地应用锁（macOS 支持 Touch ID） |
| **AirNote Cloud（私有云端版）** | [airnote-app/cloud](https://github.com/airnote-app/cloud) | 自托管 Web（Cloudflare Workers / Docker / Node.js），支持封闭邀请制多用户隔离与 2FA |
| **AirNote 官方网站** | [airnote-app/site](https://github.com/airnote-app/site) | 产品总览、实时交互预览、选型自测与部署指南：[airnote.uk](https://airnote.uk/) |

## 核心特性

- **🔒 纯离线、免登录直达工作台**：零后端服务器、零 HTTP 端口监听，所有笔记、附件与全文索引均通过 Electron 隔离 IPC 存储在本地 `~/Library/Application Support/AirNote/`（macOS）或 `%APPDATA%\airnote-personal\`（Windows）。
- **🗂️ 与 AirNote Cloud 同构的三级结构与 SQLite**：复用 `notebooks / sections / pages / attachments / pages_fts`（SQLite WAL + FTS5 毫秒级中英文混合检索、可折叠子页面、Markdown 粘贴渲染、图片鼠标拖拽缩放）；支持单向导入 AirNote Cloud 导出的单文件 `AIRNOTE_ARCHIVE1` 备份（**隐私提示**：Cloud 导出的是包含所有成员笔记的实例级全库备份，Personal 导入后会将全部笔记与附件合并到单一本地工作区、不再按用户隔离，因此仅建议导入单用户 Cloud 实例备份，切勿将多用户实例备份分发给成员；目前不支持将 Personal 备份或 Personal 密码加密的 `AIRNOTE_ARCHIVE2` 备份导入 Cloud）。
- **👆 原生隐私保护体系**：
  - 可选本地应用锁（macOS 与 Windows 均支持 Node 原生 `crypto.scrypt` 独立口令；macOS 额外支持 **Touch ID** 指纹解锁，忘记口令时支持通过 **Touch ID / macOS 登录密码** 验证身份重置或关闭）；
  - 合盖/息屏自动锁定、闲置自动锁定、快捷键 `⌘⇧L`（macOS）/ `Ctrl+Shift+L`（Windows）一键锁定；
  - 可选开启的工作区失焦防窥模糊（默认关闭，可在设置中开启；仅模糊主工作区，不覆盖已打开的快速搜索等弹窗浮层）；
  - POSIX 系统下数据目录与数据库文件权限收紧（`0700` / `0600`）。
- **💾 防丢快照与原生多格式导出**：
  - 一键导出/导入跨平台互通的 `.airnote` 备份包（支持可选 AES-256-GCM 独立口令加密）；
  - SQLite WAL 在线热备份自动快照（每日自动生成，最多保留 10 份）；
  - 原生系统弹窗导出单页为 **Markdown** 或 **PDF**。
- **🖥️ macOS & Windows 原生桌面体验**：macOS 红绿灯内嵌（`hiddenInset`）与 Windows 透明标题栏覆盖层（`titleBarOverlay`）、跟随系统深浅色切换「冰晶晨露 / 星钻夜幕」、菜单栏 / 系统托盘常驻图标、全局呼出快捷键（macOS `⌥ Space` / Windows `Alt+Shift+Space`）以及双端原生右键上下文菜单。
- **🌐 中英双语本地化**：内置简体中文与 English 双语界面，支持「跟随系统 / 简体中文 / English」即时切换，原生应用菜单、右键菜单、托盘菜单与系统对话框同步本地化。

## 下载与安装

### macOS（Apple Silicon）

1. 前往 [GitHub Releases](https://github.com/airnote-app/personal/releases/latest) 下载最新版 `AirNote-Personal-*-arm64.dmg` 安装包。
2. 双击打开 `.dmg`，将 **AirNote Personal** 拖入 `Applications`（应用程序）目录。
3. 社区发行版暂未经过 Apple Developer 公证：
   - **提示「无法验证开发者」**：请打开 **系统设置 → 隐私与安全性**，在底部点击 **仍要打开**，使用 macOS 官方流程放行。
   - **提示「已损坏」**：请先从 [GitHub Releases](https://github.com/airnote-app/personal/releases/latest) 重新下载核验，排除安装包损坏或被篡改的可能；仅在确认安装包来自官方 Release 且仅因未公证被 Gatekeeper 隔离时，可执行以下命令移除隔离属性：

```bash
xattr -d com.apple.quarantine "/Applications/AirNote Personal.app"
```

### Windows（x64）

1. 前往 [GitHub Releases](https://github.com/airnote-app/personal/releases/latest) 下载最新版 `AirNote-Personal-*-win-x64-setup.exe` 安装包。
2. 双击运行安装向导（支持自定义安装路径，卸载时默认保留 `%APPDATA%\airnote-personal\` 中的本地笔记与配置）。
3. 社区发行版暂未购买商业代码签名证书：若 Windows SmartScreen 提示「Windows 已保护你的电脑」，确认安装包来自官方 GitHub Release 后，点击 **更多信息 → 仍要运行** 即可。

## 技术栈

- **桌面端框架**：[Electron 35](https://www.electronjs.org/) · [electron-builder](https://www.electron.build/) · Swift（macOS Touch ID 原生鉴权 Helper）
- **渲染进程前端**：[React 19](https://react.dev/) · [Vite 6](https://vite.dev/) · [Tailwind CSS v4](https://tailwindcss.com/) · [TipTap 3](https://tiptap.dev/) · [i18next](https://www.i18next.com/)
- **本地存储与校验**：[Node.js `node:sqlite`](https://nodejs.org/api/sqlite.html)（SQLite WAL + FTS5） · [Zod](https://zod.dev/)

## 开发与打包命令

```bash
# 安装依赖（若 npm 启用了 allowScripts，请允许 electron 与 esbuild 的 postinstall）
npm install

# 开发模式（Vite 渲染进程 + 主进程/Preload 监听编译 + Electron）
npm run dev

# 类型检查与自动化测试
npm run typecheck
npm test

# 构建生产产物
npm run build

# 打包 macOS .dmg 与 .zip（输出至 release/）
npm run build:mac

# 打包 Windows x64 NSIS .exe 安装包（在 Windows 或 GitHub Actions 运行）
npm run build:win
```

> 完整双平台发版流程（版本号递增、打 Annotated Tag、发布 GitHub Release 与 Windows Actions 自动构建）见 [docs/release.md](./docs/release.md)。

## 目录结构

```text
AirNote-Desktop
├── src
│   ├── shared                  # 前后端共享语言注册表、类型契约与 Zod 校验
│   ├── main                    # Electron 主进程
│   │   ├── db                  # 本地 SQLite WAL + FTS5 存储与迁移
│   │   ├── i18n                # 主进程原生菜单与对话框本地化
│   │   ├── ipc                 # 隔离 IPC 通信处理层
│   │   ├── locales             # 主进程 zh-CN 与 en 词条
│   │   └── services            # 应用锁、Touch ID 桥接、自动快照与 Markdown/PDF 导出
│   ├── preload                 # 上下文隔离 Preload 桥接层（index.cts）
│   └── renderer                # React 19 渲染进程前端
│       ├── api                 # 类型化 IPC 调用封装
│       ├── components          # 工作台、编辑器、弹窗、搜索与锁屏界面
│       ├── i18n                # i18next 初始化与格式化工具
│       ├── locales             # 界面 zh-CN 与 en 多语言词条
│       ├── stores              # 工作区状态管理
│       └── styles              # 液态琉璃双主题与桌面端样式
├── scripts                     # 图标生成与 Swift Touch ID Helper 编译脚本
├── build                       # macOS 图标（.icns）与 Touch ID 鉴权二进制
├── public                      # 应用图标与 Favicon
├── docs                        # 发版流程文档
├── tests                       # 自动化测试套件
└── electron-builder.yml        # macOS 打包配置
```

## 许可证

本项目采用 [GNU AGPL-3.0](./LICENSE) 开源许可证。
