import { createServerFn } from "@tanstack/react-start";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LOYALTY_KEYS } from "./loyalty-access";
import { BUSINESS_ID_RE } from "./business-id";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { readAllPages } from "./complete-read";
import { maskPhone, type WalletKind } from "./wallet-admin";
import type { UntypedDbClient } from "./untyped-db";

const walletKindSchema = z.enum(["card", "pack", "voucher", "account", "spin", "challenge", "gift"]);
const uuid = z.string().uuid();
const bizId = z.string().regex(BUSINESS_ID_RE);

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function makeCode(len = 8): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += CODE_CHARS[bytes[i]! % CODE_CHARS.length];
  return out;
}

function phoneKeyOf(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : d;
}

type AuthResult = {
  isPlatform: boolean;
  isMaster: boolean;
  scope: "platform" | "owner";
  businessId: string | null;
};

async function requireWalletAccess(
  context: { supabase: unknown; userId: string },
  opts: { mode: "view" | "manage"; businessId?: string | null },
): Promise<AuthResult> {
  const client = context.supabase as RpcClient;
  const masterRes = await client.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  const isMaster = masterRes.data === true;
  if (isMaster) {
    return {
      isPlatform: true,
      isMaster: true,
      scope: opts.businessId ? "owner" : "platform",
      businessId: opts.businessId ?? null,
    };
  }
  const perms = opts.mode === "view" ? ["wallets.view", "wallets.manage"] : ["wallets.manage"];
  const isPlatform = await hasPlatformPermOrMaster(context, perms);
  if (isPlatform) {
    if (opts.mode === "manage" && opts.businessId) {
      const va = await client.rpc("view_as_active_for", { _business_id: opts.businessId });
      if (va.error) throw new Error(`Couldn't verify View-As status: ${va.error.message}`);
      if (va.data === true) throw new Error("Exit View-As before making changes.");
    }
    return {
      isPlatform: true,
      isMaster: false,
      scope: opts.businessId ? "owner" : "platform",
      businessId: opts.businessId ?? null,
    };
  }
  if (opts.businessId) {
    const allowed =
      opts.mode === "view"
        ? await client.rpc("has_any_business_permission", {
            _business_id: opts.businessId,
            _permissions: [...LOYALTY_KEYS],
          })
        : await client.rpc("has_business_permission", {
            _business_id: opts.businessId,
            _permission: "loyalty.manage",
          });
    const canManageLoyalty = await client.rpc("has_business_permission", {
      _business_id: opts.businessId,
      _permission: "loyalty.manage",
    });
    const canBiz = await client.rpc("can_manage_business", { _business_id: opts.businessId });
    const ok =
      opts.mode === "view"
        ? allowed.data === true || canManageLoyalty.data === true || canBiz.data === true
        : canManageLoyalty.data === true || canBiz.data === true;
    if (!ok) {
      throw new Error(
        opts.mode === "view"
          ? "You don't have permission to view wallets for this business."
          : "Only the business owner or a loyalty manager can manage wallets.",
      );
    }
    if (opts.mode === "manage") {
      const va = await client.rpc("view_as_active_for", { _business_id: opts.businessId });
      if (va.error) throw new Error(`Couldn't verify View-As status: ${va.error.message}`);
      if (va.data === true) throw new Error("Exit View-As before making changes.");
    }
    return {
      isPlatform: false,
      isMaster: false,
      scope: "owner",
      businessId: opts.businessId,
    };
  }
  if (isPlatform) {
    return { isPlatform: true, isMaster: false, scope: "platform", businessId: null };
  }
  throw new Error("You don't have permission for Customer Wallet Management.");
}

async function resolveItemBusiness(
  db: UntypedDbClient,
  kind: WalletKind,
  id: string,
): Promise<string | null> {
  const table =
    kind === "card"
      ? "loyalty_cards"
      : kind === "pack"
        ? "loyalty_visit_packs"
        : kind === "voucher"
          ? "customer_vouchers"
          : kind === "spin"
            ? "loyalty_spin_cards"
            : kind === "challenge"
              ? "loyalty_challenge_cards"
              : kind === "gift"
                ? "loyalty_gifts"
                : "loyalty_accounts";
  const r = await db.from<{ business_id: string }>(table).select("business_id").eq("id", id).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data?.business_id ?? null;
}

