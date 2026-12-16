# AirNote Personal

> 轻盈、私密、完全离线的单机桌面记事本（Electron 35 + 原生 `node:sqlite` WAL/FTS5 + React 19 + TipTap 3 + 液态琉璃双主题）。

## AirNote 产品家族

- **官方网站**：[https://ainote.uk](https://ainote.uk)
- **AirNote Personal（单机个人版 · 本仓库）**：[airnote-app/personal](https://github.com/airnote-app/personal)
- **AirNote Cloud（私有云端版）**：[airnote-app/cloud](https://github.com/airnote-app/cloud)
- **官网仓库**：[airnote-app/site](https://github.com/airnote-app/site)

## 核心特性

- **纯离线、免登录直达工作台**：零后端服务器、零 HTTP 端口监听，所有笔记、附件与全文索引均通过 Electron 隔离 IPC 存储在本地 `~/Library/Application Support/AirNote/`。
- **与 AirNote-Cloud 同构的 SQLite 表结构**：复用 `notebooks / sections / pages / attachments / pages_fts`（WAL + FTS5 毫秒级中英文混合检索），支持 `.airnote` 备份归档互通。
- **原生隐私保护体系**：
  - 可选本地应用锁（Node 原生 `crypto.scrypt` 口令 + macOS **Touch ID** 指纹解锁，忘记口令时支持通过 **Touch ID / macOS 登录密码** 验证身份重置或关闭）；
  - 合盖/息屏自动锁定、闲置自动锁定、快捷键 `⌘⇧L` 一键锁定；
  - 窗口失焦防窥模糊；
  - 数据目录与数据库文件权限收紧（`0700` / `0600`）。
- **防丢备份与原生导出**：
  - 一键导出/导入 `.airnote` 备份包（支持可选 AES-256-GCM 独立口令加密）；
  - SQLite WAL 在线热备份自动快照（每日自动生成，最多保留 10 份）；
  - 原生系统弹窗导出单页为 **Markdown** 或 **PDF**。
- **macOS 原生桌面体验**：红绿灯内嵌（`hiddenInset`）、跟随系统深浅色切换「冰晶晨露 / 星钻夜幕」、菜单栏常驻图标、全局呼出快捷键（`⌥ Space`）。
- **多语言界面**：内置简体中文与 English 双语界面，支持「跟随系统 / 简体中文 / English」即时切换，原生应用菜单、托盘菜单与系统对话框同步本地化。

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
```

完整发版流程（版本号递增、打 Tag 与发布 GitHub Release）见 [docs/release.md](./docs/release.md)。
