import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  KeyRound,
  Loader2,
  MapPin,
  Nfc,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { SectionCard, Stat } from "@/components/manage/shared";
import { ATTENDANCE_RADIUS_PRESETS } from "@/lib/nfc-attendance-rules";
import {
  assignEmployeeBranch,
  getSmartNfcWorkspace,
  issueAttendanceChallenge,
  registerNfcAttendanceTag,
  reviewRiskEvent,
  revokeNfcAttendanceTag,
  saveAttendanceLocationRule,
  verifyAndLogAttendance,
} from "@/lib/nfc-attendance.functions";

type Tab = "rules" | "tags" | "assign" | "verify" | "risk";
type ActionKind = "clock_in" | "clock_out" | "break_start" | "break_end";

const ACTION_LABELS: Record<ActionKind, string> = {
  clock_in: "Clock in",
  clock_out: "Clock out",
  break_start: "Break start",
  break_end: "Break end",
};

interface WebNdefRecord {
  recordType: string;
  data?: DataView;
  encoding?: string;
}

interface WebNdefReadingEvent extends Event {
  serialNumber?: string;
  message?: { records?: WebNdefRecord[] };
}

interface WebNdefReader {
  scan: (options?: { signal?: AbortSignal }) => Promise<void>;
  addEventListener: (
    type: "reading" | "readingerror",
    listener: (ev: WebNdefReadingEvent) => void,
    options?: { once?: boolean },
  ) => void;
}

type WindowWithNdef = Window & {
  NDEFReader?: new () => WebNdefReader;
};