async function findOrCreateCustomer(
  db: UntypedDbClient,
  businessId: string,
  name: string,
  phone: string,
): Promise<string> {
  const pkey = phoneKeyOf(phone);
  if (pkey.length >= 8) {
    const existing = await db
      .from<{ id: string }>("customers")
      .select("id")
      .eq("business_id", businessId)
      .eq("phone_key", pkey)
      .order("created_at")
      .limit(1)
      .maybeSingle();
    if (existing.error) {
      throw new Error(`Couldn't verify existing customer: ${existing.error.message}`);
    }
    if (existing.data?.id) return existing.data.id;
  }
  const inserted = await db
    .from<{ id: string }>("customers")
    .insert({
      business_id: businessId,
      name: name.trim(),
      phone: phone.trim(),
      source: "loyalty",
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data?.id) {
    throw new Error(inserted.error?.message || "Couldn't create customer record.");
  }
  return inserted.data.id;
}

export type UnifiedWalletRow = {
  kind: WalletKind;
  id: string;
  business_id: string;
  bid: string | null;
  business_name: string;
  program_name: string;
  name: string;
  phone_masked: string;
  code: string;
  balance_label: string;
  raw_status: string;
  status_label: string;
  frozen: boolean;
  frozen_scope: string | null;
  in_wallet: boolean;
  reward_ready: boolean;
  expires_at: string | null;
  created_at: string;
  sort_at: string;
  url: string;
};

export type UnifiedWalletSummary = {
  total: number;
  cards: number;
  packs: number;
  vouchers: number;
  accounts: number;
  spin: number;
  challenge: number;
  gifts: number;
  frozen: number;
  in_wallet: number;
  inactive: number;
};

export const listAllWallets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId.optional(),
        kind: z.enum(["all", "card", "pack", "voucher", "account", "spin", "challenge", "gift"]).default("all"),
        status: z
          .enum(["all", "active", "frozen", "inactive", "expired", "in_wallet", "reward_ready"])
          .default("all"),
        business: z.string().trim().max(40).default(""),
        q: z.string().trim().max(120).default(""),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ total: number; rows: UnifiedWalletRow[]; summary: UnifiedWalletSummary }> => {
      const auth = await requireWalletAccess(context, {
        mode: "view",
        businessId: data.businessId ?? null,
      });
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = supabaseAdmin as unknown as UntypedDbClient;

      let targetBusinessIds: string[] | null = auth.businessId ? [auth.businessId] : null;
      const bizFilter = data.business.trim().replace(/[^a-zA-Z0-9_-]/g, "");
      if (!auth.businessId && bizFilter) {
        const up = bizFilter.toUpperCase();
        const found = await db
          .from<{ id: string }>("businesses")
          .select("id")
          .or(`id.eq.${bizFilter},bid.eq.${up}`);
        if (found.error) throw new Error(found.error.message);
        targetBusinessIds = (found.data ?? []).map((b) => b.id);
        if (targetBusinessIds.length === 0) {
          return {
            total: 0,
            rows: [],
            summary: {
              total: 0,
              cards: 0,
              packs: 0,
              vouchers: 0,
              accounts: 0,
              spin: 0,
              challenge: 0,
              gifts: 0,
              frozen: 0,
              in_wallet: 0,
              inactive: 0,
            },
          };
        }
      }

      const scopeEq = <T>(q: T): T => {
        if (!targetBusinessIds) return q;
        const filterable = q as {
          eq: (col: string, val: string) => T;
          in: (col: string, vals: string[]) => T;
        };
        return targetBusinessIds.length === 1
          ? filterable.eq("business_id", targetBusinessIds[0]!)
          : filterable.in("business_id", targetBusinessIds);
      };

      type BizRow = { id: string; name: string; bid: string | null };
      type ProgRow = { id: string; name: string; card_type: string; stamps_required: number };
      type CustRow = { id: string; name: string; phone: string };
      type CardRow = {
        id: string;
        business_id: string;
        program_id: string;
        name: string;
        phone: string;
        code: string;
        stamps: number;
        rewards_available: number;
        wallet_user_id: string | null;
        frozen_at: string | null;
        frozen_scope: string | null;
        last_stamp_at: string | null;
        created_at: string;
      };
      type PackRow = {
        id: string;
        business_id: string;
        program_id: string;
        name: string;
        phone: string;
        code: string;
        visits_total: number;
        visits_used: number;
        status: string;
        expires_at: string | null;
        frozen_at: string | null;
        frozen_scope: string | null;
        sold_at: string;
      };
      type VoucherRow = {
        id: string;
        business_id: string;
        name: string;
        phone: string;
        code: string;
        title: string;
        kind: string;
        discount_type: string | null;
        value: number | null;
        reward: string;
        used_count: number;
        max_uses: number;
        status: string;
        expires_at: string | null;
        frozen_at: string | null;
        frozen_scope: string | null;
        issued_at: string;
      };
      type AccountRow = {
        id: string;
        business_id: string;
        program_id: string;
        customer_id: string | null;
        code: string;
        card_type: string;
        balance: number;
        tier: string;
        status: string;
        expires_at: string | null;
        frozen_at: string | null;
        frozen_scope: string | null;
        created_at: string;
        updated_at: string;
      };

      type SpinProgRow = { id: string; name: string; visits_per_spin: number };
      type SpinCardRow = {
        id: string;
        business_id: string;
        program_id: string;
        code: string;
        customer_name: string;
        phone_key: string;
        visits_balance: number;
        total_spins: number;
        last_visit_at: string | null;
        frozen: boolean;
        created_at: string;
      };
      type ChalProgRow = { id: string; name: string; days: number };
      type ChalCardRow = {
        id: string;
        business_id: string;
        program_id: string;
        code: string;
        customer_name: string;
        phone_key: string;
        balance: number;
        completed_count: number;
        last_check_in_at: string | null;
        frozen: boolean;
        created_at: string;
      };
      type GiftRow = {
        id: string;
        business_id: string;
        card_kind: string;
        card_code: string;
        customer_name: string;
        title: string;
        source: string;
        expires_at: string;
        redeemed_at: string | null;
        created_at: string;
      };

      const [
        bizRows,
        progRows,
        custRows,
        cards,
        packs,
        vouchers,
        accounts,
        pointsRows,
        packPass,
        vchPass,
        accPass,
        spinProgs,
        spinCards,
        chalProgs,
        chalCards,
        gifts,
      ] = await Promise.all([
          targetBusinessIds
            ? db
                .from<BizRow>("businesses")
                .select("id,name,bid")
                .in("id", targetBusinessIds)
                .then((r) => {
                  if (r.error) throw new Error(`Couldn't load businesses: ${r.error.message}`);
                  return r.data ?? [];
                })
            : readAllPages<BizRow>((a, b) =>
                db.from<BizRow>("businesses").select("id,name,bid").order("id").range(a, b),
              ),
          readAllPages<ProgRow>((a, b) =>
            scopeEq(
              db
                .from<ProgRow>("loyalty_programs")
                .select("id,name,card_type,stamps_required")
                .order("id"),
            ).range(a, b),
          ),
          readAllPages<CustRow>((a, b) =>
            scopeEq(db.from<CustRow>("customers").select("id,name,phone").order("id")).range(a, b),
          ),
          readAllPages<CardRow>((a, b) =>
            scopeEq(
              db
                .from<CardRow>("loyalty_cards")
                .select(
                  "id,business_id,program_id,name,phone,code,stamps,rewards_available,wallet_user_id,frozen_at,frozen_scope,last_stamp_at,created_at",
                )
                .order("id"),
            ).range(a, b),
          ),
          readAllPages<PackRow>((a, b) =>
            scopeEq(
              db
                .from<PackRow>("loyalty_visit_packs")
                .select(
                  "id,business_id,program_id,name,phone,code,visits_total,visits_used,status,expires_at,frozen_at,frozen_scope,sold_at",
                )
                .order("id"),
            ).range(a, b),
          ),
          readAllPages<VoucherRow>((a, b) =>
            scopeEq(
              db
                .from<VoucherRow>("customer_vouchers")
                .select(
                  "id,business_id,name,phone,code,title,kind,discount_type,value,reward,used_count,max_uses,status,expires_at,frozen_at,frozen_scope,issued_at",
                )
                .order("id"),
            ).range(a, b),
          ),
          readAllPages<AccountRow>((a, b) =>
            scopeEq(
              db
                .from<AccountRow>("loyalty_accounts")
                .select(
                  "id,business_id,program_id,customer_id,code,card_type,balance,tier,status,expires_at,frozen_at,frozen_scope,created_at,updated_at",
                )
                .order("id"),
            ).range(a, b),
          ),
          readAllPages<{ business_id: string; customer_id: string; balance: number }>((a, b) =>
            scopeEq(
              db
                .from<{ business_id: string; customer_id: string; balance: number }>("customer_points")
                .select("business_id,customer_id,balance")
                .order("customer_id"),
            ).range(a, b),
          ),
          readAllPages<{ pack_id: string }>((a, b) =>
            db
              .from<{ pack_id: string }>("visit_pack_wallet_passes")
              .select("pack_id")
              .eq("status", "active")
              .order("pack_id")
              .range(a, b),
          ),
          readAllPages<{ voucher_id: string }>((a, b) =>
            db
              .from<{ voucher_id: string }>("customer_voucher_wallet_passes")
              .select("voucher_id")
              .eq("status", "active")
              .order("voucher_id")
              .range(a, b),
          ),
          readAllPages<{ account_id: string }>((a, b) =>
            db
              .from<{ account_id: string }>("loyalty_account_wallet_passes")
              .select("account_id")
              .eq("status", "active")
              .order("account_id")
              .range(a, b),
          ),
          readAllPages<SpinProgRow>((a, b) =>
            scopeEq(
              db.from<SpinProgRow>("loyalty_spin_programs").select("id,name,visits_per_spin").order("id"),
            ).range(a, b),
          ).catch((e) => {
            console.error("[listAllWallets] loyalty_spin_programs read failed", e);
            return [] as SpinProgRow[];
          }),
          readAllPages<SpinCardRow>((a, b) =>
            scopeEq(
              db
                .from<SpinCardRow>("loyalty_spin_cards")
                .select("id,business_id,program_id,code,customer_name,phone_key,visits_balance,total_spins,last_visit_at,frozen,created_at")
                .order("id"),
            ).range(a, b),
          ).catch((e) => {
            console.error("[listAllWallets] loyalty_spin_cards read failed", e);
            return [] as SpinCardRow[];
          }),
          readAllPages<ChalProgRow>((a, b) =>
            scopeEq(
              db.from<ChalProgRow>("loyalty_challenge_programs").select("id,name,days").order("id"),
            ).range(a, b),
          ).catch((e) => {
            console.error("[listAllWallets] loyalty_challenge_programs read failed", e);
            return [] as ChalProgRow[];
          }),
          readAllPages<ChalCardRow>((a, b) =>
            scopeEq(
              db
                .from<ChalCardRow>("loyalty_challenge_cards")
                .select("id,business_id,program_id,code,customer_name,phone_key,balance,completed_count,last_check_in_at,frozen,created_at")
                .order("id"),
            ).range(a, b),
          ).catch((e) => {
            console.error("[listAllWallets] loyalty_challenge_cards read failed", e);
            return [] as ChalCardRow[];
          }),
          readAllPages<GiftRow>((a, b) =>
            scopeEq(
              db
                .from<GiftRow>("loyalty_gifts")
                .select("id,business_id,card_kind,card_code,customer_name,title,source,expires_at,redeemed_at,created_at")
                .order("id"),
            ).range(a, b),
          ).catch((e) => {
            console.error("[listAllWallets] loyalty_gifts read failed", e);
            return [] as GiftRow[];
          }),
        ]);

      const bizMap = new Map(bizRows.map((b) => [b.id, b]));
      const progMap = new Map(progRows.map((p) => [p.id, p]));
      const custMap = new Map(custRows.map((c) => [c.id, c]));
      const pointsMap = new Map(pointsRows.map((pt) => [`${pt.business_id}:${pt.customer_id}`, Number(pt.balance ?? 0)]));
      const packPassSet = new Set(packPass.map((p) => p.pack_id));
      const vchPassSet = new Set(vchPass.map((p) => p.voucher_id));
      const accPassSet = new Set(accPass.map((p) => p.account_id));
      const spinProgMap = new Map(spinProgs.map((p) => [p.id, p]));
      const chalProgMap = new Map(chalProgs.map((p) => [p.id, p]));

      const now = Date.now();
      const all: UnifiedWalletRow[] = [];

      for (const c of cards) {
        const b = bizMap.get(c.business_id);
        const p = progMap.get(c.program_id);
        const frozen = !!c.frozen_at;
        all.push({
          kind: "card",
          id: c.id,
          business_id: c.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? c.business_id,
          program_name: p?.name ?? "Stamp card",
          name: c.name,
          phone_masked: maskPhone(c.phone),
          code: c.code,
          balance_label: `${c.stamps}/${p?.stamps_required ?? "?"} stamps${c.rewards_available > 0 ? ` · ${c.rewards_available} ready` : ""}`,
          raw_status: frozen ? "frozen" : "active",
          status_label: frozen ? (c.frozen_scope === "owner" ? "On hold (owner)" : "On hold") : "Active",
          frozen,
          frozen_scope: c.frozen_scope,
          in_wallet: !!c.wallet_user_id,
          reward_ready: c.rewards_available > 0,
          expires_at: null,
          created_at: c.created_at,
          sort_at: c.last_stamp_at ?? c.created_at,
          url: `/stamp-card/${c.code}`,
        });
      }

      for (const k of packs) {
        const b = bizMap.get(k.business_id);
        const p = progMap.get(k.program_id);
        const frozen = !!k.frozen_at;
        const expired = !!k.expires_at && new Date(k.expires_at).getTime() <= now;
        const left = Math.max(0, k.visits_total - k.visits_used);
        const label = frozen
          ? k.frozen_scope === "owner"
            ? "On hold (owner)"
            : "On hold"
          : k.status === "refunded"
            ? "Refunded"
            : expired
              ? "Expired"
              : left === 0
                ? "Used up"
                : "Active";
        all.push({
          kind: "pack",
          id: k.id,
          business_id: k.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? k.business_id,
          program_name: p?.name ?? "Visit pack",
          name: k.name,
          phone_masked: maskPhone(k.phone),
          code: k.code,
          balance_label: `${left}/${k.visits_total} visits left`,
          raw_status: k.status,
          status_label: label,
          frozen,
          frozen_scope: k.frozen_scope,
          in_wallet: packPassSet.has(k.id),
          reward_ready: false,
          expires_at: k.expires_at,
          created_at: k.sold_at,
          sort_at: k.sold_at,
          url: `/visit-pack/${k.code}`,
        });
      }

      for (const v of vouchers) {
        const b = bizMap.get(v.business_id);
        const frozen = !!v.frozen_at;
        const expired = !!v.expires_at && new Date(v.expires_at).getTime() <= now;
        const left = Math.max(0, v.max_uses - v.used_count);
        const offer =
          v.kind === "reward"
            ? v.reward
            : v.discount_type === "percent"
              ? `${Number(v.value ?? 0)}% off`
              : `${Number(v.value ?? 0)} off`;
        const label = frozen
          ? v.frozen_scope === "owner"
            ? "On hold (owner)"
            : "On hold"
          : v.status === "revoked"
            ? "Cancelled"
            : expired
              ? "Expired"
              : left === 0
                ? "Used up"
                : "Active";
        all.push({
          kind: "voucher",
          id: v.id,
          business_id: v.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? v.business_id,
          program_name: v.title,
          name: v.name,
          phone_masked: maskPhone(v.phone),
          code: v.code,
          balance_label: `${offer} · ${left}/${v.max_uses} left`,
          raw_status: v.status,
          status_label: label,
          frozen,
          frozen_scope: v.frozen_scope,
          in_wallet: vchPassSet.has(v.id),
          reward_ready: false,
          expires_at: v.expires_at,
          created_at: v.issued_at,
          sort_at: v.issued_at,
          url: `/my-voucher/${v.code}`,
        });
      }

      for (const a of accounts) {
        const b = bizMap.get(a.business_id);
        const p = progMap.get(a.program_id);
        const c = a.customer_id ? custMap.get(a.customer_id) : undefined;
        const frozen = !!a.frozen_at;
        const expired = !!a.expires_at && new Date(a.expires_at).getTime() <= now;
        const label = frozen
          ? a.frozen_scope === "owner"
            ? "On hold (owner)"
            : "On hold"
          : a.status === "revoked"
            ? "Cancelled"
            : expired
              ? "Expired"
              : "Active";
        all.push({
          kind: "account",
          id: a.id,
          business_id: a.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? a.business_id,
          program_name: p?.name ?? a.card_type,
          name: c?.name ?? "Unlinked customer",
          phone_masked: c ? maskPhone(c.phone) : "",
          code: a.code,
          balance_label:
            a.card_type === "membership"
              ? `${a.tier || "Member"} tier`
              : a.card_type === "points" && a.customer_id
                ? `${pointsMap.get(`${a.business_id}:${a.customer_id}`) ?? 0} (points)`
                : `${Number(a.balance ?? 0)} (${a.card_type})`,
          raw_status: a.status,
          status_label: label,
          frozen,
          frozen_scope: a.frozen_scope,
          in_wallet: accPassSet.has(a.id),
          reward_ready: false,
          expires_at: a.expires_at,
          created_at: a.created_at,
          sort_at: a.updated_at || a.created_at,
          url: `/loyalty-card/${a.code}`,
        });
      }

      for (const s of spinCards) {
        const b = bizMap.get(s.business_id);
        const p = spinProgMap.get(s.program_id);
        all.push({
          kind: "spin",
          id: s.id,
          business_id: s.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? s.business_id,
          program_name: p?.name ?? "Spin-to-Win",
          name: s.customer_name,
          phone_masked: maskPhone(s.phone_key),
          code: s.code,
          balance_label: `${s.visits_balance}/${p?.visits_per_spin ?? "?"} visits · ${s.total_spins} spins`,
          raw_status: s.frozen ? "frozen" : "active",
          status_label: s.frozen ? "On hold" : "Active",
          frozen: s.frozen,
          frozen_scope: null,
          in_wallet: false,
          reward_ready: !!p && s.visits_balance >= p.visits_per_spin,
          expires_at: null,
          created_at: s.created_at,
          sort_at: s.last_visit_at ?? s.created_at,
          url: `/spin/${s.code}`,
        });
      }

      for (const ch of chalCards) {
        const b = bizMap.get(ch.business_id);
        const p = chalProgMap.get(ch.program_id);
        all.push({
          kind: "challenge",
          id: ch.id,
          business_id: ch.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? ch.business_id,
          program_name: p?.name ?? "Challenge",
          name: ch.customer_name,
          phone_masked: maskPhone(ch.phone_key),
          code: ch.code,
          balance_label: `${ch.balance}/${p?.days ?? "?"} days · ${ch.completed_count} done`,
          raw_status: ch.frozen ? "frozen" : "active",
          status_label: ch.frozen ? "On hold" : "Active",
          frozen: ch.frozen,
          frozen_scope: null,
          in_wallet: false,
          reward_ready: !!p && ch.balance >= p.days,
          expires_at: null,
          created_at: ch.created_at,
          sort_at: ch.last_check_in_at ?? ch.created_at,
          url: `/challenge/${ch.code}`,
        });
      }

      for (const g of gifts) {
        const b = bizMap.get(g.business_id);
        const expired = !!g.expires_at && new Date(g.expires_at).getTime() <= now;
        const used = !!g.redeemed_at;
        all.push({
          kind: "gift",
          id: g.id,
          business_id: g.business_id,
          bid: b?.bid ?? null,
          business_name: b?.name ?? g.business_id,
          program_name: `${g.card_kind} · ${g.source.replace(/_/g, " ")}`,
          name: g.customer_name || "Customer gift",
          phone_masked: "",
          code: g.card_code,
          balance_label: g.title,
          raw_status: used ? "revoked" : "active",
          status_label: used ? "Collected" : expired ? "Expired" : "Ready",
          frozen: false,
          frozen_scope: null,
          in_wallet: false,
          reward_ready: !used && !expired,
          expires_at: g.expires_at,
          created_at: g.created_at,
          sort_at: g.redeemed_at ?? g.created_at,
          url: "",
        });
      }

      const summary: UnifiedWalletSummary = {
        total: all.length,
        cards: cards.length,
        packs: packs.length,
        vouchers: vouchers.length,
        accounts: accounts.length,
        spin: spinCards.length,
        challenge: chalCards.length,
        gifts: gifts.length,
        frozen: all.filter((r) => r.frozen).length,
        in_wallet: all.filter((r) => r.in_wallet).length,
        inactive: all.filter((r) => r.raw_status === "revoked" || r.raw_status === "refunded").length,
      };

      const qLow = data.q.trim().toLowerCase();
      const qDigits = qLow.replace(/\D/g, "");
      const phoneLookup = new Map<string, string>();
      for (const c of cards) phoneLookup.set(`card:${c.id}`, phoneKeyOf(c.phone));
      for (const k of packs) phoneLookup.set(`pack:${k.id}`, phoneKeyOf(k.phone));
      for (const v of vouchers) phoneLookup.set(`voucher:${v.id}`, phoneKeyOf(v.phone));
      for (const s of spinCards) phoneLookup.set(`spin:${s.id}`, phoneKeyOf(s.phone_key));
      for (const ch of chalCards) phoneLookup.set(`challenge:${ch.id}`, phoneKeyOf(ch.phone_key));
      for (const a of accounts) {
        const c = a.customer_id ? custMap.get(a.customer_id) : undefined;
        phoneLookup.set(`account:${a.id}`, c ? phoneKeyOf(c.phone) : "");
      }

      const filtered = all
        .filter((r) => {
          if (data.kind !== "all" && r.kind !== data.kind) return false;
          const isExpired = !!r.expires_at && new Date(r.expires_at).getTime() <= now;
          const isInactive = r.raw_status === "revoked" || r.raw_status === "refunded";
          if (data.status === "active" && (r.frozen || isInactive || isExpired)) return false;
          if (data.status === "frozen" && !r.frozen) return false;
          if (data.status === "inactive" && !isInactive) return false;
          if (data.status === "expired" && !isExpired) return false;
          if (data.status === "in_wallet" && !r.in_wallet) return false;
          if (data.status === "reward_ready" && !r.reward_ready) return false;
          if (qLow) {
            const hay = `${r.name} ${r.code} ${r.business_name} ${r.bid ?? ""} ${r.program_name}`.toLowerCase();
            const pk = phoneLookup.get(`${r.kind}:${r.id}`) ?? "";
            const matchText = hay.includes(qLow);
            const matchPhone = qDigits.length >= 4 && pk.includes(qDigits);
            if (!matchText && !matchPhone) return false;
          }
          return true;
        })
        .sort((a, b) => b.sort_at.localeCompare(a.sort_at));

      return {
        total: filtered.length,
        rows: filtered.slice(data.offset, data.offset + data.limit),
        summary,
      };
    },
  );

