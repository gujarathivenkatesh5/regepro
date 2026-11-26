// Which buttons a business sees on a service order; mirrors respond_service_order in the database.
export const SERVICE_ORDER_STATUS: Record<string, string> = {
  requested: "Requested", quoted: "Quote ready", in_progress: "In progress", review: "Ready for review", revision: "Changes asked",
  delivered: "Delivered", completed: "Completed", cancelled: "Cancelled",
};
export type OrderAction = "accept_quote" | "approve" | "revision" | "cancel";
export function orderActions(status: string): OrderAction[] {
  if (status === "quoted") return ["accept_quote", "cancel"];
  if (status === "requested") return ["cancel"];
  if (status === "delivered" || status === "review") return ["approve", "revision"];
  return [];
}
