import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Circle, Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  Bell,
  BellOff,
  CalendarHeart,
  CheckCircle2,
  Filter,
  Loader2,
  LocateFixed,
  MapPin,
  Megaphone,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { SectionCard, Stat } from "@/components/manage/shared";
import { useBusinessLocale } from "@/components/ops/common";
import { BusinessLocationSearch } from "@/components/shared/BusinessLocationSearch";
import { AdvancedLogControls } from "@/components/shared/AdvancedLogControls";
import { BrowserPermissionsCard } from "@/components/shared/BrowserPermissionsCard";
import { MapAttributionInfo } from "@/components/shared/MapAttributionInfo";
import { useIsAdmin, useSession } from "@/hooks/use-auth";
import { forceDeleteBusinessLogs } from "@/lib/business-logs.functions";
import { downloadCsvFile } from "@/lib/csv-tools";
import { emitLiveSync } from "@/lib/live-sync";
import { FOOTFALL_TEMPLATES, hasValidCoords, parseCoord, RADIUS_PRESETS } from "@/lib/footfall-rules";
import { findLocation } from "@/lib/location.functions";
import {
  clearFootfallLogs,
  createQuickBranch,
  deleteAutomationRule,
  deleteCustomerSegment,
  deleteFootfallCampaign,
  deleteOccasion,
  deleteVerifiedVisit,
  evaluateGeofenceTest,
  getFootfallWorkspace,
  getVapidPublicKey,
  recordVerifiedVisit,
  removePushSubscription,
  saveAutomationRule,
  saveBranchZone,
  saveCustomerConsent,
  saveCustomerSegment,
  saveFootfallCampaign,
  savePushSubscription,
  seedIndianOccasions,
  sendCampaignNotification,
  sendTestWebPush,
  toggleAutomationRule,
  toggleOccasion,
  updateFootfallCampaign,
  updateFootfallCampaignStatus,
} from "@/lib/footfall.functions";

type DeliveryChannel = "in_app" | "email" | "web_push" | "sms" | "whatsapp";

const CHANNEL_LABELS: Record<string, string> = {
  in_app: "In-app",
  email: "Email",
  web_push: "Web Push",
  sms: "SMS",
  whatsapp: "WhatsApp",
  apple_wallet: "Apple Wallet",
  google_wallet: "Google Wallet",
};

const DELIVERY_CHANNELS: Array<{ key: DeliveryChannel; label: string }> = [
  { key: "in_app", label: "In-app" },
  { key: "email", label: "Email" },
  { key: "web_push", label: "Web Push" },
  { key: "sms", label: "SMS" },
  { key: "whatsapp", label: "WhatsApp" },
];

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Client-only interactive Leaflet geofence map with live radius circle. */
function GeofenceRadiusMap({
  latitude,
  longitude,
  radiusMeters,
  onPick,
}: {
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  onPick: (lat: number, lng: number) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const circleRef = useRef<Circle | null>(null);
  const pickRef = useRef(onPick);
  const [tileError, setTileError] = useState(false);
  pickRef.current = onPick;

  const hasCoords = hasValidCoords(latitude, longitude);
  const safeLat = hasCoords ? Number(latitude) : 20.5937;
  const safeLng = hasCoords ? Number(longitude) : 78.9629;
  const safeRadius = Number.isFinite(radiusMeters) && radiusMeters >= 50 ? radiusMeters : 500;
  const zoomForRadius = (r: number) => (r >= 5000 ? 11 : r >= 2000 ? 12 : r >= 1000 ? 13 : 15);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let sizeTimer: number | null = null;
    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !boxRef.current || mapRef.current) return;

      const map = L.map(boxRef.current, { scrollWheelZoom: false }).setView(
        [safeLat, safeLng],
        hasCoords ? zoomForRadius(safeRadius) : 5,
      );
      const tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors",
      });
      tiles.on("tileerror", () => setTileError(true));
      tiles.on("tileload", () => setTileError(false));
      tiles.addTo(map);

      const icon = L.divIcon({
        className: "",
        html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--primary);border:3px solid var(--background);box-shadow:0 1px 4px rgb(0 0 0 / 0.35)"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 22],
      });

      const marker = L.marker([safeLat, safeLng], {
        draggable: true,
        icon,
        keyboard: true,
        opacity: hasCoords ? 1 : 0.75,
        title: "Branch geofence centre — click map or drag pin to move",
      }).addTo(map);

      const circle = L.circle([safeLat, safeLng], {
        radius: safeRadius,
        color: "var(--primary)",
        fillColor: "var(--primary)",
        fillOpacity: hasCoords ? 0.14 : 0.06,
        weight: 2,
      }).addTo(map);

      const commit = (lat: number, lng: number) => {
        marker.setLatLng([lat, lng]);
        marker.setOpacity(1);
        circle.setLatLng([lat, lng]);
        circle.setStyle({ fillOpacity: 0.14 });
        pickRef.current(lat, lng);
      };

      marker.on("dragend", () => {
        const p = marker.getLatLng();
        commit(p.lat, p.lng);
      });
      map.on("click", (e) => commit(e.latlng.lat, e.latlng.lng));

      mapRef.current = map;
      markerRef.current = marker;
      circleRef.current = circle;

      sizeTimer = window.setTimeout(() => {
        if (!cancelled) map.invalidateSize();
      }, 150);
      if (typeof ResizeObserver !== "undefined" && boxRef.current) {
        resizeObserver = new ResizeObserver(() => map.invalidateSize());
        resizeObserver.observe(boxRef.current);
      }
    })();

    return () => {
      cancelled = true;
      if (sizeTimer !== null) window.clearTimeout(sizeTimer);
      resizeObserver?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const marker = markerRef.current;
    const circle = circleRef.current;
    const map = mapRef.current;
    if (!marker || !circle || !map) return;

    marker.setOpacity(hasCoords ? 1 : 0.75);
    circle.setStyle({ fillOpacity: hasCoords ? 0.14 : 0.06 });

    const cur = marker.getLatLng();
    const moved = Math.abs(cur.lat - safeLat) > 1e-6 || Math.abs(cur.lng - safeLng) > 1e-6;
    if (moved) {
      marker.setLatLng([safeLat, safeLng]);
      circle.setLatLng([safeLat, safeLng]);
      map.setView([safeLat, safeLng], hasCoords ? Math.max(map.getZoom(), zoomForRadius(safeRadius)) : 5);
    }
    if (Math.abs(circle.getRadius() - safeRadius) > 0.5) {
      circle.setRadius(safeRadius);
      if (hasCoords) {
        const bounds = circle.getBounds();
        if (bounds.isValid()) map.fitBounds(bounds.pad(0.35), { maxZoom: 16 });
      }
    }
  }, [hasCoords, safeLat, safeLng, safeRadius]);

  return (
    <div className="grid gap-1">
      <div className="relative">
        <div
          ref={boxRef}
          role="application"
          aria-label="Interactive geofence map. Click anywhere or drag the pin to set branch coordinates."
          className="relative z-0 h-64 w-full overflow-hidden rounded-xl border border-border bg-muted/30"
        />
        <MapAttributionInfo />
      </div>
      {tileError && (
        <p role="status" className="text-[11px] text-muted-foreground">
          Map tiles couldn&apos;t load right now — you can still search an address, use GPS, or type latitude &amp; longitude manually.
        </p>
      )}
    </div>
  );
}

type EngineTab =
  | "overview"
  | "campaigns"
  | "proximity"
  | "occasions"
  | "segments"
  | "visits"
  | "automations"
  | "consent";

