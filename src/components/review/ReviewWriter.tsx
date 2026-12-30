// Unified Public Review Writer dispatcher.
// Renders one of 10 independent presentation styles powered by ONE shared state hook
// (useReviewWriterState) and ONE universal backend AI review engine.
import { useState } from "react";
import { ArrowRight, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_REVIEW_PAGE_STYLE, type ReviewPageStyleId } from "@/lib/review-page-styles";
import {
  useReviewWriterState,
  type ReviewWriterProps,
  type StaffGenderToggle,
  type WriterInput,
} from "@/components/review/useReviewWriterState";
import { InteractiveStudioStyle } from "@/components/review/styles/InteractiveStudioStyle";
import { ClassicFormStyle } from "@/components/review/styles/ClassicFormStyle";
import { QuickReviewStyle } from "@/components/review/styles/QuickReviewStyle";
import { OneClickReviewStyle } from "@/components/review/styles/OneClickReviewStyle";
import { StepByStepStyle } from "@/components/review/styles/StepByStepStyle";
import { ConversationalAiStyle } from "@/components/review/styles/ConversationalAiStyle";
import { InteractiveCardsStyle } from "@/components/review/styles/InteractiveCardsStyle";
import { EmojiReactionStyle } from "@/components/review/styles/EmojiReactionStyle";
import { VoiceReviewStyle } from "@/components/review/styles/VoiceReviewStyle";
import { AdaptiveAiStyle } from "@/components/review/styles/AdaptiveAiStyle";
import { ReviewForCard } from "@/components/review/styles/shared";
import { OrderReviewBanner } from "@/components/review/OrderReviewBanner";

export type { WriterInput, StaffGenderToggle };

export function ReviewWriter({
  styleId = DEFAULT_REVIEW_PAGE_STYLE,
  staffGenderToggle,
  focusStaffSignal = 0,
  ...rest
}: ReviewWriterProps & { styleId?: ReviewPageStyleId }) {
  const [localStaffSignal, setLocalStaffSignal] = useState(0);
  const s = useReviewWriterState({
    ...rest,
    styleId,
    ...(staffGenderToggle ? { staffGenderToggle } : {}),
    focusStaffSignal: focusStaffSignal + localStaffSignal,
  });

  function openAllStaffSection() {
    if (staffGenderToggle && !staffGenderToggle.showingAll) {
      staffGenderToggle.onToggle();
    }
    setLocalStaffSignal((n) => n + 1);
  }

  let content;
  switch (styleId) {
    case "studio":
      content = <InteractiveStudioStyle s={s} />;
      break;
    case "classic":
      content = <ClassicFormStyle s={s} />;
      break;
    case "quick":
      content = <QuickReviewStyle s={s} />;
      break;
    case "one_click":
      content = <OneClickReviewStyle s={s} />;
      break;
    case "conversational":
      content = <ConversationalAiStyle s={s} />;
      break;
    case "cards":
      content = <InteractiveCardsStyle s={s} />;
      break;
    case "emoji":
      content = <EmojiReactionStyle s={s} />;
      break;
    case "voice":
      content = <VoiceReviewStyle s={s} />;
      break;
    case "adaptive":
      content = <AdaptiveAiStyle s={s} />;
      break;
    case "step_by_step":
    default:
      content = <StepByStepStyle s={s} />;
      break;
  }

  return (
    <>
      <OrderReviewBanner s={s} />
      <ReviewForCard s={s} />
      {content}
      {staffGenderToggle && staffGenderToggle.hiddenCount > 0 && !staffGenderToggle.showingAll && (
        <div className="mt-3 rounded-2xl border border-primary/25 bg-card/85 p-3 shadow-xs backdrop-blur-sm animate-pop-in motion-reduce:animate-none sm:p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary" aria-hidden>
                <Users className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight text-foreground">
                  Need to mention someone else?
                </p>
                <p className="text-xs text-muted-foreground">
                  {staffGenderToggle.hiddenCount} other team member{staffGenderToggle.hiddenCount === 1 ? "" : "s"} hidden by your filter.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9 shrink-0 rounded-full border-primary/40 px-3.5 text-xs font-semibold hover:bg-primary/10"
              onClick={openAllStaffSection}
            >
              <span>Show all staff (+{staffGenderToggle.hiddenCount})</span>
              <ArrowRight className="size-3.5" aria-hidden />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
