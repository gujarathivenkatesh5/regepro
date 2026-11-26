import { Button } from "@/components/ui/button";

type Read = { isLoading: boolean; error: unknown; refetch: () => unknown };

/** Never present a failed supporting read as an empty inventory or replacement form. */
export function ReadState({ reads }: { reads: Read[] }) {
  if (reads.some((read) => read.error)) return <div role="alert" className="space-y-2 py-4"><p className="text-destructive">These records could not be loaded.</p><Button variant="outline" onClick={() => reads.forEach((read) => { void read.refetch(); })}>Retry</Button></div>;
  return <p role="status" className="py-4 text-muted-foreground">Loading…</p>;
}

export function readsReady(reads: Read[]) {
  return reads.every((read) => !read.isLoading && !read.error);
}