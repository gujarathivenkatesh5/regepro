// Apple Wallet .pkpass builder: pass.json + images + manifest (SHA-1) + detached PKCS#7 signature
// made with the platform Pass Type ID certificate and Apple's WWDR intermediate.
import forge from "node-forge";
import JSZip from "jszip";
import type { AppleConfig } from "./wallet-config.server";
import { WALLET_ICONS } from "./wallet-icons";

// Standard OIDs (written out because forge's oid table is typed as an index signature).
const OID = { certBag: "1.2.840.113549.1.12.10.1.3", pkcs8ShroudedKeyBag: "1.2.840.113549.1.12.10.1.2", keyBag: "1.2.840.113549.1.12.10.1.1", sha256: "2.16.840.1.101.3.4.2.1", contentType: "1.2.840.113549.1.9.3", data: "1.2.840.113549.1.7.1", messageDigest: "1.2.840.113549.1.9.4", signingTime: "1.2.840.113549.1.9.5" } as const;

type Signer = { key: forge.pki.PrivateKey; cert: forge.pki.Certificate; wwdr: forge.pki.Certificate };

export function loadSigner(c: AppleConfig): Signer {
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(c.p12Base64.replace(/\s+/g, ""))), c.p12Password);
  const cert = p12.getBags({ bagType: OID.certBag })[OID.certBag]?.[0]?.cert;
  const keyBag = p12.getBags({ bagType: OID.pkcs8ShroudedKeyBag })[OID.pkcs8ShroudedKeyBag]?.[0]
    ?? p12.getBags({ bagType: OID.keyBag })[OID.keyBag]?.[0];
  if (!cert || !keyBag?.key) throw new Error("The Apple pass certificate file has no certificate or private key.");
  return { key: keyBag.key, cert, wwdr: forge.pki.certificateFromPem(c.wwdrPem.replace(/\\n/g, "\n")) };
}

/** Checks the certificate: not expired, and issued for the configured Pass Type ID and Team ID. */
export function checkSigner(c: AppleConfig): { ok: boolean; problems: string[]; expires: string | null } {
  try {
    const s = loadSigner(c);
    const problems: string[] = [];
    const now = new Date();
    if (s.cert.validity.notAfter < now) problems.push("The pass certificate has expired.");
    if (s.wwdr.validity.notAfter < now) problems.push("The Apple WWDR certificate has expired; download the current one from Apple.");
    const uid = s.cert.subject.getField({ type: "0.9.2342.19200300.100.1.1" })?.value as string | undefined;
    const ou = s.cert.subject.getField("OU")?.value as string | undefined;
    if (uid && uid !== c.passTypeId) problems.push(`The certificate is for ${uid}, not ${c.passTypeId}.`);
    if (ou && ou !== c.teamId) problems.push(`The certificate belongs to team ${ou}, not ${c.teamId}.`);
    return { ok: problems.length === 0, problems, expires: s.cert.validity.notAfter.toISOString() };
  } catch (e) {
    return { ok: false, problems: [e instanceof Error ? e.message : "The certificate could not be read. Check the file and its password."], expires: null };
  }
}

async function sha1Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return Array.from(d).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

export function signManifest(manifest: string, s: Signer): Uint8Array {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifest, "utf8");
  p7.addCertificate(s.cert);
  p7.addCertificate(s.wwdr);
  p7.addSigner({
    key: s.key as forge.pki.rsa.PrivateKey, certificate: s.cert, digestAlgorithm: OID.sha256,
    authenticatedAttributes: [
      { type: OID.contentType, value: OID.data },
      { type: OID.messageDigest },
      { type: OID.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  const out = new Uint8Array(der.length); for (let i = 0; i < der.length; i++) out[i] = der.charCodeAt(i);
  return out;
}

/** Builds the signed .pkpass archive for a pass.json object. */
export async function buildPkpass(passJson: object, signer: Signer): Promise<ArrayBuffer> {
  const files: Record<string, Uint8Array<ArrayBuffer>> = { "pass.json": new TextEncoder().encode(JSON.stringify(passJson)) };
  for (const [name, b64] of Object.entries(WALLET_ICONS)) files[name] = b64ToBytes(b64);
  const manifest: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files)) manifest[name] = await sha1Hex(bytes);
  const manifestStr = JSON.stringify(manifest);
  const zip = new JSZip();
  for (const [name, bytes] of Object.entries(files)) zip.file(name, bytes);
  zip.file("manifest.json", manifestStr);
  zip.file("signature", signManifest(manifestStr, signer));
  return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
}
