import { useReviewLinkTracking } from "@/hooks/use-review-link-tracking";
import { useEffect, useState, type FormEvent } from "react";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { businessThemeHeadScripts } from "@/lib/theme";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  HeartHandshake,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Star,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { StarPicker } from "@/components/review/StarPicker";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { NextVisitLoopCard } from "@/components/public/NextVisitLoopCard";
import {
  getAppreciationPage,
  polishAppreciation,
  recordAppreciationScan,
  submitAppreciation,
  type AppreciationStaff,
} from "@/lib/appreciation-public.functions";
import {
  CODE_RE,
  MAX_STAFF_PER_EXPERIENCE,
  MIN_MESSAGE_LENGTH,
  SUB_SCORES,
  validateEntries,
  type Entry,
  type SubScore,
} from "@/lib/appreciation-rules";
import { POLISH_ACTIONS, type PolishAction } from "@/lib/appreciation-prompts";
import { cn } from "@/lib/utils";

const STARTER_COMPLIMENTS = [
  "Friendly & patient",
  "Very helpful & clear",
  "Fast & attentive",
  "Went above and beyond",
] as const;

export const Route = createFileRoute("/appreciate/$code")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    if (!CODE_RE.test(params.code)) throw notFound();
    const page = await getAppreciationPage({ data: { code: params.code } });
    if (!page) throw notFound();
    const key = "business_id" in page ? String(page.business_id ?? "") : "";
    const businessTheme = key
      ? await getPublicBusinessTheme({ data: { id: key } }).catch(() => null)
      : null;
    return { ...page, businessTheme };
  },
  head: ({ loaderData }) => {
    const title = loaderData
      ? `Appreciate ${loaderData.staff.name} — ${loaderData.business_name}`
      : "Appreciate a team member";
    const desc = loaderData
      ? `Tell ${loaderData.business_name} how ${loaderData.staff.name} helped you today.`
      : "Say thank you to the person who served you.";
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { name: "robots", content: "noindex" },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
      scripts: businessThemeHeadScripts(loaderData?.businessTheme),
    };
  },
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-bold">Appreciation page not found</h1>
        <p className="mt-2 text-muted-foreground">
          This QR code may have been replaced or switched off. Please ask the team.
        </p>
        <PlatformSupportCta />
      </div>
    </div>
  ),
  component: AppreciatePage,
});

type Scores = Partial<Record<SubScore, number>>;
type Extra = { staff: AppreciationStaff; rating: number; message: string };

