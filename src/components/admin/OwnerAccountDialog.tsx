import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, KeyRound, Loader2, Mail, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createOwnerAccount, removeOwnerAccess, resetOwnerPassword, setCredentialsDelivered, updateOwnerAccount } from "@/lib/admin.functions";
import { isMobileLoginEmail } from "@/lib/account-rules";

export type OwnerAccountRow = {
  full_name: string;
  login_email: string;
  mobile: string;
  must_change_password: boolean;
  credentials_delivered: boolean;
} | null;

export type CredentialMailMeta = {
  emailSent?: boolean | undefined;
  emailError?: string | null | undefined;
  emailProvider?: string | null | undefined;
  fallbackUsed?: boolean | undefined;
};

/** Shows a password exactly once, right after it was created or reset. */
export function PasswordOnce({
  password,
  login,
  businessId,
  emailSent,
  emailError,
  emailProvider,
  fallbackUsed,
}: {
  password: string;
  login: string;
  businessId?: string;
} & CredentialMailMeta) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const loginUrl = origin ? `${origin}/auth` : "/auth";
  const reviewUrl = businessId ? (origin ? `${origin}/r/${businessId}` : `/r/${businessId}`) : "";
  const copyText = [
    `Login URL: ${loginUrl}`,
    ...(reviewUrl ? [`Review Page: ${reviewUrl}`] : []),
    `Login: ${login}`,
    `Temporary password: ${password}`,
  ].join("\n");
  return (
    <div className="grid gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
      {emailSent ? (
        <p className="flex items-start gap-2 rounded-lg bg-success/10 px-2.5 py-2 text-xs text-foreground">
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
          <span>
            Login credentials emailed{emailProvider ? ` via ${emailProvider.toUpperCase()}` : ""}
            {fallbackUsed ? " (automatic fallback)" : ""}.
          </span>
        </p>
      ) : emailError ? (
        <p className="flex items-start gap-2 rounded-lg bg-background/70 px-2.5 py-2 text-xs text-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <span>{emailError}</span>
        </p>
      ) : null}
      <p className="font-medium">Give these to the owner now — the password is not shown again.</p>
      <p className="break-all text-xs text-muted-foreground">Login URL: <span className="font-mono text-foreground">{loginUrl}</span></p>
      {reviewUrl && (
        <p className="break-all text-xs text-muted-foreground">Review Page: <span className="font-mono text-foreground">{reviewUrl}</span></p>
      )}
      <p>Login: <span className="font-mono">{login}</span></p>
      <div className="flex gap-2">
        <Input readOnly value={password} className="font-mono" aria-label="Temporary password" />
        <Button variant="glass" onClick={() => navigator.clipboard?.writeText(copyText).then(() => toast.success("Copied all login & review details")).catch(() => toast.error("Could not copy. Select and copy manually."))}>
          <Copy /> Copy all
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">The owner must choose a new password at first sign-in. It expires in 7 days.</p>
    </div>
  );
}