export function FootfallGrowthEngine({
  businessId,
  canWrite,
}: {
  businessId: string;
  canWrite: boolean;
}) {
  const qc = useQueryClient();
  const { user } = useSession();
  const isMaster = useIsAdmin(user?.id).data === true;
  const bizLocale = useBusinessLocale(businessId);
  const [tab, setTab] = useState<EngineTab>("overview");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(true);

  const loadFn = useServerFn(getFootfallWorkspace);
  const createBranchFn = useServerFn(createQuickBranch);
  const saveZoneFn = useServerFn(saveBranchZone);
  const saveCampFn = useServerFn(saveFootfallCampaign);
  const updateCampFn = useServerFn(updateFootfallCampaign);
  const deleteCampFn = useServerFn(deleteFootfallCampaign);
  const campStatusFn = useServerFn(updateFootfallCampaignStatus);
  const visitFn = useServerFn(recordVerifiedVisit);
  const geoTestFn = useServerFn(evaluateGeofenceTest);
  const consentFn = useServerFn(saveCustomerConsent);
  const seedOccFn = useServerFn(seedIndianOccasions);
  const toggleOccFn = useServerFn(toggleOccasion);
  const deleteOccFn = useServerFn(deleteOccasion);
  const segFn = useServerFn(saveCustomerSegment);
  const deleteSegFn = useServerFn(deleteCustomerSegment);
  const deleteVisitFn = useServerFn(deleteVerifiedVisit);
  const ruleFn = useServerFn(saveAutomationRule);
  const toggleRuleFn = useServerFn(toggleAutomationRule);
  const deleteRuleFn = useServerFn(deleteAutomationRule);
  const clearLogsFn = useServerFn(clearFootfallLogs);
  const forceBizLogFn = useServerFn(forceDeleteBusinessLogs);
  const sendCampFn = useServerFn(sendCampaignNotification);
  const vapidFn = useServerFn(getVapidPublicKey);
  const savePushSubFn = useServerFn(savePushSubscription);
  const removePushSubFn = useServerFn(removePushSubscription);
  const testPushFn = useServerFn(sendTestWebPush);
  const locateFn = useServerFn(findLocation);
  const [gpsBusy, setGpsBusy] = useState(false);

  const q = useQuery({
    queryKey: ["footfall-engine", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
    refetchInterval: live ? 8000 : false,
  });

  const [campForm, setCampForm] = useState<{
    templateKey: string;
    name: string;
    offerTitle: string;
    messageBody: string;
    radiusMeters: number;
    branchId: string;
    segmentId: string;
    channels: DeliveryChannel[];
  }>({
    templateKey: "nearby_customer",
    name: "Nearby Customer Campaign",
    offerTitle: "Special in-store benefit today",
    messageBody: "Welcome! You are near {{business_name}}. Visit today and enjoy {{offer}}.",
    radiusMeters: 500,
    branchId: "",
    segmentId: "",
    channels: ["in_app", "email"],
  });
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<Set<string>>(() => new Set());
  const [showAllCustomers, setShowAllCustomers] = useState(false);
  const [sendActiveWalletsOnly, setSendActiveWalletsOnly] = useState(true);
  const [sendChannelByCampaign, setSendChannelByCampaign] = useState<
    Record<string, DeliveryChannel>
  >({});
  const [visitForm, setVisitForm] = useState({
    branchId: "",
    customerId: "",
    customerName: "",
    verificationMethod: "staff_scan" as
      "staff_scan" | "customer_qr" | "staff_assisted" | "appointment" | "pos_verified",
    campaignId: "",
    purchaseAmount: "",
  });
  const [zoneForm, setZoneForm] = useState({
    branchId: "",
    proximityEnabled: true,
    radiusMeters: 500,
    welcomeTitle: "Welcome! You are nearby",
    welcomeMessage: "Visit us today and enjoy your loyalty benefits.",
    loyaltyScope: "shared" as "shared" | "branch_only",
    maxAlertsPerWeek: 2,
    latitude: "",
    longitude: "",
  });
  const [quickBranch, setQuickBranch] = useState({
    name: "Main location",
    city: "",
    address: "",
    radiusMeters: 500,
    latitude: "",
    longitude: "",
    welcomeTitle: "Welcome! You are nearby",
    welcomeMessage: "Visit us today and enjoy your loyalty benefits.",
    loyaltyScope: "shared" as "shared" | "branch_only",
    maxAlertsPerWeek: 2,
    proximityEnabled: true,
  });
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushTargetCustomerId, setPushTargetCustomerId] = useState("");
  const [geoSim, setGeoSim] = useState({
    branchId: "",
    customerId: "",
    lat: "",
    lng: "",
    sendIfEligible: false,
  });
  const [geoResult, setGeoResult] = useState<{
    distanceMeters: number;
    radiusMeters: number;
    decision: string;
    isDuplicate?: boolean;
    alertDispatched?: { channel: string; status: string } | null;
  } | null>(null);
  const [segForm, setSegForm] = useState({
    name: "VIP Lapsed 30d",
    minVisits: "3",
    inactiveDays: "30",
    optedInOnly: true,
  });
  const [ruleForm, setRuleForm] = useState({
    name: "Win-back after 30 days",
    triggerKey: "inactive" as
      | "enrolled"
      | "first_visit"
      | "repeat_visit"
      | "reward_unlocked"
      | "reward_expiring"
      | "birthday"
      | "anniversary"
      | "inactive"
      | "membership_expiring"
      | "geofence_entry"
      | "referral_converted",
    inactiveDays: "30",
    actionType: "send_in_app" as
      "send_in_app" | "send_email" | "send_sms" | "send_whatsapp" | "issue_points" | "issue_stamps",
    message: "We miss seeing you! Visit us this week for a special loyalty perk.",
  });
  const [conForm, setConForm] = useState({
    customerId: "",
    promoEmail: false,
    promoSms: false,
    promoWhatsapp: false,
    promoPush: false,
    locationPermission: false,
    proximityMarketing: false,
    festivalMessages: true,
    birthday: "",
    anniversary: "",
  });

  async function run(fn: () => Promise<void>, okMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (okMsg) toast.success(okMsg);
      await q.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }

  const d = q.data;
  const m = d?.metrics;
  const premises = d?.premises;
  const branches = useMemo(() => d?.branches ?? [], [d?.branches]);
  const zones = useMemo(() => d?.zones ?? [], [d?.zones]);
  const customers = useMemo(() => d?.customers ?? [], [d?.customers]);
  const walletCustomers = useMemo(
    () => customers.filter((c) => c.hasActiveWallet),
    [customers],
  );
  const selectableCustomers = useMemo(
    () => (showAllCustomers ? customers : walletCustomers),
    [customers, walletCustomers, showAllCustomers],
  );
  const walletFilterBar =
    customers.length > 0 && (customers.length !== walletCustomers.length || walletCustomers.length === 0) ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Showing <strong>{selectableCustomers.length}</strong>{" "}
          {showAllCustomers
            ? `of ${customers.length} CRM contacts`
            : `active wallet holder(s) of ${customers.length} CRM contacts`}
          {!showAllCustomers && walletCustomers.length === 0
            ? " (deleted/frozen/expired wallet contacts hidden)"
            : ""}
        </span>
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={() => setShowAllCustomers((v) => !v)}
        >
          {showAllCustomers ? "Active wallet holders only" : `Show all ${customers.length} contacts`}
        </button>
      </div>
    ) : null;
  const customerLabel = (c: { name: string; phone: string | null; activeWalletCount?: number | undefined }) => {
    const digits = (c.phone ?? "").replace(/\D/g, "");
    const tail = digits.length >= 4 ? ` · ••••${digits.slice(-4)}` : "";
    const w = c.activeWalletCount && c.activeWalletCount > 0 ? ` · ${c.activeWalletCount} wallet${c.activeWalletCount === 1 ? "" : "s"}` : "";
    return `${c.name}${tail}${w}`;
  };
  const consents = useMemo(() => d?.consents ?? [], [d?.consents]);
  const campaigns = d?.campaigns ?? [];
  const segments = d?.segments ?? [];

  const hydrateZoneForBranch = useCallback(
    (branchId: string) => {
      const branch = branches.find((b) => b.id === branchId);
      if (!branch) return;
      const zone = zones.find((z) => z.branch_id === branchId);
      setZoneForm({
        branchId: branch.id,
        proximityEnabled: zone ? Boolean(zone.proximity_enabled) : true,
        radiusMeters: Number(zone?.radius_meters ?? branch.geofence_m ?? 500),
        welcomeTitle: zone?.welcome_title || "Welcome! You are nearby",
        welcomeMessage:
          zone?.welcome_message || "Visit us today and enjoy your loyalty benefits.",
        loyaltyScope: zone?.loyalty_scope === "branch_only" ? "branch_only" : "shared",
        maxAlertsPerWeek: Number(zone?.max_alerts_per_week ?? 2),
        latitude: hasValidCoords(branch.latitude, branch.longitude) ? String(branch.latitude) : "",
        longitude: hasValidCoords(branch.latitude, branch.longitude) ? String(branch.longitude) : "",
      });
    },
    [branches, zones],
  );

  const hydrateGeoSimForBranch = useCallback(
    (branchId: string) => {
      setGeoSim((prev) => ({
        ...prev,
        branchId,
        lat:
          premises?.configured && hasValidCoords(premises.latitude, premises.longitude)
            ? String(premises.latitude)
            : prev.lat,
        lng:
          premises?.configured && hasValidCoords(premises.latitude, premises.longitude)
            ? String(premises.longitude)
            : prev.lng,
      }));
    },
    [premises],
  );

  const captureBrowserGps = useCallback(
    (onCoords: (lat: string, lng: string) => void) => {
      if (typeof window === "undefined" || !("geolocation" in navigator)) {
        toast.error("GPS location isn't available in this browser.");
        return;
      }
      setGpsBusy(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsBusy(false);
          onCoords(pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6));
          toast.success("Current GPS location captured.");
        },
        (err) => {
          setGpsBusy(false);
          const msg =
            err.code === err.PERMISSION_DENIED
              ? "Location permission denied. Allow location access in browser settings or pick on the map."
              : err.code === err.TIMEOUT
                ? "GPS lookup timed out. Try again or pick the spot on the map."
                : "Could not detect current location. Search an address or click the map instead.";
          toast.error(msg);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
      );
    },
    [],
  );

  const hydrateConsentForCustomer = useCallback(
    (customerId: string) => {
      const con = consents.find((c) => c.customer_id === customerId);
      setConForm({
        customerId,
        promoEmail: Boolean(con?.promo_email),
        promoSms: Boolean(con?.promo_sms),
        promoWhatsapp: Boolean(con?.promo_whatsapp),
        promoPush: Boolean(con?.promo_push),
        locationPermission: Boolean(con?.location_permission),
        proximityMarketing: Boolean(con?.proximity_marketing),
        festivalMessages: con?.festival_messages ?? true,
        birthday: con?.birthday ?? "",
        anniversary: con?.anniversary ?? "",
      });
    },
    [consents],
  );

  useEffect(() => {
    if (!branches.length) return;
    const activeBranchId = zoneForm.branchId || branches[0]!.id;
    if (!zoneForm.branchId) {
      hydrateZoneForBranch(activeBranchId);
    }
    if (!geoSim.branchId) {
      hydrateGeoSimForBranch(activeBranchId);
    }
  }, [branches, zoneForm.branchId, geoSim.branchId, hydrateZoneForBranch, hydrateGeoSimForBranch]);

  useEffect(() => {
    const allowedIds = new Set(selectableCustomers.map((c) => c.id));
    if (selectableCustomers.length === 0) {
      if (conForm.customerId) {
        setConForm((prev) => ({ ...prev, customerId: "" }));
      }
    } else if (!conForm.customerId || !allowedIds.has(conForm.customerId)) {
      hydrateConsentForCustomer(selectableCustomers[0]!.id);
    }
    if (geoSim.customerId && !allowedIds.has(geoSim.customerId)) {
      setGeoSim((prev) => ({ ...prev, customerId: "" }));
    }
    if (visitForm.customerId && !allowedIds.has(visitForm.customerId)) {
      setVisitForm((prev) => ({ ...prev, customerId: "" }));
    }
    if (pushTargetCustomerId && !allowedIds.has(pushTargetCustomerId)) {
      setPushTargetCustomerId("");
    }
  }, [
    selectableCustomers,
    conForm.customerId,
    geoSim.customerId,
    visitForm.customerId,
    pushTargetCustomerId,
    hydrateConsentForCustomer,
  ]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      return;
    }
    let cancelled = false;
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs[0]?.pushManager.getSubscription() ?? null)
      .then((sub) => {
        if (!cancelled) setPushSubscribed(Boolean(sub));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function enableBrowserWebPush() {
    setPushBusy(true);
    setPushMessage(null);
    try {
      if (typeof window === "undefined" || !("Notification" in window)) {
        const msg = "This browser does not support Web Push notifications.";
        setPushMessage(msg);
        toast.error(msg);
        return;
      }
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        const msg = "Service Worker or PushManager is not available in this browser.";
        setPushMessage(msg);
        toast.error(msg);
        return;
      }

      const vapid = await vapidFn();
      if (!vapid.configured || !vapid.publicKey) {
        const msg =
          "Web Push is not configured on the server yet. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in environment variables.";
        setPushMessage(msg);
        toast.info(msg);
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        const msg = `Notification permission was ${permission}. Please allow notifications in browser settings.`;
        setPushMessage(msg);
        toast.warning(msg);
        return;
      }

      const registrations = await navigator.serviceWorker.getRegistrations();
      let activeReg = registrations.find((r) => r.active || r.installing || r.waiting) ?? null;
      if (!activeReg) {
        activeReg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      } else {
        await activeReg.update().catch(() => undefined);
      }
      if (!activeReg.active) {
        const pending = activeReg.installing ?? activeReg.waiting;
        if (pending) {
          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(() => reject(new Error("Service worker activation timed out.")), 10000);
            const onState = () => {
              if (pending.state === "activated") {
                window.clearTimeout(timer);
                pending.removeEventListener("statechange", onState);
                resolve();
              } else if (pending.state === "redundant") {
                window.clearTimeout(timer);
                pending.removeEventListener("statechange", onState);
                reject(new Error("Service worker failed to install (became redundant)."));
              }
            };
            pending.addEventListener("statechange", onState);
            onState();
          });
        }
      }

      const reg = activeReg.active ? activeReg : await navigator.serviceWorker.ready;
      const desiredKey = urlBase64ToUint8Array(vapid.publicKey);
      let sub = await reg.pushManager.getSubscription();
      if (sub) {
        const existingKey = sub.options.applicationServerKey
          ? new Uint8Array(sub.options.applicationServerKey)
          : null;
        const keyMatches =
          existingKey !== null &&
          existingKey.length === desiredKey.length &&
          existingKey.every((b, idx) => b === desiredKey[idx]);
        if (!keyMatches) {
          await sub.unsubscribe().catch(() => undefined);
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: desiredKey,
        });
      }
      const json = sub.toJSON();
      const endpoint = json.endpoint ?? "";
      const p256dh = json.keys?.["p256dh"] ?? "";
      const auth = json.keys?.["auth"] ?? "";
      if (!endpoint || !p256dh || !auth) {
        throw new Error("Browser returned an incomplete push subscription.");
      }

      const selectedCustomerId = pushTargetCustomerId || null;
      await savePushSubFn({
        data: {
          businessId,
          customerId: selectedCustomerId,
          endpoint,
          p256dh,
          auth,
          userAgent: navigator.userAgent.slice(0, 400),
        },
      });
      setPushSubscribed(true);
      await q.refetch();
      const msg = "Browser Web Push enabled and saved for this device.";
      setPushMessage(msg);
      toast.success(msg);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not enable Browser Web Push.";
      setPushMessage(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  }

  async function disableBrowserWebPush() {
    setPushBusy(true);
    setPushMessage(null);
    try {
      if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
      const regs = await navigator.serviceWorker.getRegistrations();
      const sub = await regs[0]?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await removePushSubFn({ data: { businessId, endpoint } }).catch(() => undefined);
        await sub.unsubscribe().catch(() => undefined);
      }
      setPushSubscribed(false);
      await q.refetch();
      const msg = "Web Push disabled on this browser.";
      setPushMessage(msg);
      toast.success(msg);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not disable Web Push.";
      setPushMessage(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  }

  async function triggerTestWebPush(opts?: { title?: string; body?: string; offer?: string; branchId?: string | null }) {
    setPushBusy(true);
    setPushMessage(null);
    try {
      const res = await testPushFn({
        data: {
          businessId,
          customerId: pushTargetCustomerId || null,
          branchId: opts?.branchId || null,
          ...(opts?.offer ? { offer: opts.offer } : {}),
          title: opts?.title || "ReviewGeniePro test alert",
          body: opts?.body || "Web Push notifications are active and delivering cleanly.",
          url: `/manage/${businessId}?tab=loyalty`,
        },
      });
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["notifications"] }),
        qc.invalidateQueries({ queryKey: ["notification-unread"] }),
      ]);
      if (res.ok) {
        const msg = `Sent! ${res.sent} Web Push device(s)${res.inAppSent ? " + header bell updated" : ""}${res.deactivated > 0 ? ` (${res.deactivated} expired removed)` : ""}.`;
        setPushMessage(msg);
        toast.success(msg);
      } else {
        const msg = res.error ?? "No active push subscriptions received the alert.";
        setPushMessage(msg);
        if (res.inAppSent) toast.success(msg);
        else toast.info(msg);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not send test push.";
      setPushMessage(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  }

  function applyTemplate(key: string) {
    const t = FOOTFALL_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    setEditingCampaignId(null);
    setCampForm({
      ...campForm,
      templateKey: t.key,
      name: t.name,
      offerTitle: t.offer,
      messageBody: t.message,
    });
    setTab("campaigns");
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card p-5">
        <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
            <Radio className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              Loyalty, Retention, Proximity &amp; Footfall Growth Engine
            </h2>
            <p className="text-xs text-muted-foreground">
              100% wallet-independent web loyalty core · Apple Wallet &amp; Google Wallet are
              optional delivery channels.
            </p>
          </div>
        </div>
        <Badge variant="outline" className="border-success/40 bg-success/10 text-success">
          <ShieldCheck className="mr-1 size-3.5" /> Works without Wallet keys
        </Badge>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: "overview", label: "Overview & Insights", Icon: Sparkles },
            { id: "campaigns", label: "Campaigns (18)", Icon: Megaphone },
            { id: "proximity", label: "Proximity & Geofences", Icon: MapPin },
            { id: "occasions", label: "Festivals & Occasions", Icon: CalendarHeart },
            { id: "segments", label: "Segments", Icon: Filter },
            { id: "visits", label: "Verified Visits", Icon: Store },
            { id: "automations", label: "Automations", Icon: Zap },
            { id: "consent", label: "Consent & Channels", Icon: Bell },
          ] as const
        ).map(({ id, label, Icon }) => (
          <Button
            key={id}
            size="sm"
            variant={tab === id ? "default" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="size-3.5" /> {label}
          </Button>
        ))}
      </div>

      {q.isLoading && (
        <div className="grid place-items-center rounded-2xl border border-border bg-card py-10">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      )}
      {q.error && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm font-medium">
          <span>{q.error instanceof Error ? q.error.message : "Could not load Footfall Growth Engine."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {/* TAB 1: OVERVIEW & INSIGHTS */}
      {tab === "overview" && m && (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat
              label="Verified visits"
              value={m.verifiedVisits}
              hint={`${m.visitsLast7d} in last 7 days`}
            />
            <Stat
              label="Campaign-attributed"
              value={m.attributedVisits}
              hint="Verified visits linked to campaigns"
            />
            <Stat
              label="Active campaigns"
              value={m.activeCampaigns}
              hint={`${campaigns.length} total`}
            />
            <Stat label="Inactive 30d+" value={m.inactive30d} hint="Candidates for win-back" />
            <Stat
              label="Verified revenue"
              value={bizLocale.format(m.verifiedRevenue)}
              hint="From POS/purchase amounts only"
            />
          </div>

          <SectionCard
            title="Footfall Growth Recommendations"
            description="Real-time insights computed from your actual visits, redemptions, and consent records — zero fabricated metrics."
          >
            {(d?.recommendations ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Record verified store visits or add customers to unlock personalized footfall
                recommendations.
              </p>
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2">
                {d!.recommendations.map((rec) => (
                  <article
                    key={rec.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-surface-alt/70 p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold">{rec.title}</p>
                        <Badge variant="outline" className="tabular-nums text-[11px]">
                          {rec.metric}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{rec.reason}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-fit"
                      onClick={() => applyTemplate(rec.templateKey)}
                    >
                      <Sparkles className="size-3.5 text-primary" /> Create campaign
                    </Button>
                  </article>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Branch-Wise Footfall Analytics"
            description="Compares verified physical visits, attributed visits, unique visitors, and verified revenue across locations."
          >
            {(d?.branchStats ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add branches under Organisation → Locations to compare branch footfall.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Branch</th>
                      <th className="px-3 py-2 text-right">Verified visits</th>
                      <th className="px-3 py-2 text-right">Attributed</th>
                      <th className="px-3 py-2 text-right">Unique visitors</th>
                      <th className="px-3 py-2 text-right">Verified revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {d!.branchStats.map((b) => (
                      <tr key={b.branchId}>
                        <td className="px-3 py-2 font-medium">
                          {b.name}{" "}
                          {b.city && (
                            <span className="text-xs text-muted-foreground">· {b.city}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.verifiedVisits}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.attributedVisits}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{b.uniqueCustomers}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{bizLocale.format(b.verifiedRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 2: FOOTFALL CAMPAIGNS (18 TEMPLATES) */}
      {tab === "campaigns" && (
        <SectionCard
          title="Footfall Growth Campaign Builder (18 Templates)"
          description="Launch measurable store-visit campaigns across one branch or all branches. Notifications respect consent and quiet hours."
        >
          <div className="mb-4 flex flex-wrap gap-1.5">
            {FOOTFALL_TEMPLATES.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => applyTemplate(t.key)}
                className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${campForm.templateKey === t.key ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {t.name}
              </button>
            ))}
          </div>
          {canWrite && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-2">
              <div className="grid gap-1">
                <Label>Campaign name</Label>
                <Input
                  value={campForm.name}
                  onChange={(e) => setCampForm({ ...campForm, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label>Offer title</Label>
                <Input
                  value={campForm.offerTitle}
                  onChange={(e) => setCampForm({ ...campForm, offerTitle: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="fg-camp-branch">Target branch</Label>
                <select
                  id="fg-camp-branch"
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                  value={branches.some((b) => b.id === campForm.branchId) ? campForm.branchId : ""}
                  onChange={(e) => setCampForm({ ...campForm, branchId: e.target.value })}
                >
                  <option value="">All branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="fg-camp-radius">Proximity radius (metres)</Label>
                <select
                  id="fg-camp-radius"
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                  value={campForm.radiusMeters}
                  onChange={(e) =>
                    setCampForm({ ...campForm, radiusMeters: Number(e.target.value) })
                  }
                >
                  {RADIUS_PRESETS.map((r) => (
                    <option key={r} value={r}>
                      {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label htmlFor="fg-camp-segment">Target segment</Label>
                <select
                  id="fg-camp-segment"
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                  value={segments.some((s) => s.id === campForm.segmentId) ? campForm.segmentId : ""}
                  onChange={(e) => setCampForm({ ...campForm, segmentId: e.target.value })}
                >
                  <option value="">All customers</option>
                  {segments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <Label>Delivery channels</Label>
                <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-background px-3 py-2 text-xs">
                  {DELIVERY_CHANNELS.map((ch) => {
                    const checked = campForm.channels.includes(ch.key);
                    return (
                      <label key={ch.key} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...campForm.channels, ch.key]
                              : campForm.channels.filter((x) => x !== ch.key);
                            if (next.length === 0) {
                              toast.info("Keep at least one delivery channel selected.");
                              return;
                            }
                            setCampForm({
                              ...campForm,
                              channels: next,
                            });
                          }}
                        />
                        {ch.label}
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="grid gap-1 md:col-span-2">
                <Label>
                  Message template (supports {"{{customer_name}}"}, {"{{business_name}}"},{" "}
                  {"{{branch_name}}"}, {"{{offer}}"})
                </Label>
                <Textarea
                  rows={2}
                  value={campForm.messageBody}
                  onChange={(e) => setCampForm({ ...campForm, messageBody: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 md:col-span-2">
                {editingCampaignId && (
                  <Badge variant="outline" className="mr-1 text-xs">
                    Editing saved campaign
                  </Badge>
                )}
                <Button
                  variant="hero"
                  className="w-fit"
                  disabled={busy || !campForm.name.trim()}
                  onClick={() => {
                    const payload = {
                      businessId,
                      templateKey: campForm.templateKey,
                      name: campForm.name.trim(),
                      branchId: campForm.branchId || null,
                      segmentId: campForm.segmentId || null,
                      radiusMeters: campForm.radiusMeters,
                      offerTitle: campForm.offerTitle,
                      messageBody: campForm.messageBody,
                      channels: campForm.channels.length > 0 ? campForm.channels : ["in_app" as DeliveryChannel],
                    };
                    if (editingCampaignId) {
                      void run(
                        () =>
                          updateCampFn({
                            data: { ...payload, id: editingCampaignId },
                          }).then(() => {
                            setEditingCampaignId(null);
                          }),
                        "Campaign updated!",
                      );
                    } else {
                      void run(
                        () =>
                          saveCampFn({
                            data: { ...payload, status: "active" },
                          }).then(() => undefined),
                        "Footfall campaign activated!",
                      );
                    }
                  }}
                >
                  <Megaphone className="size-4" />{" "}
                  {editingCampaignId ? "Save changes" : "Activate campaign"}
                </Button>
                {editingCampaignId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingCampaignId(null);
                      setCampForm({
                        templateKey: "nearby_customer",
                        name: "Nearby Customer Campaign",
                        offerTitle: "Special in-store benefit today",
                        messageBody: "Welcome! You are near {{business_name}}. Visit today and enjoy {{offer}}.",
                        radiusMeters: 500,
                        branchId: "",
                        segmentId: "",
                        channels: ["in_app", "email"],
                      });
                    }}
                  >
                    Cancel edit
                  </Button>
                )}
              </div>
            </div>
          )}
          {canWrite && campaigns.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={campaigns.every((c) => selectedCampaignIds.has(c.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedCampaignIds(new Set(campaigns.map((c) => c.id)));
                      } else {
                        setSelectedCampaignIds(new Set());
                      }
                    }}
                  />
                  Select all ({campaigns.length})
                </label>
                {selectedCampaignIds.size > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="min-h-7 px-2.5 text-xs"
                    disabled={busy}
                    onClick={() => {
                      const ids = Array.from(selectedCampaignIds);
                      if (!window.confirm(`Permanently delete ${ids.length} selected campaign(s)? Notification logs are preserved.`)) {
                        return;
                      }
                      void run(
                        () =>
                          deleteCampFn({ data: { businessId, ids } }).then(() => {
                            setSelectedCampaignIds(new Set());
                            if (editingCampaignId && ids.includes(editingCampaignId)) {
                              setEditingCampaignId(null);
                            }
                          }),
                        `Deleted ${ids.length} campaign(s)`,
                      );
                    }}
                  >
                    <Trash2 className="size-3.5" /> Delete selected ({selectedCampaignIds.size})
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={sendActiveWalletsOnly}
                    onChange={(e) => setSendActiveWalletsOnly(e.target.checked)}
                  />
                  Active wallet holders only
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 px-2.5 text-xs"
                  disabled={pushBusy}
                  onClick={() =>
                    void triggerTestWebPush({
                      title: campForm.offerTitle || campForm.name || "Campaign test",
                      body: campForm.messageBody || "Test alert to your header bell and Web Push device.",
                      offer: campForm.offerTitle || campForm.name,
                      branchId: campForm.branchId || null,
                    })
                  }
                >
                  <Bell className="size-3.5" /> Test bell &amp; push
                </Button>
              </div>
            </div>
          )}
          <div className="grid gap-2.5">
            {campaigns.map((c) => (
              <article
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
              >
                {canWrite && (
                  <input
                    type="checkbox"
                    aria-label={`Select campaign ${c.name}`}
                    checked={selectedCampaignIds.has(c.id)}
                    onChange={(e) => {
                      setSelectedCampaignIds((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        return next;
                      });
                    }}
                  />
                )}
                <div className="min-w-[180px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium">{c.name}</p>
                    <Badge
                      variant={c.status === "active" ? "default" : "secondary"}
                      className="capitalize"
                    >
                      {c.status}
                    </Badge>
                    {c.radius_meters && (
                      <Badge variant="outline" className="text-[11px] tabular-nums">
                        {c.radius_meters}m zone
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{c.offer_title}</p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`Send channel for ${c.name}`}
                      className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                      value={
                        sendChannelByCampaign[c.id] ??
                        ((c.channels?.[0] as DeliveryChannel | undefined) || "in_app")
                      }
                      onChange={(e) =>
                        setSendChannelByCampaign((prev) => ({
                          ...prev,
                          [c.id]: e.target.value as DeliveryChannel,
                        }))
                      }
                    >
                      {DELIVERY_CHANNELS.map((ch) => (
                        <option key={ch.key} value={ch.key}>
                          {ch.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        const channel =
                          sendChannelByCampaign[c.id] ??
                          ((c.channels?.[0] as DeliveryChannel | undefined) || "in_app");
                        void run(() =>
                          sendCampFn({
                            data: {
                              businessId,
                              campaignId: c.id,
                              channel,
                              activeWalletsOnly: sendActiveWalletsOnly,
                            },
                          }).then(async (r) => {
                            await Promise.all([
                              qc.invalidateQueries({ queryKey: ["notifications"] }),
                              qc.invalidateQueries({ queryKey: ["notification-unread"] }),
                            ]);
                            const noSubPart =
                              channel === "web_push" && r.skippedNoSubscription > 0
                                ? `, ${r.skippedNoSubscription} no browser subscription`
                                : "";
                            const devHint =
                              channel === "web_push" && r.sent === 0 && r.businessDeviceSubs > 0
                                ? " (Owner test device detected — use Bell icon to test it, or link that browser to your consented customer in Consent & Channels.)"
                                : "";
                            const summary = `${CHANNEL_LABELS[channel] ?? channel}: ${r.sent} sent, ${r.queued} queued, ${r.skippedNoConsent} no consent${noSubPart}, ${r.skippedFreqCap} freq-capped, ${r.notConfigured} unconfigured, ${r.failed} failed${devHint}`;
                            if (r.sent + r.queued > 0) toast.success(summary);
                            else toast.warning(summary);
                          }),
                        );
                      }}
                    >
                      <Send className="size-3.5" /> Send
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Test bell & Web Push on this device"
                      aria-label={`Test bell and push for ${c.name}`}
                      disabled={pushBusy}
                      onClick={() =>
                        void triggerTestWebPush({
                          title: c.offer_title || c.name,
                          body: c.message_body || "Campaign preview notification",
                          offer: c.offer_title || c.name,
                          branchId: c.branch_id ?? null,
                        })
                      }
                    >
                      <Bell className="size-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Edit campaign"
                      aria-label={`Edit ${c.name}`}
                      onClick={() => {
                        setEditingCampaignId(c.id);
                        setCampForm({
                          templateKey: c.template_key || "custom",
                          name: c.name,
                          offerTitle: c.offer_title || "",
                          messageBody: c.message_body || "",
                          radiusMeters: Number(c.radius_meters ?? 500),
                          branchId: c.branch_id ?? "",
                          segmentId: c.segment_id ?? "",
                          channels:
                            Array.isArray(c.channels) && c.channels.length > 0
                              ? (c.channels as DeliveryChannel[])
                              : ["in_app"],
                        });
                        toast.info(`Loaded “${c.name}” into the builder above.`);
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    {c.status === "active" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Pause campaign"
                        aria-label={`Pause ${c.name}`}
                        onClick={() =>
                          void run(
                            () =>
                              campStatusFn({
                                data: { businessId, id: c.id, status: "paused" },
                              }).then(() => undefined),
                            "Campaign paused",
                          )
                        }
                      >
                        <Pause className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Resume campaign"
                        aria-label={`Resume ${c.name}`}
                        onClick={() =>
                          void run(
                            () =>
                              campStatusFn({
                                data: { businessId, id: c.id, status: "active" },
                              }).then(() => undefined),
                            "Campaign resumed",
                          )
                        }
                      >
                        <Play className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      title="Delete campaign"
                      aria-label={`Delete ${c.name}`}
                      disabled={busy}
                      onClick={() => {
                        if (!window.confirm(`Permanently delete campaign “${c.name}”? Notification logs are preserved.`)) {
                          return;
                        }
                        void run(
                          () =>
                            deleteCampFn({ data: { businessId, ids: [c.id] } }).then(() => {
                              setSelectedCampaignIds((prev) => {
                                const next = new Set(prev);
                                next.delete(c.id);
                                return next;
                              });
                              if (editingCampaignId === c.id) setEditingCampaignId(null);
                            }),
                          "Campaign deleted",
                        );
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                )}
              </article>
            ))}
            {campaigns.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Pick any template above to create your first footfall campaign.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 3: PROXIMITY & GEOFENCES */}
      {tab === "proximity" && (
        <SectionCard
          title="Proximity Marketing & Geofence Evaluator"
          description="Standard websites cannot run background geolocation. Alerts fire only via native apps with OS permission, active foreground web permission, or Wallet pass location support — and always check consent, quiet hours, and weekly caps."
        >
          <div className="alert-clear-warning mb-4 rounded-xl border p-3.5 text-xs font-medium">
            <strong>Honest geolocation guarantee:</strong> Geofence entries never count as verified
            store visits, and customers without explicit location permission &amp; proximity consent
            are always suppressed.
          </div>
          {premises && (
            <div
              className={
                premises.configured
                  ? "mb-4 rounded-xl border border-primary/35 bg-primary/5 p-3.5 text-xs"
                  : "mb-4 rounded-xl border border-destructive/40 bg-destructive/5 p-3.5 text-xs"
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  Business Setup Location Premises (Hard Proximity Source)
                </span>
                <Badge variant={premises.configured ? "default" : "destructive"}>
                  {premises.configured ? `Max radius ${premises.radiusMeters}m` : "Pin missing"}
                </Badge>
              </div>
              <p className="mt-1 text-muted-foreground">
                {premises.configured && premises.latitude != null && premises.longitude != null ? (
                  <>
                    All geofence &amp; proximity triggers measure strictly against the primary Business Setup pin (
                    <span className="font-mono text-foreground tabular-nums">
                      {premises.latitude.toFixed(6)}, {premises.longitude.toFixed(6)}
                    </span>
                    , max {premises.radiusMeters}m) — branch coordinates never override Business Setup premises.
                  </>
                ) : (
                  "Business Setup location premises coordinates are not pinned yet. Pin your location in Business Setup before evaluating geofences."
                )}
              </p>
            </div>
          )}
          {!q.isLoading && !q.error && branches.length === 0 && (
            canWrite ? (
              <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4">
                <div>
                  <h3 className="text-sm font-semibold">Set up your first branch geofence</h3>
                  <p className="text-xs text-muted-foreground">
                    No branch location exists yet. Add your store location below to configure the geofence radius, map pin, welcome message, and evaluator right here.
                  </p>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="grid gap-1">
                    <Label className="text-xs">Branch / store name</Label>
                    <Input
                      maxLength={120}
                      placeholder="Main location"
                      value={quickBranch.name}
                      onChange={(e) => setQuickBranch({ ...quickBranch, name: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">City (optional)</Label>
                    <Input
                      maxLength={80}
                      placeholder="e.g. Kurnool"
                      value={quickBranch.city}
                      onChange={(e) => setQuickBranch({ ...quickBranch, city: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="fg-qb-radius" className="text-xs">Geofence radius</Label>
                    <select
                      id="fg-qb-radius"
                      className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                      value={quickBranch.radiusMeters}
                      onChange={(e) =>
                        setQuickBranch({ ...quickBranch, radiusMeters: Number(e.target.value) })
                      }
                    >
                      {RADIUS_PRESETS.map((r) => (
                        <option key={r} value={r}>
                          Radius: {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-1 md:col-span-2">
                    <Label className="text-xs">Street address (optional)</Label>
                    <Input
                      maxLength={240}
                      placeholder="Landmark or street address"
                      value={quickBranch.address}
                      onChange={(e) => setQuickBranch({ ...quickBranch, address: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">Max alerts / week (1–7)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={7}
                      value={quickBranch.maxAlertsPerWeek}
                      onChange={(e) =>
                        setQuickBranch({
                          ...quickBranch,
                          maxAlertsPerWeek: Math.min(7, Math.max(1, Number(e.target.value) || 1)),
                        })
                      }
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">Latitude</Label>
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Latitude"
                      value={quickBranch.latitude}
                      onChange={(e) => setQuickBranch({ ...quickBranch, latitude: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label className="text-xs">Longitude</Label>
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Longitude"
                      value={quickBranch.longitude}
                      onChange={(e) => setQuickBranch({ ...quickBranch, longitude: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="fg-qb-scope" className="text-xs">Loyalty scope</Label>
                    <select
                      id="fg-qb-scope"
                      className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                      value={quickBranch.loyaltyScope}
                      onChange={(e) =>
                        setQuickBranch({
                          ...quickBranch,
                          loyaltyScope: e.target.value as "shared" | "branch_only",
                        })
                      }
                    >
                      <option value="shared">Shared across all branches</option>
                      <option value="branch_only">Restricted to this branch</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="min-w-[180px] flex-1">
                    <BusinessLocationSearch
                      search={(query) => locateFn({ data: { mode: "search", query } })}
                      reverse={(latitude, longitude) =>
                        locateFn({ data: { mode: "reverse", latitude, longitude } })
                      }
                      onSelect={(loc) => {
                        setQuickBranch((prev) => ({
                          ...prev,
                          latitude: loc.latitude.toFixed(6),
                          longitude: loc.longitude.toFixed(6),
                        }));
                        toast.success(`Location set: ${loc.label}`);
                      }}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={gpsBusy}
                    onClick={() =>
                      captureBrowserGps((lat, lng) =>
                        setQuickBranch((prev) => ({ ...prev, latitude: lat, longitude: lng })),
                      )
                    }
                  >
                    {gpsBusy ? <Loader2 className="animate-spin" /> : <LocateFixed />}
                    Use current GPS
                  </Button>
                </div>
                <GeofenceRadiusMap
                  latitude={parseCoord(quickBranch.latitude, -90, 90)}
                  longitude={parseCoord(quickBranch.longitude, -180, 180)}
                  radiusMeters={quickBranch.radiusMeters}
                  onPick={(lat, lng) =>
                    setQuickBranch((prev) => ({
                      ...prev,
                      latitude: lat.toFixed(6),
                      longitude: lng.toFixed(6),
                    }))
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                    <span>Proximity active</span>
                    <Switch
                      checked={quickBranch.proximityEnabled}
                      onCheckedChange={(c) => setQuickBranch({ ...quickBranch, proximityEnabled: c })}
                    />
                  </label>
                  <Button
                    variant="hero"
                    disabled={busy || !quickBranch.name.trim()}
                    onClick={() => {
                      const hasLat = quickBranch.latitude.trim() !== "";
                      const hasLng = quickBranch.longitude.trim() !== "";
                      const latNum = parseCoord(quickBranch.latitude, -90, 90);
                      const lngNum = parseCoord(quickBranch.longitude, -180, 180);
                      if (hasLat !== hasLng || (hasLat && (latNum === null || lngNum === null))) {
                        toast.error("Enter valid latitude and longitude, or pick the location on the map.");
                        return;
                      }
                      void run(
                        () =>
                          createBranchFn({
                            data: {
                              businessId,
                              name: quickBranch.name.trim(),
                              city: quickBranch.city.trim(),
                              address: quickBranch.address.trim(),
                              radiusMeters: quickBranch.radiusMeters,
                              proximityEnabled: quickBranch.proximityEnabled,
                              welcomeTitle: quickBranch.welcomeTitle.trim() || "Welcome! You are nearby",
                              welcomeMessage:
                                quickBranch.welcomeMessage.trim() ||
                                "Visit us today and enjoy your loyalty benefits.",
                              loyaltyScope: quickBranch.loyaltyScope,
                              maxAlertsPerWeek: quickBranch.maxAlertsPerWeek,
                              latitude: latNum,
                              longitude: lngNum,
                            },
                          }).then(() => {
                            void qc.invalidateQueries({ queryKey: ["loyalty-counter-terminals", businessId] });
                            void qc.invalidateQueries({ queryKey: ["unified-wallets", businessId] });
                          }),
                        "Branch & geofence zone created!",
                      );
                    }}
                  >
                    <Plus className="size-4" /> Create branch &amp; save geofence
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mb-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No branch locations are configured yet. Ask a business owner or manager to add a branch location to enable geofences.
              </p>
            )
          )}

          {branches.length > 0 && (
            <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {branches.map((b) => {
                const z = zones.find((x) => x.branch_id === b.id);
                const rawRad = Number(z?.radius_meters ?? b.geofence_m ?? 500);
                const rad = premises ? Math.min(rawRad, premises.radiusMeters) : rawRad;
                const coordsOk = premises?.configured ?? hasValidCoords(b.latitude, b.longitude);
                return (
                  <div
                    key={b.id}
                    className="grid gap-1 rounded-xl border border-border bg-card p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-foreground">{b.name}</span>
                      <Badge variant={z?.proximity_enabled !== false ? "default" : "outline"}>
                        {z?.proximity_enabled !== false ? "Active" : "Paused"}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground tabular-nums">
                      Effective radius: {rad >= 1000 ? `${rad / 1000} km` : `${rad} m`} ·{" "}
                      {coordsOk ? "Business Setup pin ready" : "Needs Business Setup pin"}
                    </p>
                    <p className="text-muted-foreground">
                      {z?.loyalty_scope === "branch_only" ? "Branch only" : "Shared loyalty"} · Max{" "}
                      {z?.max_alerts_per_week ?? 2} alerts/wk
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {canWrite && branches.length > 0 && (
            <div className="mb-5 grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="grid gap-1">
                  <Label htmlFor="fg-zone-branch" className="text-xs">Branch</Label>
                  <select
                    id="fg-zone-branch"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={branches.some((b) => b.id === zoneForm.branchId) ? zoneForm.branchId : (branches[0]?.id ?? "")}
                    onChange={(e) => hydrateZoneForBranch(e.target.value)}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="fg-zone-radius" className="text-xs">Geofence radius</Label>
                  <select
                    id="fg-zone-radius"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={zoneForm.radiusMeters}
                    onChange={(e) =>
                      setZoneForm({ ...zoneForm, radiusMeters: Number(e.target.value) })
                    }
                  >
                    {RADIUS_PRESETS.map((r) => (
                      <option key={r} value={r}>
                        Radius: {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="fg-zone-scope" className="text-xs">Loyalty scope</Label>
                  <select
                    id="fg-zone-scope"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={zoneForm.loyaltyScope}
                    onChange={(e) =>
                      setZoneForm({
                        ...zoneForm,
                        loyaltyScope: e.target.value as "shared" | "branch_only",
                      })
                    }
                  >
                    <option value="shared">Shared across all branches</option>
                    <option value="branch_only">Restricted to this branch</option>
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Latitude</Label>
                  <Input
                    type="number"
                    step="0.000001"
                    placeholder="Latitude"
                    value={zoneForm.latitude}
                    onChange={(e) => setZoneForm({ ...zoneForm, latitude: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Longitude</Label>
                  <Input
                    type="number"
                    step="0.000001"
                    placeholder="Longitude"
                    value={zoneForm.longitude}
                    onChange={(e) => setZoneForm({ ...zoneForm, longitude: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Max alerts / week (1–7)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={7}
                    value={zoneForm.maxAlertsPerWeek}
                    onChange={(e) =>
                      setZoneForm({
                        ...zoneForm,
                        maxAlertsPerWeek: Math.min(7, Math.max(1, Number(e.target.value) || 1)),
                      })
                    }
                  />
                </div>
                <div className="grid gap-1">
                  <Label className="text-xs">Welcome title</Label>
                  <Input
                    placeholder="Welcome! You are nearby"
                    value={zoneForm.welcomeTitle}
                    onChange={(e) => setZoneForm({ ...zoneForm, welcomeTitle: e.target.value })}
                  />
                </div>
                <div className="grid gap-1 md:col-span-2">
                  <Label className="text-xs">Welcome message</Label>
                  <Input
                    placeholder="Visit us today and enjoy your loyalty benefits."
                    value={zoneForm.welcomeMessage}
                    onChange={(e) => setZoneForm({ ...zoneForm, welcomeMessage: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid gap-1.5">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="min-w-[180px] flex-1">
                    <BusinessLocationSearch
                      search={(query) => locateFn({ data: { mode: "search", query } })}
                      reverse={(latitude, longitude) =>
                        locateFn({ data: { mode: "reverse", latitude, longitude } })
                      }
                      onSelect={(loc) => {
                        setZoneForm((prev) => ({
                          ...prev,
                          latitude: loc.latitude.toFixed(6),
                          longitude: loc.longitude.toFixed(6),
                        }));
                        toast.success(`Location set: ${loc.label}`);
                      }}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={gpsBusy}
                    onClick={() =>
                      captureBrowserGps((lat, lng) =>
                        setZoneForm((prev) => ({ ...prev, latitude: lat, longitude: lng })),
                      )
                    }
                  >
                    {gpsBusy ? <Loader2 className="animate-spin" /> : <LocateFixed />}
                    Use current GPS
                  </Button>
                </div>
                {!hasValidCoords(zoneForm.latitude, zoneForm.longitude) && (
                  <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
                    Branch coordinates aren&apos;t saved yet. Search an address, click <strong>Use current GPS</strong>, or click the map below, then press <strong>Save zone</strong>.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Click the map or drag the pin to set the branch geofence centre.</span>
                  <span className="tabular-nums">
                    Active radius:{" "}
                    {zoneForm.radiusMeters >= 1000
                      ? `${zoneForm.radiusMeters / 1000} km`
                      : `${zoneForm.radiusMeters} m`}
                  </span>
                </div>
                <GeofenceRadiusMap
                  latitude={parseCoord(zoneForm.latitude, -90, 90)}
                  longitude={parseCoord(zoneForm.longitude, -180, 180)}
                  radiusMeters={zoneForm.radiusMeters}
                  onPick={(lat, lng) =>
                    setZoneForm((prev) => ({
                      ...prev,
                      latitude: lat.toFixed(6),
                      longitude: lng.toFixed(6),
                    }))
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-xs">
                  <span>Proximity active</span>
                  <Switch
                    checked={zoneForm.proximityEnabled}
                    onCheckedChange={(c) => setZoneForm({ ...zoneForm, proximityEnabled: c })}
                  />
                </label>
                <Button
                  variant="hero"
                  className="w-fit"
                  disabled={busy}
                  onClick={() => {
                    const hasLatInput = zoneForm.latitude.trim() !== "";
                    const hasLngInput = zoneForm.longitude.trim() !== "";
                    const latNum = parseCoord(zoneForm.latitude, -90, 90);
                    const lngNum = parseCoord(zoneForm.longitude, -180, 180);
                    if (hasLatInput !== hasLngInput || (hasLatInput && (latNum === null || lngNum === null))) {
                      toast.error(
                        "Enter a valid latitude (-90 to 90) and longitude (-180 to 180), or pick the location on the map.",
                      );
                      return;
                    }
                    void run(
                      () =>
                        saveZoneFn({
                          data: {
                            businessId,
                            branchId: zoneForm.branchId || branches[0]?.id || "",
                            proximityEnabled: zoneForm.proximityEnabled,
                            radiusMeters: zoneForm.radiusMeters,
                            welcomeTitle:
                              zoneForm.welcomeTitle.trim() || "Welcome! You are nearby",
                            welcomeMessage:
                              zoneForm.welcomeMessage.trim() ||
                              "Visit us today and enjoy your loyalty benefits.",
                            loyaltyScope: zoneForm.loyaltyScope,
                            maxAlertsPerWeek: Math.min(
                              7,
                              Math.max(1, Number(zoneForm.maxAlertsPerWeek) || 2),
                            ),
                            latitude: latNum,
                            longitude: lngNum,
                          },
                        }).then(() => undefined),
                      "Branch geofence zone saved!",
                    );
                  }}
                >
                  Save zone
                </Button>
              </div>
            </div>
          )}

          {branches.length > 0 && (
            <div className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {walletFilterBar && <div className="sm:col-span-2 lg:col-span-3 xl:col-span-4">{walletFilterBar}</div>}
              <select
                aria-label="Test geofence branch"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
                value={branches.some((b) => b.id === geoSim.branchId) ? geoSim.branchId : (branches[0]?.id ?? "")}
                onChange={(e) => hydrateGeoSimForBranch(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Test geofence customer"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
                value={selectableCustomers.some((c) => c.id === geoSim.customerId) ? geoSim.customerId : ""}
                onChange={(e) => setGeoSim({ ...geoSim, customerId: e.target.value })}
              >
                <option value="">Any / anonymous</option>
                {selectableCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {customerLabel(c)}
                  </option>
                ))}
              </select>
              <Input
                type="number"
                step="0.000001"
                placeholder="Latitude"
                value={geoSim.lat}
                onChange={(e) => setGeoSim({ ...geoSim, lat: e.target.value })}
              />
              <Input
                type="number"
                step="0.000001"
                placeholder="Longitude"
                value={geoSim.lng}
                onChange={(e) => setGeoSim({ ...geoSim, lng: e.target.value })}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  const latNum = parseCoord(geoSim.lat, -90, 90);
                  const lngNum = parseCoord(geoSim.lng, -180, 180);
                  if (latNum === null || lngNum === null) {
                    toast.error(
                      "Enter valid test coordinates (latitude -90 to 90, longitude -180 to 180), or click Use Business Setup pin / Use my GPS.",
                    );
                    return;
                  }
                  void run(() =>
                    geoTestFn({
                      data: {
                        businessId,
                        branchId: geoSim.branchId || branches[0]?.id || "",
                        customerId: geoSim.customerId || null,
                        lat: latNum,
                        lng: lngNum,
                        source: "manual_test",
                        sendIfEligible: geoSim.sendIfEligible,
                      },
                    }).then((r) => {
                      setGeoResult(r);
                    }),
                  );
                }}
              >
                Test geofence gate
              </Button>
              <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-5">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={geoSim.sendIfEligible}
                    onChange={(e) => setGeoSim({ ...geoSim, sendIfEligible: e.target.checked })}
                  />
                  Send alert on a consented &amp; configured channel if eligible
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (!premises?.configured || !hasValidCoords(premises.latitude, premises.longitude)) {
                        toast.error("Pin your Business Setup location premises coordinates first.");
                        return;
                      }
                      setGeoSim((prev) => ({
                        ...prev,
                        lat: String(premises.latitude),
                        lng: String(premises.longitude),
                      }));
                    }}
                  >
                    <MapPin className="size-3.5" /> Use Business Setup pin
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={gpsBusy}
                    onClick={() =>
                      captureBrowserGps((lat, lng) =>
                        setGeoSim((prev) => ({ ...prev, lat, lng })),
                      )
                    }
                  >
                    <LocateFixed className="size-3.5" /> Use my GPS
                  </Button>
                </div>
              </div>
              {geoResult && (
                <p className="md:col-span-5 text-xs font-medium">
                  Distance: <span className="tabular-nums">{geoResult.distanceMeters}m</span> (zone{" "}
                  {geoResult.radiusMeters}m) → Decision:{" "}
                  <Badge variant={geoResult.decision === "eligible" ? "default" : "secondary"}>
                    {geoResult.decision}
                  </Badge>
                  {geoResult.isDuplicate && (
                    <span className="ml-2 text-muted-foreground">(duplicate within 6h)</span>
                  )}
                  {geoResult.alertDispatched && (
                    <span className="ml-2 text-muted-foreground">
                      · Alert: {geoResult.alertDispatched.channel} (
                      {geoResult.alertDispatched.status})
                    </span>
                  )}
                </p>
              )}
            </div>
          )}

          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Recent geofence evaluations
              </h3>
              <AdvancedLogControls
                title="Geofence Evaluation Logs"
                rowCount={(d?.geofenceEvents ?? []).length}
                canClear={canWrite}
                busy={busy}
                supportsSuppressed
                live={live}
                onToggleLive={() => setLive((v) => !v)}
                onRefresh={() => void q.refetch()}
                isRefreshing={q.isFetching}
                onExportCsv={() =>
                  downloadCsvFile(
                    `geofence-logs-${businessId}.csv`,
                    ["Occurred", "Source", "Distance (m)", "Decision"],
                    (d?.geofenceEvents ?? []).map((ev) => [
                      ev.occurred_at,
                      ev.source,
                      ev.distance_meters,
                      ev.decision,
                    ]),
                  )
                }
                onClear={async ({ mode, olderThanDays }) => {
                  const res = await clearLogsFn({
                    data: {
                      businessId,
                      logType: "geofence",
                      mode,
                      ...(olderThanDays !== undefined ? { olderThanDays } : {}),
                    },
                  });
                  toast.success(`Cleared ${res.deleted} geofence evaluation log row(s)`);
                  emitLiveSync({ businessId, domains: ["logs", "admin"] });
                  await q.refetch();
                }}
                onForceDelete={
                  isMaster
                    ? async ({ confirmPhrase, reason }) => {
                        const res = await forceBizLogFn({
                          data: {
                            businessId,
                            logType: "geofence_events",
                            confirmPhrase,
                            reason,
                          },
                        });
                        toast.success(`Force deleted ${res.deleted} geofence log row(s)`);
                        emitLiveSync({ businessId, domains: ["logs", "admin"] });
                        await q.refetch();
                      }
                    : undefined
                }
              />
            </div>
            {(d?.geofenceEvents ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                No geofence evaluations recorded yet. Run a test above to verify distance, consent, and quiet-hour gates.
              </p>
            ) : (
              <ul className="divide-y divide-border text-xs">
                {(d?.geofenceEvents ?? []).slice(0, 10).map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between py-2">
                    <span>
                      {ev.source} · {ev.distance_meters}m away
                    </span>
                    <Badge variant={ev.decision === "eligible" ? "default" : "outline"}>
                      {ev.decision}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 4: FESTIVALS & OCCASIONS */}
      {tab === "occasions" && (
        <SectionCard
          title="Special Occasion & Indian Festival Calendar"
          description="Editable festival and occasion wishes respecting customer festival opt-in preferences."
          actions={
            canWrite ? (
              <Button
                size="sm"
                variant="hero"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    seedOccFn({ data: { businessId } }).then((r) => {
                      toast.success(`Added ${r.added} Indian festival occasion(s)!`);
                    }),
                  )
                }
              >
                <Plus /> Load Indian festivals
              </Button>
            ) : undefined
          }
        >
          <div className="grid gap-2 md:grid-cols-2">
            {(d?.occasions ?? []).map((o) => (
              <article
                key={o.id}
                className="rounded-xl border border-border bg-surface-alt/60 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-sm">{o.name}</p>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="tabular-nums text-[11px]">
                      {String(o.day).padStart(2, "0")}/{String(o.month).padStart(2, "0")}
                    </Badge>
                    {canWrite && (
                      <>
                        <Switch
                          aria-label={`Toggle ${o.name}`}
                          checked={o.enabled !== false}
                          onCheckedChange={(enabled) =>
                            void run(
                              () => toggleOccFn({ data: { businessId, id: o.id, enabled } }).then(() => undefined),
                              enabled ? "Occasion enabled" : "Occasion paused",
                            )
                          }
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7 text-destructive hover:text-destructive"
                          aria-label={`Delete ${o.name}`}
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Delete occasion “${o.name}”?`)) return;
                            void run(
                              () => deleteOccFn({ data: { businessId, id: o.id } }).then(() => undefined),
                              "Occasion deleted",
                            );
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{o.message_template}</p>
                {o.reward_offer && (
                  <p className="mt-1 text-xs font-medium text-primary">Offer: {o.reward_offer}</p>
                )}
              </article>
            ))}
          </div>
          {(d?.occasions ?? []).length === 0 && (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Click &ldquo;Load Indian festivals&rdquo; to populate the editable occasion calendar.
            </p>
          )}
        </SectionCard>
      )}

      {/* TAB 5: SEGMENTS */}
      {tab === "segments" && (
        <SectionCard
          title="Dynamic Customer Segments"
          description="Build reusable multi-condition targeting audiences for retention and footfall campaigns."
        >
          {canWrite && (
            <div className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-alt/70 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              <Input
                placeholder="Segment name"
                value={segForm.name}
                onChange={(e) => setSegForm({ ...segForm, name: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Min visits"
                value={segForm.minVisits}
                onChange={(e) => setSegForm({ ...segForm, minVisits: e.target.value })}
              />
              <Input
                type="number"
                placeholder="Inactive days"
                value={segForm.inactiveDays}
                onChange={(e) => setSegForm({ ...segForm, inactiveDays: e.target.value })}
              />
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={segForm.optedInOnly}
                  onChange={(e) => setSegForm({ ...segForm, optedInOnly: e.target.checked })}
                />{" "}
                Opted-in only
              </label>
              <Button
                variant="hero"
                disabled={busy || !segForm.name.trim()}
                onClick={() =>
                  void run(
                    () =>
                      segFn({
                        data: {
                          businessId,
                          name: segForm.name.trim(),
                          minVisits: segForm.minVisits ? Number(segForm.minVisits) : null,
                          inactiveDays: segForm.inactiveDays ? Number(segForm.inactiveDays) : null,
                          optedInOnly: segForm.optedInOnly,
                        },
                      }).then(() => undefined),
                    "Segment saved!",
                  )
                }
              >
                Save segment
              </Button>
            </div>
          )}
          <div className="grid gap-2 md:grid-cols-3">
            {(d?.segments ?? []).map((s) => {
              const rules = (s.rules ?? {}) as Record<string, unknown>;
              const parts: string[] = [];
              if (rules["minVisits"] !== undefined && rules["minVisits"] !== null) {
                parts.push(`Min ${String(rules["minVisits"])} visits`);
              }
              if (rules["inactiveDays"] !== undefined && rules["inactiveDays"] !== null) {
                parts.push(`Inactive ${String(rules["inactiveDays"])}d`);
              }
              if (rules["optedInOnly"]) parts.push("Opted-in only");
              return (
                <article key={s.id} className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-card p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold">{s.name}</p>
                    {canWrite && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 shrink-0 text-destructive hover:text-destructive"
                        aria-label={`Delete segment ${s.name}`}
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(`Delete segment “${s.name}”?`)) return;
                          void run(
                            () => deleteSegFn({ data: { businessId, id: s.id } }).then(() => undefined),
                            "Segment deleted",
                          );
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {parts.length > 0 ? (
                      parts.map((pt) => (
                        <Badge key={pt} variant="outline" className="text-[11px]">
                          {pt}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-muted-foreground">All customers</span>
                    )}
                  </div>
                </article>
              );
            })}
            {(d?.segments ?? []).length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground md:col-span-3">
                No segments created yet. Add one above to target VIP or lapsed customers.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 6: VERIFIED VISITS */}
      {tab === "visits" && (
        <SectionCard
          title="Verified Physical Store Visits"
          description="Every check-in records verification method, branch, staff member, and optional campaign/purchase attribution."
        >
          {canWrite && (
            <div className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-border bg-surface-alt/70 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {walletFilterBar && <div className="sm:col-span-2 lg:col-span-3 xl:col-span-4">{walletFilterBar}</div>}
              <select
                aria-label="Visit customer"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
                value={selectableCustomers.some((c) => c.id === visitForm.customerId) ? visitForm.customerId : ""}
                onChange={(e) => setVisitForm({ ...visitForm, customerId: e.target.value })}
              >
                <option value="">Walk-in guest</option>
                {selectableCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {customerLabel(c)}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Guest name"
                value={visitForm.customerName}
                onChange={(e) => setVisitForm({ ...visitForm, customerName: e.target.value })}
              />
              <select
                aria-label="Visit branch"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
                value={branches.some((b) => b.id === visitForm.branchId) ? visitForm.branchId : ""}
                onChange={(e) => setVisitForm({ ...visitForm, branchId: e.target.value })}
              >
                <option value="">Main store</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Campaign attribution"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                value={campaigns.some((c) => c.id === visitForm.campaignId) ? visitForm.campaignId : ""}
                onChange={(e) => setVisitForm({ ...visitForm, campaignId: e.target.value })}
              >
                <option value="">No campaign</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Verification method"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                value={visitForm.verificationMethod}
                onChange={(e) =>
                  setVisitForm({
                    ...visitForm,
                    verificationMethod: e.target.value as
                      | "staff_scan"
                      | "customer_qr"
                      | "staff_assisted"
                      | "appointment"
                      | "pos_verified",
                  })
                }
              >
                <option value="staff_scan">Staff QR scan</option>
                <option value="customer_qr">Customer QR scan</option>
                <option value="staff_assisted">Staff check-in</option>
                <option value="appointment">Appointment</option>
                <option value="pos_verified">POS verified</option>
              </select>
              <Input
                type="number"
                placeholder="Bill amount ₹"
                value={visitForm.purchaseAmount}
                onChange={(e) => setVisitForm({ ...visitForm, purchaseAmount: e.target.value })}
              />
              <Button
                variant="hero"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      visitFn({
                        data: {
                          businessId,
                          branchId: visitForm.branchId || null,
                          customerId: visitForm.customerId || null,
                          customerName: visitForm.customerName.trim(),
                          verificationMethod: visitForm.verificationMethod,
                          campaignId: visitForm.campaignId || null,
                          purchaseAmount: visitForm.purchaseAmount
                            ? Number(visitForm.purchaseAmount)
                            : null,
                        },
                      }).then(() =>
                        setVisitForm({ ...visitForm, customerName: "", purchaseAmount: "" }),
                      ),
                    "Verified visit logged!",
                  )
                }
              >
                <CheckCircle2 className="size-3.5" /> Check in
              </Button>
            </div>
          )}
          {(d?.visits ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No verified store visits logged yet.
            </p>
          ) : (
            <ul className="divide-y divide-border text-xs">
              {(d?.visits ?? []).slice(0, 15).map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <strong>{v.customer_name || "Guest"}</strong> ·{" "}
                    {v.verification_method.replace(/_/g, " ")}{" "}
                    {v.purchase_amount ? `· ${bizLocale.format(Number(v.purchase_amount))}` : ""}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-muted-foreground">
                      {new Date(v.visited_at).toLocaleString()}
                    </span>
                    {canWrite && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-destructive hover:text-destructive"
                        aria-label="Delete visit"
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm("Remove this verified visit record?")) return;
                          void run(
                            () => deleteVisitFn({ data: { businessId, id: v.id } }).then(() => undefined),
                            "Visit removed",
                          );
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {/* TAB 7: AUTOMATION RULES */}
      {tab === "automations" && (
        <SectionCard
          title="Event-Based Retention Automation Rules"
          description="Configure automated journeys (welcome, first visit, inactive win-back, birthday, anniversary, reward expiry, geofence entry)."
        >
          {canWrite && (
            <div className="mb-4 grid gap-2 rounded-xl border border-border bg-surface-alt/70 p-4 md:grid-cols-4">
              <Input
                placeholder="Rule name"
                value={ruleForm.name}
                onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
              />
              <select
                aria-label="Automation trigger"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                value={ruleForm.triggerKey}
                onChange={(e) =>
                  setRuleForm({
                    ...ruleForm,
                    triggerKey: e.target.value as typeof ruleForm.triggerKey,
                  })
                }
              >
                <option value="enrolled">Customer enrolled</option>
                <option value="first_visit">First visit</option>
                <option value="repeat_visit">Repeat visit</option>
                <option value="reward_unlocked">Reward unlocked</option>
                <option value="reward_expiring">Reward expiring</option>
                <option value="birthday">Birthday approaching</option>
                <option value="anniversary">Anniversary approaching</option>
                <option value="inactive">Customer inactive</option>
                <option value="membership_expiring">Membership expiring</option>
                <option value="geofence_entry">Geofence entry</option>
                <option value="referral_converted">Referral converted</option>
              </select>
              <select
                aria-label="Automation action"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                value={ruleForm.actionType}
                onChange={(e) =>
                  setRuleForm({
                    ...ruleForm,
                    actionType: e.target.value as typeof ruleForm.actionType,
                  })
                }
              >
                <option value="send_in_app">Send in-app notification</option>
                <option value="send_email">Send email</option>
                <option value="send_sms">Send SMS (when connected)</option>
                <option value="send_whatsapp">Send WhatsApp (when connected)</option>
                <option value="issue_points">Issue bonus points</option>
                <option value="issue_stamps">Issue bonus stamps</option>
              </select>
              <Button
                variant="hero"
                disabled={busy || !ruleForm.name.trim()}
                onClick={() =>
                  void run(
                    () =>
                      ruleFn({
                        data: {
                          businessId,
                          name: ruleForm.name.trim(),
                          triggerKey: ruleForm.triggerKey,
                          inactiveDays:
                            ruleForm.triggerKey === "inactive"
                              ? Number(ruleForm.inactiveDays) || 30
                              : null,
                          actionType: ruleForm.actionType,
                          message: ruleForm.message,
                        },
                      }).then(() => undefined),
                    "Automation rule created!",
                  )
                }
              >
                <Activity className="size-3.5" /> Add rule
              </Button>
              {ruleForm.triggerKey === "inactive" && (
                <div className="grid gap-1">
                  <Label className="text-xs">Inactive after (days)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={365}
                    value={ruleForm.inactiveDays}
                    onChange={(e) => setRuleForm({ ...ruleForm, inactiveDays: e.target.value })}
                  />
                </div>
              )}
              <div className={ruleForm.triggerKey === "inactive" ? "grid gap-1 md:col-span-3" : "grid gap-1 md:col-span-4"}>
                <Label className="text-xs">Message template</Label>
                <Input
                  maxLength={400}
                  placeholder="We miss seeing you! Visit us for a special perk."
                  value={ruleForm.message}
                  onChange={(e) => setRuleForm({ ...ruleForm, message: e.target.value })}
                />
              </div>
            </div>
          )}
          <div className="grid gap-2">
            {(d?.automationRules ?? []).map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{r.name}</p>
                  <p className="text-muted-foreground">
                    When: {r.trigger_key.replace(/_/g, " ")} → {r.action_type.replace(/_/g, " ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={r.enabled ? "default" : "secondary"}>
                    {r.enabled ? "Active" : "Off"}
                  </Badge>
                  {canWrite && (
                    <>
                      <Switch
                        aria-label={`Toggle rule ${r.name}`}
                        checked={r.enabled}
                        onCheckedChange={(enabled) =>
                          void run(
                            () => toggleRuleFn({ data: { businessId, id: r.id, enabled } }).then(() => undefined),
                            enabled ? "Rule activated" : "Rule paused",
                          )
                        }
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-destructive hover:text-destructive"
                        aria-label={`Delete rule ${r.name}`}
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(`Delete automation rule “${r.name}”?`)) return;
                          void run(
                            () => deleteRuleFn({ data: { businessId, id: r.id } }).then(() => undefined),
                            "Automation rule deleted",
                          );
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {(d?.automationRules ?? []).length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No automation rules yet. Add one above to automate win-back, birthday, or geofence journeys.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* TAB 8: CONSENT & NOTIFICATION CHANNELS */}
      {tab === "consent" && d && (
        <div className="grid gap-4">
          <SectionCard
            title="Channel & Wallet Integration Status"
            description="Missing external providers or Wallet credentials never block core web loyalty operations."
          >
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              {Object.entries(d.channels).map(([ch, info]) => (
                <div
                  key={ch}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface-alt/60 p-3 text-xs"
                >
                  <span className="font-medium">{CHANNEL_LABELS[ch] ?? ch.replace(/_/g, " ")}</span>
                  <Badge variant={info.configured ? "default" : "outline"}>
                    {info.configured ? "Ready" : "Optional"}
                  </Badge>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Web Push Notifications & Device Controls"
            description="Deliver instant alerts even when the browser tab is closed using the service worker push handler."
          >
            <div className="grid gap-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/60 p-3 text-xs">
                  <span className="font-medium">Server VAPID keys</span>
                  <Badge variant={d.webPush?.configured ? "default" : "outline"}>
                    {d.webPush?.configured ? "Ready" : "Missing keys"}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/60 p-3 text-xs">
                  <span className="font-medium">Active subscriptions</span>
                  <Badge variant="outline" className="tabular-nums">
                    {d.webPush?.activeSubscriptions ?? 0} device(s) ({d.webPush?.linkedCustomerSubs ?? 0} linked · {d.webPush?.ownerDeviceSubs ?? 0} owner)
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/60 p-3 text-xs">
                  <span className="font-medium">Customers opted in to Promo Web Push</span>
                  <Badge variant={d.webPush?.consentedPushCustomers ? "default" : "outline"} className="tabular-nums">
                    {d.webPush?.consentedPushCustomers ?? 0} customer(s)
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-alt/60 p-3 text-xs">
                  <span className="font-medium">This browser</span>
                  <Badge variant={pushSubscribed ? "default" : "outline"}>
                    {pushSubscribed ? "Subscribed" : "Not enabled"}
                  </Badge>
                </div>
              </div>
              {canWrite && (
                <div className="grid gap-2">
                  {walletFilterBar}
                  <div className="flex flex-wrap items-end gap-2">
                  {customers.length > 0 && (
                    <div className="grid min-w-[200px] gap-1">
                      <Label htmlFor="fg-push-customer" className="text-xs">Link device to customer (optional)</Label>
                      <select
                        id="fg-push-customer"
                        className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                        value={selectableCustomers.some((c) => c.id === pushTargetCustomerId) ? pushTargetCustomerId : ""}
                        onChange={(e) => setPushTargetCustomerId(e.target.value)}
                      >
                        <option value="">Business device / owner test</option>
                        {selectableCustomers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {customerLabel(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="hero"
                    disabled={pushBusy}
                    onClick={() => void enableBrowserWebPush()}
                  >
                    {pushBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Bell className="size-3.5" />}
                    {pushSubscribed ? "Refresh subscription" : "Enable Web Push"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pushBusy}
                    onClick={() => void triggerTestWebPush()}
                  >
                    <Send className="size-3.5" /> Send test push
                  </Button>
                  {pushSubscribed && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={pushBusy}
                      onClick={() => void disableBrowserWebPush()}
                    >
                      <BellOff className="size-3.5" /> Disable here
                    </Button>
                  )}
                  </div>
                </div>
              )}
              {!pushTargetCustomerId && (
                <p className="text-xs text-muted-foreground">
                  Devices saved as <strong>Business device / owner test</strong> receive <strong>Send test push</strong> and campaign preview bell alerts. Campaign Web Push blasts target customers with <strong>Promo Web Push</strong> consent and a linked browser subscription.
                </p>
              )}
              {!d.webPush?.configured && (
                <p className="alert-clear-warning rounded-lg border px-3 py-2 text-xs font-medium">
                  Set <code className="font-mono">VAPID_PUBLIC_KEY</code>,{" "}
                  <code className="font-mono">VAPID_PRIVATE_KEY</code>, and{" "}
                  <code className="font-mono">VAPID_SUBJECT</code> in the VPS environment (generate via{" "}
                  <code className="font-mono">npx web-push generate-vapid-keys</code>) to enable live push delivery.
                </p>
              )}
              {pushMessage && (
                <p className="text-xs text-muted-foreground" role="status">
                  {pushMessage}
                </p>
              )}
            </div>
          </SectionCard>

          <BrowserPermissionsCard
            {...(canWrite ? { onEnablePushSubscription: enableBrowserWebPush } : {})}
            onLocationCaptured={(lat, lng) => {
              setGeoSim((prev) => ({
                ...prev,
                lat: lat.toFixed(6),
                lng: lng.toFixed(6),
              }));
            }}
          />

          <SectionCard
            title="Customer Consent & Occasion Dates"
            description="Privacy-first explicit opt-in tracking aligned with Indian TRAI & WhatsApp messaging requirements."
          >
            {canWrite && customers.length > 0 && (
              <div className="grid gap-3 rounded-xl border border-border bg-surface-alt/70 p-4">
                {walletFilterBar}
                <div className="grid gap-2 md:grid-cols-3">
                  <select
                    aria-label="Customer for consent"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={selectableCustomers.length === 0 ? "" : selectableCustomers.some((c) => c.id === conForm.customerId) ? conForm.customerId : (selectableCustomers[0]?.id ?? "")}
                    disabled={selectableCustomers.length === 0}
                    onChange={(e) => hydrateConsentForCustomer(e.target.value)}
                  >
                    {selectableCustomers.length === 0 ? (
                      <option value="">No active wallet holders</option>
                    ) : (
                      selectableCustomers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {customerLabel(c)}
                        </option>
                      ))
                    )}
                  </select>
                  <Input
                    type="date"
                    aria-label="Birthday"
                    value={conForm.birthday}
                    onChange={(e) => setConForm({ ...conForm, birthday: e.target.value })}
                  />
                  <Input
                    type="date"
                    aria-label="Anniversary"
                    value={conForm.anniversary}
                    onChange={(e) => setConForm({ ...conForm, anniversary: e.target.value })}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Customer consent channels (explicit opt-in)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        setConForm((prev) => ({
                          ...prev,
                          promoEmail: true,
                          promoSms: true,
                          promoWhatsapp: true,
                          promoPush: true,
                          locationPermission: true,
                          proximityMarketing: true,
                          festivalMessages: true,
                        }))
                      }
                    >
                      Agree all
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        setConForm((prev) => ({
                          ...prev,
                          promoEmail: false,
                          promoSms: false,
                          promoWhatsapp: false,
                          promoPush: false,
                          locationPermission: false,
                          proximityMarketing: false,
                          festivalMessages: false,
                        }))
                      }
                    >
                      Clear all
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoEmail}
                      onChange={(e) => setConForm({ ...conForm, promoEmail: e.target.checked })}
                    />{" "}
                    Promo email
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoSms}
                      onChange={(e) => setConForm({ ...conForm, promoSms: e.target.checked })}
                    />{" "}
                    Promo SMS
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoWhatsapp}
                      onChange={(e) => setConForm({ ...conForm, promoWhatsapp: e.target.checked })}
                    />{" "}
                    Promo WhatsApp
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.promoPush}
                      onChange={(e) => setConForm({ ...conForm, promoPush: e.target.checked })}
                    />{" "}
                    Promo Web Push
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.locationPermission}
                      onChange={(e) =>
                        setConForm({ ...conForm, locationPermission: e.target.checked })
                      }
                    />{" "}
                    Location permission
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.proximityMarketing}
                      onChange={(e) =>
                        setConForm({ ...conForm, proximityMarketing: e.target.checked })
                      }
                    />{" "}
                    Proximity offers
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={conForm.festivalMessages}
                      onChange={(e) =>
                        setConForm({ ...conForm, festivalMessages: e.target.checked })
                      }
                    />{" "}
                    Festival wishes
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="hero"
                    className="w-fit"
                    disabled={busy || selectableCustomers.length === 0 || !conForm.customerId}
                    onClick={() =>
                      void run(
                        () =>
                          consentFn({
                            data: {
                              businessId,
                              ...conForm,
                              customerId: conForm.customerId,
                              birthday: conForm.birthday || null,
                              anniversary: conForm.anniversary || null,
                            },
                          }).then(() => undefined),
                        "Customer consent saved!",
                      )
                    }
                  >
                    Save consent
                  </Button>
                </div>
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Recent notification log
              </h3>
              <AdvancedLogControls
                title="Loyalty Notification Logs"
                rowCount={(d.notifications ?? []).length}
                canClear={canWrite}
                busy={busy}
                supportsSuppressed
                supportsFailed
                live={live}
                onToggleLive={() => setLive((v) => !v)}
                onRefresh={() => void q.refetch()}
                isRefreshing={q.isFetching}
                onExportCsv={() =>
                  downloadCsvFile(
                    `loyalty-notifications-${businessId}.csv`,
                    ["Created", "Channel", "Recipient", "Subject", "Status", "Error"],
                    (d.notifications ?? []).map((n) => [
                      n.created_at,
                      n.channel,
                      n.recipient,
                      n.subject,
                      n.status,
                      n.provider_error ?? "",
                    ]),
                  )
                }
                onClear={async ({ mode, olderThanDays }) => {
                  const res = await clearLogsFn({
                    data: {
                      businessId,
                      logType: "notifications",
                      mode,
                      ...(olderThanDays !== undefined ? { olderThanDays } : {}),
                    },
                  });
                  toast.success(`Cleared ${res.deleted} notification log row(s)`);
                  emitLiveSync({ businessId, domains: ["logs", "admin"] });
                  await q.refetch();
                }}
                onForceDelete={
                  isMaster
                    ? async ({ confirmPhrase, reason }) => {
                        const res = await forceBizLogFn({
                          data: {
                            businessId,
                            logType: "loyalty_notification_log",
                            confirmPhrase,
                            reason,
                          },
                        });
                        toast.success(`Force deleted ${res.deleted} loyalty notification log row(s)`);
                        emitLiveSync({ businessId, domains: ["logs", "admin"] });
                        await q.refetch();
                      }
                    : undefined
                }
              />
            </div>
            {(d.notifications ?? []).length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                No notifications logged yet.
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-border text-xs">
                {(d.notifications ?? []).slice(0, 10).map((n) => (
                  <li key={n.id} className="flex min-w-0 items-center justify-between gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate">
                      <strong>{CHANNEL_LABELS[n.channel] ?? n.channel}</strong> · {n.recipient} · {n.subject}
                    </span>
                    <Badge
                      variant={
                        n.status === "sent" || n.status === "delivered"
                          ? "default"
                          : n.status === "failed"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {n.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