export const getWalletFormOptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId.optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const auth = await requireWalletAccess(context, {
      mode: "manage",
      businessId: data.businessId ?? null,
    });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as UntypedDbClient;
    type Biz = { id: string; bid: string | null; name: string };
    type Prog = {
      id: string;
      business_id: string;
      name: string;
      card_type: string;
      active: boolean;
      stamps_required: number;
      pack_visits: number | null;
      pack_price: number | null;
      account_tiers: string[] | null;
    };
    const [businesses, programs] = await Promise.all([
      auth.businessId
        ? db.from<Biz>("businesses").select("id,bid,name").eq("id", auth.businessId)
        : readAllPages<Biz>((a, b) =>
            db
              .from<Biz>("businesses")
              .select("id,bid,name")
              .is("deleted_at", null)
              .is("archived_at", null)
              .order("name")
              .order("id")
              .range(a, b),
          ).then((rows) => ({ data: rows, error: null })),
      auth.businessId
        ? readAllPages<Prog>((a, b) =>
            db
              .from<Prog>("loyalty_programs")
              .select("id,business_id,name,card_type,active,stamps_required,pack_visits,pack_price,account_tiers")
              .eq("business_id", auth.businessId!)
              .is("archived_at", null)
              .order("created_at", { ascending: false })
              .order("id")
              .range(a, b),
          )
        : readAllPages<Prog>((a, b) =>
            db
              .from<Prog>("loyalty_programs")
              .select("id,business_id,name,card_type,active,stamps_required,pack_visits,pack_price,account_tiers")
              .is("archived_at", null)
              .order("created_at", { ascending: false })
              .order("id")
              .range(a, b),
          ),
    ]);
    if (businesses.error) throw new Error(businesses.error.message);
    return {
      businesses: (businesses.data ?? []) as Biz[],
      programs,
    };
  });

