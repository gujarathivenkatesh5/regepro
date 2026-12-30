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
});
