import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, LocateFixed, MapPin, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { captureDeviceGps, queryDeviceLocationState, type CapturedGps } from "@/lib/device-location";
import { cn } from "@/lib/utils";

export function PremisesLocationGate({
  title = "Business premises location required",
  description = "GPS verification checks that your device is on the business premises set in Business Setup.",
  coords,
  onCaptured,
  compact = false,
  className,
}: {
  title?: string;
  description?: string;
  coords: CapturedGps | null;
  onCaptured: (gps: CapturedGps) => void;
  compact?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [permState, setPermState] = useState<"granted" | "prompt" | "denied" | "unsupported">("prompt");
  const [err, setErr] = useState("");

  useEffect(() => {
    void queryDeviceLocationState().then((st) => {
      setPermState(st);
      if (st === "granted" && !coords) {
        void captureDeviceGps()
          .then((gps) => {
            setErr("");
            onCaptured(gps);
          })
          .catch(() => undefined);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verify = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      const gps = await captureDeviceGps({ enableHighAccuracy: true, timeoutMs: 12_000 });
      setPermState("granted");
      onCaptured(gps);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not capture location.";
      setErr(msg);
      const st = await queryDeviceLocationState();
      setPermState(st);
    } finally {
      setBusy(false);
    }
  }, [onCaptured]);

  return (
    <div
      className={cn(
        "rounded-2xl border p-3.5 text-xs",
        coords
          ? "border-success/40 bg-success/5"
          : permState === "denied" || err
            ? "border-destructive/40 bg-destructive/5"
            : "border-warning/40 bg-warning/5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-2">
          {coords ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          ) : permState === "denied" || err ? (
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          ) : (
            <MapPin className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          )}
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground">{title}</span>
              {coords ? (
                <Badge variant="success" className="text-[10px] tabular-nums">
                  GPS ready (±{coords.accuracy}m)
                </Badge>
              ) : (
                <Badge variant={permState === "denied" ? "destructive" : "secondary"} className="text-[10px]">
                  {permState === "denied" ? "Location blocked" : "Needs location"}
                </Badge>
              )}
            </div>
            {!compact && <p className="text-muted-foreground">{description}</p>}
            {err && <p className="font-medium text-destructive">{err}</p>}
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant={coords ? "outline" : "hero"}
          disabled={busy || permState === "unsupported"}
          onClick={() => void verify()}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <LocateFixed className="size-3.5" />}
          {coords ? "Refresh GPS" : "Allow & verify location"}
        </Button>
      </div>
    </div>
  );
}
