import { googleWalletAccountLink } from "@/lib/owner-wallet.functions";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { walletAvailability, googleWalletLink, googleWalletPackLink, googleWalletVoucherLink } from "@/lib/wallet.functions";

/** "Add to Apple Wallet" / "Add to Google Wallet" — shown only once the platform credentials are set up. */
export function AddToWallet({ code, kind = "card" }: { code: string; kind?: "card" | "pack" | "voucher" | "account" }) {
  const avail = useServerFn(walletAvailability);
  const cardLink = useServerFn(googleWalletLink);
  const packLink = useServerFn(googleWalletPackLink);
  const accountLink = useServerFn(googleWalletAccountLink);
  const voucherLink = useServerFn(googleWalletVoucherLink);
  const { data } = useQuery({ queryKey: ["wallet-availability"], queryFn: () => avail(), staleTime: 5 * 60_000 });
  const [busy, setBusy] = useState(false);
  const google = useMutation({
    mutationFn: () => (kind === "account" ? accountLink({ data: { code } }) : kind === "pack" ? packLink({ data: { code } }) : kind === "voucher" ? voucherLink({ data: { code } }) : cardLink({ data: { code } })),
    onMutate: () => setBusy(true),
    onSettled: () => setBusy(false),
    onSuccess: (r) => { if ("url" in r) window.location.href = r.url; else toast.error(r.error); },
    onError: () => toast.error("Couldn't open Google Wallet. Please try again."),
  });
  // Apple Wallet passes exist for stamp cards only; visit packs and vouchers get Google Wallet.
  const apple = !!data?.apple && kind === "card";
  if (!data || (!apple && !data.google)) return null;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {apple && (
        <Button asChild className="h-12 rounded-xl bg-foreground text-background hover:bg-foreground/90">
          <a href={`/api/public/wallet/apple/${code}`} aria-label="Add to Apple Wallet"> Add to Apple Wallet</a>
        </Button>
      )}
      {data.google && (
        <Button onClick={() => google.mutate()} disabled={busy} className="h-12 rounded-xl bg-foreground text-background hover:bg-foreground/90" aria-label="Add to Google Wallet">
          {busy ? "Opening…" : "Add to Google Wallet"}
        </Button>
      )}
    </div>
  );
}
