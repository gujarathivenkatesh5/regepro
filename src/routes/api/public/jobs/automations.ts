import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled: runs due automation steps, overdue-invoice checks and outgoing webhooks.
export const Route = createFileRoute("/api/public/jobs/automations")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deliverWebhook } = await import("@/lib/webhooks.server");
        const { data: tick, error } = await supabaseAdmin.rpc("automation_tick");
        if (error) return Response.json({ error: error.message }, { status: 500 });
        const { data: due } = await supabaseAdmin.from("automation_queue").select("*").eq("status", "pending").in("kind", ["webhook", "ai_reply"]).lte("run_at", new Date().toISOString()).order("run_at").limit(50);
        let sent = 0; let failed = 0;
        for (const q of due ?? []) {
          let ok = false; let err = "";
          try {
            if (q.kind === "webhook") {
              const action = q.action as { endpoint_id?: string; params?: { endpoint_id?: string } };
              const endpoint = action.endpoint_id ?? action.params?.endpoint_id;
              if (endpoint) ok = (await deliverWebhook(supabaseAdmin, q.business_id, endpoint, q.event, q.payload)).ok; else err = "no endpoint";
            } else {
              // AI reply drafts for new reviews: saved as a draft for the owner, never published automatically.
              const p = q.payload as { id?: string; rating?: number; review_text?: string; reviewer_name?: string };
              if (p.id) {
                const { data: currentReview, error: reviewReadError } = await supabaseAdmin.from("review_inbox").select("reply_status").eq("id", p.id).eq("business_id", q.business_id).maybeSingle();
                if (reviewReadError) throw new Error("The review reply status couldn't be checked.");
                if (!currentReview) err = "no review";
                else if (currentReview.reply_status !== "unanswered") ok = true;
                else {
                const { generateText } = await import("@/lib/ai.server");
                const { data: b } = await supabaseAdmin.from("businesses").select("name").eq("id", q.business_id).maybeSingle();
                const requestKey = String(q.id).replace(/-/g, "");
                const text = await generateText(`Write a short, warm reply from ${b?.name ?? "the business"} to this ${p.rating ?? ""}-star customer review. Only use what the review says; never offer discounts or invent facts; no staff names. Same language as the review.\nReview by ${p.reviewer_name ?? "a customer"}: """${(p.review_text ?? "").replace(/"""/g, "'''").slice(0, 2000)}"""\nReturn only the reply.`, "low", "default", { businessId: q.business_id, feature: "review_reply", requestKey });
                const output = text.trim();
                if (!output || Array.from(output).length > 4000) throw new Error("The generated reply was empty or exceeded 4,000 characters; nothing was saved.");
                const { data: savedReply, error: replyError } = await supabaseAdmin.from("review_inbox").update({ reply_text: output, reply_status: "draft" }).eq("id", p.id).eq("business_id", q.business_id).eq("reply_status", "unanswered").select("id").maybeSingle();
                if (replyError) throw new Error("The reply draft couldn't be saved.");
                if (savedReply) {
                  const { error: historyError } = await supabaseAdmin.from("review_response_history").insert({ review_id: p.id, business_id: q.business_id, kind: "generated", response_text: output, tone: "warm", length: "short", language: "match" });
                  if (historyError) throw new Error("The reply draft was saved, but its history entry couldn't be recorded.");
                } else {
                  const { data: existing, error: existingError } = await supabaseAdmin.from("review_inbox").select("reply_text,reply_status").eq("id", p.id).eq("business_id", q.business_id).maybeSingle();
                  if (existingError) throw new Error("The saved reply status couldn't be confirmed.");
                  if (existing?.reply_status === "draft" && existing.reply_text === output) {
                    const { data: history, error: historyReadError } = await supabaseAdmin.from("review_response_history").select("id").eq("review_id", p.id).eq("kind", "generated").eq("response_text", output).limit(1).maybeSingle();
                    if (historyReadError) throw new Error("The reply history couldn't be checked.");
                    if (!history) {
                      const { error: historyError } = await supabaseAdmin.from("review_response_history").insert({ review_id: p.id, business_id: q.business_id, kind: "generated", response_text: output, tone: "warm", length: "short", language: "match" });
                      if (historyError) throw new Error("The reply draft was saved, but its history entry couldn't be recorded.");
                    }
                  }
                }
                ok = true;
                }
              } else err = "no review";
            }
          } catch (e) { err = e instanceof Error ? e.message.slice(0, 300) : "failed"; }
          const attempts = q.attempts + 1;
          const queueUpdate = await supabaseAdmin.from("automation_queue").update({ status: ok ? "done" : attempts >= 3 ? "failed" : "pending", attempts, last_error: err, run_at: ok ? q.run_at : new Date(Date.now() + attempts * 10 * 60_000).toISOString() }).eq("id", q.id).select("id").maybeSingle();
          if (queueUpdate.error || !queueUpdate.data) {
            console.error("Automation queue outcome could not be confirmed", queueUpdate.error?.message ?? "Queue item was not updated");
            failed++;
            continue;
          }
          if (ok) sent++; else failed++;
        }
        return Response.json({ tick, queue: { sent, failed } });
      },
    },
  },
});
