import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { usePlatformAccess, useSession, useViewAs } from "@/hooks/use-auth";
import { hasPerm, minutesLeft } from "@/lib/platform-admin";

/** Sticky warning shown on every signed-in page while an admin is viewing a business. */
export function ViewAsBanner() {
  const { user } = useSession();
  const { data: access } = usePlatformAccess(user?.id);
  const canView = !!access && hasPerm(access, "viewas.start");
  const { data: session } = useViewAs(canView ? user?.id : undefined);
  const qc = useQueryClient();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    const ms = new Date(session.expires_at).getTime() - Date.now();
    const end = setTimeout(() => void qc.invalidateQueries(), Math.max(0, ms) + 500);
    return () => { clearInterval(t); clearTimeout(end); };
  }, [session, qc]);
  if (!session) return null;
  const left = minutesLeft(session.expires_at);

  async function end() {
    if (!session) return;
    const { error } = await supabase.rpc("view_as_end", { _session_id: session.id, _reason: "Ended by admin" });
    if (error) { toast.error(error.message); return; }
    toast.success("View-As ended");
    await qc.invalidateQueries();
  }

  return (
    <div role="status" className="alert-clear-warning border-b text-sm backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <Eye className="size-4 shrink-0 text-warning" aria-hidden />
        <p className="min-w-0 flex-1">
          <b>{session.mode === "assist" ? "Support Assistance" : "View-As (read-only)"}</b> — {session.business_name || "Business"} #{session.business_id}
          <span className="text-foreground/80"> · you are signed in as yourself ({session.admin_role || "admin"}) · <span className="tabular-nums">{left}</span> min left</span>
        </p>
        <Button asChild size="sm" variant="outline"><Link to="/manage/$businessId" params={{ businessId: session.business_id }}>Return to business</Link></Button>
        <Button size="sm" variant="destructive" onClick={end}><LogOut /> End View-As</Button>
      </div>
    </div>
  );
}
