# AI Brain & API Setup Instructions

Bumble Bee **never** hardcodes credentials or API keys in source code. API keys are encrypted at rest on your Windows user account using Electron's `safeStorage` (Windows DPAPI) inside `%APPDATA%\bumble-bee\bumblebee-data\secrets.vault.json`.

## Supported AI Providers
Open **Privacy & AI → AI Brain & Encrypted API Vault** inside Bumble Bee and select one of:

1. **OpenAI** (`gpt-4o-mini`, `gpt-4o`)
   - Supports full multi-step tool calling and Screen Vision image analysis.
   - Alternative environment variable: `$env:OPENAI_API_KEY`
2. **Google Gemini** (`gemini-2.5-flash`, `gemini-2.5-pro`)
   - Uses Google's OpenAI-compatible endpoint with tool calling & multimodal Vision.
   - Alternative environment variable: `$env:GEMINI_API_KEY`
3. **Anthropic Claude** (`claude-3-5-sonnet-latest`, `claude-3-7-sonnet-latest`)
   - Uses Anthropic Messages API with tool use.
   - Alternative environment variable: `$env:ANTHROPIC_API_KEY`
4. **OpenRouter** (`openai/gpt-4o-mini`, `anthropic/claude-3.5-sonnet`, etc.)
   - Alternative environment variable: `$env:OPENROUTER_API_KEY`
5. **Ollama (100% Local & Offline)** (`llama3.1`, `qwen2.5`, etc.)
   - Install Ollama for Windows, run `ollama pull llama3.1`, select **Ollama** in Bumble Bee (`http://127.0.0.1:11434`). No API key required.

## Out-of-the-Box Local Mode (No API Key Required)
Even before adding an API key, Bumble Bee's built-in Local Command Router executes core commands immediately:
- `"Open Chrome"` / `"Open Word"` / `"Open VS Code"`
- `"Research best laptops for engineering students and prepare a report in Word"`
- `"Set volume to 50"` / `"Mute"`
- `"Daily briefing"` / `"Weather in Mumbai"`
- `"Remind me in 10 minutes to join call"`
- `"Find files for report"`
- `"Analyze my screen"` (when `Screen Vision` permission is enabled)

