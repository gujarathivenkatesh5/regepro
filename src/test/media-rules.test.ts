import { describe, expect, it } from "vitest";
import {
  buildStorageRelDir,
  externalMediaUrl,
  formatBytes,
  isPathInsideRoot,
  sanitizeSvgContent,
  sniffFileSignature,
  validateExternalImageUrl,
} from "@/lib/media-rules";

describe("VPS Media Storage rules", () => {
  it("detects authentic file signatures and rejects executables", () => {
    expect(sniffFileSignature(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(sniffFileSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toEqual({ mime: "image/png", ext: "png" });
    expect(sniffFileSignature(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toEqual({ mime: "application/pdf", ext: "pdf" });
    // ELF executable magic bytes must be rejected
    expect(sniffFileSignature(new Uint8Array([0x7f, 0x45, 0x4c, 0x46]))).toBeNull();
  });

  it("blocks malicious SVGs and allows clean SVGs", () => {
    expect(sanitizeSvgContent('<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>').ok).toBe(true);
    expect(sanitizeSvgContent('<svg><script>alert(1)</script></svg>').ok).toBe(false);
    expect(sanitizeSvgContent('<svg onload="alert(1)"></svg>').ok).toBe(false);
    expect(sanitizeSvgContent('<svg><a href="javascript:alert(1)">x</a></svg>').ok).toBe(false);
  });

  it("enforces safe tenant-isolated directories and blocks traversal", () => {
    expect(buildStorageRelDir({ businessId: "123456", category: "logo", accessType: "public" })).toBe("businesses/123456/logos");
    expect(buildStorageRelDir({ businessId: "../../etc", category: "document", accessType: "private" })).toBe("documents/etc");
    expect(isPathInsideRoot("/var/www/rgp/uploads", "/var/www/rgp/uploads/businesses/1/a.webp")).toBe(true);
    expect(isPathInsideRoot("/var/www/rgp/uploads", "/etc/passwd")).toBe(false);
    expect(formatBytes(2048)).toBe("2.0 KB");
  });

  it("validates public https:// image URLs and rejects unsafe or local URLs", () => {
    const ok = validateExternalImageUrl("  https://cdn.example.com/assets/logo.webp?v=2  ");
    expect(ok).toEqual({ ok: true, url: "https://cdn.example.com/assets/logo.webp?v=2", filename: "logo.webp" });

    expect(validateExternalImageUrl("").ok).toBe(false);
    expect(validateExternalImageUrl("http://cdn.example.com/a.png").ok).toBe(false);
    expect(validateExternalImageUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateExternalImageUrl("data:image/png;base64,AAA").ok).toBe(false);
    expect(validateExternalImageUrl("https://localhost/a.png").ok).toBe(false);
    expect(validateExternalImageUrl("https://127.0.0.1/a.png").ok).toBe(false);
    expect(validateExternalImageUrl("https://192.168.1.5/a.png").ok).toBe(false);
    expect(validateExternalImageUrl("https://169.254.169.254/meta").ok).toBe(false);
    expect(validateExternalImageUrl("https://user:pass@cdn.example.com/a.png").ok).toBe(false);
    expect(validateExternalImageUrl("https://cdn.example.com/bad(1).png").ok).toBe(false);

    expect(externalMediaUrl({ externalUrl: "https://cdn.example.com/logo.png" })).toBe("https://cdn.example.com/logo.png");
    expect(externalMediaUrl({ externalUrl: "http://cdn.example.com/logo.png" })).toBeNull();
    expect(externalMediaUrl(null)).toBeNull();
  });
});
