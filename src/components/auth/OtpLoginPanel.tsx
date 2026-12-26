// Email, SMS & WhatsApp One-Time Code (OTP) login panel for /auth.
// Reuses existing accounts (owners, staff, Master Admin & mobile-only wallet logins) via real GoTrue sessions.
import { useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Mail, MessageCircle, MessageSquare, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { supabase } from "@/integrations/supabase/client";
import {
  otpChannelAvailability,
  requestLoginOtp,
  verifyLoginOtp,
  type OtpChannel,
} from "@/lib/otp-auth.functions";
import { cleanOtpCode, isEmailIdentifier, isValidOtpCode } from "@/lib/account-rules";
import { errorMessage } from "@/lib/db";

const CHANNEL_META: Array<{ id: OtpChannel; label: string; icon: typeof Mail }> = [
  { id: "email", label: "Email", icon: Mail },
  { id: "sms", label: "SMS", icon: MessageSquare },
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
];

export function OtpLoginPanel({
  initialIdentifier = "",
  onSuccess,
  onBackToPassword,
}: {
  initialIdentifier?: string;
  onSuccess: () => void;
  onBackToPassword: () => void;
}) {
  const availabilityFn = useServerFn(otpChannelAvailability);
  const requestFn = useServerFn(requestLoginOtp);
  const verifyFn = useServerFn(verifyLoginOtp);

  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [channel, setChannel] = useState<OtpChannel>(
    initialIdentifier && !isEmailIdentifier(initialIdentifier) ? "sms" : "email",
  );
  const [avail, setAvail] = useState<{ email: boolean; sms: boolean; whatsapp: boolean } | null>(null);
  const [sentTarget, setSentTarget] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    let active = true;
    void availabilityFn()
      .then((res) => {
        if (!active) return;
        setAvail(res);
        // Auto-select first configured channel if current isn't available
        if (channel === "email" && !res.email) {
          if (res.whatsapp) setChannel("whatsapp");
          else if (res.sms) setChannel("sms");
        }
      })
      .catch(() => {
        if (active) setAvail({ email: false, sms: false, whatsapp: false });
      });
    return () => {
      active = false;
    };
  }, [availabilityFn]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  async function handleSendOtp(e?: FormEvent) {
    e?.preventDefault();
    const id = identifier.trim();
    if (!id) {
      toast.error("Enter your email address or mobile number.");
      return;
    }
    setBusy(true);
    try {
      const res = await requestFn({ data: { identifier: id, channel } });
      setSentTarget(res.maskedTarget);
      setCode("");
      setCooldown(60);
      toast.success(`OTP sent via ${channel.toUpperCase()} to ${res.maskedTarget}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    const cleaned = cleanOtpCode(code);
    if (!isValidOtpCode(cleaned)) {
      toast.error("Enter the 6-digit OTP code.");
      return;
    }
    setBusy(true);
    try {
      const tokens = await verifyFn({ data: { identifier: identifier.trim(), code: cleaned } });
      const { error } = await supabase.auth.setSession(tokens);
      if (error) throw error;
      toast.success("Signed in successfully");
      onSuccess();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const anyAvailable = avail ? avail.email || avail.sms || avail.whatsapp : true;
  const selectedReady = avail ? avail[channel] : true;

  return (
    <div className="mt-5 grid gap-4">
      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p>
          Get a single-use 6-digit code via Email, SMS, or WhatsApp. Works with existing owner, staff, admin, and mobile-linked accounts.
        </p>
      </div>

      {!sentTarget ? (
        <form onSubmit={(e) => void handleSendOtp(e)} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="otp-identifier">Email or mobile number</Label>
            <Input
              id="otp-identifier"
              type="text"
              inputMode={channel === "email" ? "email" : "tel"}
              autoComplete="username"
              placeholder={channel === "email" ? "you@business.com" : "+91 98765 43210"}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs text-muted-foreground">Send OTP via</Label>
            <div className="grid grid-cols-3 gap-2">
              {CHANNEL_META.map(({ id, label, icon: Icon }) => {
                const ready = avail ? avail[id] : true;
                const active = channel === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setChannel(id)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Icon className="size-4" aria-hidden />
                    <span>{label}</span>
                    {avail && !ready && (
                      <Badge variant="outline" className="px-1 py-0 text-[10px] font-normal">
                        Not set
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
            {avail && !selectedReady && (
              <p className="text-xs text-warning">
                {channel === "email"
                  ? "Email gateway is not configured yet (add SMTP_HOST + SMTP_FROM or RESEND_API_KEY)."
                  : channel === "sms"
                    ? "SMS gateway is not configured yet (add SMS_PROVIDER_WEBHOOK_URL)."
                    : "WhatsApp Cloud API is not configured yet (add WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID)."}
              </p>
            )}
            {avail && !anyAvailable && (
              <p className="text-xs text-muted-foreground">
                No OTP delivery channel is configured on this server yet — use Password sign-in or connect SMTP/Resend/SMS/WhatsApp in environment settings.
              </p>
            )}
          </div>

          <Button type="submit" variant="hero" className="h-10" disabled={busy || !selectedReady}>
            {busy && <Loader2 className="animate-spin" />}
            Send 6-digit OTP
          </Button>
        </form>
      ) : (
        <form onSubmit={(e) => void handleVerify(e)} className="grid gap-4">
          <p className="text-sm text-muted-foreground">
            Enter the 6-digit code sent via <strong className="uppercase">{channel}</strong> to{" "}
            <strong className="text-foreground">{sentTarget}</strong>.
          </p>
          <div className="flex justify-center">
            <InputOTP maxLength={6} value={code} onChange={(v) => setCode(v.replace(/\D/g, ""))}>
              <InputOTPGroup>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
                <InputOTPSlot index={2} />
                <InputOTPSlot index={3} />
                <InputOTPSlot index={4} />
                <InputOTPSlot index={5} />
              </InputOTPGroup>
            </InputOTP>
          </div>
          <Button type="submit" variant="hero" className="h-10" disabled={busy || code.length < 6}>
            {busy && <Loader2 className="animate-spin" />}
            Verify &amp; sign in
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => {
                setSentTarget(null);
                setCode("");
              }}
            >
              Change email / mobile
            </button>
            <button
              type="button"
              className="text-primary hover:underline disabled:opacity-50"
              disabled={busy || cooldown > 0}
              onClick={() => void handleSendOtp()}
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}
            </button>
          </div>
        </form>
      )}

      <p className="text-center text-sm text-muted-foreground">
        <button type="button" className="text-primary hover:underline" onClick={onBackToPassword}>
          Sign in with password instead
        </button>
      </p>
    </div>
  );
}
