"""
Verification tests for Bumble Bee's Speaker Verification & Wake Word Detection.
"""

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np

from speaker_verifier import SAMPLE_RATE, SpeakerProfileStore
from server import detect_wake_phrase


def synthesize_voice(f0: float, formants: tuple[float, float, float], duration_s: float = 1.6) -> np.ndarray:
    t = np.linspace(0, duration_s, int(SAMPLE_RATE * duration_s), endpoint=False)
    # Pulse-train glottal excitation shaped by speaker-specific vocal tract formants
    sig = np.zeros_like(t)
    for k in range(1, 18):
        freq = k * f0
        if freq >= SAMPLE_RATE / 2 - 200:
            break
        # Gaussian resonance weights around F1, F2, F3
        weight = sum(np.exp(-0.5 * ((freq - f) / 140.0) ** 2) for f in formants)
        sig += (weight / (k ** 0.45)) * np.sin(2 * np.pi * freq * t + 0.1 * k)
    # Natural amplitude envelope
    env = 0.55 + 0.45 * np.sin(2 * np.pi * 2.2 * t)
    sig = sig * env
    sig = sig / (np.max(np.abs(sig)) + 1e-8) * 0.65
    return sig.astype(np.float32)


class TestVoiceEngine(unittest.TestCase):
    def test_enrolled_speaker_accepted_and_impostor_rejected(self):
        with tempfile.TemporaryDirectory() as td:
            store = SpeakerProfileStore(Path(td) / "profile.json")
            # Enrolled owner voice (low male pitch, specific formants)
            owner_s1 = synthesize_voice(120.0, (500.0, 1450.0, 2500.0), 1.8)
            owner_s2 = synthesize_voice(124.0, (515.0, 1480.0, 2520.0), 1.8)
            owner_test = synthesize_voice(122.0, (505.0, 1465.0, 2510.0), 1.6)

            # Different speaker voice (higher pitch + shifted vocal tract formants)
            impostor = synthesize_voice(238.0, (780.0, 2150.0, 3100.0), 1.6)

            r1 = store.add_enrollment_audio(owner_s1, "Sujansinh")
            r2 = store.add_enrollment_audio(owner_s2, "Sujansinh")
            self.assertTrue(r1["accepted"])
            self.assertTrue(r2["accepted"])
            self.assertTrue(store.is_enrolled())

            owner_ver = store.verify(owner_test, threshold=0.80)
            impostor_ver = store.verify(impostor, threshold=0.80)

            self.assertTrue(owner_ver["verified"], f"Owner should pass: {owner_ver}")
            self.assertFalse(impostor_ver["verified"], f"Impostor should be rejected: {impostor_ver}")
            self.assertGreater(owner_ver["score"], impostor_ver["score"] + 0.1)

    def test_wake_phrase_detection(self):
        detected, cmd = detect_wake_phrase("Hey Bumble Bee, open Chrome and search laptops")
        self.assertTrue(detected)
        self.assertEqual(cmd, "open chrome and search laptops")

        detected2, _ = detect_wake_phrase("What is the weather today")
        self.assertFalse(detected2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
