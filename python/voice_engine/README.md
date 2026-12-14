# Bumble Bee Python Voice Engine

Handles:
1. Local speaker voiceprint enrollment (`speaker_verifier.py`)
2. Speaker verification gate (cosine similarity over MFCC + Delta + Pitch + Spectral voiceprint)
3. Wake word detection (`"Hey Bumble Bee"`) & Speech-to-Text (`faster-whisper` when installed)
4. Neural Text-to-Speech (`edge-tts` with `pyttsx3` / Windows SAPI5 fallback)

## Setup
```powershell
py -m pip install -r requirements.txt
```

