import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CommercialHubPanel } from "./CommercialHubPanel";
import { GrowthRevenuePanel } from "./GrowthRevenuePanel";
import { PromotionsControlPanel } from "./PromotionsControlPanel";
import { growthSectionsFor, isGrowthSection, type GrowthSection } from "@/lib/growth-center";
import { useState } from "react";

export function PromotionSuitePanel({
  permissions,
  section,
  onSectionChange,
}: {
  permissions: string[];
  section?: GrowthSection;
  onSectionChange?: (section: GrowthSection) => void;
}) {
  const available = growthSectionsFor(permissions);
  const [chosen, setChosen] = useState<GrowthSection | undefined>(section);
  const requested = section ?? chosen;
  const active = available.find((item) => item.id === requested)?.id ?? available[0]?.id;
  if (!active)
    return (
      <p className="text-sm text-muted-foreground">
        Your role does not have access to Growth &amp; Revenue.
      </p>
    );
  const show = (id: GrowthSection) => available.some((item) => item.id === id);
  return (
    <Tabs
      value={active}
      onValueChange={(value) => {
        if (!isGrowthSection(value)) return;
        setChosen(value);
        onSectionChange?.(value);
      }}
      className="space-y-4"
    >
      <h2 className="text-xl font-semibold">Growth &amp; Revenue</h2>
      <div className="pb-1">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 p-1">
          {available.map((item) => (
            <TabsTrigger key={item.id} value={item.id}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {show("offers") && (
        <TabsContent value="offers">
          <PromotionsControlPanel />
        </TabsContent>
      )}
      {show("discounts") && (
        <TabsContent value="discounts">
          <CommercialHubPanel section="discounts" />
        </TabsContent>
      )}
      {show("marketing") && (
        <TabsContent value="marketing">
          <CommercialHubPanel section="marketing" />
        </TabsContent>
      )}
      {show("deals") && (
        <TabsContent value="deals">
          <CommercialHubPanel section="deals" />
        </TabsContent>
      )}
      {show("gifts") && (
        <TabsContent value="gifts">
          <CommercialHubPanel section="vouchers" />
        </TabsContent>
      )}
      {show("plans") && (
        <TabsContent value="plans">
          <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-sm">
            <p className="text-muted-foreground">
              Subscription plans are managed in one place under{" "}
              <b>Finance &amp; Commercial → Subscription Plans</b>.
            </p>
            <Button asChild size="sm" variant="hero">
              <Link to="/admin" search={{ tab: "plans" }}>
                Open Subscription Plans
              </Link>
            </Button>
          </div>
        </TabsContent>
      )}
      {(
        [
          "overview",
          "coupons",
          "vouchers",
          "wallet",
          "campaigns",
          "referrals",
          "affiliates",
          "fraud",
          "disputes",
          "attribution",
          "commission-rules",
          "affiliate-leads",
          "coupon-report",
        ] as const
      )
        .filter(show)
        .map((id) => (
          <TabsContent key={id} value={id}>
            <GrowthRevenuePanel section={id} />
          </TabsContent>
        ))}
    </Tabs>
  );
}
