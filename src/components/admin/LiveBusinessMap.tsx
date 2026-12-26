import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import "leaflet/dist/leaflet.css";
import { MapPin, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MapAttributionInfo } from "@/components/shared/MapAttributionInfo";

export interface MapPinItem {
  id: string;
  name: string;
  category: string;
  city: string;
  state: string;
  status: string;
  subscriptionStatus: string;
  lat: number;
  lng: number;
}

export interface MissingCoordItem {
  id: string;
  name: string;
  city: string;
  state: string;
  status: string;
}

const STATUS_COLOR: Record<string, string> = {
  active: "#16a34a",
  pending: "#d97706",
  suspended: "#dc2626",
  archived: "#6b7280",
  inactive: "#6b7280",
};

export function LiveBusinessMap({
  pins,
  missingCoords,
  byState,
  byCity,
}: {
  pins: MapPinItem[];
  missingCoords: MissingCoordItem[];
  byState: { name: string; count: number }[];
  byCity: { name: string; count: number }[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    let mapInstance: { remove: () => void } | null = null;

    (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;

      const center: [number, number] = pins.length > 0 ? [pins[0]!.lat, pins[0]!.lng] : [20.5937, 78.9629];
      const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView(center, pins.length > 0 ? 6 : 5);
      mapInstance = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(map);

      const cs = typeof window !== "undefined" ? getComputedStyle(document.documentElement) : null;
      const cssVar = (name: string, fallback: string) => cs?.getPropertyValue(name).trim() || fallback;
      const resolvedColors: Record<string, string> = {
        active: cssVar("--success", STATUS_COLOR["active"]!),
        pending: cssVar("--warning", STATUS_COLOR["pending"]!),
        suspended: cssVar("--destructive", STATUS_COLOR["suspended"]!),
        archived: cssVar("--muted-foreground", STATUS_COLOR["archived"]!),
        inactive: cssVar("--muted-foreground", STATUS_COLOR["inactive"]!),
      };
      const markerBorder = cssVar("--background", "#ffffff");
      const markerFallback = cssVar("--primary", "#2563eb");

      for (const p of pins) {
        const color = resolvedColors[p.status] ?? markerFallback;
        const marker = L.circleMarker([p.lat, p.lng], {
          radius: 8,
          fillColor: color,
          color: markerBorder,
          weight: 2,
          fillOpacity: 0.9,
        }).addTo(map);
        marker.bindPopup(
          `<div style="min-width:160px"><strong>${p.name.replace(/</g, "&lt;")}</strong><br/>` +
            `<span style="font-size:12px">${p.category} · ${p.city || "—"}, ${p.state || "—"}</span><br/>` +
            `<span style="font-size:11px">Status: ${p.status} · Plan: ${p.subscriptionStatus}</span><br/>` +
            `<a href="/manage/${p.id}" style="font-size:12px;text-decoration:underline">Open dashboard</a></div>`,
        );
      }
    })();

    return () => {
      cancelled = true;
      mapInstance?.remove();
    };
  }, [pins]);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex min-w-0 items-center gap-2 text-base"><MapPin className="size-4 shrink-0 text-primary" /><span className="truncate">Live Business Map ({pins.length} verified pins)</span></CardTitle>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <Badge variant="outline">Active</Badge>
            <Badge variant="secondary">Pending</Badge>
            <Badge variant="destructive">Suspended</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="relative z-0">
            <div ref={containerRef} className="relative z-0 h-[340px] w-full overflow-hidden rounded-xl border border-border" />
            <MapAttributionInfo />
          </div>
          {pins.length === 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              No businesses have verified latitude/longitude coordinates yet. Markers are never fabricated — add coordinates in Place ID Manager to pin businesses on the map.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">State & City Distribution</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div>
              <p className="mb-1 font-medium text-muted-foreground">Top States</p>
              {byState.length === 0 ? <p className="text-muted-foreground">No state data</p> : (
                <ul className="space-y-1">{byState.slice(0, 5).map((s) => <li key={s.name} className="flex min-w-0 justify-between gap-2"><span className="min-w-0 flex-1 truncate">{s.name}</span><span className="shrink-0 font-mono font-medium tabular-nums">{s.count}</span></li>)}</ul>
              )}
            </div>
            <div>
              <p className="mb-1 font-medium text-muted-foreground">Top Cities</p>
              {byCity.length === 0 ? <p className="text-muted-foreground">No city data</p> : (
                <ul className="space-y-1">{byCity.slice(0, 5).map((c) => <li key={c.name} className="flex min-w-0 justify-between gap-2"><span className="min-w-0 flex-1 truncate">{c.name}</span><span className="shrink-0 font-mono font-medium tabular-nums">{c.count}</span></li>)}</ul>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-sm"><AlertCircle className="size-4 text-muted-foreground" /> Coordinates Missing ({missingCoords.length})</CardTitle>
          </CardHeader>
          <CardContent className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
            {missingCoords.length === 0 ? (
              <p className="text-muted-foreground">All businesses have verified coordinates.</p>
            ) : (
              missingCoords.slice(0, 12).map((m) => (
                <div key={m.id} className="flex min-w-0 items-center justify-between gap-2">
                  <Link to="/manage/$businessId" params={{ businessId: m.id }} className="min-w-0 flex-1 truncate font-medium text-primary hover:underline">{m.name}</Link>
                  <span className="shrink-0 text-muted-foreground">{m.city || m.state || "No address"}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}