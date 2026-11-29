import { describe, expect, it } from "vitest";
import { bulkRestoreBlock, distActionPerm, groupActionPerms, inActiveBulkLists, reasonOk, smartLifecyclePerm } from "@/lib/bulk-qr/permissions";
import { parseAccess, smartCan } from "@/lib/platform-admin";
import { actionsForView, needsReason } from "@/lib/smart-connect";

const role = (permissions: string[]) => parseAccess({ master: false, role: "Custom", roleKey: "custom", permissions });

describe("each Bulk QR action needs its own permission", () => {
  it("revoke, recall, pause, delete and send are separate", () => {
    expect(distActionPerm("revoke")).toBe("bulk.revoke");
    expect(distActionPerm("recall")).toBe("bulk.recall");
    expect(distActionPerm("pause")).toBe("bulk.pause");
    expect(distActionPerm("delete_qr")).toBe("bulk.delete");
    expect(distActionPerm("send")).toBe("bulk.distribute");
  });
  it("restoring a revoked campaign or batch needs the restore-revoked permission, not campaign edit", () => {
    expect(groupActionPerms("campaign", "restore_revoked")).toEqual(["revoked.restore"]);
    expect(groupActionPerms("batch", "revoke")).toEqual(["bulk.revoke"]);
    expect(groupActionPerms("campaign", "delete")).toEqual(["bulk.campaigns.delete"]);
    expect(groupActionPerms("batch", "delete_unclaimed")).toEqual(["bulk.batches.delete"]);
  });
});

describe("Smart Connect permissions", () => {
  it("revoking a code needs the revoke permission; restoring a revoked one needs restore-revoked", () => {
    expect(smartLifecyclePerm("revoke")).toBe("smart.qr.revoke");
    expect(smartLifecyclePerm("restore_revoked")).toBe("revoked.restore");
    expect(smartLifecyclePerm("soft_delete")).toBe("smart.qr.delete");
  });
  it("a view-only role cannot revoke; the legacy full-access key can", () => {
    expect(smartCan(role(["smart.view"]), "smart.qr.revoke")).toBe(false);
    expect(smartCan(role(["smart_connect.manage"]), "smart.qr.revoke")).toBe(true);
  });
  it("revoke is offered for active and archived codes and always needs a reason", () => {
    expect(actionsForView("active")).toContain("revoke");
    expect(actionsForView("archived")).toContain("revoke");
    expect(actionsForView("deleted")).not.toContain("revoke");
    expect(needsReason("revoke")).toBe(true);
    expect(needsReason("archive")).toBe(false);
  });
});

describe("revoked records stay out of active lists", () => {
  it("revoked and deleted QR codes are hidden; recalled and paused stay visible", () => {
    expect(inActiveBulkLists({ status: "revoked", deleted_at: null })).toBe(false);
    expect(inActiveBulkLists({ status: "available", deleted_at: "2026-01-01" })).toBe(false);
    expect(inActiveBulkLists({ status: "recalled", deleted_at: null })).toBe(true);
    expect(inActiveBulkLists({ status: "suspended", deleted_at: null })).toBe(true);
  });
  it("a revocation reason must be at least 3 characters", () => {
    expect(reasonOk("  ab ")).toBe(false);
    expect(reasonOk("Lost")).toBe(true);
  });
});

describe("restoring a revoked Bulk QR", () => {
  const ok = { status: "revoked", business_id: null, deleted_at: null, batch: { deleted_at: null, revoked_at: null }, campaign: { deleted_at: null, status: "paused", expires_at: null } };
  const now = new Date("2026-06-01T00:00:00Z");
  it("is allowed when its batch and campaign are fine", () => expect(bulkRestoreBlock(ok, now)).toBeNull());
  it("never returns an activated business QR to unclaimed stock", () => expect(bulkRestoreBlock({ ...ok, business_id: "B1" }, now)).toMatch(/never returned/));
  it("needs the batch and campaign restored first", () => {
    expect(bulkRestoreBlock({ ...ok, batch: { deleted_at: null, revoked_at: "2026-01-01" } }, now)).toMatch(/batch is revoked/);
    expect(bulkRestoreBlock({ ...ok, campaign: { ...ok.campaign, status: "revoked" } }, now)).toMatch(/campaign is revoked/);
  });
  it("is refused when the campaign has expired", () => expect(bulkRestoreBlock({ ...ok, campaign: { ...ok.campaign, expires_at: "2026-05-01T00:00:00Z" } }, now)).toMatch(/expired/));
});
