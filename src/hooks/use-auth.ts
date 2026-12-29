import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { parseAccess, parseViewAs } from "@/lib/platform-admin";

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        if (data.session) setSession(data.session);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (!active) return;
      if (event === "SIGNED_OUT") {
        setSession(null);
      } else if (s) {
        setSession(s);
      }
      setLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  return { session, user: session?.user ?? null, loading };
}

export function useIsAdmin(userId: string | undefined) {
  return useQuery({
    queryKey: ["is-admin", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("has_role", { _user_id: userId!, _role: "admin" });
      if (error) throw error;
      return !!data;
    },
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut({ scope: "local" });
    navigate({ to: "/auth", replace: true });
  };
}

/** The signed-in owner's login record (null for the admin or people without an admin-made login). */
export function useOwnerAccount(userId: string | undefined) {
  return useQuery({
    queryKey: ["owner-account", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("owner_accounts")
        .select("business_id, full_name, login_email, mobile, must_change_password, temp_password_expires_at")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

/** The signed-in person's platform admin role and permissions (main admin = everything). */
export function usePlatformAccess(userId: string | undefined) {
  return useQuery({
    queryKey: ["platform-access", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_platform_access");
      if (error) throw error;
      return parseAccess(data);
    },
  });
}

/** The admin's open View-As session, if any. Rechecked every 30 seconds so expiry and revocation show quickly. */
export function useViewAs(userId: string | undefined) {
  return useQuery({
    queryKey: ["view-as", userId],
    enabled: !!userId,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_view_as");
      if (error) throw error;
      return parseViewAs(data);
    },
  });
}
