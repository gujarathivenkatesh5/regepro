import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LogOut, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { usePlatformAccess, useSession } from "@/hooks/use-auth";
import { hasPerm, minutesLeft } from "@/lib/platform-admin";
import { adminAccessPath } from "@/lib/account-control";

type Session = { id: string; target_type: "business" | "organization"; target_id: string; target_label: string; reason: string; expires_at: string; actions: number };

export function useAdminAccessSession() {
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const can = !!access && hasPerm(access, "accounts.access");
  return useQuery({
    queryKey: ["admin-access", user?.id],
    enabled: can,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data } = await supabase.rpc("my_admin_access");
      return (data ?? null) as Session | null;
    },
  });
}

/** Sticky "Admin Access Mode" bar on every signed-in page while an admin manages someone else's account. */
export function AdminAccessBanner() {
  const { data: session } = useAdminAccessSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    const end = setTimeout(() => void qc.invalidateQueries(), Math.max(0, new Date(session.expires_at).getTime() - Date.now()) + 500);
    return () => { clearInterval(t); clearTimeout(end); };
  }, [session, qc]);
  if (!session) return null;

  async function exit() {
    const { error } = await supabase.rpc("admin_access_end", {});
    if (error) { toast.error(error.message); return; }
    toast.success("Admin Access ended");
    await qc.invalidateQueries();
    navigate({ to: "/admin", search: { tab: "accounts" } });
  }

  return (
    <div role="status" className="alert-clear-error border-b text-sm backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <ShieldAlert className="size-4 shrink-0 text-destructive" aria-hidden />
        <span className="font-semibold">Admin Access Mode</span>
        <span>
          Managing <Link className="font-medium underline" to={adminAccessPath({ type: session.target_type, id: session.target_id })}>{session.target_label || session.target_id}</Link>
          {" "}as Master Admin · <span className="tabular-nums">{minutesLeft(session.expires_at)}</span> min left · <span className="tabular-nums">{session.actions}</span> change{session.actions === 1 ? "" : "s"} recorded
        </span>
        <span className="hidden text-foreground/80 md:inline">Reason: {session.reason}</span>
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => void exit()}><LogOut /> Exit Admin Access</Button>
      </div>
    </div>
  );
}
