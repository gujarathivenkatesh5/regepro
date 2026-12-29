import { useCallback, useEffect, useState, type FormEvent } from "react";
import { recordOfferShareEvent } from "@/lib/offer-share.functions";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { findLocationPublic } from "@/lib/location.functions";
import type { BusinessLocation } from "@/lib/business-location";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { toast } from "sonner";
import { BadgeCheck, Loader2, MailCheck, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { cleanOtpCode, isValidOtpCode } from "@/lib/account-rules";
import { Checkbox } from "@/components/ui/checkbox";
import { Brand } from "@/components/Brand";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-auth";
import { BUSINESS_TYPES } from "@/lib/business-types";
import { PUBLIC_PLANS, mergePlanPrices } from "@/lib/pricing";
import { publicPlanPrices } from "@/lib/pricing.functions";
import { parseWhatsAppNumber } from "@/lib/whatsapp";
import { isValidMobile } from "@/lib/account-rules";
import { brandSocialImageMeta } from "@/lib/seo";
import { applySignupPromoCode, attachReferral } from "@/lib/growth-owner.functions";
import { previewPromoCode, type PublicPromoPreview } from "@/lib/promo-public.functions";
import { clearPromoCode, parsePromoCode } from "@/lib/promo-capture";
import { cleanCampaignCode } from "@/lib/brand-contact";
import { createBusiness, promoFor, referralFor, type NewBusiness } from "@/lib/register-business";

export const Route = createFileRoute("/register")({
  staticData: { sitemap: true },
  validateSearch: (s: Record<string, unknown>): { plan?: string; months?: 1 | 12; src?: string; code?: string } => {
    const out: { plan?: string; months?: 1 | 12; src?: string; code?: string } = {};
    if (typeof s["plan"] === "string" && s["plan"]) out.plan = String(s["plan"]).slice(0, 30);
    const m = Number(s["months"]);
    if (m === 12 || s["months"] === "12") out.months = 12;
    else if (m === 1 || s["months"] === "1") out.months = 1;
    if (typeof s["src"] === "string" && s["src"]) {
      const cleaned = cleanCampaignCode(s["src"]);
      if (cleaned) out.src = cleaned;
    }
    for (const k of ["code", "promo", "voucher", "offer"] as const) {
      const pc = typeof s[k] === "string" ? parsePromoCode(s[k] as string) : null;
      if (pc) {
        out.code = pc;
        break;
      }
    }
    return out;
  },
  head: () => ({
    meta: [
      { title: "Register your business — ReviewGeniePro" },
      { name: "description", content: "Create your ReviewGeniePro business account and start collecting more Google reviews." },
      { property: "og:title", content: "Register your business — ReviewGeniePro" },
      { property: "og:description", content: "Create your ReviewGeniePro business account and start collecting more Google reviews." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
  }),
  component: RegisterPage,
});

const SIGNUP_PLANS = PUBLIC_PLANS.filter((p) => p.cta === "signup");
const schema = z.object({
  ownerName: z.string().trim().min(2, "Enter your full name").max(120),
  name: z.string().trim().min(2, "Enter your business name").max(200),
  email: z.string().trim().email("Enter a valid business email").max(200),
  phone: z.string().trim().refine(isValidMobile, "Enter a valid mobile number"),
  type: z.string().min(1, "Choose a business category"),
  subcategory: z.string().trim().max(120),
  country: z.string().trim().min(2, "Enter your country").max(80),
  state: z.string().trim().min(2, "Enter your state").max(80),
  district: z.string().trim().max(80),
  city: z.string().trim().min(2, "Enter your city").max(100),
  address: z.string().trim().min(5, "Enter your complete business address").max(400),
  website: z.string().trim().max(300).refine((v) => !v || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v), "Website must start with https://"),
});

function RegisterPage() {
  const { plan: planParam, months: monthsParam, code: codeParam } = Route.useSearch();
  const billingMonths: 1 | 12 = monthsParam === 12 ? 12 : 1;
  const navigate = useNavigate();
  const { user, loading } = useSession();
  const attach = useServerFn(attachReferral);
  const applyPromoFn = useServerFn(applySignupPromoCode);
  const checkPromoFn = useServerFn(previewPromoCode);
  const lookup = useServerFn(findLocationPublic);
  const loadPlans = useServerFn(publicPlanPrices);
  const { data: livePlanRows } = useQuery({
    queryKey: ["public-plan-prices"],
    queryFn: () => loadPlans(),
    staleTime: 60_000,
  });
  const signupPlans = (livePlanRows
    ? mergePlanPrices(PUBLIC_PLANS, livePlanRows).filter((p) => p.cta === "signup" && p.active && p.isPublic !== false)
    : SIGNUP_PLANS);
  const [geo, setGeo] = useState<Pick<BusinessLocation, "latitude" | "longitude" | "postalCode" | "timezone"> | null>(null);
  const searchPlace = useCallback((query: string, signal: AbortSignal) => lookup({ data: { mode: "search", query }, signal }), [lookup]);
  const reversePlace = useCallback((latitude: number, longitude: number) => lookup({ data: { mode: "reverse", latitude, longitude } }), [lookup]);
  function pick(l: BusinessLocation) {
    setGeo({ latitude: l.latitude, longitude: l.longitude, postalCode: l.postalCode, timezone: l.timezone });
    setF((p) => ({ ...p, country: l.country || p.country, state: l.state || p.state, district: l.district || p.district, city: (l.city || l.locality || l.district || p.city).slice(0, 100), address: (l.address || l.label || p.address).slice(0, 400) }));
  }
  const [f, setF] = useState({ ownerName: "", name: "", email: "", phone: "", whatsapp: "", password: "", confirm: "", type: "", subcategory: "", country: "India", state: "", district: "", city: "", address: "", website: "" });
  const [plan, setPlan] = useState(SIGNUP_PLANS.some((p) => p.id === planParam) ? planParam! : "free");
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pendingBiz, setPendingBiz] = useState<NewBusiness | null>(null);
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [ref, setRef] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [promoPreview, setPromoPreview] = useState<PublicPromoPreview | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  useEffect(() => {
    if (planParam && signupPlans.some((p) => p.id === planParam)) setPlan(planParam);
  }, [planParam, signupPlans]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);
  useEffect(() => { setRef(referralFor(null)); }, []);
  useEffect(() => {
    const initial = promoFor(codeParam, null);
    if (!initial) return;
    setPromoInput(initial);
    void checkPromoFn({ data: { code: initial } }).then(setPromoPreview).catch(() => undefined);
    void recordOfferShareEvent({
      data: {
        entityType: "voucher",
        code: initial,
        event: "viewed",
        channel: "register_link",
        source: codeParam ? "url_code" : "stored_code",
      },
    }).catch(() => undefined);
  }, [codeParam, checkPromoFn]);
  useEffect(() => { if (user?.email && !f.email) setF((p) => ({ ...p, email: user.email ?? "" })); }, [user, f.email]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function verifyPromoCode() {
    const clean = parsePromoCode(promoInput);
    if (!clean) {
      setPromoPreview({ valid: false, code: promoInput.trim().toUpperCase(), reason: "Enter a valid 4–40 character code." });
      return;
    }
    setCheckingPromo(true);
    try {
      const res = await checkPromoFn({ data: { code: clean } });
      setPromoPreview(res);
      if (res.valid) toast.success(`Offer ready: ${res.label}`);
    } catch (e) {
      setPromoPreview({ valid: false, code: clean, reason: e instanceof Error ? e.message : "Couldn't check code." });
    } finally {
      setCheckingPromo(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = schema.safeParse(f);
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? "Check your details"); return; }
    let whatsapp = "";
    if (f.whatsapp.trim()) { const w = parseWhatsAppNumber(f.whatsapp); if (!w.ok) { toast.error(w.error); return; } whatsapp = w.value; }
    if (!user) {
      if (f.password.length < 8) { toast.error("Password must be at least 8 characters"); return; }
      if (f.password !== f.confirm) { toast.error("Passwords don't match"); return; }
    }
    if (!terms || !privacy) { toast.error("Please accept the Terms and Conditions and the Privacy Policy"); return; }
    const cleanPromo = parsePromoCode(promoPreview?.valid ? promoPreview.code : promoInput) ?? undefined;
    const business: NewBusiness = { ...parsed.data, whatsapp, plan, months: billingMonths, ...(cleanPromo ? { promoCode: cleanPromo } : {}), ...(geo ? { latitude: geo.latitude, longitude: geo.longitude, postalCode: geo.postalCode, timezone: geo.timezone } : {}) };
    setBusy(true);
    try {
      if (user) { await finish(business); return; }
      const { data, error } = await supabase.auth.signUp({
        email: parsed.data.email, password: f.password,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
          // Saved on the account so the business, partner credit and promo code survive email confirmation on another device.
          data: { full_name: parsed.data.ownerName, phone: parsed.data.phone, ref_code: ref, pending_promo_code: cleanPromo ?? null, pending_business: business, terms_accepted_at: new Date().toISOString() },
        },
      });
      if (error) throw error;
      if (data.session) await finish(business, ref, cleanPromo);
      else {
        setPendingBiz(business);
        setOtp("");
        setCooldown(60);
        setSentTo(parsed.data.email);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't register. Please try again.");
    } finally { setBusy(false); }
  }

  async function finish(business: NewBusiness, metaRef?: string | null, metaPromo?: string | null) {
    const { id, referral, promo, warnings } = await createBusiness(business, attach, metaRef ?? user?.user_metadata?.["ref_code"], applyPromoFn, metaPromo ?? user?.user_metadata?.["pending_promo_code"]);
    await supabase.auth.updateUser({ data: { pending_business: null, pending_promo_code: null } }).catch(() => undefined);
    if (referral === "attached") toast.success("Partner referral applied");
    if (promo?.mode === "redeemed") toast.success(`Offer code ${promo.code} applied to your trial account`);
    else if (promo?.mode === "checkout") toast.success(`Offer code ${promo.code} saved for checkout (${promo.label ?? "discount"})`);
    if (warnings?.length) toast.warning(warnings.join(" "));
    toast.success("Business registered — waiting for admin approval before going live");
    const checkoutCode = promo?.mode === "checkout" ? promo.code : undefined;
    navigate({
      to: "/manage/$businessId",
      params: { businessId: id },
      search: plan !== "free"
        ? { tab: "plan", plan, months: billingMonths, ...(checkoutCode ? { code: checkoutCode } : {}) }
        : { tab: "setup" },
    });
  }

  async function verifySignupOtp(e: FormEvent) {
    e.preventDefault();
    if (!sentTo) return;
    const code = cleanOtpCode(otp);
    if (!isValidOtpCode(code)) {
      toast.error("Enter the 6-digit confirmation code from your email.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.verifyOtp({ email: sentTo, token: code, type: "signup" });
      if (error) throw new Error("That code is invalid or expired. Check your latest email or resend it.");
      if (pendingBiz) {
        await finish(pendingBiz, ref, pendingBiz.promoCode ?? (promoInput.trim() || null));
      } else {
        void navigate({ to: "/dashboard", replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't confirm email.");
    } finally {
      setBusy(false);
    }
  }

  async function resendSignupEmail() {
    if (!sentTo || cooldown > 0 || busy) return;
    setBusy(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: sentTo,
      options: { emailRedirectTo: `${window.location.origin}/dashboard` },
    });
    setBusy(false);
    if (error) {
      toast.error(/rate|seconds/i.test(error.message) ? "Please wait a minute before resending." : "Couldn't resend the email.");
      return;
    }
    setCooldown(60);
    toast.success("Confirmation email sent again.");
  }

  if (sentTo) return (
    <main className="grid min-h-dvh place-items-center pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(2rem,env(safe-area-inset-top))] pb-[max(7rem,env(safe-area-inset-bottom))] md:pb-12">
      <div className="glass w-full max-w-md rounded-2xl p-8 text-center">
        <MailCheck className="mx-auto size-10 text-primary" />
        <h1 className="mt-4 font-display text-2xl font-bold">Confirm your email</h1>
        <p className="mt-2 text-muted-foreground">
          We sent a confirmation link and 6-digit code to <b>{sentTo}</b>. Open the link or enter the code below to finish{ref ? " — your partner referral stays applied" : ""}.
        </p>
        <form onSubmit={verifySignupOtp} className="mt-5 grid justify-items-center gap-4">
          <InputOTP
            aria-label="6-digit confirmation code"
            maxLength={6}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={otp}
            onChange={(v) => setOtp(cleanOtpCode(v))}
          >
            <InputOTPGroup>
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <InputOTPSlot key={idx} index={idx} className="h-11 w-10 text-base font-semibold" />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <Button type="submit" variant="hero" className="w-full" disabled={busy || !isValidOtpCode(otp)}>
            {busy ? "Verifying…" : "Verify code & finish setup"}
          </Button>
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <button
            type="button"
            className="text-primary hover:underline disabled:opacity-50"
            disabled={busy || cooldown > 0}
            onClick={() => void resendSignupEmail()}
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend email"}
          </button>
          <Link to="/auth" search={{ redirect: "/dashboard" }} className="hover:text-foreground hover:underline">
            Go to sign in
          </Link>
        </div>
      </div>
    </main>
  );

  const field = (k: keyof typeof f, label: string, props: Record<string, unknown> = {}) => (
    <div className="grid gap-1.5"><Label htmlFor={`rg-${k}`}>{label}</Label><Input id={`rg-${k}`} value={f[k]} onChange={set(k)} {...props} /></div>
  );

  return (
    <main className="mx-auto max-w-3xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(2rem,env(safe-area-inset-top))] pb-[max(7rem,env(safe-area-inset-bottom))] md:pb-12">
      <div className="mb-6">
        <Brand />
      </div>
      <h1 className="font-display text-3xl font-bold">Register your business</h1>
      <p className="mt-2 text-muted-foreground">
        Create your account and business in one step. Fields marked * are required.{" "}
        <Link to="/auth" search={{ mode: "verify", type: "signup" }} className="text-primary hover:underline">
          Already have a confirmation code?
        </Link>
      </p>
      {ref && <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary"><BadgeCheck className="size-4" /> Referred by a ReviewGeniePro partner ({ref})</p>}
      <form onSubmit={submit} className="mt-6 grid gap-6">
        <section className="glass grid gap-4 rounded-2xl p-5">
          <h2 className="font-display text-lg font-semibold">Business owner information</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("ownerName", "Full name *", { maxLength: 120, autoComplete: "name" })}
            {field("name", "Business name *", { maxLength: 200, autoComplete: "organization" })}
            {field("email", "Business email *", { type: "email", maxLength: 200, autoComplete: "email", readOnly: !!user })}
            {field("phone", "Mobile number *", { inputMode: "tel", maxLength: 20, autoComplete: "tel" })}
            {field("whatsapp", "WhatsApp number", { inputMode: "tel", maxLength: 20, placeholder: "Same as mobile if blank" })}
            {!user && field("password", "Password *", { type: "password", autoComplete: "new-password", minLength: 8 })}
            {!user && field("confirm", "Confirm password *", { type: "password", autoComplete: "new-password" })}
          </div>
        </section>
        <section className="glass grid gap-4 rounded-2xl p-5">
          <h2 className="font-display text-lg font-semibold">Business details</h2>
          <div className="grid gap-1.5"><BusinessLocationSearch search={searchPlace} reverse={reversePlace} onClear={() => setGeo(null)} onSelect={pick} />
            <p className="text-xs text-muted-foreground">Search to fill the address automatically, or type it below.</p></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="rg-type">Business category *</Label>
              <Select value={f.type} onValueChange={(v) => setF((p) => ({ ...p, type: v }))}>
                <SelectTrigger id="rg-type" aria-label="Business category"><SelectValue placeholder="Choose a category" /></SelectTrigger>
                <SelectContent>{BUSINESS_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent>
              </Select></div>
            {field("subcategory", "Business subcategory", { maxLength: 120, placeholder: "e.g. Dental clinic" })}
            {field("country", "Country *", { maxLength: 80, autoComplete: "country-name" })}
            {field("state", "State *", { maxLength: 80, autoComplete: "address-level1" })}
            {field("district", "District", { maxLength: 80 })}
            {field("city", "City *", { maxLength: 100, autoComplete: "address-level2" })}
          </div>
          {field("address", "Complete business address *", { maxLength: 400, autoComplete: "street-address" })}
          {field("website", "Website URL (optional)", { type: "url", maxLength: 300, placeholder: "https://" })}
        </section>
        <section className="glass grid gap-4 rounded-2xl p-5">
          <h2 className="font-display text-lg font-semibold">Account details</h2>
          <div className="grid gap-1.5 sm:max-w-xs"><Label htmlFor="rg-plan">Subscription plan</Label>
            <Select value={plan} onValueChange={setPlan}>
              <SelectTrigger id="rg-plan" aria-label="Subscription plan"><SelectValue /></SelectTrigger>
              <SelectContent>{signupPlans.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}{p.price ? ` — ₹${p.price.toLocaleString("en-IN")}/month` : " — free trial"}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="grid gap-1.5 sm:max-w-md">
            <Label htmlFor="rg-promo" className="flex items-center gap-1.5"><Tag className="size-3.5 text-primary" /> Offer, coupon or voucher code (optional)</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="rg-promo"
                className="min-w-[160px] flex-1"
                placeholder="e.g. WELCOME20 or GIFT-XXXX"
                maxLength={40}
                value={promoInput}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setPromoInput(next);
                  if (promoPreview) setPromoPreview(null);
                }}
              />
              <Button type="button" variant="glass" disabled={checkingPromo || promoInput.trim().length < 4} onClick={() => void verifyPromoCode()}>
                {checkingPromo ? <Loader2 className="animate-spin" /> : "Apply"}
              </Button>
              {(promoInput || promoPreview) && (
                <Button type="button" variant="ghost" onClick={() => { setPromoInput(""); setPromoPreview(null); try { clearPromoCode(window.localStorage); } catch { /* ignore */ } }}>
                  Clear
                </Button>
              )}
            </div>
            {promoPreview && (
              <p className={`text-xs ${promoPreview.valid ? "text-primary font-medium" : "text-destructive"}`}>
                {promoPreview.valid
                  ? `${promoPreview.code}: ${promoPreview.label} · works alongside your free trial${promoPreview.appliesAt === "checkout" ? " (deducted before Razorpay checkout)" : " (applied immediately on signup)"}.`
                  : promoPreview.reason}
              </p>
            )}
            <p className="text-xs text-muted-foreground">Trial codes extend your free trial right away. Discount vouchers &amp; offers are deducted before Razorpay payment.</p>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm"><Checkbox className="mt-0.5 shrink-0" checked={terms} onCheckedChange={(v) => setTerms(v === true)} aria-label="Accept Terms and Conditions" /> <span>I accept the <Link to="/terms" className="text-primary underline" target="_blank">Terms and Conditions</Link> *</span></label>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm"><Checkbox className="mt-0.5 shrink-0" checked={privacy} onCheckedChange={(v) => setPrivacy(v === true)} aria-label="Accept Privacy Policy" /> <span>I accept the <Link to="/privacy" className="text-primary underline" target="_blank">Privacy Policy</Link> *</span></label>
        </section>
        <Button type="submit" variant="hero" size="lg" disabled={busy || loading}>{busy && <Loader2 className="animate-spin" />} Register Business</Button>
        <p className="text-center text-sm text-muted-foreground">Already registered? <Link to="/auth" className="text-primary hover:underline">Existing business login</Link></p>
      </form>
    </main>
  );
}