function MiniStars({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex max-w-full flex-wrap items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            onClick={() => onChange(n)}
            className="rounded p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Star
              className={cn(
                "size-5 shrink-0 sm:size-6",
                value && n <= value ? "fill-star text-star" : "text-muted-foreground/40",
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

function Avatar({ staff, size = "lg" }: { staff: AppreciationStaff; size?: "lg" | "sm" }) {
  const cls = size === "lg" ? "size-24" : "size-10";
  return staff.photo ? (
    <img
      src={staff.photo}
      alt={staff.name}
      className={cn(cls, "rounded-full border-2 border-primary/40 object-cover")}
    />
  ) : (
    <span className={cn(cls, "grid place-items-center rounded-full bg-primary/15 text-primary")}>
      <UserRound className={size === "lg" ? "size-10" : "size-5"} />
    </span>
  );
}

function AppreciatePage() {
  const page = Route.useLoaderData();
  useBusinessPageTheme(
    page && "business_id" in page ? String(page.business_id ?? "") : null,
    page?.businessTheme,
  );
  const { code } = Route.useParams();
  const submit = useServerFn(submitAppreciation);
  const polish = useServerFn(polishAppreciation);
  const scan = useServerFn(recordAppreciationScan);
  const trackLink = useReviewLinkTracking();
  const s = page.staff;
  const role = s.designation || s.job_title || "";

  const [rating, setRating] = useState(0);
  const [scores, setScores] = useState<Scores>({});
  const [showSubScores, setShowSubScores] = useState(false);
  const [message, setMessage] = useState("");
  const [comment, setComment] = useState("");
  const [extras, setExtras] = useState<Extra[]>([]);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [reference, setReference] = useState("");
  const [consent, setConsent] = useState(false);
  const [share, setShare] = useState(false);
  const [polished, setPolished] = useState(false);
  const [polishing, setPolishing] = useState<PolishAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[] | null>(null);
  const [sentAt, setSentAt] = useState("");
  const [website, setWebsite] = useState("");

  useEffect(() => {
    void scan({ data: { code } }).catch(() => undefined);
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  function appendCompliment(chip: string) {
    setMessage((prev) => {
      const trimmed = prev.trim();
      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return prev;
      const sep = !trimmed ? "" : /[.!?]$/.test(trimmed) ? " " : ", ";
      return `${trimmed}${sep}${chip}`.slice(0, 2000);
    });
  }

  async function doPolish(action: PolishAction) {
    setPolishing(action);
    try {
      const res = await polish({ data: { code, text: message, action } });
      setMessage(res.text);
      setPolished(true);
      toast.success("Updated — check it and change anything you like before sending.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't improve the wording");
    } finally {
      setPolishing(null);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const entries: Entry[] = [
      {
        code,
        rating,
        helpfulness: scores.helpfulness ?? null,
        service_quality: scores.service_quality ?? null,
        staff_behavior: scores.staff_behavior ?? null,
        professionalism: scores.professionalism ?? null,
        communication: scores.communication ?? null,
        satisfaction: scores.satisfaction ?? null,
        message: message.trim(),
        service_comment: comment.trim(),
      },
      ...extras.map((x) => ({ code: x.staff.code, rating: x.rating, message: x.message.trim() })),
    ];
    const problem = validateEntries(entries, code, {
      allowMultiple: page.allow_multiple,
      phone,
      email,
      contactConsent: consent,
    });
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await submit({
        data: {
          code,
          entries,
          customerName: name,
          phone,
          email,
          contactConsent: consent,
          shareConsent: share,
          reference,
          aiPolished: polished,
          website,
        },
      });
      setSentAt(new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }));
      setDone([s.name, ...extras.map((x) => x.staff.name)]);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const Header = (
    <div className="flex items-center gap-3">
      {page.logo_url ? (
        <img src={page.logo_url} alt="" className="size-10 rounded-lg object-contain" />
      ) : null}
      <div className="min-w-0 text-left">
        <p className="truncate font-semibold">{page.business_name}</p>
        {page.branch_name && (
          <p className="truncate text-xs text-muted-foreground">{page.branch_name}</p>
        )}
      </div>
    </div>
  );

  if (done) {
    return (
      <div className="min-h-screen px-4 py-8">
        <div className="mx-auto grid w-full max-w-md gap-4">
          <div className="glass animate-rise rounded-3xl p-7 text-center">
            {Header}
            <HeartHandshake className="mx-auto mt-6 size-12 text-primary" />
            <h1 className="mt-3 text-2xl font-bold">Thank you!</h1>
            <p className="mt-2 text-muted-foreground">
              Your appreciation for {done.join(", ")} has been sent to the team at{" "}
              {page.business_name}.
            </p>
            {sentAt && <p className="mt-1 text-xs text-muted-foreground">Sent {sentAt}</p>}
            <div className="mt-6 rounded-2xl border border-border p-4 text-left">
              <p className="text-sm font-medium">
                Want to tell others about {page.business_name} too?
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Your appreciation is not posted anywhere automatically. Posting a public review is
                always your choice.
              </p>
              <Button asChild variant="hero" className="mt-3 w-full">
                <Link
                  to="/r/$businessId"
                  params={{ businessId: page.business_id }}
                  search={{ staff: code }}
                >
                  <Sparkles /> Write a review about {s.name.split(" ")[0]}
                </Link>
              </Button>
              {page.reviewUrl.startsWith("https://") && (
                <Button asChild variant="glass" className="mt-2 w-full">
                  <a
                    href={page.reviewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (page.reviewDestinationId) {
                        void trackLink(page.business_id, page.reviewDestinationId).catch(() =>
                          toast.error("This platform click couldn't be recorded."),
                        );
                      }
                    }}
                  >
                    <ExternalLink /> Review {page.business_name} on {page.reviewPlatform || "Google"}
                  </a>
                </Button>
              )}
            </div>
          </div>
          <NextVisitLoopCard businessId={page.business_id} />
          <PlatformSupportCta />
        </div>
      </div>
    );
  }

  const others = page.others.filter((o) => !extras.some((x) => x.staff.code === o.code));
  const ratedSubCount = SUB_SCORES.filter(
    (q) => typeof scores[q.key] === "number" && (scores[q.key] ?? 0) > 0,
  ).length;
  const trimmedMsgLen = message.trim().length;
  const hasContactDetails = Boolean(phone.trim() || email.trim());

  return (
    <div className="min-h-screen px-4 py-6">
      <form onSubmit={onSubmit} className="mx-auto grid w-full max-w-md gap-4">
        {/* Hidden bot trap — invisible to people and screen readers. */}
        <input
          type="text"
          name="website"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="absolute -left-[9999px] h-0 w-0 opacity-0"
        />
        <div className="glass rounded-3xl p-6 text-center">
          {Header}
          <div className="mt-6 flex flex-col items-center">
            <Avatar staff={s} />
            <h1 className="mt-3 text-2xl font-bold">{s.name}</h1>
            {role && <p className="text-primary">{role}</p>}
            {(s.department || (s.job_title && s.job_title !== role)) && (
              <p className="text-sm text-muted-foreground">
                {[s.job_title !== role ? s.job_title : "", s.department].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          <p className="mt-5 text-sm text-muted-foreground">
            {page.intro_text ||
              `Did ${s.name.split(" ")[0]} make your visit better? Say thank you in your own words.`}
          </p>
          <p className="mt-5 font-medium">
            How was your experience with {s.name.split(" ")[0]}?
          </p>
          <div className="mt-2">
            <StarPicker value={rating} onChange={setRating} />
          </div>
        </div>

        {rating > 0 && (
          <>
            <div className="glass grid gap-3 rounded-3xl p-5">
              <div className="grid gap-2">
                <Label htmlFor="ap-msg">Your appreciation for {s.name.split(" ")[0]} *</Label>
                <div className="flex flex-wrap gap-1.5" aria-label="Quick starter compliments">
                  {STARTER_COMPLIMENTS.map((chip) => {
                    const active = message.toLowerCase().includes(chip.toLowerCase());
                    return (
                      <button
                        key={chip}
                        type="button"
                        aria-pressed={active}
                        onClick={() => appendCompliment(chip)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
                          active
                            ? "border-primary bg-primary/15 text-foreground"
                            : "border-border bg-surface-alt/60 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        <Plus className="size-3" aria-hidden />
                        {chip}
                      </button>
                    );
                  })}
                </div>
                <Textarea
                  id="ap-msg"
                  rows={4}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                  }}
                  placeholder={
                    role
                      ? `For example: "The ${role.toLowerCase()} explained everything clearly and was very patient."`
                      : "Write in your own words what they did well."
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Write it your way — in any language.</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      trimmedMsgLen > 0 && trimmedMsgLen < MIN_MESSAGE_LENGTH
                        ? "font-medium text-warning"
                        : "text-muted-foreground",
                    )}
                  >
                    {message.length} / 2000
                    {trimmedMsgLen < MIN_MESSAGE_LENGTH ? ` (min ${MIN_MESSAGE_LENGTH})` : ""}
                  </span>
                </div>
              </div>
              {trimmedMsgLen >= 10 && (
                <div className="flex flex-wrap gap-2">
                  {POLISH_ACTIONS.map((a) => (
                    <Button
                      key={a.id}
                      type="button"
                      size="sm"
                      variant="glass"
                      disabled={!!polishing}
                      onClick={() => doPolish(a.id)}
                    >
                      {polishing === a.id ? <Loader2 className="animate-spin" /> : <Sparkles />}{" "}
                      {a.label}
                    </Button>
                  ))}
                  <p className="w-full text-xs text-muted-foreground">
                    AI only tidies your own words. It never adds anything, and nothing is sent until
                    you press Send.
                  </p>
                </div>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="ap-comment">Comments about the service (optional)</Label>
                <Textarea
                  id="ap-comment"
                  rows={2}
                  maxLength={1000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </div>
            </div>

            <div className="glass rounded-3xl p-4">
              <button
                type="button"
                aria-expanded={showSubScores}
                onClick={() => setShowSubScores((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 text-left text-sm font-medium text-foreground"
              >
                <span className="tabular-nums">
                  Rate specific qualities (optional · {ratedSubCount}/6 rated)
                </span>
                {showSubScores ? (
                  <ChevronUp className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                ) : (
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
              </button>
              {showSubScores && (
                <div className="mt-3 grid gap-3 border-t border-border/60 pt-3">
                  {SUB_SCORES.map((q) => (
                    <MiniStars
                      key={q.key}
                      label={q.question.replace("{name}", s.name.split(" ")[0]!)}
                      value={scores[q.key]}
                      onChange={(v) => setScores({ ...scores, [q.key]: v })}
                    />
                  ))}
                </div>
              )}
            </div>

            {page.allow_multiple && page.others.length > 0 && (
              <div className="glass grid gap-3 rounded-3xl p-5">
                <p className="text-sm font-medium">Did someone else help you too?</p>
                {extras.map((x, i) => (
                  <div key={x.staff.code} className="grid gap-2 rounded-2xl border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar staff={x.staff} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{x.staff.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {x.staff.designation}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${x.staff.name}`}
                        onClick={() => setExtras(extras.filter((_, j) => j !== i))}
                      >
                        <X />
                      </Button>
                    </div>
                    <MiniStars
                      label={`Rating for ${x.staff.name.split(" ")[0]}`}
                      value={x.rating || undefined}
                      onChange={(v) =>
                        setExtras(extras.map((y, j) => (j === i ? { ...y, rating: v } : y)))
                      }
                    />
                    <Textarea
                      rows={2}
                      maxLength={2000}
                      aria-label={`Message for ${x.staff.name}`}
                      placeholder="A few words (optional)"
                      value={x.message}
                      onChange={(e) =>
                        setExtras(
                          extras.map((y, j) => (j === i ? { ...y, message: e.target.value } : y)),
                        )
                      }
                    />
                  </div>
                ))}
                {extras.length < MAX_STAFF_PER_EXPERIENCE - 1 &&
                  others.length > 0 &&
                  (picking ? (
                    <ul
                      className="grid max-h-64 gap-1 overflow-y-auto rounded-2xl border border-border p-1"
                      aria-label="Team members"
                    >
                      {others.map((o) => (
                        <li key={o.code}>
                          <button
                            type="button"
                            className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm hover:bg-accent/50"
                            onClick={() => {
                              setExtras([...extras, { staff: o, rating: 0, message: "" }]);
                              setPicking(false);
                            }}
                          >
                            <span className="font-medium">{o.name}</span>
                            <span className="text-xs text-muted-foreground">{o.designation}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      className="justify-self-start"
                      onClick={() => setPicking(true)}
                    >
                      <Plus /> Appreciate another team member
                    </Button>
                  ))}
              </div>
            )}

            <div className="glass grid gap-3 rounded-3xl p-5">
              <p className="text-sm font-medium">About you (all optional)</p>
              <div className="grid gap-1.5">
                <Label htmlFor="ap-name">Your name</Label>
                <Input
                  id="ap-name"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="ap-phone">Phone</Label>
                  <Input
                    id="ap-phone"
                    inputMode="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ap-email">Email</Label>
                  <Input
                    id="ap-email"
                    type="email"
                    maxLength={255}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ap-ref">Bill or booking number</Label>
                <Input
                  id="ap-ref"
                  maxLength={80}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
              {hasContactDetails && (
                <div className="space-y-1.5">
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={consent}
                      onCheckedChange={(c) => setConsent(!!c)}
                      className="mt-0.5"
                    />{" "}
                    {page.business_name} may contact me about this message.
                  </label>
                  {!consent && (
                    <p className="text-xs text-muted-foreground">
                      Tick this box so the team may reply to your phone/email, or clear your contact
                      details to send anonymously.
                    </p>
                  )}
                </div>
              )}
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={share}
                  onCheckedChange={(c) => setShare(!!c)}
                  className="mt-0.5"
                />{" "}
                {page.business_name} may show my words (with my first name only) to celebrate the
                team.
              </label>
            </div>

            <Button type="submit" variant="hero" size="lg" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Send />} Send appreciation
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Your message goes to the business only. It is never posted online for you.
            </p>
          </>
        )}
        <PlatformSupportCta className="mt-4" />
      </form>
    </div>
  );
}