export type WalletDetailEvent = {
  id: string;
  kind: string;
  amount: number;
  note: string;
  created_at: string;
};

export type WalletCell = string | number | boolean | null;

export type HolderCardLink = {
  kind: WalletKind;
  id: string;
  code: string;
  label: string;
  balanceLabel: string;
  statusLabel: string;
  url: string;
};

export type WalletDetailResponse = {
  kind: WalletKind;
  id: string;
  business_id: string;
  business_name: string;
  bid: string | null;
  program_name: string;
  code: string;
  url: string;
  raw: Record<string, WalletCell>;
  events: WalletDetailEvent[];
  program: Record<string, WalletCell> | null;
  holderCards: HolderCardLink[];
  in_wallet: boolean;
  frozen: boolean;
  frozen_scope: string | null;
  frozen_reason: string | null;
  frozen_at: string | null;
  canManage: boolean;
  isMaster: boolean;
  isPlatform: boolean;
};

function toScalarRecord(input: Record<string, unknown> | null | undefined): Record<string, WalletCell> {
  const out: Record<string, WalletCell> = {};
  if (!input) return out;
  for (const [k, v] of Object.entries(input)) {
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      out[k] = v;
    } else if (v !== undefined) {
      out[k] = JSON.stringify(v);
    }
  }
  return out;
}