export function SmartNfcAttendancePanel({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<Tab>("rules");
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getSmartNfcWorkspace);
  const saveRuleFn = useServerFn(saveAttendanceLocationRule);
  const regTagFn = useServerFn(registerNfcAttendanceTag);
  const revokeTagFn = useServerFn(revokeNfcAttendanceTag);
  const assignFn = useServerFn(assignEmployeeBranch);
  const challengeFn = useServerFn(issueAttendanceChallenge);
  const verifyFn = useServerFn(verifyAndLogAttendance);
  const reviewFn = useServerFn(reviewRiskEvent);

  const q = useQuery({
    queryKey: ["smart-nfc-attendance", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: 15_000,
  });

  const [ruleForm, setRuleForm] = useState({
    branchId: "",
    radiusMeters: 50,
    maxGpsAccuracyM: 30,
    maxReadingAgeSec: 120,
    requireNfc: true,
    requireGps: true,
    isFieldZone: false,
  });
  const [tagForm, setTagForm] = useState({
    branchId: "",
    label: "Front Desk NFC",
    tagKind: "sticker" as "sticker" | "card" | "keychain" | "reader",
    tagUid: "",
    rotationDays: 90,
  });
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [assignForm, setAssignForm] = useState({
    staffId: "",
    branchId: "",
    assignmentKind: "primary" as "primary" | "secondary" | "temporary" | "field_zone",
    validUntil: "",
  });
  const [verifyForm, setVerifyForm] = useState({
    branchId: "",
    staffId: "",
    actionKind: "clock_in" as ActionKind,
    tagUid: "",
    tagSecret: "",
    challengeNonce: "",
    lat: "",
    lng: "",
    accuracy: "12",
    gpsGranted: true,
  });
  const [nfcScanning, setNfcScanning] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    decision: string;
    nfcVerified: boolean;
    gpsVerified: boolean;
    distanceMeters: number | null;
    rejectionReason?: string;
    riskFlags: string[];
    attendanceSynced?: boolean;
    attendanceSyncNote?: string;
  } | null>(null);

  async function scanWebNfc(target: "verify" | "tag") {
    const NdefCtor =
      typeof window !== "undefined" ? (window as WindowWithNdef).NDEFReader : undefined;
    if (!NdefCtor) {
      toast.info(
        "Web NFC is only supported in Chrome on Android over HTTPS. On iOS Safari or desktop browsers, enter the tag UID manually or use a native reader app.",
      );
      return;
    }
    setNfcScanning(true);
    try {
      const reader = new NdefCtor();
      await reader.scan();
      toast.info("Hold the NFC tag near the back of your Android phone…");
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error("Timed out waiting for an NFC tag tap."));
        }, 20_000);
        reader.addEventListener(
          "reading",
          (ev) => {
            window.clearTimeout(timer);
            const rawSerial = (ev.serialNumber ?? "").replace(/[^A-Fa-f0-9]/g, "").toUpperCase();
            let decodedSecret = "";
            for (const rec of ev.message?.records ?? []) {
              if (rec.recordType === "text" && rec.data) {
                try {
                  const text = new TextDecoder(rec.encoding || "utf-8").decode(rec.data).trim();
                  if (text.startsWith("rgpnfc_")) {
                    decodedSecret = text;
                  } else if (text.startsWith("{")) {
                    const parsed = JSON.parse(text) as { tagSecret?: unknown };
                    if (typeof parsed.tagSecret === "string") decodedSecret = parsed.tagSecret;
                  }
                } catch {
                  // Ignore malformed NDEF text payload and keep serial UID.
                }
              }
            }
            if (!rawSerial && !decodedSecret) {
              reject(new Error("Tag tapped, but no UID or text payload could be read."));
              return;
            }
            if (target === "tag") {
              setTagForm((prev) => ({ ...prev, tagUid: rawSerial || prev.tagUid }));
            } else {
              setVerifyForm((prev) => ({
                ...prev,
                tagUid: rawSerial || prev.tagUid,
                ...(decodedSecret ? { tagSecret: decodedSecret } : {}),
              }));
            }
            toast.success(
              rawSerial
                ? `NFC tag read: ${rawSerial}${decodedSecret ? " (secret populated)" : ""}`
                : "NFC payload secret read.",
            );
            resolve();
          },
          { once: true },
        );
        reader.addEventListener(
          "readingerror",
          () => {
            window.clearTimeout(timer);
            reject(new Error("Could not read this NFC tag. Try tapping again."));
          },
          { once: true },
        );
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Web NFC scan failed.");
    } finally {
      setNfcScanning(false);
    }
  }

  const d = q.data;
  const premises = d?.premises;
  const branches = d?.branches ?? [];
  const staff = d?.staff ?? [];
  const tags = d?.tags ?? [];
  const pendingRisks = (d?.risks ?? []).filter((r) => r.review_status === "pending");
  const safeBranchId = (val: string) =>
    branches.some((b) => b.id === val) ? val : (branches[0]?.id ?? "");
  const safeStaffId = (val: string) =>
    staff.some((s) => s.id === val) ? val : (staff[0]?.id ?? "");

  const premisesEnforcementNotice = premises ? (
    premises.configured && premises.latitude != null && premises.longitude != null ? (
      <div className="alert-clear-info flex flex-wrap items-center gap-2 rounded-xl border p-3.5 text-xs">
        <Badge variant="secondary" className="shrink-0">
          Business Setup Premises Enforced
        </Badge>
        <span>
          All attendance GPS checks strictly verify against{" "}
          <strong>Business Setup Location Premises</strong> (
          <span className="font-mono">
            {premises.latitude.toFixed(6)}, {premises.longitude.toFixed(6)}
          </span>
          ) within <strong>{premises.radiusMeters}m</strong>. Divergent branch pins are ignored and
          GPS is always required.
        </span>
      </div>
    ) : (
      <div className="alert-clear-warning flex flex-wrap items-center gap-2 rounded-xl border p-3.5 text-xs">
        <Badge variant="destructive" className="shrink-0">
          Business Setup Pin Missing
        </Badge>
        <span>
          <strong>Business Setup Location Premises</strong> coordinates are not pinned yet (default
          radius {premises.radiusMeters}m). Attendance verifications are rejected until coordinates
          are configured in Business Setup.
        </span>
      </div>
    )
  ) : null;

  async function run(fn: () => Promise<void>, ok?: string) {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title="Smart NFC + GPS Attendance & Anti-Fraud Control Center"
      description="Two-factor physical workplace verification: registered NFC tag + one-time challenge token AND fresh, accurate GPS inside the authorized branch geofence."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-success/25 bg-success-container px-3 text-xs font-medium text-success">
            <span className="size-2 rounded-full bg-success" aria-hidden />
            <span>Live · 15s</span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={q.isFetching}
            onClick={() => void q.refetch()}
          >
            <RefreshCw className={`size-3.5 ${q.isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      }
    >
      {q.error && (
        <div role="alert" className="alert-clear-error border mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
          <span>{q.error instanceof Error ? q.error.message : "Could not load NFC attendance data."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      <div className="alert-clear-info mb-4 rounded-xl border p-3.5 text-xs">
        <strong className="font-semibold">Platform honesty:</strong> Standard browsers support
        foreground GPS verification. Full native NFC reading uses Android NFC Reader Mode or iOS
        Core NFC. Static NFC UIDs alone are never treated as clone-proof — every check-in consumes a
        short-lived server challenge token.
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Registered NFC tags"
          value={tags.filter((t) => t.status === "active").length}
          hint={`${tags.filter((t) => t.status === "revoked").length} revoked`}
        />
        <Stat label="Branch assignments" value={(d?.assignments ?? []).length} />
        <Stat label="Verifications logged" value={(d?.events ?? []).length} />
        <Stat label="Risk flags pending" value={pendingRisks.length} hint="Manager review queue" />
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5">
        {(
          [
            { id: "rules", label: "Geofence Rules", Icon: MapPin },
            { id: "tags", label: "NFC Tags", Icon: Nfc },
            { id: "assign", label: "Branch Assignments", Icon: UserCheck },
            { id: "verify", label: "2FA Check-In", Icon: ShieldCheck },
            { id: "risk", label: `Risk Queue (${pendingRisks.length})`, Icon: AlertTriangle },
          ] as const
        ).map(({ id, label, Icon }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={tab === id ? "default" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="size-3.5" /> {label}
          </Button>
        ))}
      </div>

      {q.isLoading && <Loader2 className="my-4 size-5 animate-spin text-primary" />}

      {tab === "rules" && (
        <div className="grid gap-3">
          {premisesEnforcementNotice}
          {branches.length > 0 ? (
            <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/60 p-4 md:grid-cols-3">
              <div className="grid gap-1">
                <Label htmlFor="nfc-rule-branch" className="text-xs">Branch</Label>
                <select
                  id="nfc-rule-branch"
                  className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                  value={safeBranchId(ruleForm.branchId)}
                  onChange={(e) => setRuleForm({ ...ruleForm, branchId: e.target.value })}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="nfc-rule-radius" className="text-xs">Geofence radius (metres)</Label>
                <select
                  id="nfc-rule-radius"
                  className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                  value={ruleForm.radiusMeters}
                  onChange={(e) => setRuleForm({ ...ruleForm, radiusMeters: Number(e.target.value) })}
                >
                  {ATTENDANCE_RADIUS_PRESETS.map((r) => (
                    <option key={r} value={r}>
                      {r} m
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label className="text-xs">Max GPS accuracy (m)</Label>
                <Input
                  type="number"
                  min={5}
                  max={200}
                  value={ruleForm.maxGpsAccuracyM}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, maxGpsAccuracyM: Number(e.target.value) || 30 })
                  }
                />
              </div>
              <div className="grid gap-1">
                <Label className="text-xs">Max GPS reading age (sec)</Label>
                <Input
                  type="number"
                  min={10}
                  max={600}
                  value={ruleForm.maxReadingAgeSec}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, maxReadingAgeSec: Number(e.target.value) || 120 })
                  }
                />
              </div>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                <span>Require NFC tag</span>
                <Switch
                  className="shrink-0"
                  checked={ruleForm.requireNfc}
                  onCheckedChange={(c) => setRuleForm({ ...ruleForm, requireNfc: c })}
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                <span>Require GPS geofence</span>
                <Switch
                  className="shrink-0"
                  checked={ruleForm.requireGps}
                  onCheckedChange={(c) => setRuleForm({ ...ruleForm, requireGps: c })}
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                <span>Approved field zone</span>
                <Switch
                  className="shrink-0"
                  checked={ruleForm.isFieldZone}
                  onCheckedChange={(c) => setRuleForm({ ...ruleForm, isFieldZone: c })}
                />
              </label>
              <Button
                type="button"
                size="sm"
                variant="hero"
                className="w-fit"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      saveRuleFn({
                        data: {
                          businessId,
                          ...ruleForm,
                          branchId: ruleForm.branchId || branches[0]?.id || "",
                        },
                      }).then(() => undefined),
                    "Attendance geofence rules saved!",
                  )
                }
              >
                Save rules
              </Button>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              Add a branch under Organisation → Locations to configure branch NFC tags &amp; assignments.
            </p>
          )}
        </div>
      )}

      {tab === "tags" && (
        <div className="grid gap-3">
          {branches.length > 0 ? (
            <div className="grid gap-2 rounded-xl border border-border bg-surface-alt/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
              <select
                aria-label="Branch for NFC tag"
                className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                value={safeBranchId(tagForm.branchId)}
                onChange={(e) => setTagForm({ ...tagForm, branchId: e.target.value })}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Tag label"
                aria-label="Tag label"
                value={tagForm.label}
                onChange={(e) => setTagForm({ ...tagForm, label: e.target.value })}
              />
              <Input
                placeholder="Tag UID (e.g. 04A1B2C3)"
                aria-label="Tag UID"
                value={tagForm.tagUid}
                onChange={(e) => setTagForm({ ...tagForm, tagUid: e.target.value })}
              />
              <select
                aria-label="NFC tag type"
                className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                value={tagForm.tagKind}
                onChange={(e) =>
                  setTagForm({
                    ...tagForm,
                    tagKind: e.target.value as typeof tagForm.tagKind,
                  })
                }
              >
                <option value="sticker">Sticker</option>
                <option value="card">Card</option>
                <option value="keychain">Keychain</option>
                <option value="reader">Reader</option>
              </select>
              <Input
                type="number"
                min={1}
                max={365}
                aria-label="Rotation days"
                placeholder="Rotate (days)"
                value={tagForm.rotationDays}
                onChange={(e) =>
                  setTagForm({ ...tagForm, rotationDays: Number(e.target.value) || 90 })
                }
              />
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || nfcScanning}
                  onClick={() => void scanWebNfc("tag")}
                >
                  <Nfc className="size-3.5" /> {nfcScanning ? "Tap…" : "Scan"}
                </Button>
                <Button
                  type="button"
                  variant="hero"
                  disabled={busy || tagForm.tagUid.trim().length < 4}
                  onClick={() =>
                    void run(
                      () =>
                        regTagFn({
                          data: {
                            businessId,
                            ...tagForm,
                            branchId: safeBranchId(tagForm.branchId),
                          },
                        }).then((r) => {
                          setOneTimeSecret(r.oneTimeProvisionSecret);
                          setTagForm({ ...tagForm, tagUid: "" });
                        }),
                      "NFC tag registered!",
                    )
                  }
                >
                  Register tag
                </Button>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              Add a branch under Organisation → Locations to register branch NFC tags.
            </p>
          )}
          {oneTimeSecret && (
            <div className="alert-clear-warning rounded-xl border p-3.5 text-xs">
              <strong className="font-semibold">
                One-time provisioning secret (shown once, stored SHA-256 hashed):
              </strong>
              <p className="mt-1 break-all font-mono font-medium">{oneTimeSecret}</p>
            </div>
          )}
          <div className="grid gap-2">
            {tags.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold">
                    {t.label}{" "}
                    <span className="ml-1 font-mono text-muted-foreground">{t.tag_uid}</span>
                  </p>
                  <p className="text-muted-foreground capitalize">
                    {t.tag_kind} · prefix {t.token_prefix}… · {t.status}
                  </p>
                </div>
                {t.status === "active" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          revokeTagFn({ data: { businessId, tagId: t.id } }).then(() => undefined),
                        "NFC tag revoked",
                      )
                    }
                  >
                    <Ban className="size-3.5" /> Revoke
                  </Button>
                ) : (
                  <Badge variant="secondary">{t.status}</Badge>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "assign" && (
        branches.length > 0 && staff.length > 0 ? (
        <div className="grid gap-3">
          <div className="grid gap-2 rounded-xl border border-border bg-surface-alt/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <select
              aria-label="Employee to assign"
              className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
              value={safeStaffId(assignForm.staffId)}
              onChange={(e) => setAssignForm({ ...assignForm, staffId: e.target.value })}
            >
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>
            <select
              aria-label="Branch to assign"
              className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
              value={safeBranchId(assignForm.branchId)}
              onChange={(e) => setAssignForm({ ...assignForm, branchId: e.target.value })}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Assignment type"
              className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
              value={assignForm.assignmentKind}
              onChange={(e) =>
                setAssignForm({
                  ...assignForm,
                  assignmentKind: e.target.value as typeof assignForm.assignmentKind,
                })
              }
            >
              <option value="primary">Primary</option>
              <option value="secondary">Secondary</option>
              <option value="temporary">Temporary</option>
              <option value="field_zone">Field zone</option>
            </select>
            <Input
              type="date"
              aria-label="Valid until"
              value={assignForm.validUntil}
              onChange={(e) => setAssignForm({ ...assignForm, validUntil: e.target.value })}
            />
            <Button
              type="button"
              variant="hero"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    assignFn({
                      data: {
                        businessId,
                        staffId: safeStaffId(assignForm.staffId),
                        branchId: safeBranchId(assignForm.branchId),
                        assignmentKind: assignForm.assignmentKind,
                        validUntil: assignForm.validUntil || null,
                      },
                    }).then(() => undefined),
                  "Branch access assigned!",
                )
              }
            >
              Assign
            </Button>
          </div>
          <ul className="divide-y divide-border text-xs">
            {(d?.assignments ?? []).map((a) => (
              <li key={a.id} className="flex justify-between py-2">
                <span>
                  {staff.find((s) => s.id === a.staff_id)?.full_name ?? a.staff_id} →{" "}
                  <strong>{branches.find((b) => b.id === a.branch_id)?.name ?? a.branch_id}</strong>
                </span>
                <Badge variant="outline" className="capitalize">
                  {a.assignment_kind}
                  {a.valid_until ? ` · till ${a.valid_until}` : ""}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            Add at least one branch and one staff member to configure branch attendance assignments.
          </p>
        )
      )}

      {tab === "verify" && (
        <div className="grid gap-4">
          {premisesEnforcementNotice}
          {branches.length > 0 && staff.length > 0 ? (
            <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/60 p-4">
              <div className="grid gap-2 md:grid-cols-3">
                <div className="grid gap-1">
                  <Label htmlFor="nfc-verify-branch" className="text-xs">Branch</Label>
                  <select
                    id="nfc-verify-branch"
                    className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                    value={safeBranchId(verifyForm.branchId)}
                    onChange={(e) => setVerifyForm({ ...verifyForm, branchId: e.target.value })}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="nfc-verify-staff" className="text-xs">Employee</Label>
                  <select
                    id="nfc-verify-staff"
                    className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                    value={safeStaffId(verifyForm.staffId)}
                    onChange={(e) => setVerifyForm({ ...verifyForm, staffId: e.target.value })}
                  >
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="nfc-verify-action" className="text-xs">Action</Label>
                  <select
                    id="nfc-verify-action"
                    className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs"
                    value={verifyForm.actionKind}
                    onChange={(e) =>
                      setVerifyForm({
                        ...verifyForm,
                        actionKind: e.target.value as ActionKind,
                      })
                    }
                  >
                    <option value="clock_in">Clock in</option>
                    <option value="clock_out">Clock out</option>
                    <option value="break_start">Break start</option>
                    <option value="break_end">Break end</option>
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">NFC Tag UID</Label>
                  <Input
                    placeholder="NFC Tag UID"
                    value={verifyForm.tagUid}
                    onChange={(e) => setVerifyForm({ ...verifyForm, tagUid: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Tag secret (optional)</Label>
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder="rgpnfc_…"
                    value={verifyForm.tagSecret}
                    onChange={(e) => setVerifyForm({ ...verifyForm, tagSecret: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">One-time challenge nonce</Label>
                  <Input
                    placeholder="One-time challenge nonce"
                    value={verifyForm.challengeNonce}
                    onChange={(e) =>
                      setVerifyForm({ ...verifyForm, challengeNonce: e.target.value })
                    }
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Latitude</Label>
                  <Input
                    placeholder="Latitude"
                    value={verifyForm.lat}
                    onChange={(e) => setVerifyForm({ ...verifyForm, lat: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Longitude</Label>
                  <Input
                    placeholder="Longitude"
                    value={verifyForm.lng}
                    onChange={(e) => setVerifyForm({ ...verifyForm, lng: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">GPS accuracy (m)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={10000}
                    placeholder="e.g. 12"
                    value={verifyForm.accuracy}
                    onChange={(e) => setVerifyForm({ ...verifyForm, accuracy: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || nfcScanning}
                  onClick={() => void scanWebNfc("verify")}
                >
                  <Nfc className="size-3.5" />{" "}
                  {nfcScanning ? "Waiting for NFC tap…" : "Scan NFC (Chrome Android)"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      challengeFn({
                        data: {
                          businessId,
                          branchId: safeBranchId(verifyForm.branchId),
                          staffId: safeStaffId(verifyForm.staffId),
                        },
                      }).then((r) => {
                        setVerifyForm({ ...verifyForm, challengeNonce: r.nonce });
                        toast.success("One-time 90s challenge issued");
                      }),
                    )
                  }
                >
                  <KeyRound className="size-3.5" /> Issue 90s challenge
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      toast.error("Geolocation unsupported");
                      return;
                    }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setVerifyForm({
                          ...verifyForm,
                          lat: pos.coords.latitude.toFixed(6),
                          lng: pos.coords.longitude.toFixed(6),
                          accuracy: String(Math.round(pos.coords.accuracy)),
                          gpsGranted: true,
                        });
                        toast.success(`GPS fix: ±${Math.round(pos.coords.accuracy)}m`);
                      },
                      () => toast.error("Location permission denied"),
                      { enableHighAccuracy: true, timeout: 10000 },
                    );
                  }}
                >
                  <MapPin className="size-3.5" /> Read device GPS
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      verifyFn({
                        data: {
                          businessId,
                          branchId: safeBranchId(verifyForm.branchId),
                          staffId: safeStaffId(verifyForm.staffId),
                          actionKind: verifyForm.actionKind,
                          tagUid: verifyForm.tagUid,
                          tagSecret: verifyForm.tagSecret.trim() || undefined,
                          challengeNonce: verifyForm.challengeNonce,
                          gpsGranted: verifyForm.gpsGranted,
                          latitude: verifyForm.lat.trim() === "" ? null : Number(verifyForm.lat),
                          longitude: verifyForm.lng.trim() === "" ? null : Number(verifyForm.lng),
                          gpsAccuracyM:
                            verifyForm.accuracy.trim() === "" ? null : Number(verifyForm.accuracy),
                          readingAgeSec: 2,
                        },
                      }).then((r) => {
                        setVerifyResult(r);
                      }),
                    )
                  }
                >
                  <CheckCircle2 className="size-3.5" /> Verify &amp;{" "}
                  {ACTION_LABELS[verifyForm.actionKind]}
                </Button>
              </div>
              {verifyResult && (
                <div
                  role="alert"
                  className={`rounded-xl border p-3.5 text-xs font-medium ${verifyResult.decision === "accepted" ? "alert-clear-success" : verifyResult.decision === "flagged" ? "alert-clear-warning" : "alert-clear-error"}`}
                >
                  <p className="font-semibold capitalize">Decision: {verifyResult.decision}</p>
                  <p>
                    {verifyResult.rejectionReason ||
                      `NFC: ${verifyResult.nfcVerified ? "Verified" : "Off"} · GPS: ${verifyResult.gpsVerified ? `Verified (${verifyResult.distanceMeters}m)` : "Off"}`}
                  </p>
                  {verifyResult.attendanceSyncNote && (
                    <p className="mt-1 opacity-90">{verifyResult.attendanceSyncNote}</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              Add at least one branch and one staff member to run 2FA NFC + GPS attendance verification.
            </p>
          )}

          <div className="rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <h4 className="text-xs font-semibold">Recent verification events</h4>
              <span className="text-[11px] text-muted-foreground">
                {(d?.events ?? []).length} logged
              </span>
            </div>
            {(d?.events ?? []).length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">
                No attendance verification events recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-border bg-surface-alt/60 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Timestamp</th>
                      <th className="px-3 py-2 font-medium">Employee</th>
                      <th className="px-3 py-2 font-medium">Action</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Distance</th>
                      <th className="px-3 py-2 font-medium">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(d?.events ?? []).map((ev) => {
                      const empName =
                        staff.find((s) => s.id === ev.staff_id)?.full_name ??
                        (ev.staff_id ? ev.staff_id.slice(0, 8) : "—");
                      return (
                        <tr key={ev.id} className="hover:bg-surface-alt/40">
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                            {new Date(ev.occurred_at).toLocaleString()}
                          </td>
                          <td className="px-3 py-2 font-medium">{empName}</td>
                          <td className="whitespace-nowrap px-3 py-2 capitalize">
                            {ev.action_kind.replace(/_/g, " ")}
                          </td>
                          <td className="px-3 py-2">
                            <Badge
                              variant={
                                ev.decision === "accepted"
                                  ? "secondary"
                                  : ev.decision === "flagged"
                                    ? "outline"
                                    : "destructive"
                              }
                              className="capitalize"
                            >
                              {ev.decision}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                            {ev.distance_meters != null ? `${ev.distance_meters} m` : "—"}
                          </td>
                          <td className="max-w-xs truncate px-3 py-2 text-muted-foreground">
                            {ev.rejection_reason ||
                              (ev.risk_flags.length > 0
                                ? ev.risk_flags.join(", ").replace(/_/g, " ")
                                : "Verified")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "risk" && (
        <div className="grid gap-2">
          {(d?.risks ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              No suspicious attendance flags recorded.
            </p>
          ) : (
            (d?.risks ?? []).map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold">
                    {r.flag_type.replace(/_/g, " ")}{" "}
                    <Badge
                      variant={r.severity === "high" ? "destructive" : "outline"}
                      className="ml-1"
                    >
                      {r.severity}
                    </Badge>
                  </p>
                  <p className="text-muted-foreground">{r.detail}</p>
                </div>
                {r.review_status === "pending" ? (
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            reviewFn({
                              data: { businessId, eventId: r.id, status: "approved" },
                            }).then(() => undefined),
                          "Approved exception",
                        )
                      }
                    >
                      Approve
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            reviewFn({
                              data: { businessId, eventId: r.id, status: "dismissed" },
                            }).then(() => undefined),
                          "Dismissed",
                        )
                      }
                    >
                      Dismiss
                    </Button>
                  </div>
                ) : (
                  <Badge variant="secondary" className="capitalize">
                    {r.review_status}
                  </Badge>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </SectionCard>
  );
}
