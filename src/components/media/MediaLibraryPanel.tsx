import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Image as ImageIcon, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SectionCard } from "@/components/manage/shared";
import { MediaUploader } from "@/components/media/MediaUploader";
import { formatBytes, MEDIA_CATEGORIES, type MediaCategory } from "@/lib/media-rules";
import { deleteMediaAsset, listBusinessMedia } from "@/lib/media.functions";
import { publicOrigin } from "@/lib/public-origin";
import { errorMessage } from "@/lib/db";

export function MediaLibraryPanel({ businessId }: { businessId: string }) {
  const listFn = useServerFn(listBusinessMedia);
  const delFn = useServerFn(deleteMediaAsset);
  const [category, setCategory] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [uploadCat, setUploadCat] = useState<MediaCategory>("gallery");
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const q = useQuery({
    queryKey: ["vps-media-library", businessId, category, search],
    queryFn: () => listFn({ data: { businessId, category, search } }),
  });

  return (
    <SectionCard
      title="Media Library"
      description={`Self-hosted media storage · ${q.data ? `${q.data.items.length} file(s) · ${formatBytes(q.data.totalBytes)} used` : "Loading…"}`}
    >
      <div className="mb-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Upload category"
            className="h-9 min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
            value={uploadCat}
            onChange={(e) => setUploadCat(e.target.value as MediaCategory)}
          >
            {MEDIA_CATEGORIES.filter((c) => c !== "platform").map((c) => (
              <option key={c} value={c}>
                Upload to: {c}
              </option>
            ))}
          </select>
        </div>
        <MediaUploader
          businessId={businessId}
          category={uploadCat}
          persistUrl
          label={`Upload to ${uploadCat}`}
          onUploaded={() => void q.refetch()}
        />
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <Input
          placeholder="Search filename…"
          className="h-8 max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter by media category"
          className="h-8 min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="all">All categories</option>
          {MEDIA_CATEGORIES.filter((c) => c !== "platform").map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {q.error ? (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
          <span>Could not load media library.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      ) : q.isLoading ? (
        <Loader2 className="my-6 size-5 animate-spin text-primary" />
      ) : (q.data?.items ?? []).length === 0 ? (
        <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          <ImageIcon className="size-8 opacity-60" />
          <p>No media uploaded yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {q.data!.items.map((item) => (
            <article
              key={item.id}
              className="grid gap-2 rounded-xl border border-border bg-surface-alt/60 p-2.5 text-xs"
            >
              <div className="aspect-square overflow-hidden rounded-lg border border-border bg-card">
                {String(item.mime_type).startsWith("image/") ? (
                  <img
                    src={item.thumbUrl}
                    alt={item.alt_text || item.original_filename}
                    loading="lazy"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <div className="grid h-full place-items-center text-muted-foreground uppercase">
                    {item.file_extension}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate font-medium">{item.original_filename}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {Number(item.file_size) === 0 && item.mime_type === "image/external"
                    ? "External URL · 0 B"
                    : `${formatBytes(item.file_size)}${item.width && item.height ? ` · ${item.width}×${item.height}` : ""}`}
                </p>
              </div>
              <div className="flex items-center justify-between gap-1">
                <Badge variant="outline" className="text-[10px] capitalize">
                  {item.media_category}
                </Badge>
                <div className="flex gap-0.5">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Copy media URL"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(item.url.startsWith("http") ? item.url : `${publicOrigin()}${item.url}`)
                        .then(() => toast.success("Copied URL"), () => toast.error("Could not copy URL"))
                    }
                  >
                    <Copy className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Delete media"
                    onClick={() => setDeleting({ id: item.id, name: item.original_filename })}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <ConfirmActionDialog
        open={!!deleting}
        onOpenChange={(open) => { if (!open) setDeleting(null); }}
        title="Delete media file?"
        description={deleting ? `Delete "${deleting.name}"? Pages or designs using it will lose this image.` : ""}
        confirmLabel="Delete"
        destructive
        busy={delBusy}
        onConfirm={async () => {
          if (!deleting) return;
          setDelBusy(true);
          try {
            await delFn({ data: { businessId, assetId: deleting.id } });
            toast.success("Deleted");
            setDeleting(null);
            void q.refetch();
          } catch (e) {
            toast.error(errorMessage(e));
          } finally {
            setDelBusy(false);
          }
        }}
      />
    </SectionCard>
  );
}
