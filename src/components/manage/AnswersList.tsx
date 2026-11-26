import type { Json } from "@/integrations/supabase/types";

/** Answers the customer gave to the owner's own journey questions. */
export function AnswersList({ answers }: { answers: Json }) {
  const list = Array.isArray(answers)
    ? answers.filter(
        (a): a is { question: string; answer: string } =>
          !!a && typeof a === "object" && !Array.isArray(a) && typeof a["question"] === "string" && typeof a["answer"] === "string",
      )
    : [];
  if (!list.length) return null;
  return (
    <div className="rounded-xl border border-border p-3">
      <p className="mb-1 font-medium">Answers to your questions</p>
      <dl className="grid gap-1">
        {list.map((a, i) => (
          <div key={i}>
            <dt className="text-muted-foreground">{a.question}</dt>
            <dd className="break-words">{a.answer}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
