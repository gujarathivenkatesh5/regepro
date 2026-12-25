import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { HardDrive, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { SectionCard, Stat } from "@/components/manage/shared";
import { formatBytes } from "@/lib/media-rules";
import { getAdminStorageControl, saveStorageSettings } from "@/lib/media.functions";

export function StorageControlPanel() {
  const loadFn = useServerFn(getAdminStorageControl);
  const saveFn = useServerFn(saveStorageSettings);
  const q = useQuery({ queryKey: ["admin-storage-control"], queryFn: () => loadFn() });

  const [form, setForm] = useState({
    provider: "local" as "local" | "s3" | "r2" | "minio",
    maxUploadMb: 20,
    compressionQuality: 82,
    businessQuotaMb: 1024,
    generateThumbnails: true,
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = q.data?.settings;
    if (!s) return;
    setForm({
      provider: s.provider ?? "local",
      maxUploadMb: Number(s.max_upload_mb ?? 20),
      compressionQuality: Number(s.compression_quality ?? 82),
      businessQuotaMb: Number(s.business_quota_mb ?? 1024),
      generateThumbnails: s.generate_thumbnails !== false,
    });
  }, [q.data?.settings]);

  const d = q.data;
  const diskPct =
    d && d.disk.totalBytes > 0
      ? Math.min(100, Math.round((d.disk.usedBytes / d.disk.totalBytes) * 100))
      : 0;

  return (
    <SectionCard
      title="Media Storage Control Center"
      description="Live disk capacity, Sharp WebP optimization savings, business usage breakdown, and configurable storage limits."
      actions={
        <Button size="sm" variant="glass" onClick={() => void q.refetch()} disabled={q.isFetching}>
          <RefreshCw className={q.isFetching ? "animate-spin" : ""} /> Refresh
        </Button>
      }
    >
      {q.isLoading ? (
        <Loader2 className="size-5 animate-spin text-primary" />
      ) : q.error ? (
        <p className="text-sm text-destructive">
          {q.error instanceof Error ? q.error.message : "Failed to load storage telemetry"}
        </p>
      ) : d ? (
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Provider" value={d.provider.toUpperCase()} hint="Self-hosted persistent" />
            <Stat
              label="Uploaded files"
              value={d.summary.totalFiles}
              hint={`${d.summary.failedUploads} failed`}
            />
            <Stat
              label="Media usage"
              value={formatBytes(d.summary.totalUsedBytes)}
              hint={`Saved ${d.summary.savedPercent}% via WebP`}
            />
            <Stat
              label="Disk available"
              value={formatBytes(d.disk.freeBytes)}
              hint={`of ${formatBytes(d.disk.totalBytes)}`}
            />
            <Stat
              label="Legacy cloud refs"
              value={d.summary.legacyCloudRefs}
              hint="Legacy external URLs"
            />
          </div>

          <div className="rounded-xl border border-border bg-surface-alt/60 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium">
                <HardDrive className="size-3.5 text-primary" /> {d.disk.root}
              </span>
              <span className="tabular-nums text-muted-foreground">{diskPct}% disk used</span>
            </div>
            <Progress value={diskPct} className="mt-2 h-2" />
          </div>

          <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/60 p-4 md:grid-cols-5">
            <div className="grid gap-1">
              <Label className="text-xs">Provider</Label>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                value={form.provider}
                onChange={(e) =>
                  setForm({
                    ...form,
                    provider: e.target.value as "local" | "r2" | "s3" | "minio",
                  })
                }
              >
                <option value="local">Local VPS</option>
                <option value="r2">Cloudflare R2 (future)</option>
                <option value="s3">Amazon S3 (future)</option>
                <option value="minio">MinIO (future)</option>
              </select>
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Max upload (MB)</Label>
              <Input
                type="number"
                min={1}
                max={100}
                value={form.maxUploadMb}
                onChange={(e) => setForm({ ...form, maxUploadMb: Number(e.target.value) || 20 })}
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">WebP quality (40–98)</Label>
              <Input
                type="number"
                min={40}
                max={98}
                value={form.compressionQuality}
                onChange={(e) =>
                  setForm({ ...form, compressionQuality: Number(e.target.value) || 82 })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs">Biz quota (MB)</Label>
              <Input
                type="number"
                min={50}
                max={102400}
                value={form.businessQuotaMb}
                onChange={(e) =>
                  setForm({ ...form, businessQuotaMb: Number(e.target.value) || 1024 })
                }
              />
            </div>
            <label className="flex items-center justify-between rounded-lg border border-border bg-card px-3 text-xs">
              <span>Thumbnails</span>
              <Switch
                checked={form.generateThumbnails}
                onCheckedChange={(c) => setForm({ ...form, generateThumbnails: c })}
              />
            </label>
            <Button
              size="sm"
              variant="hero"
              className="w-fit"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void saveFn({ data: form })
                  .then(() => {
                    toast.success("Storage settings saved");
                    void q.refetch();
                  })
                  .catch((e) => toast.error(e instanceof Error ? e.message : "Failed"))
                  .finally(() => setBusy(false));
              }}
            >
              Save limits
            </Button>
          </div>

          {d.byBusiness.length > 0 && (
            <div className="grid gap-1.5 text-xs">
              <p className="font-semibold">Usage by Business</p>
              <div className="flex flex-wrap gap-2">
                {d.byBusiness.map((b) => (
                  <Badge key={b.businessId} variant="outline" className="tabular-nums">
                    {b.businessId}: {b.files} file(s) · {formatBytes(b.bytes)}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </SectionCard>
  );
}
