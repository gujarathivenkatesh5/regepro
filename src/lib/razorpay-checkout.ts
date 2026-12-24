// Shared browser loader for Razorpay Checkout SDK (https://checkout.razorpay.com/v1/checkout.js).
export type RazorpayCtor = new (o: Record<string, unknown>) => {
  open: () => void;
  on: (e: string, cb: (r: { error: { description: string } }) => void) => void;
};

declare global {
  interface Window {
    Razorpay?: RazorpayCtor;
  }
}

export function loadRazorpayCheckout(): Promise<RazorpayCtor> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () =>
        window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Checkout failed to load")),
      );
      existing.addEventListener("error", () => reject(new Error("Checkout failed to load")));
      return;
    }
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () =>
      window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Checkout failed to load"));
    s.onerror = () => reject(new Error("Checkout failed to load"));
    document.body.appendChild(s);
  });
}
