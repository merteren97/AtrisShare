<div align="center">
  <h1>AtrisShare</h1>
  <p><strong>AI-powered YouTube Video &amp; Shorts Studio — local-first, open-source, and you in control.</strong></p>
  <p>
    <a href="README.md"><strong>English</strong></a> ·
    <a href="README.tr.md">Türkçe</a> ·
    <a href="https://atrishub.com">AtrisHub</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/version-v2-rose" alt="AtrisShare v2" />
    <img src="https://img.shields.io/badge/desktop-Tauri%202-24C8DB" alt="Tauri 2" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="GNU General Public License v3.0" /></a>
  </p>
</div>

## Overview

**AtrisShare v2** is an open-source (GPL-3.0), local-first **Tauri 2** desktop application built for AI-assisted **YouTube Video & Shorts** production. Organize multiple YouTube channels and local workspaces, import footage, cut and version timelines non-destructively (`v1 / v2 / v3`), switch AI engines and models globally from the top bar, package titles/covers/tags with live preview, and render through a parallel **Smart Queue**.

- **Multi-Channel YouTube Hub** — Separate channel workspaces (connected YouTube OAuth channels or offline local workspaces), live permission badges (Read / Analytics / Upload / Thumbnail), and a configurable working folder.
- **Full-Screen Studio Workbench** — Guided 4-step pipeline (**1. Media → 2. Studio & Timeline → 3. Title & Cover → 4. Publish**) with 16:9 and 9:16 Shorts preview, timeline cuts, MP4 rendering, and full **Dark / Light** theme parity.
- **Non-Destructive Video & Shorts Versioning** — Create iterative revisions (`v1`, `v2`, `v3`, …) with quick prompt chips (tighter hook, faster pace, caption emphasis, audio balance, 9:16 focus), current-playhead timestamp pinning, and instant rollback across revision history.
- **Global Top-Right AI Selector** — Switch AI backend and model instantly across every screen: **Automatic**, **Local Engine**, **AGY CLI**, **Codex CLI**, or **OpenCode CLI**.
- **YouTube Package & Smart Parallel Queue** — Edit SEO title, description, tags, Shorts toggle, visibility, and thumbnails alongside a live YouTube preview. Heavy FFmpeg render and AI edit jobs run through a durable **Smart Queue** with configurable concurrency (`1–4` parallel heavy slots).
- **Bilingual & Human-in-the-Loop** — Complete **English / Turkish** UI. Publishing and YouTube OAuth/PKCE actions remain explicitly human-approved with local credential storage (Windows DPAPI vault).

## Screenshots

### Multi-Channel YouTube Hub
Manage connected channels and local workspaces in isolated spaces with direct entry into the full-screen Studio.

![AtrisShare v2 Multi-Channel Hub (Dark)](docs/screenshots/channel-hub-dark.png)

### Channel Drafts & Workspace Overview
Browse video and Shorts drafts per channel before jumping into editing or packaging.

![AtrisShare v2 Channel Drafts (Dark)](docs/screenshots/channel-drafts-dark.png)

### Full-Screen Studio Workbench (Dark & Light)
Cut footage on the timeline, toggle 16:9 / 9:16 Shorts framing, generate AI cuts, and export MP4 — crafted for both dark and light themes.

| Dark Theme | Light Theme |
| :---: | :---: |
| ![Studio Workbench Dark](docs/screenshots/studio-workbench-dark.png) | ![Studio Workbench Light](docs/screenshots/studio-workbench-light.png) |

### Video & Shorts Versioning (`v1 / v2 / v3`)
Iterate on edits with revision history, quick adjustment chips, timestamp markers, and instant switching between versions.

![Studio Versioning v1 v2 v3](docs/screenshots/studio-revisions-dark.png)

### Top-Right AI Engine & Model Selector
Pick your active AI engine (`Automatic`, `Local Engine`, `AGY CLI`, `Codex CLI`, `OpenCode CLI`) and model globally from the header popover.

![AI Engine and Model Selector](docs/screenshots/ai-selector-dark.png)

### YouTube Package & Smart Parallel Queue
Prepare titles, descriptions, tags, thumbnails, and visibility with a live YouTube preview while tracking parallel render and AI jobs in the Smart Queue drawer.

![YouTube Package and Smart Queue](docs/screenshots/package-queue-dark.png)

## Getting Started

### Prerequisites

- **Node.js 22 LTS** (see [`.nvmrc`](.nvmrc)) and **npm 10+**
- For native desktop builds (`tauri:dev` / `tauri:build`): **Rust stable**, Tauri 2 system prerequisites, and on Windows **WebView2** + **Microsoft C++ Build Tools**.
- Media tools (**FFmpeg / FFprobe**) are reused if available on `PATH` or auto-prepared in the workspace data directory on Windows/Linux x64 with SHA-256 verification.

### Commands

```bash
npm install                          # Install workspace dependencies
npm run dev                          # Start browser dev server (http://127.0.0.1:1438)
npm run tauri:dev                    # Launch native Tauri 2 desktop app
npm run typecheck                    # Run TypeScript checks across root & desktop
npm run build                        # Build core services and desktop frontend
node --test tests/v2-studio.test.mjs # Run AtrisShare v2 Studio tests
```

## Project Layout

```text
apps/
  desktop/
    src/views/              ChannelHubView, ChannelDraftsView, StudioView
    src/components/         Topbar, AiSelectorPopover, QueueDrawer, SettingsDrawer, Modals
    src/styles/             Design tokens & Dark/Light themes
    src-tauri/              Tauri 2 native shell, icons & media import commands
  preview-cli/              Feature/status manifest
services/
  local-api/src/v2/         v2 routes, store, workspace, AI engine, queue & YouTube hub
  mcp-server/               Scoped stdio MCP server
packages/
  domain/                   Shared contracts & schemas
  media-engine/             Managed FFmpeg/FFprobe, proxies, exports & transcription
  ai-bridge/                Isolated AI CLI bridge
  storage/                  SQLite repositories & DPAPI credential vault
tests/
  v2-studio.test.mjs        AtrisShare v2 Studio test suite
docs/
  screenshots/              Verified Playwright UI showcase screenshots
```

## Documentation & Links

- [Architecture & trust boundaries](docs/ARCHITECTURE.md)
- [YouTube OAuth & publishing guide](docs/YOUTUBE.md)
- [Local workspace & API](docs/LOCAL-WORKSPACE.md)
- [Packaging & manual GitHub releases](docs/PACKAGING.md)
- [Automatic updates](docs/UPDATES.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## Atris Ecosystem

Discover more Atris applications at **[atrishub.com](https://atrishub.com)**.
AtrisShare is a standalone open-source repository; running it locally does not require AtrisHub credentials.

## License

Licensed under the [GNU General Public License v3.0 (GPL-3.0)](LICENSE). See [NOTICE](NOTICE) for third-party notices.
Third-party AI CLIs, platform APIs, media assets, and runtime dependencies retain their respective licenses and terms.
