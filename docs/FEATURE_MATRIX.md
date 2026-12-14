# Bumble Bee — Implemented & Optional Features Matrix

## Implemented & Tested Core Features
1. **Desktop App & Futuristic HUD**: Electron 35 + React 18 + TypeScript + Tailwind + Three.js 3D audio-reactive core, voice wave visualizer, dark JARVIS obsidian/amber/cyan theme, frameless custom titlebar, System Tray, global hotkey `Ctrl+Shift+Esc`.
2. **Voice Recognition, Wake Word & Speaker Verification**:
   - Local MFCC + Delta + Pitch + Spectral voiceprint enrollment and cosine-similarity verification gate (`python/voice_engine/speaker_verifier.py`).
   - Wake phrase `"Hey Bumble Bee"` + Push-to-Talk + Microphone privacy mute/revocation.
   - Neural TTS (`edge-tts`) with `pyttsx3` and Windows SAPI5 offline fallback.
3. **Native Windows Laptop Control (`BumbleBee.UIA.exe`)**:
   - Open, focus, minimize, maximize, restore, close, and list application windows.
   - Windows UI Automation tree inspection (`inspect_ui`), UI element click (`uia_click`), and text entry (`uia_set_text`).
   - Win32 `SendInput` mouse clicks, scrolling, Unicode typing, and keyboard shortcuts.
   - Core Audio master volume & mute control, Windows Settings deep links (`ms-settings:`), workstation lock (confirmation-gated).
4. **AI Brain, Web Research & Office Documents**:
   - Multi-provider LLM client (OpenAI, Gemini, Anthropic, OpenRouter, Ollama) + built-in Local Command Router.
   - Autonomous step-by-step `TaskPlan` creation, live timeline streaming, error reporting, and confirmation pausing.
   - Playwright browser control (Chrome/Edge), DuckDuckGo live web search & page extraction.
   - Formatted Microsoft Word (`.docx`) report generator (`docx`) + live Word COM insertion (`office_word_insert`).
   - File search, directory listing, file creation/reading/renaming/moving, and confirmation-gated deletion.
5. **Screen Vision (Explicit Only)**:
   - On-demand full-screen or active-window PNG capture with visible `VISION CAPTURING` indicator and multimodal LLM image analysis.
6. **Personal Assistant & SQLite Memory**:
   - Local SQLite (`node:sqlite`) storage for inspectable/editable memories, timed reminders with desktop notifications, calendar events with `.ics` export, notes with one-click Word export, live Open-Meteo weather, daily briefings, email `mailto:` drafts (confirmation-gated), and WhatsApp message preparation (confirmation-gated).
7. **Security & Privacy**:
   - Zero arbitrary shell/PowerShell execution (`cmd.exe`, `powershell.exe`, `pwsh.exe`, `wscript.exe` blocked).
   - Controlled 30+ tool registry with `zod` validation and 10 revocable permission toggles.
   - Windows DPAPI encrypted credential vault (`safeStorage`).
   - Interactive confirmation modal for destructive/sensitive actions + live audit log.

## Optional / Environment-Dependent Enhancements
- **Offline Whisper STT (`faster-whisper`) & Neural TTS (`edge-tts`)**: Listed in `python/voice_engine/requirements.txt`; install with `py -3.12 -m pip install -r python/voice_engine/requirements.txt` for fully offline high-accuracy speech transcription (uses browser SpeechRecognition hint + local speaker verification when not installed).
- **Cloud Multimodal Vision / Reasoning**: Requires configuring an OpenAI, Google Gemini, Anthropic, or OpenRouter API key in **Privacy & AI** (or running local **Ollama**).
- **Direct SMTP Email Sending**: Currently opens prepared drafts securely in the user's default Windows mail app via `mailto:` with confirmation; direct background SMTP can be added in `assistantService.ts` if desired.

