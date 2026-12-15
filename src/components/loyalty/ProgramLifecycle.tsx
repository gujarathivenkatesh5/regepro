import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { ARCHIVE_MESSAGE, deleteOutcome, depsSummary, programError, type ProgramDeps } from "@/lib/loyalty-program-lifecycle";

/** Archive / restore / delete for any loyalty programme; the database archives instead of deleting when customers depend on it. */
export function ProgramLifecycle({ program, onChanged }: { program: { id: string; name: string; status?: string | null }; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const archived = program.status === "archived";
  async function restore() {
    setBusy(true);
    const { error } = await supabase.rpc("loyalty_program_set_status", { _id: program.id, _status: "inactive" });
    setBusy(false);
    if (error) toast.error(programError(error)); else { toast.success("Programme restored as paused — switch it on when ready"); onChanged(); }
  }
  if (archived) return <Button size="sm" variant="ghost" disabled={busy} onClick={() => void restore()} aria-label={`Restore ${program.name}`}><RotateCcw /> Restore</Button>;
  return <>
    <Button size="icon" variant="ghost" aria-label={`Delete or archive ${program.name}`} onClick={() => setOpen(true)}><Trash2 /></Button>
    {open && <LifecycleDialog program={program} onClose={() => setOpen(false)} onChanged={onChanged} />}
  </>;
}

function LifecycleDialog({ program, onClose, onChanged }: { program: { id: string; name: string }; onClose: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["loyalty-program-deps", program.id], queryFn: async () => {
    const { data, error } = await supabase.rpc("loyalty_program_dependencies", { _id: program.id });
    if (error) throw error;
    return data as unknown as ProgramDeps;
  } });
  async function run() {
    setBusy(true);
    const { data, error } = await supabase.rpc("loyalty_program_delete", { _id: program.id });
    setBusy(false);
    if (error) { toast.error(programError(error)); return; }
    toast.success(data === "archived" ? "Programme archived; customer cards and history kept" : "Programme deleted");
    onChanged(); onClose();
  }
  const outcome = q.data ? deleteOutcome(q.data) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{outcome === "archive" ? `Archive ${program.name}?` : `Delete ${program.name}?`}</DialogTitle>
          <DialogDescription>{outcome === "archive" ? `Linked records: ${depsSummary(q.data!)}.` : "No customer has a card, pack or referral from this programme."}</DialogDescription>
        </DialogHeader>
        {q.isLoading && <p className="text-sm text-muted-foreground">Checking customer cards…</p>}
        {q.error && <p role="alert" className="text-sm text-destructive">{programError(q.error)}</p>}
        {outcome === "archive" && <p className="rounded-lg bg-muted p-3 text-sm">{ARCHIVE_MESSAGE} New customers can't join while it's archived; you can restore it any time.</p>}
        {outcome === "delete" && <p className="rounded-lg bg-destructive/10 p-3 text-sm">This permanently removes the programme.</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
          {outcome && <Button variant={outcome === "delete" ? "destructive" : "default"} disabled={busy} onClick={() => void run()}>{outcome === "archive" ? <><Archive /> Archive program</> : <><Trash2 /> Delete permanently</>}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
