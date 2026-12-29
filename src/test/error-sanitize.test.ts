import { describe, expect, it } from "vitest";
import { friendlyDbError, htmlGatewayError, sanitizeErrorText } from "@/lib/db-errors";

const NGINX_504 =
  "<html> <head><title>504 Gateway Time-out</title></head> <body> <center> <h1>504 Gateway Time-out</h1> </center> <hr><center>nginx</center> </body> </html> <!-- a padding to disable MSIE and Chrome friendly error page --> <!-- a padding to disable MSIE and Chrome friendly error page -->";

describe("error sanitization", () => {
  it("replaces raw Nginx 504 HTML with a short readable message", () => {
    const out = sanitizeErrorText(NGINX_504);
    expect(out).not.toContain("<html");
    expect(out).not.toContain("MSIE");
    expect(out).toMatch(/504/);
    expect(friendlyDbError({ message: NGINX_504 })).toBe(out);
  });

  it("handles 502, 503, 500, 429, 413, and 414 HTML error pages", () => {
    expect(htmlGatewayError("<!doctype html><title>502 Bad Gateway</title>")).toMatch(/502/);
    expect(htmlGatewayError("<html><body><h1>503 Service Unavailable</h1></body></html>")).toMatch(/503/);
    expect(htmlGatewayError("<html><title>500 Internal Server Error</title></html>")).toMatch(/500/);
    expect(htmlGatewayError("<html><title>429 Too Many Requests</title></html>")).toMatch(/429/);
    expect(htmlGatewayError("<html><title>413 Request Entity Too Large</title></html>")).toMatch(/payload is too large/i);
    expect(htmlGatewayError("<html><title>414 Request-URI Too Large</title></html>")).toMatch(/selection was too large/i);
    expect(htmlGatewayError("<!-- a padding to disable MSIE --><center>cloudflare</center>")).toMatch(/unexpected error page/i);
  });

  it("leaves normal messages untouched and still formats RLS/Postgres errors", () => {
    expect(htmlGatewayError("Connection failed: invalid API key")).toBeNull();
    expect(sanitizeErrorText("Connection failed: invalid API key")).toBe("Connection failed: invalid API key");
    expect(sanitizeErrorText("ERROR: Could not find item")).toBe("Could not find item");
    expect(sanitizeErrorText("new row violates row-level security policy")).toMatch(/permission/i);
  });
});
