import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

afterEach(() => {
  cleanup();
});

const tokens = (cls: string) => cls.trim().split(/\s+/);

describe("buttonVariants wrapping and flexible sizing", () => {
  it("enables wrapping, max-w-full, and flexible min-height for default/sm/lg/xl sizes", () => {
    const expected = [
      { size: "default", minH: "min-h-9", fixedH: "h-9" },
      { size: "sm", minH: "min-h-8", fixedH: "h-8" },
      { size: "lg", minH: "min-h-10", fixedH: "h-10" },
      { size: "xl", minH: "min-h-11", fixedH: "h-11" },
    ] as const;

    for (const { size, minH, fixedH } of expected) {
      const cls = tokens(buttonVariants({ size }));
      expect(cls).toContain("whitespace-normal");
      expect(cls).toContain("break-words");
      expect(cls).toContain("max-w-full");
      expect(cls).toContain("text-center");
      expect(cls).toContain("leading-snug");
      expect(cls).toContain("h-auto");
      expect(cls).toContain(minH);
      expect(cls).not.toContain("min-w-0");
      expect(cls).not.toContain("whitespace-nowrap");
      expect(cls).not.toContain(fixedH);
    }
  });

  it("allows callers to opt into whitespace-nowrap via cn(buttonVariants({}), 'whitespace-nowrap')", () => {
    const merged = tokens(cn(buttonVariants({}), "whitespace-nowrap"));
    expect(merged).toContain("whitespace-nowrap");
    expect(merged).not.toContain("whitespace-normal");
  });

  it("allows rendered Button to override with whitespace-nowrap or justify-start text-left", () => {
    render(
      <div>
        <Button type="button" className="whitespace-nowrap">
          Compact pill
        </Button>
        <Button type="button" className="w-full items-start justify-start text-left">
          Force delete permanently now — skip the 30-day window
        </Button>
      </div>,
    );

    const pill = tokens(screen.getByRole("button", { name: "Compact pill" }).className);
    expect(pill).toContain("whitespace-nowrap");
    expect(pill).not.toContain("whitespace-normal");

    const option = tokens(
      screen.getByRole("button", { name: /Force delete permanently now/ }).className,
    );
    expect(option).toContain("whitespace-normal");
    expect(option).toContain("justify-start");
    expect(option).toContain("items-start");
    expect(option).toContain("text-left");
    expect(option).not.toContain("text-center");
    expect(option).not.toContain("items-center");
  });

  it("keeps fixed square dimensions on size='icon'", () => {
    const cls = tokens(buttonVariants({ size: "icon" }));
    expect(cls).toContain("h-9");
    expect(cls).toContain("w-9");
    expect(cls).toContain("shrink-0");
    expect(cls).toContain("p-0");
  });

  it("renders DialogFooter with mobile vertical gap and responsive row gap", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm action</DialogTitle>
            <DialogDescription>Dialog footer test</DialogDescription>
          </DialogHeader>
          <DialogFooter data-testid="footer">
            <Button type="button" variant="ghost">
              Cancel
            </Button>
            <Button type="button" variant="destructive">
              Force delete permanently now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    const footerClasses = tokens(screen.getByTestId("footer").className);
    expect(footerClasses).toContain("flex-col-reverse");
    expect(footerClasses).toContain("gap-2");
    expect(footerClasses).toContain("sm:flex-row");
    expect(footerClasses).toContain("sm:justify-end");
    expect(footerClasses).toContain("sm:gap-2");
    expect(footerClasses).not.toContain("sm:space-x-2");
  });

  it("never clamps text Buttons to fixed heights (h-6..h-11) across components or routes", () => {
    const roots = ["src/components", "src/routes"];
    const tsxFiles: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".tsx")) tsxFiles.push(p);
      }
    };
    roots.forEach(walk);

    const findClosingBracket = (src: string, start: number) => {
      let i = start,
        brace = 0,
        quote: string | null = null;
      while (i < src.length) {
        const ch = src[i]!;
        if (quote) {
          if (ch === "\\" && quote !== "`") {
            i += 2;
            continue;
          }
          if (ch === quote) quote = null;
          else if (quote === "`" && ch === "$" && src[i + 1] === "{") {
            brace++;
            i += 2;
            continue;
          }
          i++;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
          quote = ch;
          i++;
          continue;
        }
        if (ch === "{") {
          brace++;
          i++;
          continue;
        }
        if (ch === "}") {
          if (brace > 0) brace--;
          i++;
          continue;
        }
        if (ch === ">" && brace === 0) return i;
        i++;
      }
      return -1;
    };

    const violations: string[] = [];
    for (const f of tsxFiles) {
      const src = readFileSync(f, "utf8");
      let pos = 0,
        idx: number;
      while ((idx = src.indexOf("<Button", pos)) !== -1) {
        const nextCh = src[idx + 7];
        if (nextCh && !/[\s/>]/.test(nextCh)) {
          pos = idx + 7;
          continue;
        }
        const end = findClosingBracket(src, idx + 7);
        if (end === -1) break;
        const tag = src.slice(idx, end + 1);
        const line = src.slice(0, idx).split("\n").length;
        pos = end + 1;
        if (/size\s*=\s*(?:"icon"|'icon'|\{\s*"icon"\s*\})/.test(tag)) continue;
        if (
          /(?<![:\w.-])h-(6|7|8|9|10|11)(?![.\w-])/.test(tag) &&
          !/(?<![:\w-])(w-(?:6|7|8|9|10|11)|size-(?:6|7|8|9|10|11))\b/.test(tag) &&
          !/\bh-auto\b/.test(tag)
        ) {
          violations.push(`${f}:${line}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
