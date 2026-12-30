import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isPwaPreview } from "@/lib/pwa-context";

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [instructions, setInstructions] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offlineState, setOfflineState] = useState<"unknown" | "ready" | "error">("unknown");
  useEffect(() => {
    setPreview(isPwaPreview(window.location.hostname) || window.self !== window.top);
    const media = window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)");
    const update = () => setInstalled(media.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const ready = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const done = () => { setInstalled(true); setPrompt(null); };
    const offlineReady = () => setOfflineState("ready");
    const offlineError = () => setOfflineState("error");
    update();
    media.addEventListener("change", update);
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", done);
    window.addEventListener("reviewgeniepro-offline-ready", offlineReady);
    window.addEventListener("reviewgeniepro-offline-error", offlineError);
    return () => { media.removeEventListener("change", update); window.removeEventListener("beforeinstallprompt", ready); window.removeEventListener("appinstalled", done); window.removeEventListener("reviewgeniepro-offline-ready", offlineReady); window.removeEventListener("reviewgeniepro-offline-error", offlineError); };
  }, []);
  if (installed) return compact ? null : <p className="text-xs text-muted-foreground">You're using the installed ReviewGeniePro app.</p>;
  async function install() {
    if (!prompt || preview) { setInstructions(true); return; }
    setBusy(true);
    try { await prompt.prompt(); await prompt.userChoice; }
    catch { setInstructions(true); }
    finally { setPrompt(null); setBusy(false); }
  }
  return <>
    <Button variant="outline" size={compact ? "icon" : "sm"} aria-label={prompt && !preview ? "Install app" : "Installation instructions"} title="Install ReviewGeniePro" disabled={busy} onClick={() => void install()}><Download />{!compact && (prompt && !preview ? "Install app" : "Installation instructions")}</Button>
    <Dialog open={instructions} onOpenChange={setInstructions}><DialogContent><DialogHeader><DialogTitle>Install ReviewGeniePro</DialogTitle><DialogDescription>Installation depends on your browser and device. This button cannot install the app by itself.</DialogDescription></DialogHeader>
      <div className="grid gap-3 text-sm">
        <p>Install the complete ReviewGeniePro platform, not just Wallet. The app opens the platform home, where you can access your existing business tools after signing in.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><Link to="/auth" onClick={() => setInstructions(false)}>Business & staff sign-in</Link></Button>
          <Button asChild variant="outline" size="sm"><Link to="/wallet" onClick={() => setInstructions(false)}>Customer Wallet sign-in</Link></Button>
        </div>
        <p className="text-muted-foreground">Wallet is for customers to sign in and view their loyalty cards. Installing the app does not change anyone's permissions.</p>
        {preview && <p className="text-muted-foreground">Installation and offline support are unavailable in this preview. Open the published ReviewGeniePro website directly.</p>}
        <p><strong>iPhone or iPad:</strong> open the published website in Safari, tap Share, then Add to Home Screen and confirm.</p>
        <p><strong>Android or desktop:</strong> open the published website in Chrome or Edge and look for Install app in the address bar or browser menu. If it isn't offered, use a supported browser or a normal bookmark.</p>
        <p className="text-muted-foreground">Open the app using its home-screen or desktop icon. Current cards, balances, reviews and business actions require an internet connection; private pages are never cached for offline viewing.</p>
        {!preview && <p className="text-muted-foreground">{offlineState === "error" ? "Offline support could not be prepared on this device. Online use is still available." : offlineState === "ready" ? "The offline connection notice is ready on this device." : "Offline support is available only after this device has prepared the published app online."}</p>}
      </div>
    </DialogContent></Dialog>
  </>;
}