export const getWalletItemDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ kind: walletKindSchema, id: uuid, businessId: bizId.optional() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<WalletDetailResponse> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as UntypedDbClient;
    const itemBiz = await resolveItemBusiness(db, data.kind, data.id);
    if (!itemBiz) throw new Error("wallet_item_not_found");
    if (data.businessId && data.businessId !== itemBiz) throw new Error("wallet_item_not_found");
    const auth = await requireWalletAccess(context, { mode: "view", businessId: itemBiz });
    const canManageRes = await requireWalletAccess(context, { mode: "manage", businessId: itemBiz })
      .then(() => true)
      .catch(() => false);

    if (auth.isPlatform && !data.businessId) {
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: itemBiz,
        action: `wallet.${data.kind}_viewed`,
        details: { id: data.id },
      });
    }

    const bizRes = await db
      .from<{ id: string; name: string; bid: string | null }>("businesses")
      .select("id,name,bid")
      .eq("id", itemBiz)
      .maybeSingle();
    const biz = bizRes.data;

    let raw: Record<string, unknown> = {};
    let program: Record<string, unknown> | null = null;
    let events: WalletDetailEvent[] = [];
    let code = "";
    let programName = "";
    let url = "";
    let inWallet = false;

    if (data.kind === "card") {
      const [cRes, eRes] = await Promise.all([
        db.from<Record<string, unknown>>("loyalty_cards").select("*").eq("id", data.id).single(),
        db
          .from<Record<string, unknown>>("loyalty_card_events")
          .select("id,kind,amount,note,created_at")
          .eq("card_id", data.id)
          .order("created_at", { ascending: false })
          .limit(200),
      ]);
      if (cRes.error || !cRes.data) throw new Error("wallet_item_not_found");
      raw = cRes.data;
      const pRes = await db
        .from<Record<string, unknown>>("loyalty_programs")
        .select("*")
        .eq("id", String(raw["program_id"]))
        .maybeSingle();
      program = pRes.data ?? null;
      programName = String(program?.["name"] ?? "Stamp card");
      code = String(raw["code"]);
      url = `/stamp-card/${code}`;
      inWallet = !!raw["wallet_user_id"];
      events = (eRes.data ?? []).map((e) => ({
        id: String(e["id"]),
        kind: String(e["kind"]),
        amount: Number(e["amount"] ?? 0),
        note: String(e["note"] ?? ""),
        created_at: String(e["created_at"]),
      }));
    } else if (data.kind === "pack") {
      const [kRes, eRes, pPass] = await Promise.all([
        db.from<Record<string, unknown>>("loyalty_visit_packs").select("*").eq("id", data.id).single(),
        db
          .from<Record<string, unknown>>("loyalty_visit_pack_events")
          .select("id,kind,visits,amount,note,created_at")
          .eq("pack_id", data.id)
          .order("created_at", { ascending: false })
          .limit(200),
        db
          .from("visit_pack_wallet_passes")
          .select("pack_id")
          .eq("pack_id", data.id)
          .eq("status", "active")
          .maybeSingle(),
      ]);
      if (kRes.error || !kRes.data) throw new Error("wallet_item_not_found");
      raw = kRes.data;
      const pRes = await db
        .from<Record<string, unknown>>("loyalty_programs")
        .select("*")
        .eq("id", String(raw["program_id"]))
        .maybeSingle();
      program = pRes.data ?? null;
      programName = String(program?.["name"] ?? "Visit pack");
      code = String(raw["code"]);
      url = `/visit-pack/${code}`;
      inWallet = !!pPass.data;
      events = (eRes.data ?? []).map((e) => ({
        id: String(e["id"]),
        kind: String(e["kind"]),
        amount: Number(e["visits"] ?? e["amount"] ?? 0),
        note: String(e["note"] ?? ""),
        created_at: String(e["created_at"]),
      }));
    } else if (data.kind === "voucher") {
      const [vRes, eRes, vPass] = await Promise.all([
        db.from<Record<string, unknown>>("customer_vouchers").select("*").eq("id", data.id).single(),
        db
          .from<Record<string, unknown>>("customer_voucher_events")
          .select("id,kind,amount,note,created_at")
          .eq("voucher_id", data.id)
          .order("created_at", { ascending: false })
          .limit(200),
        db
          .from("customer_voucher_wallet_passes")
          .select("voucher_id")
          .eq("voucher_id", data.id)
          .eq("status", "active")
          .maybeSingle(),
      ]);
      if (vRes.error || !vRes.data) throw new Error("wallet_item_not_found");
      raw = vRes.data;
      programName = String(raw["title"] ?? "Personal voucher");
      code = String(raw["code"]);
      url = `/my-voucher/${code}`;
      inWallet = !!vPass.data;
      events = (eRes.data ?? []).map((e) => ({
        id: String(e["id"]),
        kind: String(e["kind"]),
        amount: Number(e["amount"] ?? 0),
        note: String(e["note"] ?? ""),
        created_at: String(e["created_at"]),
      }));
    } else if (data.kind === "spin") {
      const sRes = await db.from<Record<string, unknown>>("loyalty_spin_cards").select("*").eq("id", data.id).single();
      if (sRes.error || !sRes.data) throw new Error("wallet_item_not_found");
      raw = sRes.data;
      const pRes = await db
        .from<Record<string, unknown>>("loyalty_spin_programs")
        .select("*")
        .eq("id", String(raw["program_id"]))
        .maybeSingle();
      program = pRes.data ?? null;
      programName = String(program?.["name"] ?? "Spin-to-Win");
      code = String(raw["code"]);
      url = `/spin/${code}`;
    } else if (data.kind === "challenge") {
      const chRes = await db.from<Record<string, unknown>>("loyalty_challenge_cards").select("*").eq("id", data.id).single();
      if (chRes.error || !chRes.data) throw new Error("wallet_item_not_found");
      raw = chRes.data;
      const pRes = await db
        .from<Record<string, unknown>>("loyalty_challenge_programs")
        .select("*")
        .eq("id", String(raw["program_id"]))
        .maybeSingle();
      program = pRes.data ?? null;
      programName = String(program?.["name"] ?? "Streak challenge");
      code = String(raw["code"]);
      url = `/challenge/${code}`;
    } else if (data.kind === "gift") {
      const gRes = await db.from<Record<string, unknown>>("loyalty_gifts").select("*").eq("id", data.id).single();
      if (gRes.error || !gRes.data) throw new Error("wallet_item_not_found");
      raw = gRes.data;
      programName = String(raw["title"] ?? "Gift / Prize");
      code = String(raw["card_code"]);
      url = "";
    } else {
      const [aRes, eRes, aPass] = await Promise.all([
        db.from<Record<string, unknown>>("loyalty_accounts").select("*").eq("id", data.id).single(),
        db
          .from<Record<string, unknown>>("loyalty_account_events")
          .select("id,kind,amount,reason,created_at")
          .eq("account_id", data.id)
          .order("created_at", { ascending: false })
          .limit(200),
        db
          .from("loyalty_account_wallet_passes")
          .select("account_id")
          .eq("account_id", data.id)
          .eq("status", "active")
          .maybeSingle(),
      ]);
      if (aRes.error || !aRes.data) throw new Error("wallet_item_not_found");
      raw = aRes.data;
      const [pRes, cRes] = await Promise.all([
        db
          .from<Record<string, unknown>>("loyalty_programs")
          .select("*")
          .eq("id", String(raw["program_id"]))
          .maybeSingle(),
        raw["customer_id"]
          ? db
              .from<{ name: string; phone: string }>("customers")
              .select("name,phone")
              .eq("id", String(raw["customer_id"]))
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      program = pRes.data ?? null;
      if (cRes.data) {
        raw = { ...raw, customer_name: cRes.data.name, customer_phone: cRes.data.phone };
      }
      if (raw["card_type"] === "points" && raw["customer_id"]) {
        const pts = await db
          .from<{ balance: number }>("customer_points")
          .select("balance")
          .eq("business_id", itemBiz)
          .eq("customer_id", String(raw["customer_id"]))
          .maybeSingle();
        raw = { ...raw, balance: Number(pts.data?.balance ?? 0) };
      }
      programName = String(program?.["name"] ?? raw["card_type"] ?? "Balance card");
      code = String(raw["code"]);
      url = `/loyalty-card/${code}`;
      inWallet = !!aPass.data;
      events = (eRes.data ?? []).map((e) => ({
        id: String(e["id"]),
        kind: String(e["kind"]),
        amount: Number(e["amount"] ?? 0),
        note: String(e["reason"] ?? ""),
        created_at: String(e["created_at"]),
      }));
    }

    // Resolve all other loyalty cards/passes belonging to the same user inside this business
    // across Stamp, Points, Prepaid, Membership, Visit Pack, Coupon/Voucher, Gift, Rewards, Spin, Challenge & Gifts.
    const holderCards: HolderCardLink[] = [];
    const targetCustomerId = raw["customer_id"] ? String(raw["customer_id"]) : null;
    const rawPhone = String(raw["phone_key"] ?? raw["phone"] ?? raw["customer_phone"] ?? "");
    const targetPhoneKey = phoneKeyOf(rawPhone);
    const matchingCustomerIds = new Set<string>();
    if (targetCustomerId) matchingCustomerIds.add(targetCustomerId);
    if (targetPhoneKey.length >= 6) {
      const custRes = await db
        .from<{ id: string }>("customers")
        .select("id")
        .eq("business_id", itemBiz)
        .eq("phone_key", targetPhoneKey);
      if (!custRes.error) {
        for (const c of custRes.data ?? []) matchingCustomerIds.add(c.id);
      }
    }
    const custIdList = [...matchingCustomerIds].filter((v) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
    );
    const safePhoneDigits = /^\d{6,10}$/.test(targetPhoneKey) ? targetPhoneKey : "";
    const ownerOrParts: string[] = [];
    if (custIdList.length > 0) ownerOrParts.push(`customer_id.in.(${custIdList.join(",")})`);
    if (safePhoneDigits) ownerOrParts.push(`phone_key.ilike.%${safePhoneDigits}`);
    const ownerOr = ownerOrParts.join(",");
    const [peerCards, peerPacks, peerVouchers, peerAccounts, peerSpins, peerChals] =
      await Promise.all([
        ownerOr
          ? db
              .from<{ id: string; code: string; stamps: number; rewards_available: number; frozen_at: string | null; customer_id: string | null; phone_key: string | null }>(
                "loyalty_cards",
              )
              .select("id,code,stamps,rewards_available,frozen_at,customer_id,phone_key")
              .eq("business_id", itemBiz)
              .or(ownerOr)
              .limit(100)
          : Promise.resolve({ data: [], error: null }),
        ownerOr
          ? db
              .from<{ id: string; code: string; visits_total: number; visits_used: number; status: string; frozen_at: string | null; customer_id: string | null; phone_key: string | null }>(
                "loyalty_visit_packs",
              )
              .select("id,code,visits_total,visits_used,status,frozen_at,customer_id,phone_key")
              .eq("business_id", itemBiz)
              .or(ownerOr)
              .limit(100)
          : Promise.resolve({ data: [], error: null }),
        ownerOr
          ? db
              .from<{ id: string; code: string; title: string; used_count: number; max_uses: number; status: string; frozen_at: string | null; customer_id: string | null; phone_key: string | null }>(
                "customer_vouchers",
              )
              .select("id,code,title,used_count,max_uses,status,frozen_at,customer_id,phone_key")
              .eq("business_id", itemBiz)
              .or(ownerOr)
              .limit(100)
          : Promise.resolve({ data: [], error: null }),
        custIdList.length > 0
          ? db
              .from<{ id: string; code: string; card_type: string; balance: number; tier: string; status: string; frozen_at: string | null; customer_id: string | null }>(
                "loyalty_accounts",
              )
              .select("id,code,card_type,balance,tier,status,frozen_at,customer_id")
              .eq("business_id", itemBiz)
              .in("customer_id", custIdList)
              .limit(100)
          : Promise.resolve({ data: [], error: null }),
        safePhoneDigits
          ? db
              .from<{ id: string; code: string; visits_balance: number; frozen: boolean; phone_key: string }>(
                "loyalty_spin_cards",
              )
              .select("id,code,visits_balance,frozen,phone_key")
              .eq("business_id", itemBiz)
              .ilike("phone_key", `%${safePhoneDigits}`)
              .limit(50)
          : Promise.resolve({ data: [], error: null }),
        safePhoneDigits
          ? db
              .from<{ id: string; code: string; balance: number; frozen: boolean; phone_key: string }>(
                "loyalty_challenge_cards",
              )
              .select("id,code,balance,frozen,phone_key")
              .eq("business_id", itemBiz)
              .ilike("phone_key", `%${safePhoneDigits}`)
              .limit(50)
          : Promise.resolve({ data: [], error: null }),
      ]);
    const samePhone = (pk: string | null | undefined) =>
      targetPhoneKey.length >= 6 && phoneKeyOf(pk ?? "") === targetPhoneKey;
    const sameOwner = (cid: string | null | undefined, pk?: string | null) =>
      (Boolean(cid) && matchingCustomerIds.has(cid!)) || samePhone(pk);
    for (const c of peerCards.data ?? []) {
      if ((data.kind === "card" && c.id === data.id) || !sameOwner(c.customer_id, c.phone_key)) continue;
      holderCards.push({
        kind: "card",
        id: c.id,
        code: c.code,
        label: "Stamp Card",
        balanceLabel: `${c.stamps} stamps${c.rewards_available > 0 ? ` · ${c.rewards_available} ready` : ""}`,
        statusLabel: c.frozen_at ? "On hold" : "Active",
        url: `/stamp-card/${c.code}`,
      });
    }
    for (const k of peerPacks.data ?? []) {
      if ((data.kind === "pack" && k.id === data.id) || !sameOwner(k.customer_id, k.phone_key)) continue;
      holderCards.push({
        kind: "pack",
        id: k.id,
        code: k.code,
        label: "Visit Pack",
        balanceLabel: `${Math.max(0, k.visits_total - k.visits_used)}/${k.visits_total} left`,
        statusLabel: k.frozen_at ? "On hold" : k.status,
        url: `/visit-pack/${k.code}`,
      });
    }
    for (const v of peerVouchers.data ?? []) {
      if ((data.kind === "voucher" && v.id === data.id) || !sameOwner(v.customer_id, v.phone_key)) continue;
      holderCards.push({
        kind: "voucher",
        id: v.id,
        code: v.code,
        label: v.title || "Coupon / Voucher",
        balanceLabel: `${Math.max(0, v.max_uses - v.used_count)}/${v.max_uses} uses left`,
        statusLabel: v.frozen_at ? "On hold" : v.status,
        url: `/my-voucher/${v.code}`,
      });
    }
    for (const a of peerAccounts.data ?? []) {
      if (data.kind === "account" && a.id === data.id) continue;
      holderCards.push({
        kind: "account",
        id: a.id,
        code: a.code,
        label:
          a.card_type === "points"
            ? "Points Card"
            : a.card_type === "prepaid"
              ? "Prepaid Balance Card"
              : a.card_type === "membership"
                ? "Membership Card"
                : a.card_type === "gift"
                  ? "Gift Card"
                  : a.card_type === "rewards"
                    ? "Rewards Card"
                    : a.card_type,
        balanceLabel: a.card_type === "membership" ? a.tier || "Member" : `${Number(a.balance ?? 0)}`,
        statusLabel: a.frozen_at ? "On hold" : a.status,
        url: `/loyalty-card/${a.code}`,
      });
    }
    for (const s of peerSpins.data ?? []) {
      if ((data.kind === "spin" && s.id === data.id) || !samePhone(s.phone_key)) continue;
      holderCards.push({
        kind: "spin",
        id: s.id,
        code: s.code,
        label: "Spin-to-Win",
        balanceLabel: `${s.visits_balance} visits`,
        statusLabel: s.frozen ? "On hold" : "Active",
        url: `/spin/${s.code}`,
      });
    }
    for (const ch of peerChals.data ?? []) {
      if ((data.kind === "challenge" && ch.id === data.id) || !samePhone(ch.phone_key)) continue;
      holderCards.push({
        kind: "challenge",
        id: ch.id,
        code: ch.code,
        label: "Streak Challenge",
        balanceLabel: `${ch.balance} days`,
        statusLabel: ch.frozen ? "On hold" : "Active",
        url: `/challenge/${ch.code}`,
      });
    }

    return {
      kind: data.kind,
      id: data.id,
      business_id: itemBiz,
      business_name: biz?.name ?? itemBiz,
      bid: biz?.bid ?? null,
      program_name: programName,
      code,
      url,
      raw: toScalarRecord(raw),
      events,
      program: program ? toScalarRecord(program) : null,
      holderCards,
      in_wallet: inWallet,
      frozen: !!raw["frozen_at"] || raw["frozen"] === true,
      frozen_scope: raw["frozen_scope"] ? String(raw["frozen_scope"]) : null,
      frozen_reason: raw["frozen_reason"] ? String(raw["frozen_reason"]) : null,
      frozen_at: raw["frozen_at"] ? String(raw["frozen_at"]) : null,
      canManage: canManageRes,
      isMaster: auth.isMaster,
      isPlatform: auth.isPlatform,
    };
  });

