import { useReviewLinkTracking } from "@/hooks/use-review-link-tracking";
import { recordReviewEvent } from "@/lib/review-tracking.functions";
import type { ReviewTrackingEvent } from "@/lib/review-tracking";
import { businessThemeHeadScripts } from "@/lib/theme";
import { routeBusinessKey } from "@/lib/route-business-key";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import { z } from "zod";
import { createFileRoute, Link, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ArrowUp, ExternalLink, Link2, Lock, MapPin, MessageSquareLock, PenLine, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReviewWriter, type WriterInput } from "@/components/review/ReviewWriter";
import { scrollElementSmart } from "@/components/review/styles/shared";
import { writerDefaults, type WriterOptions } from "@/components/review/ReviewOptions";
import { StarPicker } from "@/components/review/StarPicker";
import { BusinessContact } from "@/components/review/BusinessContact";
import { PhoneAndMaps } from "@/components/review/ReviewPageExtras";
import { BUILT_IN_DEFAULT_PLATFORM, sharePlatformLabel, type PublicPlatformRow, type SharePlatform } from "@/lib/review-platforms";
import { JourneyQuestions } from "@/components/review/JourneyQuestions";
import { LocationPicker } from "@/components/review/LocationPicker";
import { NO_LOCATIONS, applySocial, chosenLocation, initialChoice, locationLine, locationOff, locationParent, needsLocationChoice, pickerMode, resolveLocationPlatforms, type LocationChoice, type PublicLocations } from "@/lib/review-locations";
import { QR_MESSAGES, qrPlace, type QrContext } from "@/lib/review-qr";
import { ReviewDialog, type GeneratedReview, type ReviewStreamRequest } from "@/components/review/ReviewDialog";
import { mayStartNewReview, nextReviewAction, reviewNeedsRecovery, REVIEW_RECOVERY_NOTICE } from "@/lib/review-job";
import { getReviewGeneration } from "@/lib/review-job.functions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getDefaultReviewPlatform, getPublicReviewDestinations, getPublicReviewLocations, getReviewQrContext, getReviewStaff, submitPrivateFeedback } from "@/lib/public.functions";
import {
  getPublicBusinessTheme,
  getPublicOrderReviewContext,
  getPublicQrAvailable,
  getPublicReviewBusiness,
  getPublicReviewConfig,
} from "@/lib/public-review.functions";
import { withQrStaff, type StaffLookup } from "@/lib/staff-review-link";
import { StaffQrCard } from "@/components/review/StaffQrCard";
import { refineReviewDraft, trackEvent } from "@/lib/growth-public.functions";
import { cleanSource } from "@/lib/growth-rules";
import type { RefineAction } from "@/lib/growth-prompts";
import { getBusinessType } from "@/lib/business-types";
import { classificationLabel } from "@/lib/industry-directory";
import {
  DEFAULT_PAGE_DESIGN,
  detectCustomerLanguage,
  resolveActiveStyle,
  reviewDesignCssVars,
  reviewMotionAttrs,
  type ReviewPageDesignConfig,
} from "@/lib/review-page-styles";
import { logoBgStyle, logoFrameClasses, logoImageStyle } from "@/lib/logo-adjust";
import {
  actionsFor,
  checkAnswers,
  checkPrivateFeedback,
  firstActionFor,
  questionsFor,
  stepFor,
  type JourneyAction,
  type StarStep,
} from "@/lib/review-journey";
import { CategoryIcon, ServiceIcon } from "@/components/icons/CategoryIcon";
import { resolveWriterChoice, buildStaffList, businessAvailability, filterServicesForDepartment, filterServicesForGender, filterStaffForGender, reviewDestination, serviceIncludesKids, type AccountStatus, type Gender, type ServiceItem, type SubscriptionStatus } from "@/lib/review-rules";

export const Route = createFileRoute("/r/$businessId")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    src: z.string().max(60).optional(),
    staff: z.string().max(40).optional(),
    order: z.string().uuid().optional(),
    t: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  }),
  loaderDeps: ({ search }) => ({
    staff: search.staff ?? "",
    src: search.src ?? "",
    order: search.order ?? "",
    t: search.t ?? "",
  }),
  loader: async ({ params, deps }) => {
    const key = await routeBusinessKey(params.businessId);
    if (!key) throw notFound();
    // A staff QR (?staff=<code>) is verified on the server for this exact business — never swapped for someone else.
    if (!(await getPublicQrAvailable({ data: { businessId: key, source: deps.src } }))) throw notFound();
    const qrSource = cleanSource(deps.src);
    const [data, qrStaff, destinations, defaultPlatform, locations, qrContext, businessTheme, orderReview] = await Promise.all([
      getPublicReviewBusiness({ data: { id: key } }),
      deps.staff || deps.src
        ? getReviewStaff({ data: { businessId: key, ...(deps.staff ? { code: deps.staff } : {}), ...(deps.src ? { src: deps.src } : {}) } }).catch((): StaffLookup => ({ state: "error" }))
        : Promise.resolve<StaffLookup>({ state: "none" }),
      // Links come from the Review Platforms page; a failed lookup only hides this extra section.
      getPublicReviewDestinations({ data: { businessId: key } }).catch((): PublicPlatformRow[] => []),
      getDefaultReviewPlatform().catch(() => BUILT_IN_DEFAULT_PLATFORM),
      // No locations set up, or a failed lookup, keeps the page exactly as it was before locations existed.
      getPublicReviewLocations({ data: { businessId: key } }).catch((): PublicLocations => NO_LOCATIONS),
      // Which location this QR belongs to. A failed check must not silently fall back to "any location", so it is not caught.
      qrSource ? getReviewQrContext({ data: { businessId: key, src: qrSource } }) : Promise.resolve<QrContext | null>(null),
      // Preload owner/admin theme during SSR so the page paints the right palette and light/dark mode on frame 0.
      getPublicBusinessTheme({ data: { id: key } }).catch(() => null),
      // Only load verified order context when opened from a post-order review link (?order=<uuid>&t=<hmac>).
      deps.order && deps.t
        ? getPublicOrderReviewContext({ data: { businessId: key, orderId: deps.order, token: deps.t } }).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (!data.business) throw notFound();
    return { ...data, qrStaff, destinations: destinations as PublicPlatformRow[], defaultPlatform, locations, qrContext, businessTheme, orderReview };
  },
  head: ({ loaderData }) => {
    const b = loaderData?.business;
    const title = b?.name ? `Review ${b.name} — ${b.location}` : "Leave a review";
    const desc = b?.name
      ? `Tell us how your visit to ${b.name} went. It takes 10 seconds.`
      : "Share your experience in 10 seconds.";
    const meta = [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ];
    if (b?.logo_url?.startsWith("https://")) {
      meta.push({ property: "og:image", content: b.logo_url }, { name: "twitter:image", content: b.logo_url });
    }
    return { meta, scripts: businessThemeHeadScripts(loaderData?.businessTheme) };
  },
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-bold">Review page not found</h1>
        <p className="mt-2 text-muted-foreground">Please check the QR code or link and try again.</p>
        <PlatformSupportCta />
      </div>
    </div>
  ),
  component: ReviewEntry,
});

