import { useEffect, useRef, useState } from "react";
import { Globe, Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

// Minimal typing for the browser Web Speech API (not in TypeScript's DOM lib).
type RecognitionResultEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionCtor = new () => Recognition;

const VOICE_LANGS = [
  { id: "en-IN", label: "English (India)" },
  { id: "te-IN", label: "Telugu" },
  { id: "hi-IN", label: "Hindi" },
  { id: "ta-IN", label: "Tamil" },
  { id: "kn-IN", label: "Kannada" },
  { id: "ml-IN", label: "Malayalam" },
  { id: "mr-IN", label: "Marathi" },
  { id: "bn-IN", label: "Bengali" },
  { id: "gu-IN", label: "Gujarati" },
  { id: "pa-IN", label: "Punjabi" },
  { id: "ur-IN", label: "Urdu" },
  { id: "ne-NP", label: "Nepali" },
  { id: "si-LK", label: "Sinhala" },
  { id: "fr-FR", label: "French" },
  { id: "de-DE", label: "German" },
  { id: "es-ES", label: "Spanish" },
  { id: "it-IT", label: "Italian" },
  { id: "ru-RU", label: "Russian" },
  { id: "ja-JP", label: "Japanese" },
  { id: "zh-CN", label: "Mandarin Chinese" },
  { id: "th-TH", label: "Thai" },
  { id: "ms-MY", label: "Malay" },
];

const REVIEW_LANG_TO_SPEECH: Readonly<Record<string, string>> = {
  English: "en-IN",
  "Indian English": "en-IN",
  Telugu: "te-IN",
  "Telugu (Roman script)": "te-IN",
  "Telugu + English": "te-IN",
  Hindi: "hi-IN",
  "Hindi (Roman script)": "hi-IN",
  "Hinglish (Hindi + English)": "hi-IN",
  Tamil: "ta-IN",
  "Tamil (Roman script)": "ta-IN",
  "Tanglish (Tamil + English)": "ta-IN",
  Kannada: "kn-IN",
  "Kannada (Roman script)": "kn-IN",
  "Kannada + English": "kn-IN",
  Malayalam: "ml-IN",
  "Malayalam (Roman script)": "ml-IN",
  "Malayalam + English": "ml-IN",
  Marathi: "mr-IN",
  "Marathi (Roman script)": "mr-IN",
  "Marathi + English": "mr-IN",
  Bengali: "bn-IN",
  Gujarati: "gu-IN",
  Punjabi: "pa-IN",
  Urdu: "ur-IN",
  Nepali: "ne-NP",
  Sinhala: "si-LK",
  French: "fr-FR",
  German: "de-DE",
  Spanish: "es-ES",
  Italian: "it-IT",
  Russian: "ru-RU",
  Japanese: "ja-JP",
  "Chinese (Simplified)": "zh-CN",
  Thai: "th-TH",
  Malay: "ms-MY",
};

function resolveSpeechLang(reviewLanguage?: string): string {
  if (!reviewLanguage) return "en-IN";
  return REVIEW_LANG_TO_SPEECH[reviewLanguage] ?? "en-IN";
}

/** Optional voice typing. Hidden when the browser has no speech recognition; typing always works. */
export function VoiceInput({
  onText,
  defaultLang,
  compact = false,
  hideLangPicker = false,
  className,
}: {
  onText: (text: string) => void;
  /** Optional ReviewGeniePro language name used to pre-select the speech recognition locale. */
  defaultLang?: string;
  /** Slimmer layout for customer-facing cards on mobile. */
  compact?: boolean;
  /** When true, uses the auto-detected/owner language silently without asking the customer manually. */
  hideLangPicker?: boolean;
  className?: string;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState(() => resolveSpeechLang(defaultLang));
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    setSupported(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => {
      try {
        rec.current?.stop();
      } catch {
        /* ignore stop errors on unmount */
      }
    };
  }, []);

  useEffect(() => {
    if (!listening && defaultLang) setLang(resolveSpeechLang(defaultLang));
  }, [defaultLang, listening]);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      try {
        rec.current?.stop();
      } catch {
        setListening(false);
      }
      return;
    }
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    try {
      const r = new Ctor();
      r.lang = lang;
      r.continuous = true;
      r.interimResults = false;
      r.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const spoken = res?.[0]?.transcript?.trim();
          if (res?.isFinal && spoken) onText(spoken);
        }
      };
      r.onerror = (e) => {
        if (e.error === "not-allowed") toast.error("Microphone permission was denied. You can type instead.");
        else if (e.error !== "aborted" && e.error !== "no-speech") toast.error("Voice input stopped. You can type instead.");
      };
      r.onend = () => setListening(false);
      rec.current = r;
      r.start();
      setListening(true);
    } catch {
      setListening(false);
      toast.error("Couldn't start voice input. You can type instead.");
    }
  }

  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-2", className)}>
      {hideLangPicker ? (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/80 px-2.5 text-muted-foreground",
            compact ? "h-8 text-[11px]" : "h-9 text-xs",
          )}
          title="Auto-detected voice language"
        >
          <Globe className="size-3 shrink-0 text-primary" aria-hidden />
          <span className="max-w-[8rem] truncate">
            {VOICE_LANGS.find((l) => l.id === lang)?.label ?? lang}
          </span>
        </span>
      ) : (
        <Select value={lang} onValueChange={setLang} disabled={listening}>
          <SelectTrigger className={cn(compact ? "h-8 w-auto min-w-[7.5rem] max-w-[10rem] rounded-full text-xs" : "h-9 w-40")} aria-label="Voice language">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VOICE_LANGS.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button
        type="button"
        variant={listening ? "destructive" : "glass"}
        size={compact ? "sm" : "default"}
        className={cn(compact && "min-h-8 rounded-full px-3 text-xs", listening && "ring-2 ring-destructive/40")}
        onClick={toggle}
        aria-pressed={listening}
      >
        {listening ? (
          <>
            <span className="size-2 rounded-full bg-destructive-foreground animate-pulse motion-reduce:animate-none" aria-hidden />
            <MicOff className="size-3.5" />
            Stop
          </>
        ) : (
          <>
            <Mic className={compact ? "size-3.5 text-primary" : undefined} />
            Speak
          </>
        )}
      </Button>
    </div>
  );
}
