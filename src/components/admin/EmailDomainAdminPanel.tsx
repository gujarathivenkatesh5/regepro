import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Download, Eye, Globe, Loader2, Mail, Radio, RefreshCw, Send, Trash2, XCircle } from "lucide-react";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { clearEmailLogs } from "@/lib/admin-cleanup.functions";
import { LogRetentionControl } from "./LogRetentionControl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import {
  emailCenterStatus,
  previewAuthEmailTemplate,
  sendAdminTestEmail,
} from "@/lib/email-admin.functions";

const AUTH_TEMPLATE_OPTIONS = [
  { id: "recovery", label: "Password reset" },
  { id: "signup", label: "Confirm signup" },
  { id: "magiclink", label: "Sign-in link & code" },
  { id: "invite", label: "Team invite" },
  { id: "email_change", label: "Email change" },
  { id: "reauthentication", label: "Verification code" },
] as const;

export function EmailDomainAdminPanel() {
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const statusFn = useServerFn(emailCenterStatus);
  const testFn = useServerFn(sendAdminTestEmail);
  const previewFn = useServerFn(previewAuthEmailTemplate);
  const clearLogsFn = useServerFn(clearEmailLogs);
  const [live, setLive] = useState(true);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [domainInput, setDomainInput] = useState("reviewgeniepro.in");
  const [checkDns, setCheckDns] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [useQueue, setUseQueue] = useState(false);
  const [sending, setSending] = useState(false);
  const [previewType, setPreviewType] =
    useState<(typeof AUTH_TEMPLATE_OPTIONS)[number]["id"]>("recovery");

  const q = useQuery({
    queryKey: ["email-center", domainInput, checkDns],
    queryFn: () => statusFn({ data: { checkDns, domain: domainInput } }),
    refetchInterval: live ? 8000 : false,
  });

  const previewQ = useQuery({
    queryKey: ["auth-email-preview", previewType],
    queryFn: () => previewFn({ data: { type: previewType } }),
  });

  const s = q.data;

  async function sendTest() {
    if (!testTo.trim()) return;
    setSending(true);
    try {
      const r = await testFn({ data: { to: testTo.trim(), useQueue } });
      if (r.mode === "queued") {
        toast.success("Test email queued via BullMQ!");
      } else if (r.fallbackUsed) {
        toast.warning(
          `Primary provider failed; test email delivered via ${r.provider?.toUpperCase()} fallback!`,
        );
      } else if (useQueue && r.mode === "direct") {
        toast.success(
          `Queue unavailable — delivered directly via ${r.provider?.toUpperCase() ?? "email"}!`,
        );
      } else {
        toast.success(`Test email sent via ${r.provider?.toUpperCase() ?? "email"}!`);
      }
      void q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send test email");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard
        title="Email & Domain Center"
        description="Verify sender DNS records (MX, SPF, DMARC), test SMTP/Resend delivery or BullMQ queuing, and inspect real delivery logs."
        actions={
          <Button
            size="sm"
            variant="glass"
            onClick={() => void q.refetch()}
            disabled={q.isFetching}
          >
            <RefreshCw className={q.isFetching ? "animate-spin" : ""} /> Refresh
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Primary transport"
            value={s ? (s.configured ? s.provider.toUpperCase() : "Unconfigured") : "…"}
          />
          <Stat
            label="Fallback transport"
            value={
              s
                ? s.fallbackProvider !== "none"
                  ? s.fallbackProvider.toUpperCase()
                  : s.providers.queueConfigured
                    ? "Direct send"
                    : "None"
                : "…"
            }
          />
          <Stat label="Sent (last 50)" value={s?.stats.sent ?? 0} />
          <Stat label="Queued / Failed" value={`${s?.stats.queued ?? 0} / ${s?.stats.failed ?? 0}`} />
        </div>
        {s && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={s.providers.smtp ? "default" : "outline"}>
              SMTP: {s.providers.smtp ? "Ready" : s.providers.missingSmtpFrom ? "Missing SMTP_FROM" : "Off"}
            </Badge>
            <Badge variant={s.providers.resend ? "default" : "outline"}>
              Resend fallback: {s.providers.resend ? "Ready" : "Off"}
            </Badge>
            <Badge variant={s.providers.queueConfigured ? "default" : "outline"}>
              BullMQ queue: {s.providers.queueConfigured ? "Ready (direct fallback on)" : "Direct send fallback"}
            </Badge>
          </div>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {/* Sender DNS verification */}
          <div className="grid gap-3 rounded-xl border border-border bg-secondary/20 p-4">
            <div className="flex items-center gap-2">
              <Globe className="size-4 text-primary" aria-hidden />
              <h3 className="text-sm font-semibold">Sender Domain DNS Check</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Active sender:{" "}
              <span className="font-mono text-foreground">
                {s?.from.email ?? "hello@reviewgeniepro.in"}
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                aria-label="Domain to verify"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="reviewgeniepro.in"
                className="flex-1 min-w-[180px]"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCheckDns(true);
                  void q.refetch();
                }}
                disabled={q.isFetching}
              >
                Check DNS
              </Button>
            </div>
            {s?.dns && (
              <ul className="grid gap-1.5 text-xs">
                <li className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                  <span className="font-medium">MX Records</span>
                  <span className="inline-flex items-center gap-1">
                    {s.dns.mxOk ? (
                      <CheckCircle2 className="size-3.5 text-success" />
                    ) : (
                      <XCircle className="size-3.5 text-destructive" />
                    )}
                    {s.dns.mxOk ? `${s.dns.mxRecords.length} found` : "Missing"}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                  <span className="font-medium">SPF (TXT)</span>
                  <span className="inline-flex items-center gap-1">
                    {s.dns.spfOk ? (
                      <CheckCircle2 className="size-3.5 text-success" />
                    ) : (
                      <XCircle className="size-3.5 text-destructive" />
                    )}
                    {s.dns.spfOk ? "Valid" : "Missing"}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                  <span className="font-medium">DMARC (_dmarc)</span>
                  <span className="inline-flex items-center gap-1">
                    {s.dns.dmarcOk ? (
                      <CheckCircle2 className="size-3.5 text-success" />
                    ) : (
                      <XCircle className="size-3.5 text-destructive" />
                    )}
                    {s.dns.dmarcOk ? "Valid" : "Missing"}
                  </span>
                </li>
              </ul>
            )}
          </div>

          {/* Send Test Email */}
          <div className="grid content-start gap-3 rounded-xl border border-border bg-secondary/20 p-4">
            <div className="flex items-center gap-2">
              <Mail className="size-4 text-primary" aria-hidden />
              <h3 className="text-sm font-semibold">Send Live Test Email</h3>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="admin-test-email">Recipient email</Label>
              <Input
                id="admin-test-email"
                type="email"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="hello@reviewgeniepro.in"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={useQueue}
                onChange={(e) => setUseQueue(e.target.checked)}
              />
              Enqueue through BullMQ worker (`rgp-notifications`)
            </label>
            <Button
              variant="hero"
              size="sm"
              disabled={sending || !testTo.includes("@")}
              onClick={() => void sendTest()}
            >
              {sending ? <Loader2 className="animate-spin" /> : <Send />} Send test email
            </Button>
            {s && !s.configured && (
              <p className="text-xs text-muted-foreground">
                {s.providers.missingSmtpFrom ? (
                  <>
                    <span className="font-mono">SMTP_HOST</span> is set, but{" "}
                    <span className="font-mono">SMTP_FROM</span> /{" "}
                    <span className="font-mono">EMAIL_FROM</span> is missing. Add it (or{" "}
                    <span className="font-mono">RESEND_API_KEY</span>) and restart.
                  </>
                ) : (
                  <>
                    Configure <span className="font-mono">SMTP_HOST</span> +{" "}
                    <span className="font-mono">SMTP_FROM</span> (and optionally{" "}
                    <span className="font-mono">RESEND_API_KEY</span> as automatic failover) in your
                    server <span className="font-mono">.env</span> and restart.
                  </>
                )}
              </p>
            )}
          </div>
        </div>

        {/* Auth Email Template Preview */}
        <div className="mt-4 grid gap-3 rounded-xl border border-border bg-secondary/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="size-4 text-primary" aria-hidden />
              <h3 className="text-sm font-semibold">Auth Email Templates Preview</h3>
            </div>
            <span className="text-xs text-muted-foreground">
              Live preview of all 6 emails (includes both action link and 6-digit OTP code)
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {AUTH_TEMPLATE_OPTIONS.map((tpl) => (
              <Button
                key={tpl.id}
                type="button"
                size="sm"
                variant={previewType === tpl.id ? "default" : "outline"}
                onClick={() => setPreviewType(tpl.id)}
              >
                {tpl.label}
              </Button>
            ))}
          </div>
          {previewQ.data && (
            <div className="grid gap-2">
              <p className="text-xs text-muted-foreground">
                Subject:{" "}
                <span className="font-medium text-foreground">{previewQ.data.subject}</span>
              </p>
              <iframe
                title={`Preview ${previewType} email`}
                srcDoc={previewQ.data.html}
                sandbox=""
                className="h-[520px] w-full rounded-xl border border-border bg-background"
              />
            </div>
          )}
          {previewQ.isFetching && !previewQ.data && (
            <div className="grid h-40 place-items-center rounded-xl border border-border bg-background text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
            </div>
          )}
        </div>

        {/* Delivery Logs */}
        <div className="mt-4">
          {isMaster && (
            <LogRetentionControl
              logKey="email_logs"
              label="Transactional Email Logs"
              className="mb-2"
              onCleared={() => void q.refetch()}
            />
          )}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Recent Email Logs</h3>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={live ? "secondary" : "outline"}
                aria-pressed={live}
                onClick={() => setLive((v) => !v)}
              >
                <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
                {live ? "Live · 8s" : "Paused"}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
                <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
              </Button>
              {s && s.logs.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadCsvFile(
                      `email-logs-${new Date().toISOString().slice(0, 10)}.csv`,
                      ["Time", "Recipient", "Subject", "Provider", "Status", "Error"],
                      s.logs.map((log) => [log.created_at, log.recipient, log.subject, log.provider, log.status, log.error ?? ""]),
                    )
                  }
                >
                  <Download className="size-3.5" /> Export CSV
                </Button>
              )}
              {isMaster && s && s.logs.length > 0 && (
                <>
                  {s.stats.failed > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={clearingLogs}
                      onClick={async () => {
                        if (!window.confirm("Clear all failed email logs?")) return;
                        setClearingLogs(true);
                        try {
                          const r = await clearLogsFn({ data: { mode: "failed" } });
                          toast.success(`Cleared ${r.deleted} failed log(s).`);
                          emitLiveSync({ domains: ["logs", "admin"] });
                          void q.refetch();
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Could not clear logs");
                        } finally {
                          setClearingLogs(false);
                        }
                      }}
                    >
                      <Trash2 className="size-3.5" /> Clear failed
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={clearingLogs}
                    onClick={async () => {
                      if (!window.confirm("Permanently clear ALL email delivery logs?")) return;
                      setClearingLogs(true);
                      try {
                        const r = await clearLogsFn({ data: { mode: "all" } });
                        toast.success(`Cleared ${r.deleted} email log(s).`);
                        emitLiveSync({ domains: ["logs", "admin"] });
                        void q.refetch();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Could not clear logs");
                      } finally {
                        setClearingLogs(false);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" /> Clear all logs
                  </Button>
                </>
              )}
            </div>
          </div>
          {!s || s.logs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              No emails recorded yet. Send a test email or invite/pitch a lead to populate logs.
            </p>
          ) : (
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3">Recipient</th>
                    <th className="py-2 pr-3">Subject</th>
                    <th className="py-2 pr-3">Provider</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {s.logs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 font-medium">{log.recipient}</td>
                      <td className="max-w-[240px] truncate py-2 pr-3">
                        {log.subject}
                        {log.error && (
                          <p className="truncate text-[11px] text-destructive">{log.error}</p>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge variant="outline" className="uppercase text-[10px]">
                          {log.provider}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3">
                        <StatusBadge
                          value={
                            log.status === "sent"
                              ? "active"
                              : log.status === "queued"
                                ? "pending"
                                : "failed"
                          }
                          label={log.status}
                        />
                      </td>
                      <td className="py-2 text-muted-foreground tabular-nums">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