// A QR that belongs to one location only ever opens that location. When it can't be used the visit stops here.
function ReviewEntry() {
  const { qrContext, locations } = Route.useLoaderData();
  if (qrPlace(qrContext, locations).blocked) {
    const msg = QR_MESSAGES.location_unavailable;
    return (
      <div className="grid min-h-screen place-items-center px-4 text-center">
        <div>
          <h1 className="text-2xl font-bold">{msg.title}</h1>
          <p className="mt-2 text-muted-foreground">{msg.text}</p>
          <PlatformSupportCta />
        </div>
      </div>
    );
  }
  return <ReviewPage />;
}

function safeSessionGet(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function safeSessionSet(key: string, value: string): void {
  try { sessionStorage.setItem(key, value); } catch { /* storage unavailable */ }
}
function safeSessionRemove(key: string): void {
  try { sessionStorage.removeItem(key); } catch { /* storage unavailable */ }
}
function safeSessionJson<T>(key: string, fallback: T): T {
  const raw = safeSessionGet(key);
  if (raw === null) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function ReviewPage() {
  const { business: b, team, services, checklist, settings, journey, qrStaff, destinations, defaultPlatform, locations, qrContext, businessTheme, orderReview } = Route.useLoaderData();
  const routeSearch = Route.useSearch();
  const qrLocked = qrPlace(qrContext, locations).locked;
  useBusinessPageTheme(Route.useParams().businessId, businessTheme);
  const scanned = qrStaff.state === "ok" ? qrStaff.staff : null;
  if (!b) throw new Error("Business not found");
  const business = b;
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const fetchPublicConfig = useServerFn(getPublicReviewConfig);
  const publicConfigQ = useQuery({
    queryKey: ["public-review-config", business.id],
    queryFn: () => fetchPublicConfig({ data: { id: business.id } }),
    staleTime: 60_000,
  });
  const lastConfigVersionRef = useRef<string | null>(null);
  useEffect(() => {
    lastConfigVersionRef.current = null;
  }, [business.id]);
  useEffect(() => {
    const next = publicConfigQ.data?.config.configVersion;
    if (!next) return;
    if (lastConfigVersionRef.current === null) {
      lastConfigVersionRef.current = next;
      return;
    }
    if (lastConfigVersionRef.current !== next) {
      lastConfigVersionRef.current = next;
      void router.invalidate();
    }
  }, [publicConfigQ.data?.config.configVersion, router]);
  const checkJob = useServerFn(getReviewGeneration);
  const saveReviewEvent = useServerFn(recordReviewEvent);
  const sendFeedback = useServerFn(submitPrivateFeedback);
  const refine = useServerFn(refineReviewDraft);
  const track = useServerFn(trackEvent);
  const trackLink = useReviewLinkTracking();
  const source = cleanSource(Route.useSearch().src) || (scanned ? "staff-qr" : "");
  const trackOnce = (event: "review_page_view" | "qr_scan" | "google_open" | "phone_click" | "directions_click" | "cta_click", eventSource = source) =>
    void track({ data: { businessId: business.id, event, source: eventSource, pageId: null } }).catch(() => undefined);
  // An opened link is only ever counted as "opened", never as a posted review.
  const trackShare = (p: SharePlatform) => {
    void trackLink(business.id, p.id, place.kind === "location" ? place.id : null).catch(() => toast.error("Your platform click couldn't be recorded. The link still works."));
  };

  useEffect(() => {
    trackOnce("review_page_view");
    if (qrContext || scanned) trackOnce("qr_scan");
  }, [business.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const key = `review-return:${business.id}`;
    const stored = z.object({ draftId: z.string().uuid(), token: z.string().uuid(), destinationId: z.string().min(1).max(40) }).safeParse(safeSessionJson<unknown>(key, null));
    if (stored.success) void saveReviewEvent({ data: { businessId: business.id, ...stored.data, event: "review_returned", finalText: null } }).then(() => safeSessionRemove(key)).catch(() => toast.error("Your return update couldn't be saved. Your review is unchanged."));
    else if (safeSessionGet(key) !== null) safeSessionRemove(key);
  }, [business.id, saveReviewEvent]);

  const availability = businessAvailability(
    business.subscription_status as SubscriptionStatus,
    business.demo_end_date,
    new Date(),
    business.account_status as AccountStatus,
  );
  const askGender = business.is_gender_specific;
  const [gender, setGender] = useState<Gender>("");
  const [genderAnswered, setGenderAnswered] = useState(false);
  const [showAllGenderStaff, setShowAllGenderStaff] = useState(false);
  const [focusStaffSignal, setFocusStaffSignal] = useState(0);
  const [rating, setRating] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [showTopButton, setShowTopButton] = useState(false);
  useEffect(() => {
    const onScroll = () => setShowTopButton(window.scrollY > 360);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<GeneratedReview | null>(null);
  const [streamRequest, setStreamRequest] = useState<ReviewStreamRequest | null>(null);
  const [options, setOptions] = useState<WriterOptions>(() => writerDefaults(settings));
  const autoDetectedForRef = useRef<string | null>(null);
  // Pre-select the visitor's preferred language once per business strictly inside the owner's allowed list
  // without clobbering manual picks during live config refreshes.
  useEffect(() => {
    if (autoDetectedForRef.current !== business.id) {
      autoDetectedForRef.current = business.id;
      const locales = navigator.languages?.length ? navigator.languages : [navigator.language];
      const detected = detectCustomerLanguage(settings, locales);
      const next = resolveWriterChoice(settings, {
        language: detected,
        tone: settings.defaultTone,
        length: settings.defaultLength,
      });
      setOptions(next);
      return;
    }
    setOptions((cur) => resolveWriterChoice(settings, cur));
  }, [business.id, settings]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [chosenAction, setChosenAction] = useState<JourneyAction | null>(null);
  // One answer per visit: a single location is chosen for the customer, and the choice survives a reload.
  const placeKey = `review-location:${business.id}`;
  const [place, setPlaceState] = useState<LocationChoice>(() => qrLocked ?? initialChoice(locations));
  const [placeError, setPlaceError] = useState(false);
  const prevBusinessIdRef = useRef(business.id);
  useEffect(() => {
    if (prevBusinessIdRef.current === business.id) return;
    prevBusinessIdRef.current = business.id;
    setGender("");
    setGenderAnswered(false);
    setShowAllGenderStaff(false);
    setFocusStaffSignal(0);
    setRating(0);
    setDialogOpen(false);
    setLoading(false);
    setError(null);
    setReview(null);
    setStreamRequest(null);
    setAnswers({});
    setChosenAction(null);
    setPlaceState(qrLocked ?? initialChoice(locations));
    setPlaceError(false);
    setDraftPlaces({});
    setDraftRatings({});
    setHistory([]);
    lastInput.current = null;
    recovering.current = false;
    streamingRequest.current = null;
    inFlight.current = false;
    activeStreamId.current = null;
    writePlace.current = null;
    writeRating.current = 5;
  }, [business.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The scanned QR already answered "where?"; an earlier choice in this browser must not replace it.
    if (qrLocked) { setPlaceState(qrLocked); return; }
    const saved = z.union([
      z.object({ kind: z.literal("location"), id: z.string().uuid() }),
      z.object({ kind: z.literal("other"), note: z.string().max(120) }),
    ]).safeParse(safeSessionJson<unknown>(placeKey, null));
    if (saved.success) setPlaceState(initialChoice(locations, saved.data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, locations, qrLocked?.kind === "location" ? qrLocked.id : ""]);
  const setPlace = (c: LocationChoice) => {
    setPlaceState(c);
    if (c.kind !== "none") setPlaceError(false);
    if (c.kind === "none") safeSessionRemove(placeKey);
    else safeSessionSet(placeKey, JSON.stringify(c));
  };
  // Each finished review keeps the location and rating it was written for.
  const draftPlacesKey = `review-draft-places:${business.id}`;
  const draftRatingsKey = `review-draft-ratings:${business.id}`;
  const writePlace = useRef<string | null>(null);
  const writeRating = useRef<number>(5);
  const [draftPlaces, setDraftPlaces] = useState<Record<string, string | null>>({});
  const [draftRatings, setDraftRatings] = useState<Record<string, number>>({});
  useEffect(() => {
    const saved = z.record(z.string().uuid(), z.string().uuid().nullable()).safeParse(safeSessionJson<unknown>(draftPlacesKey, {}));
    if (saved.success) setDraftPlaces(saved.data);
    const savedRatings = z.record(z.string().uuid(), z.number().int().min(1).max(5)).safeParse(safeSessionJson<unknown>(draftRatingsKey, {}));
    if (savedRatings.success) setDraftRatings(savedRatings.data);
  }, [draftPlacesKey, draftRatingsKey]);
  const lastInput = useRef<WriterInput | null>(null);
  const recovering = useRef(false);
  const streamingRequest = useRef<string | null>(null);
  const inFlight = useRef(false);
  const activeStreamId = useRef<string | null>(null);
  const [history, setHistory] = useState<GeneratedReview[]>([]);
  const historyKey = `review-history:${business.id}`;
  const pendingKey = `review-pending:${business.id}`;
  async function recoverOriginal(requestId: string) {
    if (recovering.current) return;
    recovering.current = true;
    activeStreamId.current = requestId;
    inFlight.current = true;
    setError(null);
    setDialogOpen(true); setLoading(true);
    try {
      let job = await checkJob({ data: { businessId: business.id, requestId } });
      for (let attempt = 0; attempt < 15 && reviewNeedsRecovery(job.status); attempt++) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        job = await checkJob({ data: { businessId: business.id, requestId } });
      }
      if (activeStreamId.current !== requestId) return;
      if (job.result) {
        activeStreamId.current = requestId;
        finishStream(requestId, { review: job.result.generated_review, draftId: job.result.review_id, token: job.result.token, canRetry: true }, null);
      } else if (mayStartNewReview(job.status) || job.status === "not_found") {
        inFlight.current = false; activeStreamId.current = null;
        safeSessionRemove(pendingKey);
        setReview(previous => previous ? { ...previous, canRetry: true } : null);
        setError("The review could not be generated. You can safely try again.");
      } else {
        activeStreamId.current = requestId;
        setReview(previous => previous?.draftId ? { ...previous, canRetry: false } : { review: "", draftId: null, token: null, canRetry: false });
        setError(REVIEW_RECOVERY_NOTICE);
      }
    } catch { setError("Couldn't check the original request. Please check again when connected."); }
    finally { recovering.current = false; inFlight.current = false; setLoading(false); }
  }
  // Opening or reloading the page stays quiet: one status read, no window, no spinner, no waiting loop.
  async function settlePending(requestId: string, isLive: () => boolean) {
    try {
      const job = await checkJob({ data: { businessId: business.id, requestId } });
      if (!isLive()) return;
      if (job.result) {
        const saved: GeneratedReview = { review: job.result.generated_review, draftId: job.result.review_id, token: job.result.token, canRetry: true };
        safeSessionRemove(pendingKey);
        setHistory(previous => [saved, ...previous.filter(row => row.draftId !== saved.draftId)]);
        const stored: unknown = safeSessionJson<unknown>(historyKey, []);
        const ids = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
        safeSessionSet(historyKey, JSON.stringify([requestId, ...ids.filter(id => id !== requestId)].slice(0, 20)));
      } else if (mayStartNewReview(job.status) || job.status === "not_found") {
        safeSessionRemove(pendingKey);
      } else if (!streamingRequest.current && !activeStreamId.current) {
        // Still being written: nothing is shown now; the customer's next tap on Write checks it first.
        activeStreamId.current = requestId;
      }
    } catch {
      if (isLive() && !streamingRequest.current && !activeStreamId.current) activeStreamId.current = requestId;
    }
  }
  useEffect(() => {
    let live = true;
    const stored: unknown = safeSessionJson<unknown>(historyKey, []);
    if (Array.isArray(stored)) {
      const ids = stored.filter((id): id is string => typeof id === "string").slice(0, 20);
      if (ids.length > 0) {
        void Promise.allSettled(ids.map((requestId) => checkJob({ data: { businessId: business.id, requestId } }))).then((results) => {
          if (!live) return;
          const loaded = results.flatMap((res) =>
            res.status === "fulfilled" && res.value.result
              ? [{ review: res.value.result.generated_review, draftId: res.value.result.review_id, token: res.value.result.token, canRetry: true }]
              : [],
          );
          setHistory(loaded);
          if (results.every((res) => res.status === "rejected")) {
            setError("Couldn't load your review history. Please check your connection.");
          }
        });
      }
    }
    const pending = safeSessionGet(pendingKey);
    if (pending) void settlePending(pending, () => live);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id]); // Read-only and silent: opening or reloading the page never opens the writer or starts generation.


  const departmentServices = useMemo(
    () => filterServicesForDepartment(services, scanned?.departmentId),
    [services, scanned?.departmentId],
  );
  const hasKidsServices = useMemo(
    () => departmentServices.some((s) => serviceIncludesKids(s)),
    [departmentServices],
  );
  const visibleServices = useMemo(
    () => filterServicesForGender(departmentServices, gender, business.is_gender_specific),
    [departmentServices, gender, business.is_gender_specific],
  );
  const showingKids = useMemo(
    () => Boolean(gender) && visibleServices.some((s) => serviceIncludesKids(s)),
    [gender, visibleServices],
  );
  const staffList = useMemo(
    () => buildStaffList(business.owner_name, business.owner_gender, team),
    [business.owner_name, business.owner_gender, team],
  );
  const fullWriterStaff = useMemo(() => withQrStaff(staffList, scanned), [staffList, scanned]);
  const genderFilteredStaff = useMemo(
    () => filterStaffForGender(fullWriterStaff, gender, business.is_gender_specific),
    [fullWriterStaff, gender, business.is_gender_specific],
  );
  const hiddenGenderStaffCount = fullWriterStaff.length - genderFilteredStaff.length;
  const writerStaff = showAllGenderStaff ? fullWriterStaff : genderFilteredStaff;
  const scannedStaffVisible = Boolean(
    scanned && writerStaff.some((m) => m.name.trim().toLowerCase() === scanned.name.trim().toLowerCase()),
  );
  // Owner's own links only; the platform default appears just when there is none (same list for every rating).
  const platforms = useMemo(
    () => resolveLocationPlatforms(
      reviewDestination(business.google_place_id, business.manual_review_url, business.name, business.location),
      destinations,
      defaultPlatform,
      place.kind === "location" ? place.id : null,
      locations.locations.length > 0,
      locationOff(locations, place.kind === "location" ? place.id : null),
      locationParent(locations, place.kind === "location" ? place.id : null),
    ),
    [business.google_place_id, business.manual_review_url, business.name, business.location, destinations, defaultPlatform, place, locations],
  );
  // Inside the writer window the links belong to the review on screen: its own location, or business links when unknown.
  const dialogPlatforms = useMemo(
    () => !locations.locations.length || !review?.draftId ? platforms : resolveLocationPlatforms(
      reviewDestination(business.google_place_id, business.manual_review_url, business.name, business.location),
      destinations,
      defaultPlatform,
      draftPlaces[review.draftId] ?? null,
      true,
      locationOff(locations, draftPlaces[review.draftId] ?? null),
      locationParent(locations, draftPlaces[review.draftId] ?? null),
    ),
    [platforms, locations, review?.draftId, draftPlaces, business.google_place_id, business.manual_review_url, business.name, business.location, destinations, defaultPlatform],
  );
  const typeInfo = getBusinessType(business.business_type);
  const categoryDisplay = classificationLabel(business) || business.custom_business_type_name || typeInfo.label;

  function write(input: WriterInput, opts: WriterOptions = options) {
    if (inFlight.current || streamingRequest.current) return;
    lastInput.current = input;
    // An earlier request that is still unsettled is checked first (read-only), never written a second time.
    if (activeStreamId.current) { void recoverOriginal(activeStreamId.current); return; }
    inFlight.current = true;
    const requestKey = crypto.randomUUID();
    writePlace.current = place.kind === "location" ? place.id : null;
    writeRating.current = rating > 0 ? rating : 5;
    safeSessionSet(pendingKey, requestKey);
    activeStreamId.current = requestKey;
    streamingRequest.current = requestKey;
    setDialogOpen(true);
    setLoading(true);
    setError(null);
    setStreamRequest({
      id: requestKey,
      input: {
        businessId: business.id, rating, gender, ...input, ...opts, source, answers, staffCode: scanned?.code || null, requestKey,
        ...(orderReview && routeSearch.order && routeSearch.t
          ? { orderId: orderReview.orderId, orderToken: routeSearch.t }
          : {}),
        ...(showAllGenderStaff && hiddenGenderStaffCount > 0 ? { includeOtherGenderStaff: true } : {}),
        locationId: place.kind === "location" ? place.id : null, locationOther: place.kind === "other", locationNote: place.kind === "other" ? place.note.trim() : "",
      },
    });
  }

  function writeAnother() {
    // A rapid second click must not start recovery alongside the new stream.
    if (streamingRequest.current) return;
    const action = nextReviewAction(activeStreamId.current, lastInput.current !== null);
    if (action === "recover" && activeStreamId.current) {
      void recoverOriginal(activeStreamId.current);
    } else if (action === "generate" && lastInput.current) {
      write(lastInput.current);
    } else {
      // A restored history item has no in-memory selections. Return to the form,
      // rather than silently doing nothing or inventing the customer's choices.
      setDialogOpen(false);
      setChosenAction("ai_review");
      setError(null);
      requestAnimationFrame(() => {
        const target = document.getElementById("review-writer") ?? document.querySelector('[role="radiogroup"]');
        scrollElementSmart(target, 72, true);
        if (!rating) document.querySelector<HTMLButtonElement>('[role="radio"]')?.focus();
      });
    }
  }

  function finishStream(requestId: string, result: GeneratedReview | null, streamError: string | null) {
    if (activeStreamId.current !== requestId) return;
    streamingRequest.current = null;
    const resolved = !!result?.draftId || result?.canRetry === true;
    activeStreamId.current = resolved ? null : requestId;
    inFlight.current = false;
    if (resolved) safeSessionRemove(pendingKey);
    setLoading(false);
    setStreamRequest(null);
    if (result?.review.trim()) {
      if (result.draftId) {
        const written = { ...draftPlaces, [result.draftId]: writePlace.current };
        setDraftPlaces(written);
        safeSessionSet(draftPlacesKey, JSON.stringify(written));
        const savedRatings = { ...draftRatings, [result.draftId]: writeRating.current };
        setDraftRatings(savedRatings);
        safeSessionSet(draftRatingsKey, JSON.stringify(savedRatings));
        setReview(result);
        setHistory(previous => [result, ...previous.filter(row => row.draftId !== result.draftId)]);
        const stored: unknown = safeSessionJson<unknown>(historyKey, []);
        const ids = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
        safeSessionSet(historyKey, JSON.stringify([requestId, ...ids.filter(id => id !== requestId)].slice(0, 20)));
        void queryClient.invalidateQueries({ queryKey: ["drafts", business.id] });
        void queryClient.invalidateQueries({ queryKey: ["overview", business.id] });
      } else if (!review) setReview(result);
      setError(streamError ?? (result.cancelled
        ? "Generation stopped. You can edit or copy the text received so far."
        : result.partial
          ? "The connection ended early. You can edit or copy the text received so far."
          : null));
    } else {
      if (result) setReview(previous => previous?.draftId ? { ...previous, canRetry: result.canRetry === true } : result.canRetry === false ? result : null);
      setError(streamError ?? "Couldn't write the review. Please try again.");
    }
  }

  async function recordProgress(event: ReviewTrackingEvent, platform?: SharePlatform, finalText?: string) {
    if (!review?.draftId || !review.token) return;
    if (event === "review_platform_open" && platform) {
      safeSessionSet(`review-return:${business.id}`, JSON.stringify({ draftId: review.draftId, token: review.token, destinationId: platform.id }));
    }
    await saveReviewEvent({ data: { businessId: business.id, draftId: review.draftId, token: review.token, destinationId: platform?.id ?? "", event, finalText: finalText ?? null } });
    if (event === "review_returned") safeSessionRemove(`review-return:${business.id}`);
  }

  const pageDesign = journey.pageDesign ?? DEFAULT_PAGE_DESIGN;
  const activeLocationId = qrLocked?.kind === "location" ? qrLocked.id : place.kind === "location" ? place.id : null;
  const activePageStyle = resolveActiveStyle(pageDesign, activeLocationId);

  if (!availability.available) {
    return (
      <Shell business={business} categoryLabel={categoryDisplay} design={pageDesign}>
        <div className="glass rounded-3xl p-6 text-center">
          <Lock className="mx-auto size-8 text-muted-foreground" />
          <h2 className="mt-3 text-xl font-semibold">Reviews are paused</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            This review page isn't active right now. Please ask the staff for help.
          </p>
        </div>
      </Shell>
    );
  }

  // The owner's journey for the chosen rating decides what opens first and what else is offered.
  const step = stepFor(journey, rating);
  const actions = step ? actionsFor(step) : null;
  const questions = questionsFor(journey, rating);
  const active: JourneyAction | null = rating ? (chosenAction ?? firstActionFor(journey, rating, answers)) : null;
  const isPrivateFeedback = active === "private_feedback" && Boolean(actions?.privateFeedback);
  // Always show the star rating first; skip gender filtering completely on the Private feedback form.
  const needsGenderStep = askGender && !isPrivateFeedback;
  const showAfterGender = !needsGenderStep || genderAnswered;
  const answersOk = () => {
    const c = checkAnswers(journey, rating, answers);
    if (!c.ok) toast.error(c.error);
    return c.ok;
  };
  const placeOk = () => {
    if (!needsLocationChoice(locations, place)) {
      setPlaceError(false);
      return true;
    }
    setPlaceError(true);
    toast.error("Please choose where you purchased, visited, or received the service.");
    scrollElementSmart(document.getElementById("review-location-title"), 72, true);
    return false;
  };
  const platformNames = platforms.map((p) => p.name).filter((n, i, all) => all.indexOf(n) === i).join(", ");

  return (
    <Shell business={business} categoryLabel={categoryDisplay} design={pageDesign}>
      {availability.demoDaysLeft !== null && availability.demoDaysLeft <= 7 && (
        <p className="mb-4 flex items-center justify-center gap-2 rounded-2xl bg-warning/15 px-3 py-2 text-xs font-medium text-warning">
          <AlertTriangle className="size-4" /> Demo page · {availability.demoDaysLeft} day
          {availability.demoDaysLeft === 1 ? "" : "s"} left
        </p>
      )}

      {qrStaff.state !== "none" && (qrStaff.state !== "ok" || !gender || !needsGenderStep || scannedStaffVisible) && (
        <StaffQrCard lookup={qrStaff} />
      )}

      <section
        id="review-rating-card"
        style={{ animationDelay: "40ms" }}
        className={`glass animate-float-in scroll-mt-20 rounded-3xl border border-border/70 text-center shadow-sm transition-[padding,box-shadow] duration-200 motion-reduce:animate-none motion-reduce:transition-none ${
          rating > 0 ? "p-4 sm:p-5" : "p-5 sm:p-6"
        }`}
      >
        <h2 className="text-lg font-semibold tracking-tight sm:text-xl">{journey.ratingTitle}</h2>
        {journey.ratingSubtitle && rating === 0 && (
          <p className="mt-1 text-sm text-muted-foreground">{journey.ratingSubtitle}</p>
        )}
        <div className={rating > 0 ? "mt-3" : "mt-4"}>
          <StarPicker
            value={rating}
            onChange={(r) => {
              setRating(r);
              setChosenAction(null);
              const nextStep = stepFor(journey, r);
              const nextActions = nextStep ? actionsFor(nextStep) : null;
              const nextActive = firstActionFor(journey, r, answers);
              const nextNeedsGender =
                askGender && !(nextActive === "private_feedback" && Boolean(nextActions?.privateFeedback));
              requestAnimationFrame(() => {
                const target =
                  (nextNeedsGender && !genderAnswered
                    ? document.getElementById("review-gender-card")
                    : null) ??
                  document.getElementById("review-location-title") ??
                  document.getElementById("review-writer") ??
                  document.getElementById("fb-comments");
                scrollElementSmart(target, 72);
              });
            }}
          />
        </div>
      </section>

      {needsGenderStep && rating > 0 && !genderAnswered && (
        <section
          id="review-gender-card"
          className="glass mt-4 animate-float-in scroll-mt-20 rounded-3xl p-4 text-center motion-reduce:animate-none sm:p-5"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold sm:text-lg">Which services should we show?</h2>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Optional — pick one to hide the other gender&apos;s services and continue.{hasKidsServices ? " Shared & kids services stay visible for both." : " Shared services stay visible for both."}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 min-[380px]:grid-cols-3">
            {(["Male", "Female", ""] as const).map((g, idx) => (
              <Button
                key={g || "skip"}
                variant={g === "" ? "glass" : "outline"}
                size="default"
                style={{ "--stagger-i": idx } as CSSProperties}
                className="animate-stagger min-w-0 px-2.5 text-sm motion-reduce:animate-none"
                onClick={() => {
                  setGender(g);
                  setShowAllGenderStaff(false);
                  setFocusStaffSignal(0);
                  setGenderAnswered(true);
                  requestAnimationFrame(() => {
                    const target =
                      document.getElementById("review-location-title") ??
                      document.getElementById("review-writer") ??
                      document.getElementById("fb-comments");
                    scrollElementSmart(target, 72);
                  });
                }}
              >
                {g === "Male" ? "Men's" : g === "Female" ? "Women's" : "Show all"}
              </Button>
            ))}
          </div>
        </section>
      )}

      {needsGenderStep && genderAnswered && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 animate-pop-in motion-reduce:animate-none">
          <button
            type="button"
            onClick={() => setGenderAnswered(false)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/85 px-3 py-1 text-xs font-medium text-muted-foreground shadow-xs transition-colors hover:border-primary/45 hover:text-foreground"
          >
            <span>
              {gender === "Male"
                ? showingKids ? "Men's & Kids" : "Men's services"
                : gender === "Female"
                  ? showingKids ? "Women's & Kids" : "Women's services"
                  : "All services"}
            </span>
            <span className="text-primary">· Change</span>
          </button>
          {gender && departmentServices.length > visibleServices.length && (
            <button
              type="button"
              className="inline-flex min-h-8 items-center px-1 text-xs font-medium text-primary hover:underline"
              onClick={() => {
                setShowAllGenderStaff(false);
                setFocusStaffSignal(0);
                setGender("");
              }}
            >
              {visibleServices.length === 0 ? "No matches — Show all" : `Show all (${departmentServices.length})`}
            </button>
          )}
          {gender && hiddenGenderStaffCount > 0 && (
            <button
              type="button"
              className="inline-flex min-h-8 items-center px-1 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => {
                if (showAllGenderStaff) {
                  setShowAllGenderStaff(false);
                  return;
                }
                setShowAllGenderStaff(true);
                if (active === "ai_review" && actions?.aiWriter) {
                  setFocusStaffSignal((n) => n + 1);
                } else if (rating === 0) {
                  toast.info("All staff unlocked — pick a rating to choose who helped you.");
                } else {
                  toast.info("All staff unlocked for the AI review writer.");
                }
              }}
            >
              {showAllGenderStaff ? "Matched staff only" : `Other staff (+${hiddenGenderStaffCount})`}
            </button>
          )}
        </div>
      )}

      {showAfterGender && step && (step.headline || step.message) && (
        <section className="glass mt-4 animate-rise rounded-3xl p-4 text-center motion-reduce:animate-none sm:p-5">
          {step.headline && <h2 className="text-lg font-semibold">{step.headline}</h2>}
          {step.message && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{step.message}</p>}
        </section>
      )}

      {showAfterGender && rating > 0 && active !== "private_feedback" && !qrLocked && pickerMode(locations) === "choose" && <LocationPicker data={locations} value={place} onChange={setPlace} error={placeError} />}
      {showAfterGender && rating > 0 && active !== "private_feedback" && qrLocked?.kind === "location" && pickerMode(locations) === "choose" && (() => {
        const here = locations.locations.find((l) => l.id === qrLocked.id);
        return here ? <p className="mt-4 text-center text-sm text-muted-foreground" data-testid="qr-location">Your review is for <span className="font-medium text-foreground">{locationLine(here)}</span></p> : null;
      })()}

      {showAfterGender && step && <JourneyQuestions questions={questions} answers={answers} onChange={setAnswers} />}

      {showAfterGender && active === "ai_review" && actions?.aiWriter && (
        <ReviewWriter
          styleId={activePageStyle}
          services={visibleServices}
          staff={writerStaff}
          initialStaffName={scannedStaffVisible && scanned ? scanned.name : null}
          businessType={business.business_type}
          industryCategory={business.industry_category}
          industrySubcategory={business.industry_subcategory}
          industryItem={business.industry_item}
          customSubcategory={business.custom_subcategory}
          checklist={checklist}
          settings={settings}
          options={options}
          onOptionsChange={setOptions}
          busy={loading}
          rating={rating}
          buttonStyle={pageDesign.custom.buttonStyle}
          cardStyle={pageDesign.custom.cardStyle}
          showLanguageChoice={pageDesign.custom.allowCustomerLanguageChoice}
          askReviewFor={pageDesign.custom.askReviewFor}
          oneClickConfig={pageDesign.oneClick}
          orderContext={orderReview}
          orderReviewConfig={pageDesign.orderReview}
          focusStaffSignal={focusStaffSignal}
          onWrite={(v) => placeOk() && answersOk() && write(v)}
          {...(gender && hiddenGenderStaffCount > 0
            ? {
                staffGenderToggle: {
                  hiddenCount: hiddenGenderStaffCount,
                  showingAll: showAllGenderStaff,
                  onToggle: () => setShowAllGenderStaff((v) => !v),
                  ...(gender === "Male"
                    ? { genderLabel: "Men's" }
                    : gender === "Female"
                      ? { genderLabel: "Women's" }
                      : {}),
                },
              }
            : {})}
        />
      )}

      {showAfterGender && active === "private_feedback" && actions?.privateFeedback && step && (
        <PrivateFeedbackForm
          key={rating}
          step={step}
          services={departmentServices}
          onSubmit={async (v) => {
            if (!answersOk()) throw new Error("");
            const loc = chosenLocation(locations, place);
            const locationLabel = loc ? locationLine(loc) : place.kind === "other" ? place.note.trim() : "";
            const r = await sendFeedback({ data: { businessId: business.id, rating, gender: "", ...v, source, answers, staffCode: scanned?.code || null, ...(locationLabel ? { locationLabel } : {}) } });
            safeSessionSet(
              "rgp_feedback",
              JSON.stringify({
                rating,
                submittedAt: r.submittedAt,
                businessName: business.name,
                reviewUrl: platforms[0]?.url ?? "",
                reviewDestinationId: platforms[0]?.id ?? "",
                reviewLocationId: place.kind === "location" ? place.id : null,
                businessId: business.id,
                googleLabel: platforms[0] ? sharePlatformLabel(platforms[0], journey.googleLabel) : "",
                thankYou: step.thankYou,
                extraLink: actions.extraLink,
              }),
            );
            navigate({ to: "/thanks/$businessId", params: { businessId: business.id } });
          }}
        />
      )}

      {rating > 0 && actions && (
        <section className="glass mt-4 grid animate-pop-in gap-3 rounded-3xl border border-border/70 p-4 text-center motion-reduce:animate-none sm:p-5">
          <p className="text-sm text-muted-foreground">
            {!showAfterGender
              ? !needsLocationChoice(locations, place) && platforms.length > 0
                ? "Choose a service filter above to continue, or post your review directly."
                : "Choose a service filter above to continue."
              : active !== "private_feedback" && needsLocationChoice(locations, place)
              ? "Choose your location above to see where you can post your review."
              : !platforms.length
              ? "This business hasn't added a public review link yet."
              : active === "google" ? `Share your experience on ${platformNames}.` : "Posting a public review is always your choice."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {actions.aiWriter && active !== "ai_review" && (
              <Button
                variant="glass"
                onClick={() => {
                  setChosenAction("ai_review");
                  if (askGender && !genderAnswered) {
                    requestAnimationFrame(() => {
                      scrollElementSmart(document.getElementById("review-gender-card"), 72, true);
                    });
                  }
                }}
              >
                <PenLine /> Write a public review with AI
              </Button>
            )}
            {actions.privateFeedback && active !== "private_feedback" && (
              <Button
                variant="glass"
                onClick={() => {
                  setChosenAction("private_feedback");
                  requestAnimationFrame(() => {
                    scrollElementSmart(document.getElementById("fb-comments"), 72, true);
                  });
                }}
              >
                <MessageSquareLock /> Send private feedback
              </Button>
            )}
            {active === "private_feedback" && needsLocationChoice(locations, place) && !actions.aiWriter && (
              <Button variant="glass" onClick={() => setChosenAction("google")}>
                <ExternalLink /> Post a public review
              </Button>
            )}
            {!needsLocationChoice(locations, place) && platforms.map((p, i) => (
              <Button key={p.id} variant={active === "google" && i === 0 ? "hero" : "glass"} size={active === "google" && i === 0 ? "lg" : "default"} className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-center" asChild>
                <a href={p.url} target="_blank" rel="noopener noreferrer" onClick={() => trackShare(p)}>
                  <ExternalLink /> {sharePlatformLabel(p, journey.googleLabel)}
                </a>
              </Button>
            ))}
            {actions.extraLink && (
              <Button variant="glass" asChild>
                <a href={actions.extraLink.url} target="_blank" rel="noopener noreferrer" onClick={() => trackOnce("cta_click")}>
                  <Link2 /> {actions.extraLink.label}
                </a>
              </Button>
            )}
          </div>
        </section>
      )}

      <PhoneAndMaps b={business} onPhone={() => trackOnce("phone_click")} onMaps={() => trackOnce("directions_click")} />
      <div className="mt-8">
        <BusinessContact b={applySocial(business, chosenLocation(locations, place)?.social)} hidePhone />
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground tabular-nums">
        <CategoryIcon id={typeInfo.id} className="mr-1 inline size-4 align-[-2px]" />{categoryDisplay}{staffList.length > 0 ? ` · Team of ${staffList.length}` : ""}
      </p>

      {history.length > 0 && (
        <section className="mt-6 grid gap-3" aria-label="Review history">
          <h2 className="text-lg font-semibold">Review history</h2>
          {history.map(item => <Button key={item.draftId} variant="outline" className="h-auto min-w-0 max-w-full justify-start whitespace-normal break-words text-left" onClick={() => { setReview(item); setDialogOpen(true); }}>{item.review}</Button>)}
        </section>
      )}
      <ReviewDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        data={review}
        streamRequest={streamRequest}
        onStreamFinish={finishStream}
        loading={loading}
        error={error}
        rating={rating > 0 ? rating : (review?.draftId ? (draftRatings[review.draftId] ?? 5) : 5)}
        options={options}
        onOptionsChange={setOptions}
        onRegenerate={writeAnother}
        platforms={dialogPlatforms}
        onTrack={recordProgress}
        settings={settings}
        showLanguageChoice={pageDesign.custom.allowCustomerLanguageChoice}
        onRefine={async (text: string, action: RefineAction) => {
          const safeRating = rating > 0 ? rating : (review?.draftId ? (draftRatings[review.draftId] ?? 5) : 5);
          const r = await refine({ data: { businessId: business.id, text, action, language: options.language as "English", rating: safeRating } });
          return r.text;
        }}
      />
      {showTopButton && !dialogOpen && (
        <button
          type="button"
          onClick={() => scrollElementSmart(document.getElementById("review-rating-card"), 16, true)}
          aria-label="Back to rating and top options"
          className="fixed right-3 bottom-[calc(8.75rem+env(safe-area-inset-bottom))] z-30 inline-flex h-10 items-center gap-1 rounded-full border border-border/80 bg-background/95 px-3 text-xs font-semibold text-foreground shadow-md backdrop-blur-md transition-all hover:border-primary/50 hover:bg-background active:scale-95 motion-reduce:transition-none lg:right-6 lg:bottom-6"
        >
          <ArrowUp className="size-3.5 text-primary" aria-hidden />
          <span className="hidden sm:inline">Top</span>
        </button>
      )}
    </Shell>
  );
}

function PrivateFeedbackForm({
  step,
  services,
  onSubmit,
}: {
  step: StarStep;
  services: ServiceItem[];
  onSubmit: (v: { email: string; phone: string; comments: string; consent: boolean; service: string }) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [comments, setComments] = useState("");
  const [service, setService] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const sent = useRef(false);
  const showContact = step.contact !== "hidden";
  const contactRequired = step.contact === "required";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || sent.current) return;
    const problem = checkPrivateFeedback(step, { comments, email, phone, consent });
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ email: email.trim(), phone: phone.trim(), comments: comments.trim(), consent: consent || contactRequired, service });
      sent.current = true;
    } catch (err) {
      if (err instanceof Error && err.message) toast.error(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="glass mt-4 grid animate-rise gap-4 rounded-2xl p-5">
      <div>
        <h2 className="text-lg font-semibold">{step.feedbackTitle || "Private feedback"}</h2>
        {step.feedbackPrompt && <p className="text-sm text-muted-foreground">{step.feedbackPrompt}</p>}
      </div>
      {services.length > 0 && (
        <div className="grid gap-2">
          <Label htmlFor="fb-service">What was it about? (optional)</Label>
          <Select value={service || "__none"} onValueChange={(v) => setService(v === "__none" ? "" : v)}>
            <SelectTrigger id="fb-service">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">General</SelectItem>
              {services.map((s) => (
                <SelectItem key={s.id} value={s.name}>
                  <ServiceIcon name={s.name} className="mr-1.5 size-3.5 text-primary" />{s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="grid gap-2">
        <Label htmlFor="fb-comments">Your feedback {step.minComment === 0 ? "(optional)" : ""}</Label>
        <Textarea id="fb-comments" className="scroll-mt-20" rows={4} maxLength={3000} value={comments} onChange={(e) => setComments(e.target.value)} />
      </div>
      {showContact && !contactRequired && (
        <label className="flex items-start gap-3 text-sm">
          <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
          <span>The business may contact me about this feedback.</span>
        </label>
      )}
      {contactRequired && (
        <p className="text-sm text-muted-foreground">Please leave an email or phone number — the business will contact you about this feedback.</p>
      )}
      {showContact && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="fb-email">Email {consent || contactRequired ? "" : "(optional)"}</Label>
            <Input id="fb-email" type="email" maxLength={255} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="fb-phone">Phone {consent || contactRequired ? "" : "(optional)"}</Label>
            <Input id="fb-phone" type="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
      )}
      <Button type="submit" variant="hero" size="lg" disabled={busy}>
        <Send /> {busy ? "Sending…" : "Send privately"}
      </Button>
    </form>
  );
}

function Shell({
  business,
  categoryLabel,
  design = DEFAULT_PAGE_DESIGN,
  children,
}: {
  business: { name: string; location: string; logo_url: string; business_type: string; description?: string };
  categoryLabel?: string;
  design?: ReviewPageDesignConfig;
  children: ReactNode;
}) {
  const t = getBusinessType(business.business_type);
  const custom = design.custom;
  const scopedVars = useMemo(() => reviewDesignCssVars(custom), [custom]);
  const shellStyle: CSSProperties = {
    ...scopedVars,
    ...(custom.fontFamily ? { fontFamily: `"${custom.fontFamily}", ui-sans-serif, system-ui, sans-serif` } : {}),
  };
  const modeClass =
    custom.backgroundMode === "light"
      ? "light bg-background text-foreground"
      : custom.backgroundMode === "dark"
        ? "dark bg-background text-foreground"
        : custom.backgroundMode === "gradient"
          ? "bg-gradient-to-b from-primary/[0.14] via-background to-background"
          : "";
  const heading = custom.welcomeTitle.trim() || business.name || "Our Business";
  const subtitle = custom.welcomeSubtitle.trim() || business.description || "";
  return (
    <div {...reviewMotionAttrs(custom)} style={shellStyle} className={`relative isolate min-h-dvh overflow-x-clip pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))] pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-4 sm:pt-[max(2.5rem,env(safe-area-inset-top))] ${modeClass}`}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 bg-gradient-to-b from-primary/[0.08] via-primary/[0.02] to-transparent"
      />
      <div className="mx-auto max-w-xl min-w-0">
        {custom.coverImageUrl && (
          <img
            src={custom.coverImageUrl}
            alt=""
            className="mb-5 h-32 w-full animate-float-in rounded-3xl border border-border/70 object-cover shadow-sm motion-reduce:animate-none sm:h-40"
          />
        )}
        <header className="mb-6 animate-float-in text-center motion-reduce:animate-none">
          {custom.showLogo !== false && (
            <div className="relative mx-auto w-fit">
              {custom.logoShadow !== false && (
                <span
                  aria-hidden
                  className="animate-breathe pointer-events-none absolute -inset-2 -z-10 rounded-[1.75rem] bg-primary/20 blur-md motion-reduce:hidden"
                />
              )}
              {business.logo_url ? (
                <div
                  className={`${logoFrameClasses(custom)} transition-transform duration-300 hover:scale-[1.04] motion-reduce:transition-none`}
                  style={logoBgStyle(custom.logoBg)}
                >
                  <img
                    src={business.logo_url}
                    alt={`${business.name} logo`}
                    className="size-full"
                    style={logoImageStyle(custom)}
                  />
                </div>
              ) : (
                <div className="mx-auto grid size-20 place-items-center rounded-3xl bg-brand text-4xl shadow-glow ring-4 ring-primary/10 transition-transform duration-300 hover:scale-[1.04] motion-reduce:transition-none sm:size-24">
                  <CategoryIcon id={t.id} className="size-10 text-primary-foreground sm:size-11" />
                </div>
              )}
            </div>
          )}
          <div className="mt-4 flex flex-col items-center gap-1.5">
            {categoryLabel && (
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/20 bg-primary/[0.07] px-3 py-0.5 text-xs font-medium text-foreground">
                <CategoryIcon id={t.id} className="size-3.5 shrink-0 text-primary" />
                <span className="truncate">{categoryLabel}</span>
              </span>
            )}
            <h1 className="break-words text-2xl font-extrabold tracking-tight sm:text-3xl">
              {heading}
            </h1>
            {business.location && (
              <p className="inline-flex max-w-full items-center justify-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5 shrink-0 text-primary/70" aria-hidden />
                <span className="truncate">{business.location}</span>
              </p>
            )}
          </div>
          {subtitle && (
            <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          )}
        </header>
        {children}
        <PlatformSupportCta />
      </div>
    </div>
  );
}
