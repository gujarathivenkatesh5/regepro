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
import { ReviewForCard } from "@/components/review/styles/shared";

export type { WriterInput };

export function ReviewWriter({
  styleId = DEFAULT_REVIEW_PAGE_STYLE,
  ...rest
}: ReviewWriterProps & { styleId?: ReviewPageStyleId }) {
  const s = useReviewWriterState(rest);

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
      <ReviewForCard s={s} />
      {content}
    </>
  );
}
