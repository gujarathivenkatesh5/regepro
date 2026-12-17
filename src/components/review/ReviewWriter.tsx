import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ReviewOptions, type WriterOptions } from "@/components/review/ReviewOptions";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import {
  checklistForServices,
  hasEnoughToWrite,
  joinList,
  MIN_EXPERIENCE_LENGTH,
  type ChecklistItem,
  type ReviewSettings,
  type ServiceItem,
  type StaffMember,
} from "@/lib/review-rules";

export type WriterInput = {
  serviceIds: string[];
  subServices: string[];
  checklistIds: string[];
  staffName: string | null;
  experience: string;
};

const chip =
  "inline-flex min-h-11 items-center rounded-full border px-4 py-2 text-sm transition-[color,background-color,border-color,transform] active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const chipOn = "border-primary bg-primary/15 text-foreground";
const chipOff = "border-border bg-secondary/40 text-muted-foreground hover:border-primary/50 hover:text-foreground";

export function ReviewWriter({
  services,
  staff,
  initialStaffName = null,
  checklist,
  settings,
  options,
  onOptionsChange,
  busy,
  onWrite,
}: {
  services: ServiceItem[];
  staff: StaffMember[];
  /** Staff member chosen by scanning their QR; the customer can still change it. */
  initialStaffName?: string | null;
  checklist: ChecklistItem[];
  settings: ReviewSettings;
  options: WriterOptions;
  onOptionsChange: (o: WriterOptions) => void;
  busy: boolean;
  onWrite: (v: WriterInput) => void;
}) {
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [subs, setSubs] = useState<string[]>([]);
  const [staffName, setStaffName] = useState<string | null>(initialStaffName);
  const [ticked, setTicked] = useState<string[]>([]);
  const [experience, setExperience] = useState("");

  const chosen = services.filter((s) => serviceIds.includes(s.id));
  const withItems = chosen.filter((s) => s.sub_services.length > 0);
  const visibleChecklist = checklistForServices(checklist, serviceIds);
  const tickedVisible = ticked.filter((id) => visibleChecklist.some((c) => c.id === id));
  const ready = hasEnoughToWrite(serviceIds.length, experience, tickedVisible.length);

  function toggleService(id: string) {
    setServiceIds((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      const allowed = new Set(services.filter((s) => next.includes(s.id)).flatMap((s) => s.sub_services));
      setSubs((sc) => sc.filter((x) => allowed.has(x)));
      return next;
    });
  }

  return (
    <section id="review-writer" className="glass mt-4 grid animate-rise gap-5 rounded-2xl p-5">
      <div>
        <h2 className="text-lg font-semibold">Write your review with AI</h2>
        <p className="text-sm text-muted-foreground">
          Tell us what you had. The AI only uses what you choose or write — you can edit everything after.
        </p>
      </div>

      {services.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">What did you have or use? (pick any)</legend>
          <div className="flex flex-wrap gap-2">
            {services.map((s) => {
              const on = serviceIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleService(s.id)}
                  className={`${chip} ${on ? chipOn : chipOff}`}
                >
                  <ServiceIcon name={s.name} className="mr-1 size-3.5" />
                  {s.name}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {withItems.map((s) => {
        const picked = s.sub_services.filter((x) => subs.includes(x));
        return (
          <fieldset key={s.id} className="grid gap-2 rounded-xl border border-border/60 bg-secondary/20 p-3">
            <legend className="px-1 text-sm font-medium">Which {s.name}? (optional)</legend>
            <div className="flex flex-wrap gap-2">
              {[...new Set(s.sub_services)].map((x) => {
                const on = subs.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSubs((c) => (on ? c.filter((y) => y !== x) : [...c, x]))}
                    className={`${chip} ${on ? chipOn : chipOff}`}
                  >
                    <ServiceIcon name={x} className="mr-1 size-3.5" />
                    {x}
                  </button>
                );
              })}
            </div>
            <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
              {picked.length
                ? `Your review will mention ${joinList(picked)}.`
                : `Your review will mention ${s.name}. Pick one for more detail.`}
            </p>
          </fieldset>
        );
      })}

      {visibleChecklist.length > 0 && (
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">How was it? Tick what's true for you (optional)</legend>
          {[...new Set(visibleChecklist.map((c) => c.section))].map((sec) => (
            <div key={sec} className="grid gap-2">
              <p className="text-xs text-muted-foreground">{sec}</p>
              <div className="flex flex-wrap gap-2">
                {visibleChecklist.filter((c) => c.section === sec).map((c) => {
                  const on = ticked.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setTicked((cur) => (on ? cur.filter((x) => x !== c.id) : [...cur, c.id]))}
                      className={`${chip} ${on ? chipOn : chipOff}`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </fieldset>
      )}

      {staff.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Did someone help you? (optional)</legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={staffName === null}
              onClick={() => setStaffName(null)}
              className={`${chip} ${staffName === null ? chipOn : chipOff}`}
            >
              Don't mention anyone
            </button>
            {staff.map((m) => (
              <button
                key={`${m.role}-${m.name}`}
                type="button"
                aria-pressed={staffName === m.name}
                onClick={() => setStaffName(m.name)}
                className={`${chip} ${staffName === m.name ? chipOn : chipOff}`}
              >
                {m.name}
                {m.role && <span className="ml-1 text-xs opacity-70">· {m.role}</span>}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor="rw-experience">In your own words (optional)</Label>
        <Textarea
          id="rw-experience"
          rows={3}
          maxLength={1000}
          placeholder="e.g. Quick service, the biryani was hot and tasty, good for families"
          value={experience}
          onChange={(e) => setExperience(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{experience.length}/1000</p>
      </div>

      <ReviewOptions value={options} onChange={onOptionsChange} idPrefix="rw" settings={settings} />

      <Button
        variant="hero"
        size="lg"
        disabled={!ready || busy}
        onClick={() => onWrite({ serviceIds, subServices: subs, checklistIds: tickedVisible, staffName, experience: experience.trim() })}
      >
        <Sparkles /> {busy ? "Writing…" : "Write my review draft"}
      </Button>
      {!ready && (
        <p className="-mt-3 text-center text-xs text-muted-foreground">
          Pick at least one item or option, or write {MIN_EXPERIENCE_LENGTH}+ characters about your visit.
        </p>
      )}
    </section>
  );
}
