import {
  BarChart3, Briefcase, Camera, Cloud, Code2, CreditCard, Hash, Lock, Mail, Map, MapPin, MessageCircle, Phone, Play,
  Search, Share2, Sparkles, Star, Store, Users, Webhook, Globe, type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { CredentialHealth } from "@/lib/dev-shortcuts";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  google: Globe, store: Store, map: Map, pin: MapPin, hash: Hash, star: Star, search: Search, chart: BarChart3, lock: Lock,
  cloud: Cloud, share: Share2, camera: Camera, message: MessageCircle, briefcase: Briefcase, play: Play, card: CreditCard,
  mail: Mail, phone: Phone, sparkles: Sparkles, users: Users, webhook: Webhook, code: Code2,
};

const HEALTH: Record<CredentialHealth | "none", { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  ok: { label: "Connected", variant: "default" },
  failed: { label: "Failed", variant: "destructive" },
  untested: { label: "Not tested", variant: "secondary" },
  revoked: { label: "Revoked", variant: "outline" },
  expired: { label: "Token expired", variant: "destructive" },
  expiring: { label: "Expiring soon", variant: "secondary" },
  none: { label: "Not configured", variant: "outline" },
};

export function HealthBadge({ health }: { health: CredentialHealth | "none" }) {
  const h = HEALTH[health];
  return <Badge variant={h.variant}>{h.label}</Badge>;
}

export function VerificationBadge({ status }: { status: string }) {
  if (status === "verified") return <Badge>Verified</Badge>;
  if (status === "failed") return <Badge variant="destructive">Failed check</Badge>;
  return <Badge variant="secondary">Unverified</Badge>;
}

export function fmtDate(v: string | null | undefined): string {
  return v ? new Date(v).toLocaleString() : "—";
}

export type CenterBusiness = { id: string; name: string };
export type CenterOrg = { group_id: string; name: string; kind: string; access_level: string | null; public_id: string };
