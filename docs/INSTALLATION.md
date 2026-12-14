# Windows Installation Guide (Windows 10 / Windows 11)

## Option A: Install via Windows Installer (`.exe`)
1. Run `release/Bumble-Bee-Setup-1.0.0.exe` (built via `npm run dist:win`).
2. Choose your install directory and create the Desktop / Start Menu shortcuts.
3. Launch **Bumble Bee**.
4. *(Optional for enhanced offline STT & neural TTS)* Install Python 3.12+ and run:
   ```powershell
   py -3.12 -m pip install -r python/voice_engine/requirements.txt
   ```

## Option B: Build & Run from Source
### Prerequisites
- **Windows 10 or Windows 11** (includes `.NET Framework 4.x` `csc.exe` + `UIAutomationClient.dll` out of the box)
- **Node.js 22+** (`node -v`)
- **Python 3.12** (`py --list`)
- **Google Chrome** or **Microsoft Edge** (used by `playwright-core` for browser automation)

### Steps
1. Open PowerShell in the project root:
   ```powershell
   npm install
   ```
2. Install Python voice engine packages:
   ```powershell
   py -3.12 -m pip install -r python/voice_engine/requirements.txt
   ```
   *(Minimum required for speaker verification & WebSocket bridge: `numpy` and `websockets`. Add `faster-whisper` and `edge-tts` for offline Whisper STT and neural voice output.)*
3. Build the C# Windows UI Automation bridge (`BumbleBee.UIA.exe`), React frontend, and Electron main process:
   ```powershell
   npm run build
   ```
4. Start Bumble Bee in development mode:
   ```powershell
   npm run dev
   ```
5. Build the distributable Windows NSIS `.exe` installer:
   ```powershell
   npm run dist:win
   ```

