// Style 4: Conversational AI — friendly chat-bubble flow with quick-reply chips, typed answers and voice.
// Never auto-calls AI inference; generates only when the customer explicitly taps the Write button.
import { useState } from "react";
import { Check, MessageCircle, Plus, SendHorizontal, Sparkles, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { joinList, MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, LanguagePillSelect, QuickPhraseChips, SelectedStaffDetails, StaffGenderBanner, StaffSpecialistToggle, StickyReviewFooter, useStaffFocus } from "@/components/review/styles/shared";
import { HighlightsSection } from "@/components/review/HighlightsSection";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

function BotBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 animate-bubble-in motion-reduce:animate-none">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-primary-foreground shadow-xs" aria-hidden>
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 max-w-[88%] rounded-2xl rounded-tl-sm border border-border/70 bg-card/90 px-3.5 py-2.5 text-sm leading-relaxed text-foreground shadow-xs">
        {children}
      </div>
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex items-start justify-end gap-2 animate-bubble-in motion-reduce:animate-none">
      <div className="min-w-0 max-w-[82%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground shadow-xs">
        {text}
      </div>
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground" aria-hidden>
        <User className="size-3.5" />
      </span>
    </div>
  );
}

export function ConversationalAiStyle({ s }: { s: ReviewWriterState }) {
  const { services, options } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const [turn, setTurn] = useState(0);
  const [draftNote, setDraftNote] = useState("");
  const [expandServices, setExpandServices] = useState(false);
  const [expandStaff, setExpandStaff] = useState(false);
  const staffHighlighted = useStaffFocus(s.props.focusStaffSignal, () => {
    setTurn((t) => Math.max(t, 2));
    setExpandStaff(true);
  });
  const showAllChatStaff = expandStaff || Boolean(s.props.staffGenderToggle?.showingAll);
  const chatStaffList = showAllChatStaff ? s.visibleStaff : s.visibleStaff.slice(0, 8);
  const hiddenChatStaff = Math.max(0, s.visibleStaff.length - chatStaffList.length);

  const sendLine = () => {
    const clean = draftNote.trim();
    if (!clean) return;
    s.handleVoiceText(clean);
    setDraftNote("");
  };

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-4 overflow-x-clip rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-5",
        surface,
      )}
    >
      <div className="flex items-center justify-between gap-2.5 border-b border-border/60 pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand text-primary-foreground shadow-sm" aria-hidden>
            <MessageCircle className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-tight">Review Assistant</h2>
            <p className="truncate text-xs text-muted-foreground">Tap quick replies or chat</p>
          </div>
        </div>
        <LanguagePillSelect s={s} />
      </div>

      <div className="grid gap-3">
        <BotBubble>
          <p className="font-medium">Hey! Thanks for visiting.</p>
          <p className="mt-1 text-muted-foreground">
            {services.length > 0
              ? "Which service or item did you try today? Tap one or more below."
              : "Tell me in a line or two how your experience went!"}
          </p>
          {services.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(expandServices ? services : services.slice(0, 10)).map((svc) => {
                const on = s.serviceIds.includes(svc.id);
                return (
                  <button
                    key={svc.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      s.toggleService(svc.id);
                      if (turn < 1) setTurn(1);
                    }}
                    className={cn(chipBase, "min-h-9 px-3 text-xs", on ? chipOn : chipOff)}
                  >
                    {on ? <Check className="size-3 text-primary" aria-hidden /> : <ServiceIcon name={svc.name} className="size-3" />}
                    <span>{svc.name}</span>
                  </button>
                );
              })}
              {services.length > 10 && (
                <button
                  type="button"
                  onClick={() => setExpandServices((v) => !v)}
                  className={cn(chipBase, chipOff, "min-h-9 px-3 text-xs text-primary")}
                >
                  <Plus className="size-3" aria-hidden /> {expandServices ? "Show fewer" : `Show all (${services.length})`}
                </button>
              )}
            </div>
          )}
        </BotBubble>

        {s.chosen.length > 0 && <UserBubble text={`I tried ${joinList(s.chosen.map((c) => c.name))}.`} />}

        {(turn >= 1 || s.chosen.length > 0 || services.length === 0) && s.dynamicAspects.length > 0 && (
          <BotBubble>
            <p className="mb-2 font-medium">Nice! What stood out most?</p>
            <HighlightsSection
              s={s}
              compact
              hidePrompt
              initialCount={10}
              onPick={() => {
                if (turn < 2) setTurn(2);
              }}
            />
          </BotBubble>
        )}

        {s.activeAspects.length > 0 && <UserBubble text={s.activeAspects.join(" · ")} />}

        {(turn >= 2 || s.highlightCount > 0 || s.visibleSelectedStaff.length > 0 || Boolean(s.props.staffGenderToggle?.showingAll)) && s.hasTeamSection && (
          <div
            id="rw-step-team"
            className={cn(
              "rounded-2xl transition-all",
              staffHighlighted && "ring-2 ring-primary/45 ring-offset-2 ring-offset-background",
            )}
          >
            <BotBubble>
              <p className="font-medium">Anyone from the team deserve a shoutout? (Optional)</p>
              <div className="mt-2 grid gap-2">
                <StaffGenderBanner s={s} />
                <StaffSpecialistToggle s={s} />
              </div>
              {chatStaffList.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-pressed={s.visibleSelectedStaff.length === 0}
                    onClick={s.clearStaff}
                    className={cn(chipBase, "min-h-9 px-3 text-xs", s.visibleSelectedStaff.length === 0 ? chipOn : chipOff)}
                  >
                    Skip
                  </button>
                  {chatStaffList.map((m) => {
                    const on = s.selectedStaff.includes(m.name);
                    const disabled = !on && s.selectedStaff.length >= MAX_SELECTED_STAFF;
                    return (
                      <button
                        key={`${m.role}-${m.name}`}
                        type="button"
                        aria-pressed={on}
                        disabled={disabled}
                        onClick={() => s.toggleStaffMember(m.name)}
                        className={cn(chipBase, "min-h-9 px-3 text-xs disabled:opacity-50", on ? chipOn : chipOff)}
                      >
                        {on && <Check className="size-3 text-primary" aria-hidden />}
                        <span>{m.name}</span>
                      </button>
                    );
                  })}
                  {hiddenChatStaff > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandStaff(true)}
                      className={cn(chipBase, chipOff, "min-h-9 px-3 text-xs text-primary")}
                    >
                      <Plus className="size-3" aria-hidden /> Show more (+{hiddenChatStaff})
                    </button>
                  )}
                </div>
              )}
              {s.selectedStaffObjects.length > 0 && (
                <div className="mt-2.5"><SelectedStaffDetails s={s} idPrefix="chat" /></div>
              )}
            </BotBubble>
          </div>
        )}

        {s.visibleSelectedStaff.length > 0 && <UserBubble text={`Thanks to ${joinList(s.visibleSelectedStaff)}!`} />}

        {s.experience.trim() && <UserBubble text={s.experience.trim()} />}

        <BotBubble>
          <p className="text-xs text-muted-foreground">
            {s.ready
              ? "Got everything I need! Add another detail below or tap Write to craft your draft."
              : "Type a quick message or use voice below — then tap Write."}
          </p>
        </BotBubble>
      </div>

      {/* Chat Composer */}
      <div className="grid gap-2.5 border-t border-border/60 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">Reply in your own words</span>
          <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
        </div>
        <div className="flex items-center gap-2">
          <Input
            maxLength={400}
            placeholder="Type a quick thought…"
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                sendLine();
              }
            }}
            className="h-11 rounded-full px-4 text-sm"
            aria-label="Type your experience"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="size-11 shrink-0 rounded-full"
            aria-label="Add message"
            onClick={sendLine}
            disabled={!draftNote.trim()}
          >
            <SendHorizontal className="size-4" />
          </Button>
        </div>
        <QuickPhraseChips s={s} />
      </div>

      <StickyReviewFooter s={s} idPrefix="chat" label="Generate my review from chat" compactPadding />
    </section>
  );
}
