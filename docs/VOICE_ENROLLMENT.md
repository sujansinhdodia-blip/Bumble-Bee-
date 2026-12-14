# Voice Enrollment & Speaker Verification Guide

Bumble Bee enforces a **local biometric Voice Lock** before executing voice commands when a voice profile is enrolled.

## How Speaker Verification Works
- Audio is captured at 16 kHz mono PCM and processed locally by `python/voice_engine/speaker_verifier.py`.
- For each voiced utterance, Bumble Bee extracts a normalized acoustic voiceprint vector combining 20 MFCCs, 20 delta-MFCCs, spectral centroid, zero-crossing rate, and fundamental pitch ($F_0$) statistics.
- Incoming voice commands are compared against your locally stored centroid & enrollment samples (`voiceprints/primary_user.json`) via cosine similarity.
- Commands scoring below your configured threshold (default `0.78`) are **rejected** before the AI Brain ever sees them.

## Enrolling Your Voice (Recommended 3+ Samples)
1. Open the **Voice Lock** tab in Bumble Bee.
2. Enter your profile name (e.g., your first name).
3. Click **Record Enrollment Sample**, read the displayed phrase aloud clearly (2–4 seconds) in your normal speaking voice, then click **Stop & Save Sample**.
4. Repeat for **3 different phrases** in a quiet room.
5. Click **Test Speaker Verification** and speak a test phrase to verify your similarity score (typically 84%–95%).
6. *(Optional)* Have another person speak a phrase to verify that Bumble Bee displays **REJECTED: Unauthorized Speaker**.

## Activation Modes
- **Push to Talk**: Click **Push to Talk** on Command Core, speak, then click **Stop & Run**.
- **Wake Word (`"Hey Bumble Bee"`)**: Click **Hey Bumble Bee** to enable hands-free listening.
- **Privacy Controls**: Click the **MIC** pill in the top bar at any time to hardware-mute microphone capture, or disable **Microphone & Voice Input** in **Privacy & AI**.