export function OwnerAccountDialog({ businessId, businessName, account, onClose }: { businessId: string; businessName: string; account: OwnerAccountRow; onClose: () => void }) {
  const qc = useQueryClient();
  const create = useServerFn(createOwnerAccount);
  const update = useServerFn(updateOwnerAccount);
  const reset = useServerFn(resetOwnerPassword);
  const remove = useServerFn(removeOwnerAccess);
  const delivered = useServerFn(setCredentialsDelivered);
  const [fullName, setFullName] = useState(account?.full_name ?? "");
  const [email, setEmail] = useState(account && !isMobileLoginEmail(account.login_email) ? account.login_email : "");
  const [mobile, setMobile] = useState(account?.mobile ?? "");
  const [password, setPassword] = useState("");
  const [sendMail, setSendMail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<({ password: string; login: string } & CredentialMailMeta) | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const done = () => qc.invalidateQueries({ queryKey: ["admin-businesses"] });
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(false); }
  }
  const owner = { fullName, email, mobile };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="glass max-h-[90dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Owner login — {businessName || `#${businessId}`}</DialogTitle>
          <DialogDescription>
            {account ? "Change details, reset the password, or remove access. Passwords are never shown again after creation." : "Create the owner's login. They can sign in with the email or the mobile number."}
          </DialogDescription>
        </DialogHeader>

        {shown && <PasswordOnce {...shown} businessId={businessId} />}

        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="ow-name">Owner full name</Label><Input id="ow-name" maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label htmlFor="ow-email">Login email</Label><Input id="ow-email" type="email" maxLength={255} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@example.com" /></div>
          <div className="grid gap-1.5"><Label htmlFor="ow-mobile">Login mobile number</Label><Input id="ow-mobile" type="tel" maxLength={20} value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="98765 43210" /></div>
          {!account && (
            <div className="grid gap-1.5">
              <Label htmlFor="ow-pw">Initial password</Label>
              <Input id="ow-pw" type="text" autoComplete="off" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave empty to generate a secure one" />
            </div>
          )}
          {email.trim().includes("@") && (
            <label htmlFor="ow-send-mail" className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                id="ow-send-mail"
                checked={sendMail}
                onCheckedChange={(v) => setSendMail(v === true)}
              />
              <Mail className="size-3.5 text-primary" />
              <span>Email login details &amp; temporary password (copy fallback always shown)</span>
            </label>
          )}
          {account && (
            <div className="grid gap-2 rounded-xl border border-border p-3 text-sm">
              <p>Password: {account.must_change_password ? "temporary — owner hasn't changed it yet" : "set by the owner"}</p>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="ow-delivered" className="cursor-pointer font-normal">Credentials given to the owner</Label>
                <Switch id="ow-delivered" checked={account.credentials_delivered} onCheckedChange={(v) => act(async () => { await delivered({ data: { businessId, delivered: v } }); await done(); })} />
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          {account ? (
            <>
              <div className="flex gap-2">
                <Button variant="glass" disabled={busy} onClick={() => act(async () => {
                  const r = await reset({ data: { businessId, sendEmail: sendMail } });
                  setShown({
                    password: r.password,
                    login: account.mobile ? `${isMobileLoginEmail(account.login_email) ? "" : account.login_email + " or "}+${account.mobile}` : account.login_email,
                    emailSent: r.emailSent,
                    emailError: r.emailError,
                    emailProvider: r.emailProvider,
                    fallbackUsed: r.fallbackUsed,
                  });
                  if (r.emailSent) toast.success(`New password emailed${r.fallbackUsed ? " via fallback" : ""}`);
                  await done();
                })}><KeyRound /> Reset password</Button>
                <Button variant={confirmRemove ? "destructive" : "ghost"} disabled={busy} onClick={() => confirmRemove ? act(async () => { await remove({ data: { businessId } }); await done(); toast.success("Owner access removed"); onClose(); }) : setConfirmRemove(true)}>
                  <UserMinus /> {confirmRemove ? "Confirm remove" : "Remove access"}
                </Button>
              </div>
              <Button variant="hero" disabled={busy} onClick={() => act(async () => { await update({ data: { businessId, owner } }); await done(); toast.success("Owner details saved"); })}>
                {busy && <Loader2 className="animate-spin" />} Save details
              </Button>
            </>
          ) : (
            <Button variant="hero" disabled={busy || shown !== null} onClick={() => act(async () => {
              const r = await create({ data: { businessId, password, sendEmail: sendMail, owner } });
              await done();
              if (r.linkedExisting) { toast.success("This person already had an account — the business is now linked to it. They use their own password."); onClose(); return; }
              const login = [email.trim(), r.mobile ? `+${r.mobile}` : ""].filter(Boolean).join(" or ");
              setShown({
                password: r.password ?? "",
                login,
                emailSent: r.emailSent,
                emailError: r.emailError,
                emailProvider: r.emailProvider,
                fallbackUsed: r.fallbackUsed,
              });
              toast.success(r.emailSent ? `Owner login created & emailed${r.fallbackUsed ? " via fallback" : ""}` : "Owner login created");
            })}>{busy && <Loader2 className="animate-spin" />} Create owner login</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
