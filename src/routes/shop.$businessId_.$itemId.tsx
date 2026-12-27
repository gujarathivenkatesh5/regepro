import { useEffect, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, Clock, MessageCircle, Share2, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PublicShell, Unavailable, publicHead } from "@/components/public/PublicShell";
import { useBusinessPageTheme } from "@/components/theme/BusinessTheme";
import { getPublicBusinessTheme } from "@/lib/public-review.functions";
import { routeBusinessKey } from "@/lib/route-business-key";
import { businessThemeHeadScripts } from "@/lib/theme";
import { ShopImage } from "@/components/shop/ShopImage";
import { ListingPrice } from "@/components/shop/ListingPrice";
import { getShopPage } from "@/lib/ops-public.functions";
import { enquiryHref, formatDuration, isOrderable, LISTING_TYPES, listingImages, listingKind } from "@/lib/digital-shop";

export const Route = createFileRoute("/shop/$businessId_/$itemId")({
  staticData: { sitemap: false },
  loader: async ({ params }) => {
    const resolvedId = await routeBusinessKey(params.businessId);
    if (!resolvedId) return null;
    const [shop, businessTheme] = await Promise.all([
      getShopPage({ data: { businessId: resolvedId } }),
      getPublicBusinessTheme({ data: { id: resolvedId } }).catch(() => null),
    ]);
    if (!shop) return null;
    const item = shop.products.find((p) => p.id === params.itemId);
    if (!item) throw notFound();
    return { shop, item, related: shop.products.filter((p) => p.id !== item.id && p.category === item.category).slice(0, 4), businessTheme, resolvedBusinessId: resolvedId };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { ...publicHead("Shop", "Products and services."), meta: [...publicHead("Shop", "Products and services.").meta, { name: "robots", content: "noindex" }] };
    const { shop, item } = loaderData;
    const name = shop.shop_name || shop.name;
    const base = publicHead(`${item.name} — ${name}`, (item.description || `${item.name} from ${name}`).slice(0, 160));
    const img = listingImages(item).find((u) => u.startsWith("https://"));
    const scripts = businessThemeHeadScripts(loaderData.businessTheme);
    return img
      ? { ...base, meta: [...base.meta, { property: "og:image", content: img }, { name: "twitter:image", content: img }], scripts }
      : { ...base, scripts };
  },
  notFoundComponent: () => <Unavailable what="This item" />,
  errorComponent: () => <Unavailable what="This item" />,
  component: ItemPage,
});

function ItemPage() {
  const data = Route.useLoaderData();
  const { businessId } = Route.useParams();
  useBusinessPageTheme(data?.resolvedBusinessId ?? businessId, data?.businessTheme);
  const [active, setActive] = useState(0);
  const [pageUrl, setPageUrl] = useState("");
  useEffect(() => {
    setActive(0);
  }, [data?.item.id]);
  useEffect(() => {
    setPageUrl(window.location.href);
  }, [businessId, data?.item.id]);
  if (!data) return <Unavailable what="This shop" />;
  const { shop, item, related } = data;
  const shopCurrency = shop.currency || "INR";
  const name = shop.shop_name || shop.name;
  const images = listingImages(item);
  const kind = listingKind(item.kind);
  const allowOrders = shop.allow_orders !== false;
  const wa = enquiryHref(shop.whatsapp, name, item.name, pageUrl);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: item.name, url: window.location.href });
      else { await navigator.clipboard.writeText(window.location.href); toast.success("Link copied"); }
    } catch { /* closed share sheet */ }
  }
  return (
    <PublicShell title={name} subtitle={LISTING_TYPES.find((x) => x.value === kind)?.label ?? ""} wide>
      <Link to="/shop/$businessId" params={{ businessId }} search={{}} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Back to shop</Link>
      <article className="glass grid gap-5 rounded-2xl p-4 md:grid-cols-2 md:p-6">
        <div className="grid content-start gap-2">
          <ShopImage src={images[active] ?? images[0] ?? null} alt={item.name} kind={kind} className="aspect-square w-full rounded-xl" />
          {images.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {images.map((u, i) => (
                <button key={`${u}-${i}`} type="button" aria-label={`Picture ${i + 1}`} onClick={() => setActive(i)} className={`overflow-hidden rounded-lg border-2 ${i === active ? "border-primary" : "border-transparent"}`}>
                  <ShopImage src={u} alt="" name={item.name} kind={kind} className="size-14" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="grid content-start gap-3">
          <h2 className="font-display text-2xl font-bold">{item.name}</h2>
          <div className="flex flex-wrap gap-1.5">
            {item.category && <Badge variant="secondary">{item.category}</Badge>}
            {(item.tags ?? []).map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
          </div>
          <ListingPrice item={item} currency={shopCurrency} className="text-lg" />
          {kind === "service" && formatDuration(item.duration) && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="size-4" /> {formatDuration(item.duration)}</p>}
          {!item.in_stock && <p className="text-sm text-destructive">Out of stock</p>}
          {item.description && <p className="whitespace-pre-line text-sm text-muted-foreground">{item.description}</p>}
          <div className="flex flex-wrap gap-2">
            {isOrderable(item, allowOrders) && <Button asChild variant="hero"><Link to="/shop/$businessId" params={{ businessId }} search={{ add: item.id }}><ShoppingBag /> {kind === "service" ? "Book / order" : "Add to order"}</Link></Button>}
            {wa && <Button asChild variant="glass"><a href={wa} target="_blank" rel="noreferrer"><MessageCircle /> Enquire on WhatsApp</a></Button>}
            <Button variant="ghost" onClick={share}><Share2 /> Share</Button>
          </div>
        </div>
      </article>
      {related.length > 0 && (
        <section className="grid gap-3">
          <h2 className="font-semibold">More in {item.category}</h2>
          <div className="grid gap-3 sm:grid-cols-4">
            {related.map((r) => (
              <Link key={r.id} to="/shop/$businessId/$itemId" params={{ businessId, itemId: r.id }} className="glass grid gap-2 rounded-2xl p-3">
                <ShopImage src={listingImages(r)[0]} alt={r.name} kind={r.kind} className="h-28 w-full rounded-lg" />
                <p className="truncate text-sm font-medium">{r.name}</p>
                <ListingPrice item={r} currency={shopCurrency} className="text-sm" />
              </Link>
            ))}
          </div>
        </section>
      )}
    </PublicShell>
  );
}
