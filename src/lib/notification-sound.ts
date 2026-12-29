export type NotificationSoundKind =
  | "notification"
  | "order"
  | "kitchen"
  | "waiter_call"
  | "loyalty"
  | "urgent";

export type NotificationSoundPreset = "chime" | "bell" | "soft" | "urgent";

export interface NotificationSoundPrefs {
  enabled: boolean;
  preset: NotificationSoundPreset;
  volume: number;
}

const SOUND_STORAGE_KEY = "rgp:notification-sound-prefs";

export const DEFAULT_SOUND_PREFS: NotificationSoundPrefs = {
  enabled: true,
  preset: "chime",
  volume: 0.55,
};

export interface ToneStep {
  freq: number;
  delaySec: number;
  durationSec: number;
  type: OscillatorType;
}

export function normalizeSoundPrefs(
  raw?: Partial<NotificationSoundPrefs> | null,
): NotificationSoundPrefs {
  if (!raw) return { ...DEFAULT_SOUND_PREFS };
  const preset: NotificationSoundPreset =
    raw.preset === "bell" || raw.preset === "soft" || raw.preset === "urgent" || raw.preset === "chime"
      ? raw.preset
      : DEFAULT_SOUND_PREFS.preset;
  const volNum = Number(raw.volume);
  const volume = Number.isFinite(volNum) ? Math.min(1, Math.max(0.05, volNum)) : DEFAULT_SOUND_PREFS.volume;
  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_SOUND_PREFS.enabled,
    preset,
    volume,
  };
}

export function loadSoundPrefs(): NotificationSoundPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_SOUND_PREFS };
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOUND_PREFS };
    return normalizeSoundPrefs(JSON.parse(raw) as Partial<NotificationSoundPrefs>);
  } catch {
    return { ...DEFAULT_SOUND_PREFS };
  }
}

export function saveSoundPrefs(
  patch: Partial<NotificationSoundPrefs>,
): NotificationSoundPrefs {
  const next = normalizeSoundPrefs({ ...loadSoundPrefs(), ...patch });
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private browsing / quota exceeded
    }
  }
  return next;
}

export function getTonePattern(
  kind: NotificationSoundKind,
  preset: NotificationSoundPreset,
): ToneStep[] {
  if (preset === "urgent" || kind === "urgent" || kind === "waiter_call") {
    return [
      { freq: 987.77, delaySec: 0, durationSec: 0.14, type: "triangle" },
      { freq: 1318.51, delaySec: 0.15, durationSec: 0.16, type: "triangle" },
      { freq: 987.77, delaySec: 0.34, durationSec: 0.14, type: "triangle" },
      { freq: 1318.51, delaySec: 0.49, durationSec: 0.22, type: "triangle" },
    ];
  }
  if (preset === "soft") {
    return [
      { freq: 523.25, delaySec: 0, durationSec: 0.18, type: "sine" },
      { freq: 659.25, delaySec: 0.14, durationSec: 0.26, type: "sine" },
    ];
  }
  if (preset === "bell" || kind === "order") {
    return [
      { freq: 880, delaySec: 0, durationSec: 0.12, type: "sine" },
      { freq: 1174.66, delaySec: 0.1, durationSec: 0.22, type: "sine" },
      { freq: 1567.98, delaySec: 0.22, durationSec: 0.28, type: "sine" },
    ];
  }
  if (kind === "kitchen") {
    return [
      { freq: 783.99, delaySec: 0, durationSec: 0.11, type: "triangle" },
      { freq: 1046.5, delaySec: 0.12, durationSec: 0.22, type: "triangle" },
    ];
  }
  if (kind === "loyalty") {
    return [
      { freq: 659.25, delaySec: 0, durationSec: 0.1, type: "sine" },
      { freq: 783.99, delaySec: 0.09, durationSec: 0.1, type: "sine" },
      { freq: 1046.5, delaySec: 0.18, durationSec: 0.24, type: "sine" },
    ];
  }
  return [
    { freq: 740, delaySec: 0, durationSec: 0.12, type: "sine" },
    { freq: 987.77, delaySec: 0.11, durationSec: 0.24, type: "sine" },
  ];
}

let sharedAudioCtx: AudioContext | null = null;

export function notificationAudioSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return Boolean(w.AudioContext || w.webkitAudioContext);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== "closed") return sharedAudioCtx;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctx = w.AudioContext || w.webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedAudioCtx = new Ctx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export async function unlockNotificationAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    return ctx.state === "running";
  } catch {
    return false;
  }
}

export async function playNotificationSound(
  kind: NotificationSoundKind = "notification",
  opts?: { force?: boolean; presetOverride?: NotificationSoundPreset },
): Promise<boolean> {
  const prefs = loadSoundPrefs();
  if (!opts?.force && !prefs.enabled) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    const preset = opts?.presetOverride ?? prefs.preset;
    const steps = getTonePattern(kind, preset);
    const peakGain = Math.min(0.45, Math.max(0.03, prefs.volume * 0.32));
    const start = ctx.currentTime + 0.01;
    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freq, start + step.delaySec);
      gain.gain.setValueAtTime(0.0001, start + step.delaySec);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + step.delaySec + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        start + step.delaySec + Math.max(0.05, step.durationSec),
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + step.delaySec);
      osc.stop(start + step.delaySec + step.durationSec + 0.03);
    }
    return true;
  } catch {
    return false;
  }
}
