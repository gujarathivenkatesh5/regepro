import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CommercialHubPanel } from "./CommercialHubPanel";
import { GrowthRevenuePanel } from "./GrowthRevenuePanel";
import { PromotionsControlPanel } from "./PromotionsControlPanel";
import { DeletedQrCodes } from "@/components/manage/DeletedQrCodes";

export function PromotionSuitePanel({ permissions }: { permissions: string[] }) {
  const commercial = permissions.includes("growth.manage") || permissions.includes("payments.manage");
  const growth = permissions.includes("growth.manage");
  return <Tabs defaultValue="offers" className="space-y-4">
    <h2 className="text-xl font-semibold">Vouchers, Discounts &amp; Marketing</h2>
    <div className="overflow-x-auto"><TabsList className="h-auto flex-wrap justify-start">
      <TabsTrigger value="offers">Vouchers &amp; business coupons</TabsTrigger>
      {commercial && <><TabsTrigger value="discounts">Discounts</TabsTrigger><TabsTrigger value="marketing">Marketing plans</TabsTrigger><TabsTrigger value="deals">Custom deals</TabsTrigger><TabsTrigger value="gifts">Gift credits</TabsTrigger></>}
      {growth && <><TabsTrigger value="coupons">Subscription coupons</TabsTrigger><TabsTrigger value="wallet">Wallet credits</TabsTrigger><TabsTrigger value="campaigns">Campaigns</TabsTrigger><TabsTrigger value="analytics">Paid-sales analytics</TabsTrigger></>}
      {permissions.includes("businesses.view") && <TabsTrigger value="deleted-qr">Deleted review QR codes</TabsTrigger>}
    </TabsList></div>
    <TabsContent value="offers"><PromotionsControlPanel /></TabsContent>
    {commercial && <><TabsContent value="discounts"><CommercialHubPanel section="discounts" /></TabsContent><TabsContent value="marketing"><CommercialHubPanel section="marketing" /></TabsContent><TabsContent value="deals"><CommercialHubPanel section="deals" /></TabsContent><TabsContent value="gifts"><CommercialHubPanel section="vouchers" /></TabsContent></>}
    {growth && <><TabsContent value="coupons"><GrowthRevenuePanel section="coupons" /></TabsContent><TabsContent value="wallet"><GrowthRevenuePanel section="wallet" /></TabsContent><TabsContent value="campaigns"><GrowthRevenuePanel section="campaigns" /></TabsContent><TabsContent value="analytics"><GrowthRevenuePanel section="overview" /></TabsContent></>}
    {permissions.includes("businesses.view") && <TabsContent value="deleted-qr"><DeletedQrCodes /></TabsContent>}
  </Tabs>;
}