import { useEffect, useRef } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";

type Props = { latitude: number; longitude: number; onMove: (latitude: number, longitude: number) => void };

/** Map preview with a movable pin, on the existing Leaflet + OpenStreetMap setup. Click or drag to correct the spot. */
export function LocationPickerMap({ latitude, longitude, onMove }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!document.getElementById("leaflet-css")) {
        const link = document.createElement("link");
        link.id = "leaflet-css"; link.rel = "stylesheet"; link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        document.head.appendChild(link);
      }
      const L = await import("leaflet");
      if (cancelled || !box.current || map.current) return;
      const m = L.map(box.current, { scrollWheelZoom: false }).setView([latitude, longitude], 15);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(m);
      const icon = L.divIcon({ className: "", html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--primary);border:3px solid var(--background);box-shadow:0 1px 4px rgb(0 0 0/.4)"></div>', iconSize: [22, 22], iconAnchor: [11, 22] });
      const pin = L.marker([latitude, longitude], { draggable: true, icon, keyboard: true, title: "Business location — drag to adjust" }).addTo(m);
      pin.on("dragend", () => { const p = pin.getLatLng(); moveRef.current(p.lat, p.lng); });
      m.on("click", (e) => { pin.setLatLng(e.latlng); moveRef.current(e.latlng.lat, e.latlng.lng); });
      map.current = m; marker.current = pin;
    })();
    return () => { cancelled = true; map.current?.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const pin = marker.current, m = map.current;
    if (!pin || !m) return;
    const cur = pin.getLatLng();
    if (Math.abs(cur.lat - latitude) > 1e-7 || Math.abs(cur.lng - longitude) > 1e-7) { pin.setLatLng([latitude, longitude]); m.setView([latitude, longitude], Math.max(m.getZoom(), 14)); }
  }, [latitude, longitude]);

  return <div ref={box} role="application" aria-label="Map of the business location. Click or drag the pin to adjust." className="relative z-0 h-56 w-full overflow-hidden rounded-lg border border-border" />;
}
