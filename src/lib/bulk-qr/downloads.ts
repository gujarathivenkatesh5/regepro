import QRCode from "qrcode";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import type { BulkBrand } from "./rules";
import { BRAND_LOGO_DATA_URL } from "@/components/brand/BrandQr";
import { bulkTextColor, type BulkPrintColors } from "./print-colors";

const PRINT_INK = "#111111";
const PRINT_PAPER = "#ffffff";
export async function qrArtwork(url: string, qrId: string, brand: BulkBrand, colors?: BulkPrintColors): Promise<HTMLCanvasElement> {
  const tc=(k:Parameters<typeof bulkTextColor>[1])=>bulkTextColor(colors,k);
  const canvas=document.createElement("canvas");canvas.width=1000;canvas.height=1350;const ctx=canvas.getContext("2d");if(!ctx)throw new Error("QR image unavailable");
  ctx.fillStyle=PRINT_PAPER;ctx.fillRect(0,0,1000,1350);ctx.fillStyle=tc("name");ctx.textAlign="center";ctx.font="bold 40px sans-serif";ctx.fillText(brand.name,550,90,820);
  const logo=await new Promise<HTMLImageElement|null>(resolve=>{const i=new Image();i.crossOrigin="anonymous";i.onload=()=>resolve(i);i.onerror=()=>resolve(null);i.src=brand.logo||BRAND_LOGO_DATA_URL;});if(logo)ctx.drawImage(logo,65,45,80,80);
  const qr=document.createElement("canvas");await QRCode.toCanvas(qr,url,{width:900,margin:4,errorCorrectionLevel:"M"});ctx.drawImage(qr,50,170,900,900);
  ctx.fillStyle=tc("qrId");ctx.font="bold 26px sans-serif";ctx.fillText(qrId,500,1120,900);ctx.font="24px sans-serif";ctx.fillStyle=tc("instruction");ctx.fillText(url.includes("/activate/")?"Scan to Register & Activate":url.includes("google.com")||url.includes("g.page")?"Scan to leave a Google review":"Scan to visit this business",500,1170,900);ctx.fillStyle=tc("attribution");ctx.fillText(brand.attribution,500,1230,900);ctx.fillStyle=tc("cta");ctx.fillText(brand.cta,500,1290,940);return canvas;
}
export function downloadBlob(blob: Blob,name:string){const u=URL.createObjectURL(blob);const a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
async function png(c:HTMLCanvasElement){return new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error("QR image unavailable")),"image/png"));}
export async function downloadQrSet(items:{qrId:string;url:string}[],brand:BulkBrand,kind:"png"|"zip"|"pdf",colors?:BulkPrintColors){
  if(kind==="png"){const item=items[0];if(!item)return;downloadBlob(await png(await qrArtwork(item.url,item.qrId,brand,colors)),`${item.qrId}.png`);return;}
  if(kind==="zip"){const z=new JSZip();for(const item of items)z.file(`${item.qrId}.png`,await png(await qrArtwork(item.url,item.qrId,brand,colors)));downloadBlob(await z.generateAsync({type:"blob"}),"bulk-qr-cards.zip");return;}
  const doc=await PDFDocument.create();for(let n=0;n<items.length;n+=6){const page=doc.addPage([595,842]);for(let j=0;j<6;j++){const item=items[n+j];if(!item)continue;const bytes=new Uint8Array(await (await png(await qrArtwork(item.url,item.qrId,brand,colors))).arrayBuffer());const image=await doc.embedPng(bytes);page.drawImage(image,{x:25+(j%2)*285,y:842-30-(Math.floor(j/2)+1)*260,width:190,height:256});}}downloadBlob(new Blob([await doc.save() as BlobPart],{type:"application/pdf"}),"bulk-qr-A4.pdf");
}
export function csvDownload(name:string,rows:(string|number|null)[][]){const safe=(v:string|number|null)=>{const s=String(v??"");return `"${(/^[=+@\-\t\r]/.test(s)?"'":"")+s.replace(/"/g,'""')}"`;};downloadBlob(new Blob(["\ufeff"+rows.map(r=>r.map(safe).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),name);}