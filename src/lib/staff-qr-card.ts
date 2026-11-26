// Printable staff review card: "Rate Your Experience" + photo + name + QR + "Scan to Review This Staff Member".
// Wraps the shared QR artwork; the QR still encodes only the public review link.
import { buildQrSvg, type QrDesign } from "./qr-art";

export const STAFF_CARD_HEADLINE = "Rate Your Experience";
export const STAFF_CARD_CALL = "Scan to Review This Staff Member";

function esc(v: string) {
  return v.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[ch]!);
}
/** Only https or inline image photos are printed. */
function safeImg(src: string) {
  return /^https:\/\//.test(src) || /^data:image\/(png|jpeg|webp);base64,/.test(src) ? src : "";
}

export type StaffCard = { name: string; role: string; photo?: string; businessName: string; logoUrl: string; design: QrDesign };

export function staffCardHtml(c: StaffCard): string {
  const photo = safeImg(c.photo ?? "");
  const logo = safeImg(c.logoUrl);
  return `<div class="card">
${logo ? `<img class="logo" src="${esc(logo)}" alt="">` : ""}<p class="biz">${esc(c.businessName)}</p>
<h1>${STAFF_CARD_HEADLINE}</h1>
${photo ? `<img class="photo" src="${esc(photo)}" alt="">` : ""}<p class="name">${esc(c.name)}</p>${c.role ? `<p class="role">${esc(c.role)}</p>` : ""}
<div class="qr">${buildQrSvg(c.design)}</div>
<p class="call">${STAFF_CARD_CALL}</p>
</div>`;
}

export const STAFF_CARD_CSS =
  "@page{margin:10mm}body{margin:0;font-family:system-ui,sans-serif;color:#111827}" +
  ".card{break-inside:avoid;border:1px solid #e5e7eb;border-radius:16px;padding:16px;text-align:center}" +
  ".logo{height:40px;max-width:160px;object-fit:contain}.biz{margin:4px 0 0;font-size:13px;color:#4b5563}" +
  "h1{margin:8px 0;font-size:22px}.photo{width:72px;height:72px;border-radius:50%;object-fit:cover}" +
  ".name{margin:6px 0 0;font-weight:700;font-size:17px}.role{margin:2px 0 0;font-size:13px;color:#4b5563}" +
  ".qr svg{width:100%;max-width:90mm;height:auto}.call{margin:4px 0 0;font-weight:600}";

/** Opens a print window. `pdfHint` adds a note telling the user to choose "Save as PDF". */
export function openStaffCardPrint(cards: StaffCard[], opts: { title: string; columns: 1 | 2; pdfHint?: boolean }): boolean {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return false;
  const grid = opts.columns === 2 ? "display:grid;grid-template-columns:repeat(2,1fr);gap:8mm" : "display:grid;place-items:center;min-height:95vh";
  const hint = opts.pdfHint ? `<p class="hint" style="text-align:center;font-size:12px;color:#6b7280">In the print window choose “Save as PDF”.</p><style>@media print{.hint{display:none}}</style>` : "";
  w.document.write(`<!doctype html><title>${esc(opts.title)}</title><style>${STAFF_CARD_CSS}.wrap{${grid}}</style>${hint}<div class="wrap">${cards.map(staffCardHtml).join("")}</div><script>window.onload=()=>{window.print()}</script>`);
  w.document.close();
  return true;
}
