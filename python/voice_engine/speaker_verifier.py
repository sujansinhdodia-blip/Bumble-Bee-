"""
Local Acoustic Speaker Verification & Enrollment Engine for Bumble Bee.
Computes L2-normalized MFCC + Delta + Pitch + Spectral voiceprint embeddings
using pure NumPy (zero cloud dependency) with optional Resemblyzer upgrade.
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

SAMPLE_RATE = 16000


def _hz_to_mel(hz: np.ndarray) -> np.ndarray:
    return 2595.0 * np.log10(1.0 + hz / 700.0)


def _mel_to_hz(mel: np.ndarray) -> np.ndarray:
    return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)


def _mel_filterbank(num_filters: int, n_fft: int, sample_rate: int) -> np.ndarray:
    low_mel = _hz_to_mel(np.array([80.0]))[0]
    high_mel = _hz_to_mel(np.array([min(7600.0, sample_rate / 2.0)]))[0]
    mel_points = np.linspace(low_mel, high_mel, num_filters + 2)
    hz_points = _mel_to_hz(mel_points)
    bins = np.floor((n_fft + 1) * hz_points / sample_rate).astype(int)

    fbank = np.zeros((num_filters, n_fft // 2 + 1), dtype=np.float64)
    for m in range(1, num_filters + 1):
        left, center, right = bins[m - 1], bins[m], bins[m + 1]
        if center <= left:
            center = left + 1
        if right <= center:
            right = center + 1
        for k in range(left, min(center, fbank.shape[1])):
            fbank[m - 1, k] = (k - left) / float(center - left)
        for k in range(center, min(right, fbank.shape[1])):
            fbank[m - 1, k] = (right - k) / float(right - center)
    return fbank


def _dct_matrix(num_ceps: int, num_filters: int) -> np.ndarray:
    n = np.arange(num_filters)[None, :]
    k = np.arange(num_ceps)[:, None]
    mat = np.cos(math.pi * k * (2.0 * n + 1.0) / (2.0 * num_filters))
    mat *= math.sqrt(2.0 / num_filters)
    mat[0, :] *= 1.0 / math.sqrt(2.0)
    return mat


def _estimate_frame_pitch(frame: np.ndarray, sample_rate: int) -> float:
    min_lag = int(sample_rate / 400.0)  # 400 Hz max pitch
    max_lag = int(sample_rate / 65.0)   # 65 Hz min pitch
    if len(frame) <= max_lag:
        return 0.0
    centered = frame - np.mean(frame)
    energy = float(np.dot(centered, centered))
    if energy < 1e-8:
        return 0.0
    corr = np.correlate(centered, centered, mode="full")
    mid = len(corr) // 2
    ac = corr[mid + min_lag : mid + max_lag] / energy
    if len(ac) == 0:
        return 0.0
    best_idx = int(np.argmax(ac))
    if ac[best_idx] < 0.28:
        return 0.0
    return float(sample_rate) / float(min_lag + best_idx)


def extract_embedding(audio: np.ndarray, sample_rate: int = SAMPLE_RATE) -> Tuple[Optional[np.ndarray], Dict[str, float]]:
    """
    Extract a speaker embedding from 16kHz mono float32 audio.
    Returns (embedding_vector, diagnostics) or (None, diagnostics) if too short/silent.
    """
    if audio is None or len(audio) < int(sample_rate * 0.35):
        return None, {"voiced_seconds": 0.0, "rms": 0.0, "reason": "Audio too short (<0.35s)"}

    x = np.asarray(audio, dtype=np.float64).flatten()
    peak = float(np.max(np.abs(x)))
    if peak < 1e-4:
        return None, {"voiced_seconds": 0.0, "rms": 0.0, "reason": "Silent audio"}

    # Normalize peak slightly while keeping relative dynamics
    x = x / max(peak, 1e-6) * 0.9
    # Pre-emphasis
    x = np.append(x[0], x[1:] - 0.97 * x[:-1])

    frame_len = int(0.025 * sample_rate)  # 25 ms
    hop_len = int(0.010 * sample_rate)    # 10 ms
    n_fft = 512
    window = np.hamming(frame_len)

    num_frames = 1 + max(0, (len(x) - frame_len) // hop_len)
    if num_frames < 10:
        return None, {"voiced_seconds": 0.0, "rms": float(np.sqrt(np.mean(x ** 2))), "reason": "Insufficient frames"}

    frames = np.stack([x[i * hop_len : i * hop_len + frame_len] * window for i in range(num_frames)])
    frame_rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    energy_thresh = max(0.015, float(np.percentile(frame_rms, 30)) * 1.4)
    voiced_mask = frame_rms >= energy_thresh

    voiced_count = int(np.sum(voiced_mask))
    voiced_seconds = voiced_count * 0.010
    if voiced_count < 18:
        return None, {
            "voiced_seconds": round(voiced_seconds, 3),
            "rms": round(float(np.mean(frame_rms)), 4),
            "reason": "Not enough voiced speech detected",
        }

    mag = np.abs(np.fft.rfft(frames, n=n_fft))
    power = (mag ** 2) / n_fft

    fbank = _mel_filterbank(26, n_fft, sample_rate)
    mel_energy = np.dot(power, fbank.T)
    mel_energy = np.where(mel_energy <= 1e-10, 1e-10, mel_energy)
    log_mel = np.log(mel_energy)

    dct = _dct_matrix(20, 26)
    mfcc = np.dot(log_mel, dct.T)  # (num_frames, 20)

    # Cepstral Mean Normalization per utterance reduces mic-channel bias slightly
    # while keeping higher-order vocal tract shape + pitch intact
    mfcc_voiced = mfcc[voiced_mask]

    # Delta MFCCs
    padded = np.pad(mfcc_voiced, ((1, 1), (0, 0)), mode="edge")
    delta_mfcc = (padded[2:] - padded[:-2]) / 2.0

    # Spectral centroid & rolloff & ZCR & Pitch on voiced frames
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sample_rate)
    voiced_mag = mag[voiced_mask]
    mag_sum = np.sum(voiced_mag, axis=1, keepdims=True) + 1e-12
    centroid = np.sum(voiced_mag * freqs[None, :], axis=1) / mag_sum[:, 0] / 4000.0

    voiced_raw_frames = np.stack(
        [x[i * hop_len : i * hop_len + frame_len] for i in np.where(voiced_mask)[0]]
    )
    zcr = np.mean(np.abs(np.diff(np.signbit(voiced_raw_frames), axis=1)), axis=1)
    pitches = np.array([_estimate_frame_pitch(f, sample_rate) for f in voiced_raw_frames], dtype=np.float64)
    valid_pitches = pitches[pitches > 0]
    pitch_mean = float(np.mean(valid_pitches) / 250.0) if len(valid_pitches) > 3 else 0.0
    pitch_std = float(np.std(valid_pitches) / 80.0) if len(valid_pitches) > 3 else 0.0

    # Concatenate statistics into speaker supervector
    mfcc_mean = np.mean(mfcc_voiced, axis=0)
    mfcc_std = np.std(mfcc_voiced, axis=0)
    delta_mean = np.mean(delta_mfcc, axis=0)
    delta_std = np.std(delta_mfcc, axis=0)
    extra = np.array(
        [
            float(np.mean(centroid)),
            float(np.std(centroid)),
            float(np.mean(zcr)),
            float(np.std(zcr)),
            pitch_mean * 3.0,
            pitch_std * 2.0,
        ],
        dtype=np.float64,
    )

    emb = np.concatenate([mfcc_mean, mfcc_std * 0.75, delta_mean, delta_std * 0.5, extra])
    norm = float(np.linalg.norm(emb))
    if norm < 1e-9:
        return None, {"voiced_seconds": voiced_seconds, "rms": 0.0, "reason": "Degenerate embedding"}
    emb = emb / norm

    return emb, {
        "voiced_seconds": round(voiced_seconds, 3),
        "rms": round(float(np.mean(frame_rms[voiced_mask])), 4),
        "pitch_hz": round(pitch_mean * 250.0, 1),
    }


def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom < 1e-12:
        return 0.0
    return float(np.dot(a, b) / denom)


class SpeakerProfileStore:
    def __init__(self, store_path: Path):
        self.store_path = store_path
        self.store_path.parent.mkdir(parents=True, exist_ok=True)
        self.profile_name: str = "Primary User"
        self.enrolled_at: Optional[str] = None
        self.samples: List[List[float]] = []
        self.centroid: Optional[List[float]] = None
        self.load()

    def load(self) -> None:
        if self.store_path.exists():
            try:
                data = json.loads(self.store_path.read_text(encoding="utf-8"))
                self.profile_name = data.get("profile_name", "Primary User")
                self.enrolled_at = data.get("enrolled_at")
                self.samples = data.get("samples", [])
                self.centroid = data.get("centroid")
            except Exception:
                self.samples = []
                self.centroid = None

    def save(self) -> None:
        payload = {
            "profile_name": self.profile_name,
            "enrolled_at": self.enrolled_at,
            "sample_count": len(self.samples),
            "samples": self.samples,
            "centroid": self.centroid,
        }
        self.store_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    def is_enrolled(self) -> bool:
        return self.centroid is not None and len(self.samples) >= 1

    def clear(self) -> None:
        self.samples = []
        self.centroid = None
        self.enrolled_at = None
        if self.store_path.exists():
            self.store_path.unlink()

    def add_enrollment_audio(self, audio: np.ndarray, profile_name: Optional[str] = None) -> Dict[str, object]:
        if profile_name:
            self.profile_name = profile_name
        emb, diag = extract_embedding(audio)
        if emb is None:
            return {"accepted": False, "reason": diag.get("reason", "Invalid audio"), "diagnostics": diag}

        self.samples.append(emb.tolist())
        mat = np.asarray(self.samples, dtype=np.float64)
        mean_vec = np.mean(mat, axis=0)
        mean_vec = mean_vec / (np.linalg.norm(mean_vec) + 1e-12)
        self.centroid = mean_vec.tolist()
        self.enrolled_at = datetime.now(timezone.utc).isoformat()
        self.save()

        return {
            "accepted": True,
            "sample_count": len(self.samples),
            "enrolled": True,
            "diagnostics": diag,
        }

    def verify(self, audio: np.ndarray, threshold: float = 0.80) -> Dict[str, object]:
        if not self.is_enrolled():
            return {
                "verified": False,
                "score": 0.0,
                "threshold": threshold,
                "speaker": "unenrolled",
                "reason": "No enrolled voice profile exists",
            }

        emb, diag = extract_embedding(audio)
        if emb is None:
            return {
                "verified": False,
                "score": 0.0,
                "threshold": threshold,
                "speaker": "unknown",
                "reason": diag.get("reason", "Insufficient voice audio"),
            }

        centroid_vec = np.asarray(self.centroid, dtype=np.float64)
        centroid_sim = cosine_similarity(emb, centroid_vec)
        sample_sims = [cosine_similarity(emb, np.asarray(s, dtype=np.float64)) for s in self.samples]
        max_sample_sim = max(sample_sims) if sample_sims else centroid_sim

        # Weighted blend rewards matching the enrolled centroid and closest enrollment phrase
        score = 0.7 * centroid_sim + 0.3 * max_sample_sim
        verified = score >= threshold

        return {
            "verified": bool(verified),
            "score": round(float(score), 4),
            "threshold": float(threshold),
            "speaker": self.profile_name if verified else "unauthorized_speaker",
            "reason": "Voiceprint verified" if verified else f"Speaker mismatch (score {score:.3f} < {threshold:.2f})",
            "diagnostics": diag,
        }

