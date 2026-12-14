import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpeechRecognitionInstance } from '../types';

function downsampleBuffer(buffer: Float32Array, inputRate: number, outputRate = 16000): Int16Array {
  if (outputRate === inputRate) {
    const out = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const s = Math.max(-1, Math.min(1, buffer[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function mergeFloatChunks(chunks: Float32Array[]): Float32Array {
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

export function useVoiceCapture() {
  const [recording, setRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [wakeMonitoring, setWakeMonitoring] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(48000);
  const transcriptRef = useRef('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeActiveRef = useRef(false);

  const stopAudioNodes = useCallback(() => {
    wakeActiveRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    streamRef.current = null;
    try {
      audioCtxRef.current?.close();
    } catch {
      // ignore
    }
    audioCtxRef.current = null;
    setAudioLevel(0);
    setWakeMonitoring(false);
  }, []);

  const attachSpeechHint = useCallback(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (ev) => {
        let txt = '';
        for (let i = 0; i < ev.results.length; i++) {
          txt += ev.results[i][0].transcript + ' ';
        }
        transcriptRef.current = txt.trim();
      };
      rec.start();
      recognitionRef.current = rec;
    } catch {
      // ignore
    }
  }, []);

  const startCapture = useCallback(async () => {
    stopAudioNodes();
    chunksRef.current = [];
    transcriptRef.current = '';

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = stream;

    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    sampleRateRef.current = ctx.sampleRate;

    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    processorRef.current = processor;

    processor.onaudioprocess = (ev) => {
      const input = ev.inputBuffer.getChannelData(0);
      chunksRef.current.push(new Float32Array(input));
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      setAudioLevel(Math.sqrt(sum / input.length));
    };

    source.connect(processor);
    processor.connect(ctx.destination);
    attachSpeechHint();
    setRecording(true);
  }, [attachSpeechHint, stopAudioNodes]);

  const stopAndCollectBase64 = useCallback((): { pcm16Base64: string; transcriptHint: string; durationSec: number } => {
    const chunks = chunksRef.current;
    const rate = sampleRateRef.current;
    const transcriptHint = transcriptRef.current;
    stopAudioNodes();
    setRecording(false);

    const merged = mergeFloatChunks(chunks);
    const pcm16 = downsampleBuffer(merged, rate, 16000);
    return {
      pcm16Base64: int16ToBase64(pcm16),
      transcriptHint,
      durationSec: merged.length / rate,
    };
  }, [stopAudioNodes]);

  const startWakeMonitor = useCallback(
    async (onUtterance: (pcm16Base64: string, transcriptHint: string) => Promise<void>) => {
      stopAudioNodes();
      wakeActiveRef.current = true;
      setWakeMonitoring(true);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      sampleRateRef.current = ctx.sampleRate;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      let speaking = false;
      let silenceMs = 0;
      let utteranceChunks: Float32Array[] = [];
      let busy = false;
      transcriptRef.current = '';
      attachSpeechHint();

      processor.onaudioprocess = (ev) => {
        if (!wakeActiveRef.current) return;
        const input = ev.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / input.length);
        setAudioLevel(rms);

        const chunkMs = (input.length / ctx.sampleRate) * 1000;
        if (rms > 0.022) {
          speaking = true;
          silenceMs = 0;
          utteranceChunks.push(new Float32Array(input));
        } else if (speaking) {
          utteranceChunks.push(new Float32Array(input));
          silenceMs += chunkMs;
          if (silenceMs >= 850 && !busy) {
            const captured = utteranceChunks;
            const hint = transcriptRef.current;
            utteranceChunks = [];
            speaking = false;
            silenceMs = 0;
            transcriptRef.current = '';

            const merged = mergeFloatChunks(captured);
            if (merged.length / ctx.sampleRate >= 0.6) {
              busy = true;
              const pcm16 = downsampleBuffer(merged, ctx.sampleRate, 16000);
              onUtterance(int16ToBase64(pcm16), hint).finally(() => {
                busy = false;
              });
            }
          }
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);
    },
    [attachSpeechHint, stopAudioNodes]
  );

  const playBase64Audio = useCallback(async (format: string, base64Audio: string) => {
    const audio = new Audio(`data:${format};base64,${base64Audio}`);
    await audio.play();
  }, []);

  useEffect(() => {
    return () => stopAudioNodes();
  }, [stopAudioNodes]);

  return {
    recording,
    audioLevel,
    wakeMonitoring,
    startCapture,
    stopAndCollectBase64,
    startWakeMonitor,
    stopWakeMonitor: stopAudioNodes,
    playBase64Audio,
  };
}
