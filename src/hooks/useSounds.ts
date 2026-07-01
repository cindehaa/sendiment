import { useCallback, useEffect, useRef, useState } from "react";

const AMBIENT_SRC = "/audio/ambient-rain.mp3";
const AMBIENT_VOLUME = 0.38;
const SFX_MASTER_GAIN = 0.82;
const TYPEWRITER_PEAK = 0.055;
const CHIME_PEAK = 0.115;

const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];

function pickNote(): number {
  return PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)]!;
}

export function useSounds() {
  const ctxRef = useRef<AudioContext | null>(null);
  const ambientRef = useRef<HTMLAudioElement | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const mutedRef = useRef(false);
  const [muted, setMutedState] = useState(false);

  const ensureContext = useCallback(async () => {
    if (!ctxRef.current) {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      master.gain.value = SFX_MASTER_GAIN;
      master.connect(ctx.destination);
      ctxRef.current = ctx;
      masterGainRef.current = master;
    }
    if (ctxRef.current.state === "suspended") {
      await ctxRef.current.resume();
    }
    return ctxRef.current;
  }, []);

  const startAmbient = useCallback(async () => {
    if (ambientRef.current) {
      if (ambientRef.current.paused) {
        try {
          await ambientRef.current.play();
        } catch {
          // still blocked until a later gesture
        }
      }
      return;
    }

    const audio = new Audio(AMBIENT_SRC);
    audio.loop = true;
    audio.volume = mutedRef.current ? 0 : AMBIENT_VOLUME;
    audio.preload = "auto";
    ambientRef.current = audio;

    try {
      await audio.play();
    } catch {
      // autoplay blocked until user interacts
    }
  }, []);

  const playTypewriter = useCallback(async () => {
    if (mutedRef.current) return;
    const ctx = await ensureContext();
    await startAmbient();

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 900 + Math.random() * 200;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(TYPEWRITER_PEAK, ctx.currentTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.035);

    osc.connect(gain);
    gain.connect(masterGainRef.current!);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.04);
  }, [ensureContext, startAmbient]);

  const playChime = useCallback(async () => {
    if (mutedRef.current) return;
    const ctx = await ensureContext();
    await startAmbient();

    const freq = pickNote();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(CHIME_PEAK, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);

    osc.connect(gain);
    gain.connect(masterGainRef.current!);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.5);
  }, [ensureContext, startAmbient]);

  const setMuted = useCallback((next: boolean) => {
    mutedRef.current = next;
    setMutedState(next);
    if (ambientRef.current) {
      ambientRef.current.volume = next ? 0 : AMBIENT_VOLUME;
    }
    if (masterGainRef.current) {
      masterGainRef.current.gain.value = next ? 0 : SFX_MASTER_GAIN;
    }
  }, []);

  const prime = useCallback(async () => {
    await ensureContext();
    await startAmbient();
  }, [ensureContext, startAmbient]);

  useEffect(() => {
    return () => {
      const audio = ambientRef.current;
      if (audio) {
        audio.pause();
        audio.src = "";
      }
      void ctxRef.current?.close();
    };
  }, []);

  return { muted, setMuted, playTypewriter, playChime, prime };
}