export const createWalletItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        kind: walletKindSchema,
        businessId: bizId,
        programId: uuid.optional(),
        name: z.string().trim().min(1).max(80),
        phone: z.string().trim().min(7).max(30),
        reason: z.string().trim().min(3).max(300).default("Added from Wallet Management"),
        // card
        stamps: z.number().int().min(0).max(10000).default(0),
        rewardsAvailable: z.number().int().min(0).max(1000).default(0),
        // pack
        visitsTotal: z.number().int().min(1).max(500).default(10),
        pricePaid: z.number().min(0).max(10_000_000).default(0),
        // voucher
        title: z.string().trim().max(80).default(""),
        voucherKind: z.enum(["discount", "reward"]).default("discount"),
        discountType: z.enum(["percent", "amount"]).default("percent"),
        value: z.number().min(0).max(10_000_000).default(10),
        reward: z.string().trim().max(200).default(""),
        minOrder: z.number().min(0).max(10_000_000).default(0),
        maxUses: z.number().int().min(1).max(100).default(1),
        terms: z.string().trim().max(500).default(""),
        // account
        initialBalance: z.number().min(0).max(1_000_000).default(0),
        tier: z.string().trim().max(80).default(""),
        expiresAt: z.string().nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireWalletAccess(context, { mode: "manage", businessId: data.businessId });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as UntypedDbClient;
    const pkey = phoneKeyOf(data.phone);
    if (pkey.length < 8) throw new Error("Enter a valid mobile number.");
    const expiresIso = data.expiresAt ? new Date(data.expiresAt).toISOString() : null;
    if (data.kind === "spin" || data.kind === "challenge" || data.kind === "gift") {
      throw new Error("Manage Spin, Challenge, and Gift items directly inside Stamp & Pass Suite.");
    }
    const customerId = await findOrCreateCustomer(db, data.businessId, data.name, data.phone);
    const code = makeCode(8);

    if (data.kind === "card") {
      if (!data.programId) throw new Error("Choose a stamp card programme.");
      const pRes = await db
        .from<{ id: string; stamps_required: number }>("loyalty_programs")
        .select("id,stamps_required")
        .eq("id", data.programId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (pRes.error || !pRes.data) throw new Error("Stamp card programme not found.");
      const dup = await db
        .from("loyalty_cards")
        .select("id")
        .eq("program_id", data.programId)
        .eq("phone_key", pkey)
        .maybeSingle();
      if (dup.data) throw new Error("This mobile number already has a card in this programme.");
      const ins = await db
        .from<{ id: string; code: string }>("loyalty_cards")
        .insert({
          program_id: data.programId,
          business_id: data.businessId,
          customer_id: customerId,
          name: data.name,
          phone: data.phone,
          phone_key: pkey,
          code,
          stamps: data.stamps,
          total_stamps: data.stamps,
          rewards_available: data.rewardsAvailable,
          rewards_redeemed: 0,
        })
        .select("id,code")
        .single();
      if (ins.error || !ins.data) throw new Error(ins.error?.message || "Couldn't create card.");
      await db.from("loyalty_card_events").insert({
        card_id: ins.data.id,
        business_id: data.businessId,
        kind: "enroll",
        amount: data.stamps,
        note: data.reason,
        created_by: context.userId,
      });
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: data.businessId,
        action: "wallet.card_created",
        details: { id: ins.data.id, code: ins.data.code, reason: data.reason },
      });
      return { id: ins.data.id, code: ins.data.code, kind: "card" as const };
    }

    if (data.kind === "pack") {
      if (!data.programId) throw new Error("Choose a visit pack programme.");
      const pRes = await db
        .from<{ id: string }>("loyalty_programs")
        .select("id")
        .eq("id", data.programId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (pRes.error || !pRes.data) throw new Error("Visit pack programme not found.");
      const ins = await db
        .from<{ id: string; code: string }>("loyalty_visit_packs")
        .insert({
          program_id: data.programId,
          business_id: data.businessId,
          customer_id: customerId,
          name: data.name,
          phone: data.phone,
          phone_key: pkey,
          code,
          visits_total: data.visitsTotal,
          visits_used: 0,
          price_paid: data.pricePaid,
          status: "active",
          expires_at: expiresIso,
          sold_by: context.userId,
        })
        .select("id,code")
        .single();
      if (ins.error || !ins.data) throw new Error(ins.error?.message || "Couldn't create visit pack.");
      await db.from("loyalty_visit_pack_events").insert({
        pack_id: ins.data.id,
        business_id: data.businessId,
        kind: "sell",
        visits: data.visitsTotal,
        amount: data.pricePaid,
        note: data.reason,
        created_by: context.userId,
      });
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: data.businessId,
        action: "wallet.pack_created",
        details: { id: ins.data.id, code: ins.data.code, reason: data.reason },
      });
      return { id: ins.data.id, code: ins.data.code, kind: "pack" as const };
    }

    if (data.kind === "voucher") {
      if (!data.title.trim()) throw new Error("Enter a voucher title.");
      if (data.voucherKind === "discount") {
        if (data.value <= 0 || (data.discountType === "percent" && data.value > 100)) {
          throw new Error("Enter a valid discount value (percent up to 100).");
        }
      } else if (!data.reward.trim()) {
        throw new Error("Describe the reward.");
      }
      const ins = await db
        .from<{ id: string; code: string }>("customer_vouchers")
        .insert({
          business_id: data.businessId,
          customer_id: customerId,
          name: data.name,
          phone: data.phone,
          phone_key: pkey,
          code,
          title: data.title.trim(),
          kind: data.voucherKind,
          discount_type: data.voucherKind === "discount" ? data.discountType : null,
          value: data.voucherKind === "discount" ? data.value : null,
          reward: data.voucherKind === "reward" ? data.reward.trim() : "",
          min_order: data.minOrder,
          terms: data.terms,
          expires_at: expiresIso,
          max_uses: data.maxUses,
          used_count: 0,
          status: "active",
          issued_by: context.userId,
        })
        .select("id,code")
        .single();
      if (ins.error || !ins.data) throw new Error(ins.error?.message || "Couldn't issue voucher.");
      await db.from("customer_voucher_events").insert({
        voucher_id: ins.data.id,
        business_id: data.businessId,
        kind: "issue",
        amount: data.voucherKind === "discount" ? data.value : 0,
        note: data.reason,
        created_by: context.userId,
      });
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: data.businessId,
        action: "wallet.voucher_created",
        details: { id: ins.data.id, code: ins.data.code, reason: data.reason },
      });
      return { id: ins.data.id, code: ins.data.code, kind: "voucher" as const };
    }

    // account
    if (!data.programId) throw new Error("Choose a balance or membership programme.");
    const pRes = await db
      .from<{ id: string; card_type: string; account_tiers: string[] | null }>("loyalty_programs")
      .select("id,card_type,account_tiers")
      .eq("id", data.programId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (pRes.error || !pRes.data) throw new Error("Balance programme not found.");
    const ctype = pRes.data.card_type;
    const tiers = pRes.data.account_tiers ?? ["Standard", "Gold", "VIP"];
    const tier = ctype === "membership" ? (tiers.includes(data.tier) ? data.tier : tiers[0] ?? "Standard") : "";
    const bal = ctype === "points" || ctype === "membership" ? 0 : data.initialBalance;
    const ins = await db
      .from<{ id: string; code: string }>("loyalty_accounts")
      .insert({
        business_id: data.businessId,
        program_id: data.programId,
        customer_id: customerId,
        code,
        card_type: ctype,
        balance: bal,
        tier,
        expires_at: expiresIso,
        status: "active",
        created_by: context.userId,
      })
      .select("id,code")
      .single();
    if (ins.error || !ins.data) throw new Error(ins.error?.message || "Couldn't create balance card.");
    if (ctype === "points" && data.initialBalance > 0) {
      const led = await db.from("loyalty_ledger").insert({
        business_id: data.businessId,
        customer_id: customerId,
        points: Math.round(data.initialBalance),
        reason: "adjust",
        note: data.reason,
        reference: `Account ${ins.data.code}`,
        created_by: context.userId,
      });
      if (led.error) throw new Error(led.error.message);
    }
    const ev = await db.from("loyalty_account_events").insert({
      account_id: ins.data.id,
      business_id: data.businessId,
      kind: "issue",
      amount: ctype === "points" ? Math.round(data.initialBalance) : bal,
      before_value: {},
      after_value: { balance: data.initialBalance, tier, expires_at: expiresIso, status: "active" },
      reason: data.reason,
      request_id: crypto.randomUUID(),
      created_by: context.userId,
    });
    if (ev.error) throw new Error(ev.error.message);
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: "wallet.account_created",
      details: { id: ins.data.id, code: ins.data.code, reason: data.reason },
    });
    return { id: ins.data.id, code: ins.data.code, kind: "account" as const };
  });

