import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  Copy,
  Download,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  QrCode,
  Type,
  UserSquare2,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionCard } from "./shared";

type QrKind =
  | "url"
  | "vcard"
  | "location"
  | "whatsapp"
  | "wifi"
  | "email"
  | "phone"
  | "sms"
  | "text";

const QR_KINDS: { id: QrKind; label: string; Icon: typeof Globe }[] = [
  { id: "url", label: "URL", Icon: Globe },
  { id: "vcard", label: "vCard", Icon: UserSquare2 },
  { id: "location", label: "Location", Icon: MapPin },
  { id: "whatsapp", label: "WhatsApp", Icon: MessageCircle },
  { id: "wifi", label: "Wi-Fi", Icon: Wifi },
  { id: "email", label: "Email", Icon: Mail },
  { id: "phone", label: "Phone", Icon: Phone },
  { id: "sms", label: "SMS", Icon: MessageSquare },
  { id: "text", label: "Text", Icon: Type },
];

export function UniversalQrMaker({ defaultBusinessName = "" }: { defaultBusinessName?: string }) {
  const [kind, setKind] = useState<QrKind>("url");
  const [fg, setFg] = useState("#111827");
  const [bg, setBg] = useState("#ffffff");

  // Fields
  const [url, setUrl] = useState("https://");
  const [name, setName] = useState(defaultBusinessName);
  const [company, setCompany] = useState(defaultBusinessName);
  const [lastDefaultName, setLastDefaultName] = useState(defaultBusinessName);

  useEffect(() => {
    if (defaultBusinessName !== lastDefaultName) {
      setName((cur) => (cur === lastDefaultName || !cur ? defaultBusinessName : cur));
      setCompany((cur) => (cur === lastDefaultName || !cur ? defaultBusinessName : cur));
      setLastDefaultName(defaultBusinessName);
    }
  }, [defaultBusinessName, lastDefaultName]);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [message, setMessage] = useState("");
  const [subject, setSubject] = useState("");
  const [ssid, setSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [wifiAuth, setWifiAuth] = useState("WPA");
  const [text, setText] = useState("");

  const [pngUrl, setPngUrl] = useState("");
  const [svgStr, setSvgStr] = useState("");

  const payload = useMemo(() => {
    const cleanPhone = phone.replace(/[^\d+]/g, "");
    switch (kind) {
      case "url": {
        const trimmed = url.trim();
        return trimmed === "https://" ? "" : trimmed;
      }
      case "vcard": {
        if (!name.trim() && !cleanPhone && !email.trim()) return "";
        return [
          "BEGIN:VCARD",
          "VERSION:3.0",
          `FN:${name.trim()}`,
          company.trim() ? `ORG:${company.trim()}` : "",
          cleanPhone ? `TEL:${cleanPhone}` : "",
          email.trim() ? `EMAIL:${email.trim()}` : "",
          website.trim() ? `URL:${website.trim()}` : "",
          address.trim() ? `ADR:;;${address.trim()};;;;` : "",
          "END:VCARD",
        ]
          .filter(Boolean)
          .join("\n");
      }
      case "location": {
        if (lat.trim() && lng.trim()) return `geo:${lat.trim()},${lng.trim()}`;
        return url.trim() && url.trim() !== "https://" ? url.trim() : "";
      }
      case "whatsapp": {
        const digits = phone.replace(/\D/g, "");
        if (!digits) return "";
        const qs = message.trim() ? `?text=${encodeURIComponent(message.trim())}` : "";
        return `https://wa.me/${digits}${qs}`;
      }
      case "wifi": {
        if (!ssid.trim()) return "";
        return `WIFI:T:${wifiAuth};S:${ssid.trim()};P:${wifiAuth === "nopass" ? "" : wifiPass};;`;
      }
      case "email": {
        if (!email.trim()) return "";
        const params = new URLSearchParams();
        if (subject.trim()) params.set("subject", subject.trim());
        if (message.trim()) params.set("body", message.trim());
        const q = params.toString();
        return `mailto:${email.trim()}${q ? `?${q}` : ""}`;
      }
      case "phone":
        return cleanPhone ? `tel:${cleanPhone}` : "";
      case "sms": {
        if (!cleanPhone) return "";
        return `SMSTO:${cleanPhone}:${message.trim()}`;
      }
      case "text":
        return text.trim();
    }
  }, [kind, url, name, company, phone, email, website, address, lat, lng, message, subject, ssid, wifiPass, wifiAuth, text]);

  useEffect(() => {
    let active = true;
    if (!payload) {
      setPngUrl("");
      setSvgStr("");
      return;
    }
    const opts = { width: 512, margin: 2, color: { dark: fg, light: bg } };
    void Promise.all([QRCode.toDataURL(payload, opts), QRCode.toString(payload, { ...opts, type: "svg" })])
      .then(([png, svg]) => {
        if (active) {
          setPngUrl(png);
          setSvgStr(svg);
        }
      })
      .catch(() => {
        if (active) {
          setPngUrl("");
          setSvgStr("");
        }
      });
    return () => {
      active = false;
    };
  }, [payload, fg, bg]);

  const downloadPng = () => {
    if (!pngUrl) return;
    const a = document.createElement("a");
    a.href = pngUrl;
    a.download = `qr-${kind}.png`;
    a.click();
    toast.success("PNG QR downloaded");
  };

  const downloadSvg = () => {
    if (!svgStr) return;
    const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = `qr-${kind}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 2000);
    toast.success("SVG QR downloaded");
  };

  return (
    <SectionCard
      title="Universal QR Maker"
      description="Create crisp, print-ready QR codes for any URL, vCard contact, location, WhatsApp, Wi-Fi, email, phone, SMS, or text."
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="QR code format">
            {QR_KINDS.map(({ id, label, Icon }) => {
              const active = kind === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setKind(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(kind === "url" || kind === "location") && (
              <div className="sm:col-span-2">
                <Label htmlFor="qr-url">{kind === "location" ? "Google Maps link (or enter coordinates below)" : "Website or target URL"}</Label>
                <Input id="qr-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" className="mt-1" />
              </div>
            )}

            {kind === "location" && (
              <>
                <div>
                  <Label htmlFor="qr-lat">Latitude (optional)</Label>
                  <Input id="qr-lat" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="17.3850" className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="qr-lng">Longitude (optional)</Label>
                  <Input id="qr-lng" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="78.4867" className="mt-1" />
                </div>
              </>
            )}

            {kind === "vcard" && (
              <>
                <div>
                  <Label htmlFor="qr-name">Full name</Label>
                  <Input id="qr-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="qr-company">Business / company</Label>
                  <Input id="qr-company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company name" className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="qr-website">Website</Label>
                  <Input id="qr-website" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="qr-addr">Address</Label>
                  <Input id="qr-addr" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, City" className="mt-1" />
                </div>
              </>
            )}

            {(kind === "vcard" || kind === "whatsapp" || kind === "phone" || kind === "sms") && (
              <div>
                <Label htmlFor="qr-phone">Phone number</Label>
                <Input id="qr-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className="mt-1" />
              </div>
            )}

            {(kind === "vcard" || kind === "email") && (
              <div>
                <Label htmlFor="qr-email">Email address</Label>
                <Input id="qr-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="hello@example.com" className="mt-1" />
              </div>
            )}

            {kind === "email" && (
              <div className="sm:col-span-2">
                <Label htmlFor="qr-subject">Subject</Label>
                <Input id="qr-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Inquiry" className="mt-1" />
              </div>
            )}

            {(kind === "whatsapp" || kind === "sms" || kind === "email") && (
              <div className="sm:col-span-2">
                <Label htmlFor="qr-msg">Message (optional)</Label>
                <Textarea id="qr-msg" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Pre-filled message" rows={2} className="mt-1" />
              </div>
            )}

            {kind === "wifi" && (
              <>
                <div>
                  <Label htmlFor="qr-ssid">Network name (SSID)</Label>
                  <Input id="qr-ssid" value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="Guest Wi-Fi" className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="qr-auth">Security</Label>
                  <Select value={wifiAuth} onValueChange={setWifiAuth}>
                    <SelectTrigger id="qr-auth" className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="WPA">WPA / WPA2</SelectItem>
                      <SelectItem value="WEP">WEP</SelectItem>
                      <SelectItem value="nopass">Open (no password)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {wifiAuth !== "nopass" && (
                  <div className="sm:col-span-2">
                    <Label htmlFor="qr-wpass">Wi-Fi password</Label>
                    <Input id="qr-wpass" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder="Password" className="mt-1" />
                  </div>
                )}
              </>
            )}

            {kind === "text" && (
              <div className="sm:col-span-2">
                <Label htmlFor="qr-text">Text content</Label>
                <Textarea id="qr-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Enter any text to encode…" rows={3} className="mt-1" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 border-t border-border/60 pt-3 text-xs">
            <label className="inline-flex items-center gap-2">
              <span className="text-muted-foreground">QR color</span>
              <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent" />
            </label>
            <label className="inline-flex items-center gap-2">
              <span className="text-muted-foreground">Background</span>
              <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent" />
            </label>
          </div>
        </div>

        <div className="flex min-w-0 flex-col items-center justify-between gap-4 rounded-xl border border-border/80 bg-muted/30 p-4">
          <div className="grid aspect-square w-full max-w-[220px] place-items-center overflow-hidden rounded-lg border border-border bg-white p-2">
            {pngUrl ? (
              <img src={pngUrl} alt={`${kind} QR code preview`} className="size-full object-contain" />
            ) : (
              <div className="flex flex-col items-center gap-2 text-center text-xs text-muted-foreground">
                <QrCode className="size-10 opacity-40" aria-hidden />
                <span>Fill in details to generate your QR code</span>
              </div>
            )}
          </div>

          <div className="grid w-full gap-2">
            <Button variant="hero" size="sm" disabled={!pngUrl} onClick={downloadPng}>
              <Download /> Download PNG
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" disabled={!svgStr} onClick={downloadSvg}>
                <Download /> SVG
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!payload}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(payload)
                    .then(() => toast.success("QR data copied"), () => toast.error("Could not copy QR data"));
                }}
              >
                <Copy /> Copy
              </Button>
            </div>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}
