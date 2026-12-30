import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewWriter } from "@/components/review/ReviewWriter";
import { DEFAULT_ORDER_REVIEW_CONFIG } from "@/lib/review-page-styles";
import { DEFAULT_REVIEW_SETTINGS, type ServiceItem } from "@/lib/review-rules";
import type { PublicOrderReviewContext } from "@/lib/order-review";

function renderWithQuery(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const services: ServiceItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    emoji: "🍽️",
    name: "Biryani",
    description: "",
    service_type: "repeat",
    service_category: "Non-Veg",
    sub_services: ["Chicken Dum Biryani", "Mutton Dum Biryani"],
  },
];

const orderContext: PublicOrderReviewContext = {
  orderId: "550e8400-e29b-41d4-a716-446655440000",
  orderNo: 42,
  mode: "dine_in",
  tableLabel: "T4",
  createdAt: "2026-12-30T11:00:00Z",
  items: [
    { name: "Chicken Dum Biryani", qty: 1, diet: "non_veg" },
    { name: "Irani Chai", qty: 2, diet: "veg" },
  ],
};

describe("OrderReviewBanner & non-forced customer controls", () => {
  afterEach(cleanup);

  it("does not render order banner on normal non-order review flows", () => {
    renderWithQuery(
      <ReviewWriter
        styleId="quick"
        services={services}
        staff={[]}
        businessType="food_beverage"
        checklist={[]}
        settings={DEFAULT_REVIEW_SETTINGS}
        options={{ language: "English", tone: "natural", length: "medium" }}
        onOptionsChange={() => {}}
        busy={false}
        onWrite={() => {}}
      />,
    );

    expect(screen.queryByRole("region", { name: /Order 42 selections/i })).toBeNull();
  });

  it("auto-selects ordered dishes once, lets customer remove/add freely without forcing back, and submits only kept items", () => {
    const onWrite = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ReviewWriter
          styleId="one_click"
          services={services}
          staff={[]}
          businessType="food_beverage"
          checklist={[]}
          settings={DEFAULT_REVIEW_SETTINGS}
          options={{ language: "English", tone: "natural", length: "medium" }}
          onOptionsChange={() => {}}
          busy={false}
          orderContext={orderContext}
          orderReviewConfig={{
            ...DEFAULT_ORDER_REVIEW_CONFIG,
            additionalKeywords: ["Authentic taste", "Freshly prepared"],
          }}
          onWrite={onWrite}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("region", { name: /Order 42 selections/i })).toBeTruthy();

    // Remove "Chicken Dum Biryani" and "Authentic taste", add "Spicy flavours"
    fireEvent.click(screen.getByTitle("Remove Chicken Dum Biryani"));
    fireEvent.click(screen.getByTitle("Remove keyword Authentic taste"));
    fireEvent.change(screen.getByLabelText("Add additional keyword"), { target: { value: "Spicy flavours" } });
    fireEvent.click(screen.getByRole("button", { name: /Add keyword/i }));

    // Re-render simulating background config refresh -> removed dish must NEVER be forced back!
    rerender(
      <QueryClientProvider client={qc}>
        <ReviewWriter
          styleId="one_click"
          services={services}
          staff={[]}
          businessType="food_beverage"
          checklist={[]}
          settings={DEFAULT_REVIEW_SETTINGS}
          options={{ language: "English", tone: "natural", length: "medium" }}
          onOptionsChange={() => {}}
          busy={false}
          orderContext={orderContext}
          orderReviewConfig={{
            ...DEFAULT_ORDER_REVIEW_CONFIG,
            additionalKeywords: ["Authentic taste", "Freshly prepared"],
          }}
          onWrite={onWrite}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByTitle("Add Chicken Dum Biryani").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /Generate review now/i }));

    expect(onWrite).toHaveBeenCalledTimes(1);
    const sent = onWrite.mock.calls[0]![0];
    expect(sent.orderedItems).toEqual(["Irani Chai"]);
    expect(sent.orderKeywords).toContain("Freshly prepared");
    expect(sent.orderKeywords).toContain("Spicy flavours");
    expect(sent.orderKeywords).not.toContain("Authentic taste");
  });

  it("shows Invoice / Counter and In-store / Counter labels instead of Dine-in for non-food businesses", () => {
    renderWithQuery(
      <ReviewWriter
        styleId="quick"
        services={[]}
        staff={[]}
        businessType="beauty_personal_care"
        checklist={[]}
        settings={DEFAULT_REVIEW_SETTINGS}
        options={{ language: "English", tone: "natural", length: "medium" }}
        onOptionsChange={() => {}}
        busy={false}
        orderContext={{
          orderId: "550e8400-e29b-41d4-a716-446655440099",
          orderNo: 88,
          mode: "invoice",
          tableLabel: "",
          createdAt: "2026-12-30T11:00:00Z",
          items: [{ name: "Keratin Hair Treatment", qty: 1 }],
        }}
        onWrite={() => {}}
      />,
    );

    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading.textContent).toContain("Invoice / Counter");
    expect(heading.textContent).not.toContain("Dine-in");
  });
});
