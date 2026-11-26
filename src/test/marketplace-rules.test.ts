import { describe, expect, it } from "vitest";
import { orderActions } from "@/lib/marketplace-rules";

describe("service order actions", () => {
  it("a quote can be accepted or cancelled", () => expect(orderActions("quoted")).toEqual(["accept_quote", "cancel"]));
  it("a delivery can be approved or sent back", () => expect(orderActions("delivered")).toEqual(["approve", "revision"]));
  it("work in progress cannot be cancelled by the business", () => expect(orderActions("in_progress")).toEqual([]));
  it("completed orders have no actions", () => expect(orderActions("completed")).toEqual([]));
});
