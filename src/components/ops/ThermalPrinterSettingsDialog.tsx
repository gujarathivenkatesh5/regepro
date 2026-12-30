import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bluetooth, Plus, Printer, Trash2, Usb } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_THERMAL_CONFIG,
  normalizeThermalConfig,
  THERMAL_PRESETS,
  type ThermalConnectionMode,
  type ThermalPaperPreset,
  type ThermalPrinterConfig,
} from "@/lib/thermal-print";
import {
  connectBluetoothPrinter,
  connectSerialPrinter,
  getConnectedPrinterLabel,
  loadThermalPrinterConfig,
  printTestThermalTicket,
  saveThermalPrinterConfig,
  supportsWebBluetooth,
  supportsWebSerial,
} from "@/lib/thermal-printer-client";

export interface ThermalPrinterSettingsDialogProps {
  businessId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultBusinessName?: string | undefined;
  defaultTaxId?: string | undefined;
  currency?: string | undefined;
  locale?: string | undefined;
  onSaved?: ((cfg: ThermalPrinterConfig) => void) | undefined;
}

const PRESET_LIST: ThermalPaperPreset[] = [
  "pocket_58",
  "counter_80",
  "a5",
  "a4",
  "custom",
];

export function ThermalPrinterSettingsDialog({
  businessId,
  open,
  onOpenChange,
  defaultBusinessName,
  defaultTaxId,
  currency,
  locale,
  onSaved,
}: ThermalPrinterSettingsDialogProps) {
  const [cfg, setCfg] = useState<ThermalPrinterConfig>(() => loadThermalPrinterConfig(businessId));
  const [pairedLabel, setPairedLabel] = useState<string | null>(null);
  const [pairing, setPairing] = useState(false);

  useEffect(() => {
    if (!open) return;
    const loaded = loadThermalPrinterConfig(businessId);
    setCfg(loaded);
    setPairedLabel(getConnectedPrinterLabel(businessId, loaded.connectionMode));
  }, [businessId, open]);

  function selectPreset(preset: ThermalPaperPreset) {
    const meta = THERMAL_PRESETS[preset];
    setCfg((prev) =>
      normalizeThermalConfig({
        ...prev,
        preset,
        customWidthMm: preset === "custom" ? prev.customWidthMm : meta.widthMm,
        charsPerLine: preset === "custom" ? prev.charsPerLine : meta.charsPerLine,
        fontSizePx: preset === "custom" ? prev.fontSizePx : meta.fontSizePx,
        marginMm: preset === "custom" ? prev.marginMm : meta.marginMm,
      }),
    );
  }

  async function handlePairBle() {
    setPairing(true);
    try {
      const name = await connectBluetoothPrinter(businessId);
      setPairedLabel(name);
      setCfg((prev) => ({ ...prev, connectionMode: "bluetooth_escpos" }));
      toast.success(`Paired ${name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not pair Bluetooth printer");
    } finally {
      setPairing(false);
    }
  }

  async function handlePairSerial() {
    setPairing(true);
    try {
      const name = await connectSerialPrinter(businessId, cfg.baudRate);
      setPairedLabel(name);
      setCfg((prev) => ({ ...prev, connectionMode: "serial_escpos" }));
      toast.success(`Connected ${name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open USB/Serial port");
    } finally {
      setPairing(false);
    }
  }

  function handleSave(closeAfter = true) {
    const saved = saveThermalPrinterConfig(businessId, cfg);
    setCfg(saved);
    onSaved?.(saved);
    toast.success(`Printer preset (${THERMAL_PRESETS[saved.preset].label}) saved`);
    if (closeAfter) onOpenChange(false);
    return saved;
  }

  async function handleTestPrint() {
    const saved = saveThermalPrinterConfig(businessId, cfg);
    onSaved?.(saved);
    try {
      const res = await printTestThermalTicket(
        businessId,
        {
          businessName: defaultBusinessName,
          taxId: defaultTaxId,
          currency,
          locale,
        },
        saved,
      );
      toast.success(
        res.deviceName
          ? `Sent test slip to ${res.deviceName}`
          : "Test thermal receipt opened for printing",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test print failed");
    }
  }

  const btSupported = supportsWebBluetooth();
  const serialSupported = supportsWebSerial();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pocket Thermal &amp; Custom Print Setup</DialogTitle>
          <DialogDescription>
            Configure 58mm pocket thermal rolls, 80mm counter printers, A4/A5, custom width, direct
            Bluetooth/USB ESC/POS, and custom additional header, UPI &amp; footer lines.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1 text-xs">
          {/* Paper Width Presets */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold">Paper Size &amp; Roll Preset</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {PRESET_LIST.map((p) => {
                const active = cfg.preset === p;
                return (
                  <Button
                    key={p}
                    type="button"
                    size="sm"
                    variant={active ? "hero" : "outline"}
                    className="h-auto justify-start px-2.5 py-2 text-left text-[11px]"
                    onClick={() => selectPreset(p)}
                  >
                    <span className="truncate">{THERMAL_PRESETS[p].label}</span>
                  </Button>
                );
              })}
            </div>

            {cfg.preset === "custom" && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="tp-width">Width (mm)</Label>
                  <Input
                    id="tp-width"
                    type="number"
                    min={44}
                    max={210}
                    value={cfg.customWidthMm}
                    onChange={(e) =>
                      setCfg({ ...cfg, customWidthMm: Number(e.target.value) || 58 })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="tp-cols">Chars / line</Label>
                  <Input
                    id="tp-cols"
                    type="number"
                    min={24}
                    max={80}
                    value={cfg.charsPerLine}
                    onChange={(e) =>
                      setCfg({ ...cfg, charsPerLine: Number(e.target.value) || 32 })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="tp-font">Font size (px)</Label>
                  <Input
                    id="tp-font"
                    type="number"
                    min={9}
                    max={18}
                    value={cfg.fontSizePx}
                    onChange={(e) =>
                      setCfg({ ...cfg, fontSizePx: Number(e.target.value) || 11 })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="tp-margin">Margin (mm)</Label>
                  <Input
                    id="tp-margin"
                    type="number"
                    min={0}
                    max={15}
                    step="0.5"
                    value={cfg.marginMm}
                    onChange={(e) =>
                      setCfg({ ...cfg, marginMm: Number(e.target.value) || 1.5 })
                    }
                  />
                </div>
              </div>
            )}
          </div>

          {/* Connection & Copies */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tp-conn">Print Output Mode</Label>
              <select
                id="tp-conn"
                className="h-9 w-full rounded-md border border-border bg-card px-2.5 text-xs"
                value={cfg.connectionMode}
                onChange={(e) => {
                  const mode = e.target.value as ThermalConnectionMode;
                  setCfg({ ...cfg, connectionMode: mode });
                  setPairedLabel(getConnectedPrinterLabel(businessId, mode));
                }}
              >
                <option value="browser_html">
                  Thermal Print Window (Isolated receipt · OS / AirPrint / Bluetooth driver)
                </option>
                <option value="bluetooth_escpos">
                  Direct Pocket Bluetooth ESC/POS (BLE · Chrome / Android / macOS)
                </option>
                <option value="serial_escpos">
                  Direct USB / Serial ESC/POS (Web Serial)
                </option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="tp-copies">Copies</Label>
                <Input
                  id="tp-copies"
                  type="number"
                  min={1}
                  max={5}
                  value={cfg.copies}
                  onChange={(e) => setCfg({ ...cfg, copies: Number(e.target.value) || 1 })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tp-feed">Feed lines</Label>
                <Input
                  id="tp-feed"
                  type="number"
                  min={0}
                  max={10}
                  value={cfg.feedLines}
                  onChange={(e) => setCfg({ ...cfg, feedLines: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
          </div>

          {(cfg.connectionMode === "bluetooth_escpos" || cfg.connectionMode === "serial_escpos") && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 p-3">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">
                    {cfg.connectionMode === "bluetooth_escpos"
                      ? "Direct Bluetooth Pocket Printer"
                      : "USB / Serial Thermal Printer"}
                  </span>
                  {pairedLabel && <Badge variant="success">Connected: {pairedLabel}</Badge>}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {cfg.connectionMode === "bluetooth_escpos"
                    ? btSupported
                      ? "Pair any 58mm/80mm BLE thermal printer (MTP-II, Xprinter, Rongta, Munbyn, Goojprt)."
                      : "This browser does not expose Web Bluetooth; Thermal Print Window will be used on fallback."
                    : serialSupported
                      ? "Select your USB/Serial ESC/POS port directly from Chrome/Edge."
                      : "Web Serial is not exposed in this browser; Thermal Print Window will be used on fallback."}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {cfg.connectionMode === "serial_escpos" && (
                  <select
                    aria-label="Serial baud rate"
                    className="h-8 rounded-md border border-border bg-card px-2 text-xs"
                    value={cfg.baudRate}
                    onChange={(e) => setCfg({ ...cfg, baudRate: Number(e.target.value) || 9600 })}
                  >
                    <option value={9600}>9600</option>
                    <option value={19200}>19200</option>
                    <option value={38400}>38400</option>
                    <option value={57600}>57600</option>
                    <option value={115200}>115200</option>
                  </select>
                )}
                {cfg.connectionMode === "bluetooth_escpos" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pairing || !btSupported}
                    onClick={() => void handlePairBle()}
                  >
                    <Bluetooth className="size-3.5" /> Pair Bluetooth
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pairing || !serialSupported}
                    onClick={() => void handlePairSerial()}
                  >
                    <Usb className="size-3.5" /> Connect Port
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Custom Additional Details */}
          <div className="space-y-3 rounded-xl border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-semibold">Custom Additional Slip Content</Label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-7 px-2 text-[11px]"
                onClick={() => setCfg(normalizeThermalConfig(DEFAULT_THERMAL_CONFIG))}
              >
                Reset defaults
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="tp-biz-title">Custom header / branch name</Label>
                <Input
                  id="tp-biz-title"
                  maxLength={100}
                  placeholder={defaultBusinessName || "Business / Branch Name"}
                  value={cfg.businessNameOverride}
                  onChange={(e) => setCfg({ ...cfg, businessNameOverride: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="tp-tax-id">Custom Tax ID / GSTIN / FSSAI</Label>
                <Input
                  id="tp-tax-id"
                  maxLength={40}
                  placeholder={defaultTaxId || "Optional GSTIN / License No."}
                  value={cfg.taxId}
                  onChange={(e) => setCfg({ ...cfg, taxId: e.target.value })}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="tp-header-note">Header note (address, phone, FSSAI, tagline)</Label>
                <Textarea
                  id="tp-header-note"
                  rows={2}
                  maxLength={240}
                  placeholder="e.g. Main Road Branch · Ph: 9876543210 · FSSAI: 10123456"
                  value={cfg.headerNote}
                  onChange={(e) => setCfg({ ...cfg, headerNote: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="tp-upi">UPI ID / Payment Handle (optional)</Label>
                <Input
                  id="tp-upi"
                  maxLength={80}
                  placeholder="e.g. business@upi"
                  value={cfg.upiId}
                  onChange={(e) => setCfg({ ...cfg, upiId: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="tp-footer">Custom footer message</Label>
                <Input
                  id="tp-footer"
                  maxLength={200}
                  placeholder="Thank you! Visit again!"
                  value={cfg.footerNote}
                  onChange={(e) => setCfg({ ...cfg, footerNote: e.target.value })}
                />
              </div>
            </div>

            {/* Dynamic Custom Key/Value Lines */}
            <div className="space-y-2 border-t border-border pt-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[11px] font-medium">
                  Custom additional lines ({cfg.extraLines.length}/8)
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 text-[11px]"
                  disabled={cfg.extraLines.length >= 8}
                  onClick={() =>
                    setCfg({
                      ...cfg,
                      extraLines: [...cfg.extraLines, { label: "", value: "" }],
                    })
                  }
                >
                  <Plus className="size-3" /> Add custom line
                </Button>
              </div>
              {cfg.extraLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <Input
                    className="col-span-5"
                    maxLength={40}
                    placeholder="Label (e.g. Wi-Fi)"
                    aria-label={`Custom line ${idx + 1} label`}
                    value={line.label}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        extraLines: cfg.extraLines.map((r, i) =>
                          i === idx ? { ...r, label: e.target.value } : r,
                        ),
                      })
                    }
                  />
                  <Input
                    className="col-span-6"
                    maxLength={80}
                    placeholder="Value (e.g. Guest@2026)"
                    aria-label={`Custom line ${idx + 1} value`}
                    value={line.value}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        extraLines: cfg.extraLines.map((r, i) =>
                          i === idx ? { ...r, value: e.target.value } : r,
                        ),
                      })
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="col-span-1 h-8 w-8 text-destructive"
                    aria-label={`Remove custom line ${idx + 1}`}
                    onClick={() =>
                      setCfg({
                        ...cfg,
                        extraLines: cfg.extraLines.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(
              [
                ["showHeader", "Print header & business title"],
                ["showOrderMeta", "Print order #, time & channel"],
                ["showCustomer", "Print customer name & phone"],
                ["showItemNotes", "Print item modifiers & notes"],
                ["showTaxBreakdown", "Print subtotal, discount & tax"],
                ["showPaymentStatus", "Print payment status & paid amount"],
                ["kotShowPrices", "Show item prices on KOT/BOT slips"],
                ["autoCut", "Send ESC/POS paper cut after print"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-[11px]"
              >
                <span>{label}</span>
                <Switch
                  checked={Boolean(cfg[key])}
                  onCheckedChange={(v) => setCfg({ ...cfg, [key]: v })}
                />
              </label>
            ))}
          </div>
        </div>

        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void handleTestPrint()}>
            <Printer className="size-3.5" /> Test Thermal Print
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" variant="hero" onClick={() => handleSave(true)}>
            Save Printer Setup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
