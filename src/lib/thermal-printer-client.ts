import {
  buildEscPosBytes,
  buildPrintableHtml,
  buildThermalKotDocument,
  buildThermalOrderDocument,
  DEFAULT_THERMAL_CONFIG,
  normalizeThermalConfig,
  type ThermalDocument,
  type ThermalKotInput,
  type ThermalOrderInput,
  type ThermalPrinterConfig,
} from "./thermal-print";

const STORAGE_KEY_PREFIX = "rgp:thermal-printer:";

// Standard Web Bluetooth GATT service UUIDs used by 58mm / 80mm BLE pocket thermal printers
// (Rongta, Xprinter, Goojprt, MTP-II/MTP-3, Munbyn, Sunmi, Zjiang, Star/Epson bridge).
const BLE_PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

type BleCharacteristicLike = {
  properties?: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue?: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
};

type BleServiceLike = {
  getCharacteristics: () => Promise<BleCharacteristicLike[]>;
};

type BleDeviceLike = {
  name?: string;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{
      getPrimaryServices: () => Promise<BleServiceLike[]>;
    }>;
  };
};

type SerialPortLike = {
  readable?: unknown;
  writable?: {
    getWriter: () => {
      write: (chunk: Uint8Array) => Promise<void>;
      releaseLock: () => void;
    };
  };
  open: (opts: { baudRate: number }) => Promise<void>;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
};

const bleSessionCache = new Map<
  string,
  { deviceName: string; characteristic: BleCharacteristicLike }
>();
const serialSessionCache = new Map<string, { label: string; port: SerialPortLike }>();

export function storageKeyForPrinter(businessId: string): string {
  return `${STORAGE_KEY_PREFIX}${businessId || "default"}`;
}

export function loadThermalPrinterConfig(
  businessId: string,
  overrides?: Partial<ThermalPrinterConfig>,
): ThermalPrinterConfig {
  if (typeof window === "undefined") {
    return normalizeThermalConfig({ ...DEFAULT_THERMAL_CONFIG, ...overrides });
  }
  try {
    const raw = window.localStorage.getItem(storageKeyForPrinter(businessId));
    if (!raw) {
      return normalizeThermalConfig({ ...DEFAULT_THERMAL_CONFIG, ...overrides });
    }
    const parsed = JSON.parse(raw) as Partial<ThermalPrinterConfig>;
    return normalizeThermalConfig({ ...parsed, ...overrides });
  } catch {
    return normalizeThermalConfig({ ...DEFAULT_THERMAL_CONFIG, ...overrides });
  }
}

export function saveThermalPrinterConfig(
  businessId: string,
  config: ThermalPrinterConfig,
): ThermalPrinterConfig {
  const normalized = normalizeThermalConfig(config);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(storageKeyForPrinter(businessId), JSON.stringify(normalized));
    } catch {
      // Storage quota or private mode; ignore silently
    }
  }
  return normalized;
}

export function supportsWebBluetooth(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean((navigator as unknown as { bluetooth?: { requestDevice?: unknown } }).bluetooth?.requestDevice)
  );
}

export function supportsWebSerial(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean((navigator as unknown as { serial?: { requestPort?: unknown } }).serial?.requestPort)
  );
}

export function getConnectedPrinterLabel(
  businessId: string,
  mode: ThermalPrinterConfig["connectionMode"],
): string | null {
  if (mode === "bluetooth_escpos") return bleSessionCache.get(businessId)?.deviceName ?? null;
  if (mode === "serial_escpos") return serialSessionCache.get(businessId)?.label ?? null;
  return null;
}

async function resolveBlePrinter(
  businessId: string,
  forcePrompt = false,
): Promise<{ deviceName: string; characteristic: BleCharacteristicLike }> {
  if (!forcePrompt) {
    const cached = bleSessionCache.get(businessId);
    if (cached) return cached;
  }
  const bt = (
    navigator as unknown as {
      bluetooth?: {
        requestDevice: (opts: unknown) => Promise<BleDeviceLike>;
      };
    }
  ).bluetooth;
  if (!bt?.requestDevice) {
    throw new Error("Direct Bluetooth printing is not supported in this browser. Switch to Pocket Print Window.");
  }
  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINTER_SERVICES,
  });
  if (!device.gatt) {
    throw new Error("Selected Bluetooth device does not support GATT thermal printing.");
  }
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let writable: BleCharacteristicLike | null = null;
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
        writable = ch;
        break;
      }
    }
    if (writable) break;
  }
  if (!writable) {
    throw new Error(
      "Connected Bluetooth device did not expose a writable ESC/POS print characteristic.",
    );
  }
  const entry = { deviceName: device.name || "Bluetooth Thermal Printer", characteristic: writable };
  bleSessionCache.set(businessId, entry);
  return entry;
}

export async function connectBluetoothPrinter(businessId: string): Promise<string> {
  const entry = await resolveBlePrinter(businessId, true);
  return entry.deviceName;
}

async function resolveSerialPrinter(
  businessId: string,
  baudRate: number,
  forcePrompt = false,
): Promise<{ label: string; port: SerialPortLike }> {
  if (!forcePrompt) {
    const cached = serialSessionCache.get(businessId);
    if (cached) return cached;
  }
  const serial = (
    navigator as unknown as {
      serial?: {
        requestPort: () => Promise<SerialPortLike>;
      };
    }
  ).serial;
  if (!serial?.requestPort) {
    throw new Error("USB / Serial printing is not supported in this browser. Use Pocket Print Window.");
  }
  const port = await serial.requestPort();
  if (!port.writable) {
    await port.open({ baudRate });
  }
  const info = port.getInfo?.();
  const label = info?.usbVendorId
    ? `USB Printer (${info.usbVendorId.toString(16)})`
    : "Serial Thermal Printer";
  const entry = { label, port };
  serialSessionCache.set(businessId, entry);
  return entry;
}

