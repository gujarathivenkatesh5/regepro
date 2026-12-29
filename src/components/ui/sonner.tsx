import type * as React from "react";
import { Toaster as Sonner, toast } from "sonner";
import { htmlGatewayError, sanitizeErrorText } from "@/lib/db-errors";

const SANITIZED_FLAG = Symbol.for("rgp.sonner.sanitized");

// Guard every toast globally so raw Nginx/Cloudflare HTML error pages never spill into the UI.
try {
  const t = toast as typeof toast & { [SANITIZED_FLAG]?: boolean };
  if (!t[SANITIZED_FLAG]) {
    const rawError = t.error.bind(t);
    const rawWarning = t.warning.bind(t);
    t.error = (message, data) => {
      const safeMsg = typeof message === "string" ? sanitizeErrorText(message) : message;
      const safeData =
        data && typeof data.description === "string"
          ? { ...data, description: sanitizeErrorText(data.description) }
          : data;
      return rawError(safeMsg, safeData);
    };
    t.warning = (message, data) => {
      const safeMsg = typeof message === "string" ? (htmlGatewayError(message) ?? message) : message;
      const safeData =
        data && typeof data.description === "string"
          ? { ...data, description: htmlGatewayError(data.description) ?? data.description }
          : data;
      return rawWarning(safeMsg, safeData);
    };
    t[SANITIZED_FLAG] = true;
  }
} catch {
  // Ignore if the host module namespace is frozen.
}

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast: "toast rgp-toast group",
          title: "rgp-toast-title",
          description: "rgp-toast-desc",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:font-semibold",
          cancelButton: "group-[.toast]:bg-secondary group-[.toast]:text-secondary-foreground",
          closeButton: "rgp-toast-close",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
