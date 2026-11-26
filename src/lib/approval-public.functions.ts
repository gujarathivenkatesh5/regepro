// Client approval links: a client without a login sees one item and answers yes / changes.
// Both calls go through security-definer functions with the publishable key.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";

const token = z.string().regex(/^[a-f0-9]{20,64}$/, "Invalid link");
export type ClientApproval = { business: string; brand_color: string; title: string; kind: string; content: string; link: string; status: string; client_comment: string; decided_at: string | null };
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };

export const getClientApproval = createServerFn({ method: "GET" }).inputValidator((d: { token: string }) => ({ token: token.parse(d.token) }))
  .handler(async ({ data }) => {
    const { data: r, error } = await (createPublicClient() as unknown as Rpc).rpc("client_approval", { _token: data.token });
    if (error) throw new Error("Could not load this item");
    return (r as ClientApproval | null) ?? null;
  });

export const answerClientApproval = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ token, approve: z.boolean(), name: z.string().trim().min(1).max(120), comment: z.string().max(2000) }).parse(d))
  .handler(async ({ data }) => {
    const { error } = await (createPublicClient() as unknown as Rpc).rpc("decide_client_approval", { _token: data.token, _approve: data.approve, _name: data.name, _comment: data.comment });
    if (error) throw new Error(error.message.replace(/^.*?ERROR:\s*/, ""));
    return { ok: true };
  });
