# Troubleshooting Guide

### 1. Python Voice Engine shows `PYTHON ENGINE OFFLINE`
- Verify Python 3.12 is installed (`py --list`).
- Ensure required packages are installed:
  ```powershell
  py -3.12 -m pip install numpy websockets
  ```
- Note: When a voiceprint is enrolled and Python is offline, Bumble Bee **fails closed** (blocks voice commands for security) while still allowing text commands.

### 2. Microphone or Wake Word not capturing speech
- Check Windows **Settings → Privacy & security → Microphone** and ensure desktop apps are allowed to access the microphone.
- Check the top bar in Bumble Bee: ensure **MIC** is not `MIC MUTED`, and **Privacy & AI → Microphone & Voice Input** is toggled ON.
- For offline Whisper transcription without internet/browser SpeechRecognition, install `faster-whisper`:
  ```powershell
  py -3.12 -m pip install faster-whisper edge-tts
  ```

### 3. Screen Vision button is disabled
- Screen Vision is **disabled by default** for privacy.
- Go to **Privacy & AI → Transparent & Revocable Permissions** and enable **Screen Vision (Explicit Only)**.
- Note: Even when enabled, Bumble Bee never captures the screen automatically in the background—only when explicitly asked.

### 4. Browser automation cannot find Chrome
- Playwright uses your installed **Google Chrome** (`C:\Program Files\Google\Chrome\Application\chrome.exe`) or falls back to **Microsoft Edge**.
- Ensure Chrome or Edge is installed and not blocked by enterprise policies.

### 5. `BumbleBee.UIA.exe` missing or fails to start
- Rebuild the native C# UI Automation bridge:
  ```powershell
  npm run build:uia
  ```

### 6. Emergency Stop was triggered
- Press the crimson **HALTED • RESUME** pill in the top bar (or issue a new text/voice command after clearing) to resume normal standby.
- Global hotkey `Ctrl+Shift+Esc` immediately aborts running tasks, cancels pending confirmations, and stops speech output.