export const updateWalletItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        kind: walletKindSchema,
        id: uuid,
        reason: z.string().trim().min(3).max(300),
        patch: z.object({
          name: z.string().trim().min(1).max(80).optional(),
          phone: z.string().trim().min(7).max(30).optional(),
          stamps: z.number().int().min(0).max(10000).optional(),
          rewards_available: z.number().int().min(0).max(1000).optional(),
          rewards_redeemed: z.number().int().min(0).max(10000).optional(),
          visits_total: z.number().int().min(1).max(500).optional(),
          visits_used: z.number().int().min(0).max(500).optional(),
          price_paid: z.number().min(0).max(10_000_000).optional(),
          title: z.string().trim().min(1).max(80).optional(),
          reward: z.string().trim().max(200).optional(),
          min_order: z.number().min(0).max(10_000_000).optional(),
          terms: z.string().trim().max(500).optional(),
          max_uses: z.number().int().min(1).max(100).optional(),
          used_count: z.number().int().min(0).max(100).optional(),
          balance: z.number().min(0).max(1_000_000).optional(),
          tier: z.string().trim().max(80).optional(),
          expires_at: z.string().nullable().optional(),
          status: z.enum(["active", "revoked", "refunded"]).optional(),
        }),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as UntypedDbClient;
    const itemBiz = await resolveItemBusiness(db, data.kind, data.id);
    if (!itemBiz) throw new Error("wallet_item_not_found");
    const auth = await requireWalletAccess(context, { mode: "manage", businessId: itemBiz });
    const guardAdminHold = (row: Record<string, unknown>) => {
      if (!auth.isPlatform && row["frozen_at"] && row["frozen_scope"] !== "owner") {
        throw new Error("This wallet item is on hold by Master Admin and cannot be edited by the business owner.");
      }
    };

    if (data.kind === "spin" || data.kind === "challenge" || data.kind === "gift") {
      throw new Error("Edit Spin, Challenge, and Gift items directly inside Stamp & Pass Suite.");
    }
    const p = data.patch;
    const updates: Record<string, unknown> = {};
    if (data.kind === "card") {
      const before = await db.from<Record<string, unknown>>("loyalty_cards").select("*").eq("id", data.id).single();
      if (before.error || !before.data) throw new Error("wallet_item_not_found");
      guardAdminHold(before.data);
      if (p.name !== undefined) updates["name"] = p.name;
      if (p.phone !== undefined) {
        updates["phone"] = p.phone;
        updates["phone_key"] = phoneKeyOf(p.phone);
        if (!before.data["customer_id"] && phoneKeyOf(p.phone).length >= 8) {
          updates["customer_id"] = await findOrCreateCustomer(
            db,
            itemBiz,
            String(p.name ?? before.data["name"] ?? "Customer"),
            p.phone,
          );
        }
      }
      if (p.stamps !== undefined) {
        updates["stamps"] = p.stamps;
        const stampDelta = p.stamps - Number(before.data["stamps"] ?? 0);
        if (stampDelta !== 0) {
          updates["total_stamps"] = Math.max(0, Number(before.data["total_stamps"] ?? 0) + stampDelta);
        }
      }
      if (p.rewards_available !== undefined) updates["rewards_available"] = p.rewards_available;
      if (p.rewards_redeemed !== undefined) updates["rewards_redeemed"] = p.rewards_redeemed;
      if (Object.keys(updates).length === 0) throw new Error("Nothing changed.");
      const u = await db
        .from("loyalty_cards")
        .update(updates)
        .eq("id", data.id)
        .eq("business_id", itemBiz)
        .eq("stamps", Number(before.data["stamps"] ?? 0))
        .eq("rewards_available", Number(before.data["rewards_available"] ?? 0))
        .eq("rewards_redeemed", Number(before.data["rewards_redeemed"] ?? 0))
        .select("id")
        .maybeSingle();
      if (u.error) throw new Error(u.error.message);
      if (!u.data) throw new Error("Card changed while editing. Please refresh and retry.");
      const evRes = await db.from("loyalty_card_events").insert({
        card_id: data.id,
        business_id: itemBiz,
        kind: auth.isPlatform ? "admin_adjust" : "owner_adjust",
        amount: p.stamps !== undefined ? p.stamps - Number(before.data["stamps"] ?? 0) : 0,
        note: data.reason.slice(0, 200),
        created_by: context.userId,
      });
      if (evRes.error) {
        console.error("[updateWalletItem] card event insert failed", evRes.error.message);
        throw new Error(`Card updated, but failed to record history: ${evRes.error.message}`);
      }
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: itemBiz,
        action: "wallet.card_updated",
        details: { id: data.id, before: before.data, after: updates, reason: data.reason },
      });
      return { ok: true };
    }

    if (data.kind === "pack") {
      const before = await db.from<Record<string, unknown>>("loyalty_visit_packs").select("*").eq("id", data.id).single();
      if (before.error || !before.data) throw new Error("wallet_item_not_found");
      guardAdminHold(before.data);
      const nextTotal = p.visits_total ?? Number(before.data["visits_total"] ?? 1);
      const nextUsed = p.visits_used ?? Number(before.data["visits_used"] ?? 0);
      if (nextUsed > nextTotal) throw new Error("Visits used cannot exceed total visits.");
      if (p.name !== undefined) updates["name"] = p.name;
      if (p.phone !== undefined) {
        updates["phone"] = p.phone;
        updates["phone_key"] = phoneKeyOf(p.phone);
        if (!before.data["customer_id"] && phoneKeyOf(p.phone).length >= 8) {
          updates["customer_id"] = await findOrCreateCustomer(
            db,
            itemBiz,
            String(p.name ?? before.data["name"] ?? "Customer"),
            p.phone,
          );
        }
      }
      if (p.visits_total !== undefined) updates["visits_total"] = p.visits_total;
      if (p.visits_used !== undefined) updates["visits_used"] = p.visits_used;
      if (p.price_paid !== undefined) updates["price_paid"] = p.price_paid;
      if (p.expires_at !== undefined) updates["expires_at"] = p.expires_at ? new Date(p.expires_at).toISOString() : null;
      if (p.status === "active" || p.status === "refunded") updates["status"] = p.status;
      if (Object.keys(updates).length === 0) throw new Error("Nothing changed.");
      const u = await db
        .from("loyalty_visit_packs")
        .update(updates)
        .eq("id", data.id)
        .eq("business_id", itemBiz)
        .eq("visits_used", Number(before.data["visits_used"] ?? 0))
        .eq("visits_total", Number(before.data["visits_total"] ?? 1))
        .select("id")
        .maybeSingle();
      if (u.error) throw new Error(u.error.message);
      if (!u.data) throw new Error("Visit pack changed while editing. Please refresh and retry.");
      const evRes = await db.from("loyalty_visit_pack_events").insert({
        pack_id: data.id,
        business_id: itemBiz,
        kind: p.status === "active" && before.data["status"] === "refunded" ? "restore" : "edit",
        visits: nextTotal - nextUsed,
        amount: p.price_paid ?? Number(before.data["price_paid"] ?? 0),
        note: data.reason,
        created_by: context.userId,
      });
      if (evRes.error) console.error("[updateWalletItem] pack event insert failed", evRes.error.message);
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: itemBiz,
        action: "wallet.pack_updated",
        details: { id: data.id, before: before.data, after: updates, reason: data.reason },
      });
      return { ok: true };
    }

    if (data.kind === "voucher") {
      const before = await db.from<Record<string, unknown>>("customer_vouchers").select("*").eq("id", data.id).single();
      if (before.error || !before.data) throw new Error("wallet_item_not_found");
      guardAdminHold(before.data);
      const nextMax = p.max_uses ?? Number(before.data["max_uses"] ?? 1);
      const nextUsed = p.used_count ?? Number(before.data["used_count"] ?? 0);
      if (nextUsed > nextMax) throw new Error("Used count cannot exceed max uses.");
      if (p.name !== undefined) updates["name"] = p.name;
      if (p.phone !== undefined) {
        updates["phone"] = p.phone;
        updates["phone_key"] = phoneKeyOf(p.phone);
        if (!before.data["customer_id"] && phoneKeyOf(p.phone).length >= 8) {
          updates["customer_id"] = await findOrCreateCustomer(
            db,
            itemBiz,
            String(p.name ?? before.data["name"] ?? "Customer"),
            p.phone,
          );
        }
      }
      if (p.title !== undefined) updates["title"] = p.title;
      if (p.reward !== undefined) updates["reward"] = p.reward;
      if (p.min_order !== undefined) updates["min_order"] = p.min_order;
      if (p.terms !== undefined) updates["terms"] = p.terms;
      if (p.max_uses !== undefined) updates["max_uses"] = p.max_uses;
      if (p.used_count !== undefined) updates["used_count"] = p.used_count;
      if (p.expires_at !== undefined) updates["expires_at"] = p.expires_at ? new Date(p.expires_at).toISOString() : null;
      if (p.status === "active" || p.status === "revoked") {
        updates["status"] = p.status;
        if (p.status === "active") {
          updates["revoked_at"] = null;
          updates["revoke_reason"] = null;
        } else {
          updates["revoked_at"] = new Date().toISOString();
          updates["revoke_reason"] = data.reason;
        }
      }
      if (Object.keys(updates).length === 0) throw new Error("Nothing changed.");
      const u = await db
        .from("customer_vouchers")
        .update(updates)
        .eq("id", data.id)
        .eq("business_id", itemBiz)
        .eq("used_count", Number(before.data["used_count"] ?? 0))
        .eq("max_uses", Number(before.data["max_uses"] ?? 1))
        .select("id")
        .maybeSingle();
      if (u.error) throw new Error(u.error.message);
      if (!u.data) throw new Error("Voucher changed while editing. Please refresh and retry.");
      const evRes = await db.from("customer_voucher_events").insert({
        voucher_id: data.id,
        business_id: itemBiz,
        kind: p.status === "active" && before.data["status"] === "revoked" ? "restore" : p.status === "revoked" ? "revoke" : "edit",
        amount: 0,
        note: data.reason,
        created_by: context.userId,
      });
      if (evRes.error) console.error("[updateWalletItem] voucher event insert failed", evRes.error.message);
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: itemBiz,
        action: "wallet.voucher_updated",
        details: { id: data.id, before: before.data, after: updates, reason: data.reason },
      });
      return { ok: true };
    }

    // account
    const before = await db.from<Record<string, unknown>>("loyalty_accounts").select("*").eq("id", data.id).single();
    if (before.error || !before.data) throw new Error("wallet_item_not_found");
    guardAdminHold(before.data);
    const ctype = String(before.data["card_type"]);
    if (p.tier !== undefined) updates["tier"] = p.tier;
    if (p.expires_at !== undefined) updates["expires_at"] = p.expires_at ? new Date(p.expires_at).toISOString() : null;
    if (p.status === "active" || p.status === "revoked") updates["status"] = p.status;
    let delta = 0;
    if (p.balance !== undefined) {
      if (ctype === "points") {
        const custId = before.data["customer_id"] ? String(before.data["customer_id"]) : null;
        if (!custId) throw new Error("account_unlinked");
        const ptsRes = await db
          .from<{ balance: number }>("customer_points")
          .select("balance")
          .eq("business_id", itemBiz)
          .eq("customer_id", custId)
          .maybeSingle();
        if (ptsRes.error) throw new Error(`Couldn't read points balance: ${ptsRes.error.message}`);
        const cur = Number(ptsRes.data?.balance ?? 0);
        delta = Math.round(p.balance) - cur;
        if (delta !== 0) {
          const led = await db.from("loyalty_ledger").insert({
            business_id: itemBiz,
            customer_id: custId,
            points: delta,
            reason: "adjust",
            note: data.reason,
            reference: `Account ${String(before.data["code"])}`,
            created_by: context.userId,
          });
          if (led.error) throw new Error(led.error.message);
        }
      } else if (ctype !== "membership") {
        delta = p.balance - Number(before.data["balance"] ?? 0);
        updates["balance"] = p.balance;
      }
    }
    updates["updated_at"] = new Date().toISOString();
    const u = await db
      .from("loyalty_accounts")
      .update(updates)
      .eq("id", data.id)
      .eq("business_id", itemBiz)
      .select("id")
      .maybeSingle();
    if (u.error) throw new Error(u.error.message);
    if (!u.data) throw new Error("Account changed while editing. Please refresh and retry.");
    const ev = await db.from("loyalty_account_events").insert({
      account_id: data.id,
      business_id: itemBiz,
      kind: p.status === "active" && before.data["status"] === "revoked" ? "restore" : p.status === "revoked" ? "revoke" : "edit",
      amount: delta,
      before_value: { balance: before.data["balance"], tier: before.data["tier"], status: before.data["status"], expires_at: before.data["expires_at"] },
      after_value: { ...updates, balance: p.balance ?? before.data["balance"] },
      reason: data.reason,
      request_id: crypto.randomUUID(),
      created_by: context.userId,
    });
    if (ev.error) throw new Error(ev.error.message);
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: itemBiz,
      action: "wallet.account_updated",
      details: { id: data.id, before: before.data, after: updates, reason: data.reason },
    });
    return { ok: true };
  });

