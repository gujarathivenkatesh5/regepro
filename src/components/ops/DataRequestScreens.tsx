import type { ModuleProps } from "./common";
import { DeletionRequestsPanel } from "@/components/data/DeletionRequestsPanel";

/** Settings → Data & deletion requests. The database decides who may ask, decide and see each request. */
export function DataRequestsScreen({ businessId, perms }: ModuleProps) {
  return <DeletionRequestsPanel businessId={businessId} canManage={perms.all} />;
}
