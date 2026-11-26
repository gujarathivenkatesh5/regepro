import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { answerChoices, type JourneyQuestion } from "@/lib/review-journey";

/** The owner's own questions for the chosen star rating. */
export function JourneyQuestions({
  questions,
  answers,
  onChange,
}: {
  questions: JourneyQuestion[];
  answers: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  if (!questions.length) return null;
  const set = (id: string, v: string) => onChange({ ...answers, [id]: v });
  return (
    <section className="glass mt-4 grid animate-rise gap-4 rounded-2xl p-5" aria-label="A few questions">
      {questions.map((q) => {
        const choices = answerChoices(q);
        const fieldId = `jq-${q.id}`;
        return (
          <div key={q.id} className="grid gap-2">
            <Label htmlFor={choices.length ? undefined : fieldId} id={`${fieldId}-label`}>
              {q.label} {q.required ? <span className="text-destructive">*</span> : <span className="text-muted-foreground">(optional)</span>}
            </Label>
            {choices.length ? (
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${fieldId}-label`}>
                {choices.map((c) => {
                  const on = answers[q.id] === c;
                  return (
                    <Button key={c} type="button" size="sm" variant={on ? "hero" : "glass"} aria-pressed={on} onClick={() => set(q.id, on ? "" : c)}>
                      {c}
                    </Button>
                  );
                })}
              </div>
            ) : (
              <Input id={fieldId} maxLength={500} value={answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value)} />
            )}
          </div>
        );
      })}
    </section>
  );
}