export async function connectSerialPrinter(businessId: string, baudRate = 9600): Promise<string> {
  const entry = await resolveSerialPrinter(businessId, baudRate, true);
  return entry.label;
}

async function writeEscPosOverBle(
  ch: BleCharacteristicLike,
  bytes: Uint8Array,
): Promise<void> {
  const chunkSize = 128;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.slice(offset, offset + chunkSize);
    if (ch.properties?.writeWithoutResponse && ch.writeValueWithoutResponse) {
      await ch.writeValueWithoutResponse(chunk);
    } else if (ch.writeValue) {
      await ch.writeValue(chunk);
    } else {
      throw new Error("Bluetooth characteristic cannot accept print data.");
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function writeEscPosOverSerial(
  port: SerialPortLike,
  bytes: Uint8Array,
): Promise<void> {
  if (!port.writable) {
    throw new Error("Serial printer port is not open.");
  }
  const writer = port.writable.getWriter();
  try {
    await writer.write(bytes);
  } finally {
    writer.releaseLock();
  }
}

function printHtmlViaHiddenFrame(html: string): boolean {
  if (typeof document === "undefined") return false;
  const existing = document.getElementById("rgp-thermal-print-frame");
  if (existing) existing.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "rgp-thermal-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "1px";
  iframe.style.height = "1px";
  iframe.style.opacity = "0";
  iframe.style.border = "0";
  iframe.style.pointerEvents = "none";

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    setTimeout(() => {
      try {
        iframe.remove();
      } catch {
        // Ignore cleanup errors
      }
    }, 1500);
  };

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      win.addEventListener("afterprint", cleanup, { once: true });
      win.focus();
      win.print();
    } finally {
      setTimeout(cleanup, 60_000);
    }
  };

  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(triggerPrint, 80);
    return true;
  }

  iframe.onload = triggerPrint;
  iframe.srcdoc = html;
  return true;
}

export interface PrintExecutionResult {
  ok: boolean;
  mode: ThermalPrinterConfig["connectionMode"];
  deviceName?: string;
}

export async function executeThermalPrint(
  businessId: string,
  doc: ThermalDocument,
  overrideCfg?: Partial<ThermalPrinterConfig>,
): Promise<PrintExecutionResult> {
  const cfg = loadThermalPrinterConfig(businessId, overrideCfg);

  if (cfg.connectionMode === "bluetooth_escpos") {
    const entry = await resolveBlePrinter(businessId);
    const bytes = buildEscPosBytes(doc, cfg);
    try {
      await writeEscPosOverBle(entry.characteristic, bytes);
      return { ok: true, mode: "bluetooth_escpos", deviceName: entry.deviceName };
    } catch {
      bleSessionCache.delete(businessId);
      const html = buildPrintableHtml(doc, cfg);
      printHtmlViaHiddenFrame(html);
      return { ok: true, mode: "browser_html" };
    }
  }

  if (cfg.connectionMode === "serial_escpos") {
    const entry = await resolveSerialPrinter(businessId, cfg.baudRate);
    const bytes = buildEscPosBytes(doc, cfg);
    try {
      await writeEscPosOverSerial(entry.port, bytes);
      return { ok: true, mode: "serial_escpos", deviceName: entry.label };
    } catch {
      serialSessionCache.delete(businessId);
      const html = buildPrintableHtml(doc, cfg);
      printHtmlViaHiddenFrame(html);
      return { ok: true, mode: "browser_html" };
    }
  }

  const html = buildPrintableHtml(doc, cfg);
  printHtmlViaHiddenFrame(html);
  return { ok: true, mode: "browser_html" };
}

export function printThermalOrder(
  businessId: string,
  order: ThermalOrderInput,
  overrideCfg?: Partial<ThermalPrinterConfig>,
): Promise<PrintExecutionResult> {
  const cfg = loadThermalPrinterConfig(businessId, overrideCfg);
  const doc = buildThermalOrderDocument(order, cfg);
  return executeThermalPrint(businessId, doc, cfg);
}

export function printThermalKot(
  businessId: string,
  ticket: ThermalKotInput,
  overrideCfg?: Partial<ThermalPrinterConfig>,
): Promise<PrintExecutionResult> {
  const cfg = loadThermalPrinterConfig(businessId, overrideCfg);
  const doc = buildThermalKotDocument(ticket, cfg);
  return executeThermalPrint(businessId, doc, cfg);
}

export function printTestThermalTicket(
  businessId: string,
  info: {
    businessName?: string | undefined;
    taxId?: string | undefined;
    currency?: string | undefined;
    locale?: string | undefined;
  },
  overrideCfg?: Partial<ThermalPrinterConfig>,
): Promise<PrintExecutionResult> {
  const cfg = loadThermalPrinterConfig(businessId, overrideCfg);
  const doc = buildThermalOrderDocument(
    {
      orderNo: "TEST-001",
      businessName: info.businessName || "Pocket Thermal Test",
      tableLabel: "T1",
      orderType: "dine_in",
      customerName: "Sample Guest",
      status: "ready",
      paymentStatus: "paid",
      taxId: info.taxId,
      currency: info.currency || "USD",
      locale: info.locale || "en-US",
      items: [
        { name: "Masala Dosa", qty: 2, price: 85, customizations: "Extra chutney" },
        { name: "Filter Coffee", qty: 1, price: 35, specialNote: "Less sugar" },
      ],
      subtotal: 205,
      taxTotal: 10.25,
      grandTotal: 215.25,
    },
    cfg,
  );
  return executeThermalPrint(businessId, doc, cfg);
}
