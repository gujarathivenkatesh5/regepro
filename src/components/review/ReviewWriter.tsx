// Unified Public Review Writer dispatcher.
// Renders one of 8 independent presentation styles powered by ONE shared state hook
// (useReviewWriterState) and ONE universal backend AI review engine.
import { DEFAULT_REVIEW_PAGE_STYLE, type ReviewPageStyleId } from "@/lib/review-page-styles";
import {
  useReviewWriterState,
  type ReviewWriterProps,
  type WriterInput,
} from "@/components/review/useReviewWriterState";
import { InteractiveStudioStyle } from "@/components/review/styles/InteractiveStudioStyle";
import { ClassicFormStyle } from "@/components/review/styles/ClassicFormStyle";
import { QuickReviewStyle } from "@/components/review/styles/QuickReviewStyle";
import { StepByStepStyle } from "@/components/review/styles/StepByStepStyle";
import { ConversationalAiStyle } from "@/components/review/styles/ConversationalAiStyle";
import { InteractiveCardsStyle } from "@/components/review/styles/InteractiveCardsStyle";
import { EmojiReactionStyle } from "@/components/review/styles/EmojiReactionStyle";
import { VoiceReviewStyle } from "@/components/review/styles/VoiceReviewStyle";
import { AdaptiveAiStyle } from "@/components/review/styles/AdaptiveAiStyle";

export type { WriterInput };

export function ReviewWriter({
  styleId = DEFAULT_REVIEW_PAGE_STYLE,
  ...rest
}: ReviewWriterProps & { styleId?: ReviewPageStyleId }) {
  const s = useReviewWriterState(rest);

  switch (styleId) {
    case "studio":
      return <InteractiveStudioStyle s={s} />;
    case "classic":
      return <ClassicFormStyle s={s} />;
    case "quick":
      return <QuickReviewStyle s={s} />;
    case "conversational":
      return <ConversationalAiStyle s={s} />;
    case "cards":
      return <InteractiveCardsStyle s={s} />;
    case "emoji":
      return <EmojiReactionStyle s={s} />;
    case "voice":
      return <VoiceReviewStyle s={s} />;
    case "adaptive":
      return <AdaptiveAiStyle s={s} />;
    case "step_by_step":
    default:
      return <StepByStepStyle s={s} />;
  }
}
