# BUMBLE BEE — JARVIS-Inspired Windows Desktop AI Assistant

Bumble Bee is a modular, voice-controlled personal AI assistant built specifically for **Windows 10 and Windows 11**. It combines an Electron + React + Three.js futuristic HUD, a Node.js AI orchestrator & SQLite memory core, a native C#/.NET Windows UI Automation bridge, a Python biometric speaker-verification & speech engine, and Playwright browser automation.

## Architecture Overview

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| Desktop Shell | **Electron 35** | Frameless dark HUD, System Tray, global `Ctrl+Shift+Esc` Emergency Stop, Windows DPAPI key vault (`safeStorage`) |
| Frontend UI | **React 18 + TypeScript + Tailwind + Three.js** | 3D audio-reactive neural core, voice wave visualizer, task timeline, system telemetry, assistant hub, privacy controls |
| AI Orchestrator & DB | **Node.js 22+ (`node:sqlite`, `ws`, `zod`, `docx`)** | Multi-provider LLM planner, controlled 30+ tool registry, SQLite local memory, reminders, calendar, notes, `.docx` reports |
| Windows Automation | **C# / .NET Framework 4.x (`BumbleBee.UIA.exe`)** | `System.Windows.Automation` UI inspection/clicks, `SendInput` mouse/keyboard, window control, Core Audio volume/mute, Screen Capture, SAPI5 fallback |
| Browser Automation | **Playwright (`playwright-core`)** | Live Chrome/Edge web research, page extraction, form filling, explicit screenshots |
| Voice & Speaker Lock | **Python 3.12 (`websockets`, `numpy`, `faster-whisper`, `edge-tts`)** | Wake phrase `"Hey Bumble Bee"`, local MFCC+Pitch speaker enrollment & verification gate, STT & neural TTS |

## Quick Links
- [Installation Guide](docs/INSTALLATION.md)
- [AI Provider & API Setup](docs/API_SETUP.md)
- [Voice Enrollment & Speaker Verification](docs/VOICE_ENROLLMENT.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Implemented & Optional Features](docs/FEATURE_MATRIX.md)

## Quick Start (Development)
```powershell
npm install
npm run build
npm run dev
```

## Build Windows Installer (`.exe`)
```powershell
npm run dist:win
```
Output installer: `release/Bumble-Bee-Setup-1.0.0.exe`.

