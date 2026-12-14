"""
Bumble Bee Voice Engine: WebSocket Server for Wake Word, STT, Speaker Verification & Neural TTS.
Connects to Node Orchestrator / Electron UI on ws://127.0.0.1:<port>.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import difflib
import io
import json
import os
import re
import tempfile
import wave
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np
import websockets

from speaker_verifier import SAMPLE_RATE, SpeakerProfileStore

# Optional heavy backends loaded gracefully if installed
try:
    from faster_whisper import WhisperModel  # type: ignore
except Exception:
    WhisperModel = None

try:
    import edge_tts  # type: ignore
except Exception:
    edge_tts = None

try:
    import pyttsx3  # type: ignore
except Exception:
    pyttsx3 = None


WAKE_VARIANTS = [
    "hey bumble bee",
    "hey bumblebee",
    "hi bumble bee",
    "ok bumble bee",
    "bumble bee",
    "bumblebee",
]


def detect_wake_phrase(text: str, custom_phrase: str = "hey bumble bee") -> tuple[bool, str]:
    clean = re.sub(r"[^\w\s]", " ", (text or "").lower()).strip()
    clean = re.sub(r"\s+", " ", clean)
    if not clean:
        return False, ""

    variants = list(dict.fromkeys([custom_phrase.lower().strip()] + WAKE_VARIANTS))
    for v in variants:
        if clean.startswith(v):
            remainder = clean[len(v) :].strip()
            return True, remainder
        idx = clean.find(v)
        if idx != -1:
            remainder = clean[idx + len(v) :].strip()
            return True, remainder

    # Fuzzy check on first 3 words for slight STT variations ("hey mumble bee", "hey bumble be")
    words = clean.split()
    if len(words) >= 2:
        prefix3 = " ".join(words[:3])
        prefix2 = " ".join(words[:2])
        for target in ("hey bumble bee", "hey bumblebee", "bumble bee"):
            ratio3 = difflib.SequenceMatcher(None, prefix3, target).ratio()
            ratio2 = difflib.SequenceMatcher(None, prefix2, target).ratio()
            if ratio3 >= 0.78:
                return True, " ".join(words[3:])
            if ratio2 >= 0.80:
                return True, " ".join(words[2:])

    return False, clean


class VoiceEngineService:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.store = SpeakerProfileStore(data_dir / "voiceprints" / "primary_user.json")
        self.whisper_model = None
        self.whisper_attempted = False
        self.threshold = 0.80
        self.wake_phrase = "hey bumble bee"
        self.wake_enabled = True
        self.require_verification = True
        self.tts_voice = "en-US-GuyNeural"
        self.tts_rate = "+5%"
        self.stt_backend = "faster-whisper" if WhisperModel else "fallback-hint"
        self.enroll_buffer: list[np.ndarray] = []

    def _ensure_whisper(self):
        if self.whisper_model is not None or self.whisper_attempted:
            return self.whisper_model
        self.whisper_attempted = True
        if WhisperModel is None:
            return None
        try:
            model_size = os.environ.get("BUMBLEBEE_WHISPER_MODEL", "tiny.en")
            self.whisper_model = WhisperModel(model_size, device="cpu", compute_type="int8")
        except Exception:
            self.whisper_model = None
        return self.whisper_model

    def transcribe_pcm(self, audio: np.ndarray) -> str:
        model = self._ensure_whisper()
        if model is None:
            return ""
        segments, _ = model.transcribe(audio.astype(np.float32), beam_size=1, language="en", vad_filter=True)
        text = " ".join(seg.text.strip() for seg in segments).strip()
        return text

    async def synthesize_tts(self, text: str, voice: Optional[str] = None, rate: Optional[str] = None) -> Dict[str, Any]:
        clean = (text or "").strip()
        if not clean:
            return {"ok": False, "error": "Empty TTS text"}

        selected_voice = voice or self.tts_voice
        selected_rate = rate or self.tts_rate

        if edge_tts is not None:
            try:
                communicate = edge_tts.Communicate(clean, selected_voice, rate=selected_rate)
                buf = io.BytesIO()
                async for chunk in communicate.stream():
                    if chunk["type"] == "audio":
                        buf.write(chunk["data"])
                raw = buf.getvalue()
                if len(raw) > 0:
                    return {
                        "ok": True,
                        "format": "audio/mp3",
                        "base64Audio": base64.b64encode(raw).decode("ascii"),
                        "backend": "edge-tts",
                    }
            except Exception:
                pass

        if pyttsx3 is not None:
            try:
                with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
                    wav_path = tf.name
                engine = pyttsx3.init()
                engine.save_to_file(clean, wav_path)
                engine.runAndWait()
                data = Path(wav_path).read_bytes()
                try:
                    Path(wav_path).unlink()
                except Exception:
                    pass
                return {
                    "ok": True,
                    "format": "audio/wav",
                    "base64Audio": base64.b64encode(data).decode("ascii"),
                    "backend": "pyttsx3",
                }
            except Exception:
                pass

        return {"ok": False, "fallback": "sapi", "error": "No Python TTS backend available; use Windows SAPI fallback"}

    def get_status(self) -> Dict[str, Any]:
        return {
            "enrolled": self.store.is_enrolled(),
            "profileName": self.store.profile_name,
            "sampleCount": len(self.store.samples),
            "enrolledAt": self.store.enrolled_at,
            "engineBackend": f"NumPy-MFCC+Pitch ({self.stt_backend})",
            "pythonConnected": True,
            "whisperAvailable": WhisperModel is not None,
            "edgeTtsAvailable": edge_tts is not None,
        }


def decode_pcm16_base64(b64: str) -> np.ndarray:
    raw = base64.b64decode(b64)
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    return arr


async def handle_connection(ws, service: VoiceEngineService):
    async for raw in ws:
        req_id = None
        try:
            msg = json.loads(raw)
            req_id = msg.get("id")
            action = msg.get("action", "")
            payload = msg.get("payload") or {}

            if action == "ping":
                resp = {"ok": True, "data": service.get_status()}
            elif action == "get_status":
                resp = {"ok": True, "data": service.get_status()}
            elif action == "set_config":
                if "threshold" in payload:
                    service.threshold = float(payload["threshold"])
                if "wakePhrase" in payload:
                    service.wake_phrase = str(payload["wakePhrase"])
                if "wakeEnabled" in payload:
                    service.wake_enabled = bool(payload["wakeEnabled"])
                if "requireVerification" in payload:
                    service.require_verification = bool(payload["requireVerification"])
                if "ttsVoice" in payload:
                    service.tts_voice = str(payload["ttsVoice"])
                resp = {"ok": True, "data": service.get_status()}
            elif action == "enroll_sample":
                audio = decode_pcm16_base64(payload["pcm16Base64"])
                res = service.store.add_enrollment_audio(audio, payload.get("profileName"))
                resp = {"ok": True, "data": {**res, "status": service.get_status()}}
            elif action == "enroll_clear":
                service.store.clear()
                resp = {"ok": True, "data": {"cleared": True, "status": service.get_status()}}
            elif action == "verify_audio":
                audio = decode_pcm16_base64(payload["pcm16Base64"])
                ver = service.store.verify(audio, threshold=float(payload.get("threshold", service.threshold)))
                resp = {"ok": True, "data": ver}
            elif action == "process_utterance":
                audio = decode_pcm16_base64(payload["pcm16Base64"])
                manual = bool(payload.get("manual", False))
                transcript = payload.get("transcriptHint") or service.transcribe_pcm(audio)

                # Step 1: Mandatory Voice Verification Gate before command execution if enrolled
                if service.store.is_enrolled() and service.require_verification:
                    ver = service.store.verify(audio, threshold=service.threshold)
                else:
                    ver = {
                        "verified": True,
                        "score": 1.0,
                        "threshold": service.threshold,
                        "speaker": "unrestricted_mode" if not service.store.is_enrolled() else service.store.profile_name,
                        "reason": "Verification bypassed (no voice enrolled yet)" if not service.store.is_enrolled() else "Verification disabled",
                    }

                wake_detected, command_text = (True, transcript) if manual else detect_wake_phrase(transcript, service.wake_phrase)
                resp = {
                    "ok": True,
                    "data": {
                        "transcript": transcript,
                        "commandText": command_text,
                        "wakeDetected": wake_detected,
                        "verification": ver,
                        "allowed": bool(ver["verified"] and (manual or not service.wake_enabled or wake_detected)),
                    },
                }
            elif action == "tts_speak":
                tts = await service.synthesize_tts(
                    payload.get("text", ""),
                    voice=payload.get("voice"),
                    rate=payload.get("rate"),
                )
                resp = {"ok": tts.get("ok", False), "data": tts}
            else:
                resp = {"ok": False, "error": f"Unknown voice engine action: {action}"}

            if req_id is not None:
                resp["id"] = req_id
            await ws.send(json.dumps(resp))
        except Exception as exc:
            err = {"ok": False, "error": str(exc)}
            if req_id is not None:
                err["id"] = req_id
            await ws.send(json.dumps(err))


async def main():
    parser = argparse.ArgumentParser(description="Bumble Bee Python Voice Engine")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data-dir", type=str, default=str(Path.cwd() / "data"))
    args = parser.parse_args()

    service = VoiceEngineService(Path(args.data_dir))
    async with websockets.serve(lambda ws: handle_connection(ws, service), "127.0.0.1", args.port, max_size=20 * 1024 * 1024):
        print(json.dumps({"ready": True, "port": args.port, "status": service.get_status()}), flush=True)
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())

