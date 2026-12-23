import { describe, expect, it } from "vitest";
import { renderAuthEmail, renderGoTrueTemplate } from "@/lib/email.server";
import { renderBrandedEmailHtml } from "@/lib/email-layout";
import { cleanOtpCode, isValidOtpCode } from "@/lib/account-rules";

function extractStyleBlocks(html: string): string[] {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1] ?? "");
}

describe("auth email templates", () => {
  const cases = [
    { type: "recovery", expectedText: "Reset Password", hasUrl: true, hasOtp: true },
    { type: "signup", expectedText: "Verify Email", hasUrl: true, hasOtp: true },
    { type: "invite", expectedText: "Accept Invitation", hasUrl: true, hasOtp: true },
    { type: "magiclink", expectedText: "Sign In", hasUrl: true, hasOtp: true },
    { type: "email_change", expectedText: "Confirm Email Change", hasUrl: true, hasOtp: true },
    { type: "reauthentication", expectedText: "Confirm your identity", hasUrl: false, hasOtp: true },
  ] as const;

  for (const c of cases) {
    it(`renders ${c.type} with brand identity, OTP box, dark-mode CSS, and no legacy domain`, async () => {
      const url = "https://reviewgeniepro.in/reset-password?t=abc";
      const res = await renderAuthEmail(c.type, {
        email: "user@example.com",
        old_email: "old@example.com",
        new_email: "new@example.com",
        url,
        token: "482916",
      });

      expect(res.subject).toContain("ReviewGeniePro");
      expect(res.text.length).toBeGreaterThan(10);
      expect(res.html).toContain(c.expectedText);
      expect(res.html).toContain("hello@reviewgeniepro.in");
      expect(res.html).toContain("+91 88852 88817");
      expect(res.html).not.toContain("reviewgeniepro.app");
      if (c.hasOtp) {
        expect(res.html).toContain("482916");
        expect(res.text).toContain("482916");
      }
      if (c.hasUrl) {
        expect(res.html).toContain(url);
        expect(res.text).toContain(url);
      }

      // Ensure React did not HTML-escape CSS text inside <style>
      for (const css of extractStyleBlocks(res.html)) {
        expect(css).not.toMatch(/&(?:gt|lt|amp|quot);/);
      }
    });
  }

  it("omits OTP box on recovery when no token is supplied", async () => {
    const res = await renderAuthEmail("recovery", {
      email: "user@example.com",
      url: "https://reviewgeniepro.in/reset-password",
    });
    expect(res.html).toContain("Reset Password");
    expect(res.html).not.toContain("Or enter this reset code");
  });

  it("renders GoTrue templates with intact Go template placeholders", async () => {
    const recovery = await renderGoTrueTemplate("recovery");
    expect(recovery).not.toBeNull();
    expect(recovery!.html).toContain('href="{{ .ConfirmationURL }}"');
    expect(recovery!.html).toContain("{{ .Token }}");
    expect(recovery!.html).toContain('href="https://reviewgeniepro.in/reset-password"');
    expect(recovery!.html).not.toContain("%7B%7B");

    const signup = await renderGoTrueTemplate("confirmation");
    expect(signup).not.toBeNull();
    expect(signup!.html).toContain('href="{{ .ConfirmationURL }}"');
    expect(signup!.html).toContain('href="{{ .SiteURL }}"');
    expect(signup!.html).toContain("{{ .Email }}");
    expect(signup!.html).toContain("{{ .Token }}");
    expect(signup!.html).toContain('href="https://reviewgeniepro.in/auth?mode=verify&amp;type=signup"');

    const magic = await renderGoTrueTemplate("magic_link");
    expect(magic).not.toBeNull();
    expect(magic!.html).toContain('href="{{ .ConfirmationURL }}"');
    expect(magic!.html).toContain("{{ .Token }}");
    expect(magic!.html).toContain('href="https://reviewgeniepro.in/auth?mode=verify&amp;type=email"');

    const invite = await renderGoTrueTemplate("invite");
    expect(invite).not.toBeNull();
    expect(invite!.html).toContain('href="{{ .ConfirmationURL }}"');
    expect(invite!.html).toContain("{{ .Token }}");
    expect(invite!.html).toContain('href="https://reviewgeniepro.in/auth?mode=verify&amp;type=invite"');

    const change = await renderGoTrueTemplate("email_change");
    expect(change).not.toBeNull();
    expect(change!.html).toContain("{{ .Email }}");
    expect(change!.html).toContain("{{ .NewEmail }}");
    expect(change!.html).toContain('href="{{ .ConfirmationURL }}"');
    expect(change!.html).toContain('href="https://reviewgeniepro.in/auth?mode=verify&amp;type=email_change"');

    const reauth = await renderGoTrueTemplate("reauthentication");
    expect(reauth).not.toBeNull();
    expect(reauth!.html).toContain("{{ .Token }}");

    expect(await renderGoTrueTemplate("unknown")).toBeNull();
  });

  it("renders branded transactional HTML safely and supports white-label mode", () => {
    const html = renderBrandedEmailHtml({
      heading: "Offer <script>alert(1)</script>",
      body: "Line 1\nLine 2 & more",
      badge: "Test",
      cta: { label: "Bad Link", url: "javascript:alert(1)" },
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Line 2 &amp; more");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("hello@reviewgeniepro.in");

    const whiteLabel = renderBrandedEmailHtml({
      heading: "Happy Birthday",
      body: "Enjoy 10% off your next visit!",
      brandName: "Agape Dental Care",
      whiteLabel: true,
      cta: { label: "Visit Us", url: "https://example.com/offer" },
    });
    expect(whiteLabel).toContain("Agape Dental Care");
    expect(whiteLabel).toContain('href="https://example.com/offer"');
    expect(whiteLabel).not.toContain("hello@reviewgeniepro.in");
  });

  it("normalizes and validates OTP codes cleanly", () => {
    expect(cleanOtpCode(" 482-916 ")).toBe("482916");
    expect(cleanOtpCode("ab123456789")).toBe("12345678");
    expect(isValidOtpCode("482916")).toBe(true);
    expect(isValidOtpCode("482 916")).toBe(true);
    expect(isValidOtpCode("12345")).toBe(false);
    expect(isValidOtpCode("123456789")).toBe(false);
    expect(isValidOtpCode("")).toBe(false);
  });
});