export const setWalletItemHold = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        kind: walletKindSchema,
        id: uuid,
        hold: z.boolean(),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.kind === "gift") throw new Error("Gifts cannot be put on hold; delete them instead.");
    if (data.kind === "spin" || data.kind === "challenge") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = supabaseAdmin as unknown as UntypedDbClient;
      const itemBiz = await resolveItemBusiness(db, data.kind, data.id);
      if (!itemBiz) throw new Error("wallet_item_not_found");
      await requireWalletAccess(context, { mode: "manage", businessId: itemBiz });
      const tbl = data.kind === "spin" ? "loyalty_spin_cards" : "loyalty_challenge_cards";
      const u = await db.from(tbl).update({ frozen: data.hold, updated_at: new Date().toISOString() }).eq("id", data.id);
      if (u.error) throw new Error(u.error.message);
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: itemBiz,
        action: `wallet.${data.kind}_${data.hold ? "held" : "activated"}`,
        details: { id: data.id, reason: data.reason },
      });
      return { frozen: data.hold, kind: data.kind, id: data.id };
    }
    const client = context.supabase as RpcClient;
    // Call directly on authenticated client receiver so auth.uid() enforces Master Admin / Owner scope in SQL.
    const r = await client.rpc("wallet_set_hold", {
      _kind: data.kind,
      _id: data.id,
      _hold: data.hold,
      _reason: data.reason,
    });
    if (r.error) throw new Error(r.error.message);
    return r.data as { frozen: boolean; kind: WalletKind; id: string };
  });

export const unlinkWalletItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ kind: z.literal("card"), id: uuid, reason: z.string().trim().min(3).max(300) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as UntypedDbClient;
    const itemBiz = await resolveItemBusiness(db, "card", data.id);
    if (!itemBiz) throw new Error("wallet_item_not_found");
    const auth = await requireWalletAccess(context, { mode: "manage", businessId: itemBiz });
    const before = await db
      .from<Record<string, unknown>>("loyalty_cards")
      .select("id, frozen_at, frozen_scope")
      .eq("id", data.id)
      .eq("business_id", itemBiz)
      .maybeSingle();
    if (before.error || !before.data) throw new Error("wallet_item_not_found");
    if (!auth.isPlatform && before.data["frozen_at"] && before.data["frozen_scope"] !== "owner") {
      throw new Error("This wallet item is on hold by Master Admin and cannot be unlinked by the business owner.");
    }
    const u = await db
      .from("loyalty_cards")
      .update({ wallet_user_id: null, wallet_linked_at: null })
      .eq("id", data.id)
      .eq("business_id", itemBiz);
    if (u.error) throw new Error(u.error.message);
    await db.from("loyalty_card_events").insert({
      card_id: data.id,
      business_id: itemBiz,
      kind: "wallet_unlink",
      amount: 0,
      note: data.reason.slice(0, 200),
      created_by: context.userId,
    });
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: itemBiz,
      action: "wallet.card_unlinked",
      details: { id: data.id, reason: data.reason },
    });
    return { unlinked: true };
  });

export const deleteWalletItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        kind: walletKindSchema,
        id: uuid,
        reason: z.string().trim().min(3).max(300).default("Deleted from Wallet Management"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.kind === "spin" || data.kind === "challenge" || data.kind === "gift") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = supabaseAdmin as unknown as UntypedDbClient;
      const itemBiz = await resolveItemBusiness(db, data.kind, data.id);
      if (!itemBiz) throw new Error("wallet_item_not_found");
      await requireWalletAccess(context, { mode: "manage", businessId: itemBiz });
      const tbl =
        data.kind === "spin"
          ? "loyalty_spin_cards"
          : data.kind === "challenge"
            ? "loyalty_challenge_cards"
            : "loyalty_gifts";
      const snap = await db.from<Record<string, unknown>>(tbl).select("*").eq("id", data.id).maybeSingle();
      const del = await db.from(tbl).delete().eq("id", data.id);
      if (del.error) throw new Error(del.error.message);
      await db.from("audit_logs").insert({
        actor_id: context.userId,
        business_id: itemBiz,
        action: `wallet.${data.kind}_deleted`,
        details: { id: data.id, snapshot: snap.data ?? null, reason: data.reason },
      });
      return { deleted: true, kind: data.kind, id: data.id };
    }
    const client = context.supabase as RpcClient;
    // Call directly on authenticated client receiver so auth.uid() enforces Master Admin / Owner scope in SQL.
    const r = await client.rpc("admin_or_owner_wallet_delete", {
      _kind: data.kind,
      _id: data.id,
      _reason: data.reason,
    });
    if (r.error) throw new Error(r.error.message);
    return r.data as { deleted: boolean; kind: WalletKind; id: string };
  });

export const bulkWalletAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        action: z.enum(["hold", "activate", "delete"]),
        reason: z.string().trim().min(3).max(300),
        items: z.array(z.object({ kind: walletKindSchema, id: uuid })).min(1).max(5000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const client = context.supabase as RpcClient;
    let ok = 0;
    let failed = 0;
    const errors: string[] = [];
    for (const item of data.items) {
      if (item.kind === "spin" || item.kind === "challenge" || item.kind === "gift") {
        try {
          if (data.action === "delete") {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const db = supabaseAdmin as unknown as UntypedDbClient;
            const itemBiz = await resolveItemBusiness(db, item.kind, item.id);
            if (!itemBiz) throw new Error("wallet_item_not_found");
            await requireWalletAccess(context, { mode: "manage", businessId: itemBiz });
            const tbl =
              item.kind === "spin"
                ? "loyalty_spin_cards"
                : item.kind === "challenge"
                  ? "loyalty_challenge_cards"
                  : "loyalty_gifts";
            const del = await db.from(tbl).delete().eq("id", item.id);
            if (del.error) throw new Error(del.error.message);
            await db.from("audit_logs").insert({
              actor_id: context.userId,
              business_id: itemBiz,
              action: `wallet.${item.kind}_deleted`,
              details: { id: item.id, reason: data.reason },
            });
          } else {
            if (item.kind === "gift") throw new Error("Gifts cannot be put on hold.");
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const db = supabaseAdmin as unknown as UntypedDbClient;
            const itemBiz = await resolveItemBusiness(db, item.kind, item.id);
            if (!itemBiz) throw new Error("wallet_item_not_found");
            await requireWalletAccess(context, { mode: "manage", businessId: itemBiz });
            const tbl = item.kind === "spin" ? "loyalty_spin_cards" : "loyalty_challenge_cards";
            const u = await db
              .from(tbl)
              .update({ frozen: data.action === "hold", updated_at: new Date().toISOString() })
              .eq("id", item.id);
            if (u.error) throw new Error(u.error.message);
            await db.from("audit_logs").insert({
              actor_id: context.userId,
              business_id: itemBiz,
              action: `wallet.${item.kind}_${data.action === "hold" ? "held" : "activated"}`,
              details: { id: item.id, reason: data.reason },
            });
          }
          ok += 1;
        } catch (err) {
          failed += 1;
          if (errors.length < 3) errors.push(err instanceof Error ? err.message : String(err));
        }
        continue;
      }
      const r =
        data.action === "delete"
          ? await client.rpc("admin_or_owner_wallet_delete", {
              _kind: item.kind,
              _id: item.id,
              _reason: data.reason,
            })
          : await client.rpc("wallet_set_hold", {
              _kind: item.kind,
              _id: item.id,
              _hold: data.action === "hold",
              _reason: data.reason,
            });
      if (r.error) {
        failed += 1;
        if (errors.length < 3) errors.push(r.error.message);
      } else {
        ok += 1;
      }
    }
    return { ok, failed, errors };
  });
