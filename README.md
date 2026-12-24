<div align="center">
  <img src="public/icon-512.png" width="80" alt="AirNote Personal Logo" />
  <h1>AirNote Personal</h1>
  <p><strong>A lightweight, private, 100% offline desktop notebook for macOS and Windows with local SQLite and app lock.</strong></p>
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
    <a href="https://airnote.uk/en/personal/">Website</a> ·
    <a href="https://github.com/airnote-app/personal/releases/latest">Download macOS (.dmg) / Windows (.exe)</a> ·
    <a href="https://airnote.uk/en/compare/">Compare</a> ·
    <strong>English</strong> | <a href="./README-zh.md">简体中文</a>
  </p>
</div>

## Overview

**AirNote Personal** is a pure offline desktop notebook for **macOS and Windows** built on OneNote’s three-level hierarchy (`Notebook → Section → Page / Subpage`) with a translucent glass-style UI. With zero accounts, zero network requests, and zero local HTTP ports, all notes, attachments, and full-text search indexes stay strictly on your machine — while sharing the same SQLite schema as AirNote Cloud and supporting one-way import of single-file `.airnote` backups from single-user Cloud instances.

> Try the interactive workspace preview on the [AirNote website](https://airnote.uk/en/#stageWrap).

### AirNote Family

| Edition | Repository | Positioning |
| :--- | :--- | :--- |
| **AirNote Personal** *(this repo)* | [airnote-app/personal](https://github.com/airnote-app/personal) | 100% offline desktop app for macOS & Windows with local SQLite and privacy lock |
| **AirNote Cloud** | [airnote-app/cloud](https://github.com/airnote-app/cloud) | Self-hosted web app (Cloudflare Workers / Docker / Node.js) with invite-only multi-user isolation and 2FA |
| **Official Website** | [airnote-app/site](https://github.com/airnote-app/site) | Product overview, interactive previews, edition picker, and guides at [airnote.uk](https://airnote.uk/en/) |

## Features

- **🔒 100% Offline & Zero Login**: No backend server and no listening HTTP ports. Open straight into your workspace; every note, attachment, and index is stored locally under `~/Library/Application Support/AirNote/` (macOS) or `%APPDATA%\airnote-personal\` (Windows) through isolated Electron IPC.
- **🗂️ OneNote-Style 3-Level Hierarchy & Shared SQLite Schema**: Reuses the same `notebooks / sections / pages / attachments / pages_fts` schema as AirNote Cloud (SQLite WAL + FTS5 millisecond bilingual search, collapsible subpages, Markdown paste rendering, mouse-resizable images). Supports one-way import of single-file `AIRNOTE_ARCHIVE1` `.airnote` backups exported from AirNote Cloud *(privacy note: Cloud’s export is an instance-wide backup containing every member’s notes, and Personal imports all members’ notes and attachments into a single local workspace without user isolation — only import single-user Cloud backups, and never share a multi-user instance backup with individual members; importing Personal backups, including password-protected `AIRNOTE_ARCHIVE2` archives, into Cloud is not currently supported)*.
- **👆 Native Privacy Protection**:
  - Optional local app lock backed by Node’s native `crypto.scrypt` passcode on macOS and Windows, plus macOS **Touch ID** unlock (and Touch ID / macOS login password recovery).
  - Auto-lock on lid close, display sleep, idle timeout, or instantly via `⌘⇧L` (macOS) / `Ctrl+Shift+L` (Windows).
  - Opt-in workspace privacy blur when the window loses focus (disabled by default in Settings; blurs the main workspace and does not obscure open modal overlays such as Quick Search).
  - Hardened filesystem permissions on data directories (`0700`) and database files (`0600`) on POSIX systems.
- **💾 Automatic Snapshots & Native Export**:
  - One-click export/import of cross-platform `.airnote` archives with optional standalone AES-256-GCM passphrase encryption.
  - Automatic daily SQLite WAL online hot snapshots (retaining up to 10 snapshots).
  - Native save dialog to export any page to **Markdown** or **PDF**.
- **🖥️ Native macOS & Windows Experience**: Inset window traffic lights (`hiddenInset`) on macOS and seamless `titleBarOverlay` on Windows, system-synced `Light / Dark / System` themes, persistent menu bar / system tray icon, global quick-summon shortcut (`⌥ Space` on macOS / `Alt+Shift+Space` on Windows), and native bilingual right-click context menus.
- **🌐 Bilingual Interface**: Built-in Simplified Chinese and English UI with instant `System / 简体中文 / English` switching — synchronizing renderer UI, native application menus, context menus, tray menus, and system dialogs.

## Installation

### macOS (Apple Silicon)

1. Download the latest `AirNote-Personal-*-arm64.dmg` installer from [GitHub Releases](https://github.com/airnote-app/personal/releases/latest).
2. Open the `.dmg` and drag **AirNote Personal** into **Applications**.
3. Community builds are currently not notarized with an Apple Developer certificate:
   - **“Unverified developer” warning**: Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** to approve the app using macOS’s standard workflow.
   - **“App is damaged” warning**: First re-download the official `.dmg` from [GitHub Releases](https://github.com/airnote-app/personal/releases/latest) to rule out a corrupted or modified file. Only if you have verified the official release artifact and macOS still blocks the unsigned bundle due to Gatekeeper quarantine, you can clear its quarantine attribute:

```bash
xattr -d com.apple.quarantine "/Applications/AirNote Personal.app"
```

### Windows (x64)

1. Download the latest `AirNote-Personal-*-win-x64-setup.exe` installer from [GitHub Releases](https://github.com/airnote-app/personal/releases/latest).
2. Double-click the `.exe` to run the installation wizard (supports custom installation directory; uninstalling preserves your local notes in `%APPDATA%\airnote-personal\`).
3. Community builds are currently not code-signed: if Windows SmartScreen prompts **“Windows protected your PC”**, verify the download came from the official GitHub Release, then click **More info → Run anyway**.

## Tech Stack

- **Desktop Runtime**: [Electron 35](https://www.electronjs.org/) · [electron-builder](https://www.electron.build/) · Swift *(native macOS Touch ID helper)*
- **Frontend**: [React 19](https://react.dev/) · [Vite 6](https://vite.dev/) · [Tailwind CSS v4](https://tailwindcss.com/) · [TipTap 3](https://tiptap.dev/) · [i18next](https://www.i18next.com/)
- **Storage & Validation**: [Node.js `node:sqlite`](https://nodejs.org/api/sqlite.html) (SQLite WAL + FTS5) · [Zod](https://zod.dev/)

## Development & Packaging

```bash
# Install dependencies (allow postinstall scripts for electron and esbuild if restricted)
npm install

# Run development mode (Vite renderer + main/preload watch + Electron)
npm run dev

# Type-checking and automated tests
npm run typecheck
npm test

# Build production bundles
npm run build

# Package macOS .dmg and .zip installers (output to release/)
npm run build:mac

# Package Windows x64 NSIS .exe installer (run on Windows or via GitHub Actions)
npm run build:win
```

> For the full macOS & Windows release checklist (version bumping, annotated tags, GitHub Release publishing, and Windows Actions build), see [docs/release.md](./docs/release.md).

## Project Structure

```text
AirNote-Desktop
├── src
│   ├── shared                  # Shared language registry, contracts & Zod schemas
│   ├── main                    # Electron main process
│   │   ├── db                  # Local SQLite WAL + FTS5 storage & schema migrations
│   │   ├── i18n                # Main-process localization for native menus & dialogs
│   │   ├── ipc                 # Isolated IPC handlers
│   │   ├── locales             # zh-CN & en dictionaries for main process
│   │   └── services            # App lock, Touch ID bridge, snapshots & Markdown/PDF export
│   ├── preload                 # Context-isolated preload bridge (index.cts)
│   └── renderer                # React 19 renderer UI
│       ├── api                 # Typed IPC bridge client
│       ├── components          # Workspace, editor, modals, search & lock screen
│       ├── i18n                # i18next initialization & formatters
│       ├── locales             # zh-CN & en UI dictionaries
│       ├── stores              # Workspace state management
│       └── styles              # Translucent glass themes & desktop styles
├── scripts                     # Icon builder & Swift Touch ID helper build scripts
├── build                       # Compiled macOS icon (.icns) & Touch ID auth helper
├── public                      # App icons & favicons
├── docs                        # Release guide
├── tests                       # Automated test suites
└── electron-builder.yml        # macOS packaging configuration
```

## License

This project is licensed under the [GNU AGPL-3.0](./LICENSE) license.
