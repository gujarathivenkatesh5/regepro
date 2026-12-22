// Style 8: Adaptive AI Journey — dynamically chooses the cleanest flow blend from business category,
// catalog size, rating, and customer responses using adaptiveFlowPlan() in src/lib/review-page-styles.ts.
import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { adaptiveFlowPlan } from "@/lib/review-page-styles";
import { QuickReviewStyle } from "@/components/review/styles/QuickReviewStyle";
import { InteractiveCardsStyle } from "@/components/review/styles/InteractiveCardsStyle";
import { ConversationalAiStyle } from "@/components/review/styles/ConversationalAiStyle";
import { EmojiReactionStyle } from "@/components/review/styles/EmojiReactionStyle";
import { VoiceReviewStyle } from "@/components/review/styles/VoiceReviewStyle";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

export function AdaptiveAiStyle({ s }: { s: ReviewWriterState }) {
  const [voiceSupported, setVoiceSupported] = useState(false);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setVoiceSupported(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);

  const plan = useMemo(
    () =>
      adaptiveFlowPlan({
        businessType: s.props.businessType,
        industryCategory: s.props.industryCategory,
        rating: s.props.rating ?? 0,
        serviceCount: s.props.services.length,
        staffCount: s.props.staff.length,
        checklistCount: s.visibleChecklist.length,
        hasExperienceText: s.hasWords,
        selectedServiceCount: s.serviceIds.length,
        voiceSupported,
      }),
    [
      s.props.businessType,
      s.props.industryCategory,
      s.props.rating,
      s.props.services.length,
      s.props.staff.length,
      s.visibleChecklist.length,
      s.hasWords,
      s.serviceIds.length,
      voiceSupported,
    ],
  );

  const label =
    plan.leadMode === "voice"
      ? "Voice-first mode"
      : plan.leadMode === "chat"
        ? "Guided chat mode"
        : plan.leadMode === "reaction"
          ? "Quick reaction mode"
          : plan.leadMode === "quick"
            ? "Fast-track mode"
            : "Interactive card mode";

  return (
    <div className="grid min-w-0 gap-2">
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2 rounded-full border border-primary/25 bg-primary/[0.07] px-3.5 py-1.5 text-center text-xs text-foreground animate-pop-in motion-reduce:animate-none">
        <Sparkles className="size-3.5 shrink-0 text-primary" aria-hidden />
        <span className="font-semibold">Adaptive AI · {label}</span>
        <span className="hidden text-muted-foreground sm:inline">— {plan.reason}</span>
      </div>
      <div key={plan.leadMode} className="animate-step-in motion-reduce:animate-none [&>section]:mt-1">
        {plan.leadMode === "voice" && <VoiceReviewStyle s={s} />}
        {plan.leadMode === "chat" && <ConversationalAiStyle s={s} />}
        {plan.leadMode === "reaction" && <EmojiReactionStyle s={s} />}
        {plan.leadMode === "quick" && <QuickReviewStyle s={s} />}
        {plan.leadMode === "cards" && <InteractiveCardsStyle s={s} />}
      </div>
    </div>
  );
}
