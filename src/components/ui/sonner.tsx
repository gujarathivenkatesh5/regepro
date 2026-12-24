import type * as React from "react";
import { Toaster as Sonner } from "sonner";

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
