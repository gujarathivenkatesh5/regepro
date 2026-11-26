import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ loading: true, allowed: false }));

vi.mock("@/hooks/use-auth", () => ({
  useSession: () => ({ user: undefined }),
  useIsAdmin: () => ({ data: false, isLoading: state.loading }),
  usePlatformAccess: () => ({
    data: state.allowed ? { role: "main_admin", permissions: [] } : undefined,
    isLoading: state.loading,
  }),
}));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-start")>(),
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("@/components/ui/tabs", () => ({
  Tabs: ({ children }: { children: ReactNode }) => children,
  TabsContent: () => null,
  TabsList: () => null,
  TabsTrigger: () => null,
}));

import { Route } from "@/routes/_authenticated/admin";

describe("Admin hook order", () => {
  it("keeps rendering when access finishes loading and changes", () => {
    vi.spyOn(Route, "useSearch").mockReturnValue({});
    const Page = Route.options.component;
    if (!Page) throw new Error("Admin component missing");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = () => <QueryClientProvider client={client}><Page /></QueryClientProvider>;
    state.loading = true;
    state.allowed = false;
    const view = render(page());
    state.loading = false;
    state.allowed = true;
    expect(() => view.rerender(page())).not.toThrow();
    state.allowed = false;
    expect(() => view.rerender(page())).not.toThrow();
    state.allowed = true;
    expect(() => view.rerender(page())).not.toThrow();
    view.unmount();
    client.clear();
    vi.restoreAllMocks();
  });
});