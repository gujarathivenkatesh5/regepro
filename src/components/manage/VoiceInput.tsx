import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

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
];

/** Optional voice typing. Hidden when the browser has no speech recognition; typing always works. */
export function VoiceInput({ onText }: { onText: (text: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    setSupported(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => rec.current?.stop();
  }, []);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res?.isFinal) onText(res[0].transcript.trim());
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
  }

  return (
    <div className="flex items-center gap-2">
      <Select value={lang} onValueChange={setLang} disabled={listening}>
        <SelectTrigger className="h-9 w-40" aria-label="Voice language">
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
      <Button type="button" variant={listening ? "destructive" : "glass"} onClick={toggle} aria-pressed={listening}>
        {listening ? <MicOff /> : <Mic />} {listening ? "Stop" : "Speak"}
      </Button>
    </div>
  );
}
