# AirNote Personal 发版指南（macOS & Windows Release）

本文档记录 **AirNote Personal（`airnote-app/personal`）** 的标准发版流程。当前采用**本机 macOS（Apple Silicon）打包 `.dmg` + GitHub Actions（`windows-latest`）自动打包 Windows x64 `.exe` + Git Annotated Tag + GitHub Release** 的方式发布。

---

## 前置条件

- macOS（Apple Silicon）开发机，已安装 Xcode Command Line Tools（`swiftc`、`iconutil`、`sips` 用于编译 Touch ID Helper 与 `.icns` 图标）
- Node.js 与 `npm` 依赖已就绪（`npm install`）
- 已安装并登录 GitHub CLI：`gh auth status`

---

## 1. 发版前检查

确保当前在 `main` 分支、工作区干净，且类型检查与自动化测试全部通过：

```bash
cd /Users/patrick/Projects/AirNote/AirNote-Desktop
git status
npm run typecheck
npm test
```

查看上一版本以来的提交记录，确认本次版本号（遵循语义化版本，如 `0.2.1`、`0.3.0`）：

```bash
git log $(git describe --tags --abbrev=0)..HEAD --oneline
```

---

## 2. 递增版本号并提交

使用 `npm version --no-git-tag-version` 同步更新 `package.json` 与 `package-lock.json`：

```bash
VERSION=0.2.1

npm version "$VERSION" --no-git-tag-version
git add package.json package-lock.json
git commit -m "chore(release): bump version to v$VERSION"
git push origin main
```

---

## 3. 本机打包 macOS 安装包

执行一键构建与打包脚本：

```bash
npm run build:mac
```

该命令会依次完成：
1. `build:renderer`（Vite 构建前端）
2. `build:main` & `build:preload`（编译 Electron 主进程与 Preload）
3. `prepare:macos-auth`（编译 `scripts/macos-auth-helper.swift` → `build/airnote-macos-auth`）
4. `prepare:icons`（生成 `build/icon.icns`）
5. `electron-builder --mac`（按 `electron-builder.yml` 输出至 `release/`）

打包完成后确认产物存在：

```bash
ls -lh "release/AirNote-Personal-${VERSION}-arm64.dmg"
```

---

## 4. 创建并推送 Annotated Tag

```bash
git tag -a "v$VERSION" -m "AirNote Personal v$VERSION"
git push origin "v$VERSION"
```

---

## 5. 发布 GitHub Release

先准备一份发版说明文件（例如 `/tmp/release-notes-v${VERSION}.md`），沿用既有双语模板：

```markdown
## ✨ AirNote Personal v0.2.1

### 新增与优化 / What's New

- **功能标题 / English Title**：
  - 变更说明……

### 安装说明 / Installation (macOS Apple Silicon)

1. 下载下方 `AirNote-Personal-0.2.1-arm64.dmg`，双击打开并将 AirNote Personal 拖入 `Applications`（应用程序）。
2. 由于本版本尚未经过 Apple Developer 公证，首次打开如提示「无法验证开发者」或「已损坏」，请在终端执行一次放行命令后重新打开：
   ```bash
   xattr -cr "/Applications/AirNote Personal.app"
   ```

🌐 官方网站 / Website: https://airnote.uk
```

通过 `gh release create` 创建 Release 并上传 `.dmg`（安装包约 113 MB，上传耗时视网络而定，期间 GitHub 会先显示为 Draft，上传完成后自动转正发布）：

```bash
gh release create "v$VERSION" \
  "release/AirNote-Personal-${VERSION}-arm64.dmg" \
  --repo airnote-app/personal \
  --title "AirNote Personal v$VERSION" \
  --notes-file "/tmp/release-notes-v${VERSION}.md"
```

---

## 6. Windows 安装包自动构建与挂载（GitHub Actions）

推送 `v*` Tag 后，GitHub Actions（[`.github/workflows/build-windows.yml`](../.github/workflows/build-windows.yml)）会自动在 `windows-latest` 上执行 `typecheck`、`test` 与 `npm run build:win`，生成 `AirNote-Personal-${VERSION}-win-x64-setup.exe`：

- 若第 5 步已创建对应 Release，工作流完成后会自动将 `.exe` 挂载到该 Release（无需手动上传）。
- 也可在任意提交上通过 GitHub Actions 手动触发 **Build Windows Installer**（`workflow_dispatch`）下载测试安装包；若填写 `release_tag`（如 `v0.2.2`），还可将 `.exe` 补传到指定 Release。

查看构建状态：

```bash
gh run list --repo airnote-app/personal --workflow build-windows.yml --limit 5
```

---

## 7. 发布后核验

确认 Release 已正式发布（`isDraft: false`）且 `.dmg` 与 Windows `.exe` 资产均上传完整：

```bash
gh release view "v$VERSION" --repo airnote-app/personal \
  --json tagName,isDraft,url,assets
```

> 官网 [https://airnote.uk](https://airnote.uk) 的所有下载按钮均指向 `https://github.com/airnote-app/personal/releases/latest`，新 Release 正式发布后官网会自动指向最新版本，无需改动官网仓库。

---

## 常用补救命令

- **重传 / 替换已发布版本的 `.dmg`**：
  ```bash
  gh release upload "v$VERSION" "release/AirNote-Personal-${VERSION}-arm64.dmg" \
    --repo airnote-app/personal --clobber
  ```
- **仅修改 Release 文案**：
  ```bash
  gh release edit "v$VERSION" --repo airnote-app/personal \
    --notes-file "/tmp/release-notes-v${VERSION}.md"
  ```
- **撤回刚发出的错误 Release 与 Tag**：
  ```bash
  gh release delete "v$VERSION" --repo airnote-app/personal --yes
  git push origin ":refs/tags/v$VERSION"
  git tag -d "v$VERSION"
  ```
