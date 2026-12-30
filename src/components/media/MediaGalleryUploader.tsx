import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Star, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MediaUploader } from "@/components/media/MediaUploader";
import { errorMessage } from "@/lib/db";
import {
  attachGalleryMedia,
  getGrowthBrandStudio,
  removeGalleryMedia,
  setGalleryPrimary,
} from "@/lib/icon-brand.functions";
import type { MediaCategory } from "@/lib/media-rules";

/**
 * Reusable Multi-Image Gallery Uploader built on top of ReviewGeniePro's VPS Media Service.
 * Supports uploading multiple assets, previewing thumbnails, marking primary, and safe unlink.
 */
export function MediaGalleryUploader({
  businessId,
  entityType = "business_gallery",
  entityId = "",
  mediaCategory = "gallery",
  label = "Add gallery photo",
}: {
  businessId: string;
  entityType?:
    | "business_logo"
    | "business_cover"
    | "business_gallery"
    | "product"
    | "service"
    | "menu_item"
    | "campaign"
    | "loyalty_card"
    | "room"
    | "staff"
    | "document"
    | "social_post";
  entityId?: string;
  mediaCategory?: MediaCategory;
  label?: string;
}) {
  const qc = useQueryClient();
  const loadFn = useServerFn(getGrowthBrandStudio);
  const attachFn = useServerFn(attachGalleryMedia);
  const removeFn = useServerFn(removeGalleryMedia);
  const primaryFn = useServerFn(setGalleryPrimary);

  const q = useQuery({
    queryKey: ["growth-brand-studio", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const items = (q.data?.gallery ?? []).filter(
    (g) => g.entity_type === entityType && g.entity_id === entityId,
  );

  return (
    <div className="space-y-3">
      <MediaUploader
        businessId={businessId}
        category={mediaCategory}
        accessType={entityType === "document" ? "private" : "public"}
        persistUrl
        label={label}
        onUploaded={(asset) => {
          void attachFn({
            data: {
              businessId,
              mediaAssetId: asset.id,
              entityType,
              entityId,
              altText: asset.original_filename.replace(/\.[^.]+$/, ""),
              isPrimary: items.length === 0,
            },
          })
            .then(() => {
              toast.success("Added to gallery");
              return qc.invalidateQueries({ queryKey: ["growth-brand-studio", businessId] });
            })
            .catch((e) => toast.error(e instanceof Error ? e.message : "Could not attach media"));
        }}
      />

      {items.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {items.map((item) => (
            <div
              key={item.id}
              className="group relative overflow-hidden rounded-xl border border-border bg-card"
            >
              <img
                src={item.thumbUrl || item.url}
                alt={item.alt_text || "Gallery image"}
                loading="lazy"
                className="aspect-square w-full object-cover"
              />
              {item.is_primary && (
                <Badge className="absolute left-2 top-2 text-[10px]">Primary</Badge>
              )}
              <div className="flex items-center justify-between gap-1 border-t border-border bg-card p-1.5">
                <Button
                  size="sm"
                  variant={item.is_primary ? "default" : "ghost"}
                  className="min-h-6 px-1.5 text-[10px]"
                  title="Set as primary"
                  onClick={() =>
                    void primaryFn({
                      data: {
                        businessId,
                        id: item.id,
                        entityType: item.entity_type,
                        entityId: item.entity_id,
                      },
                    }).then(() =>
                      qc.invalidateQueries({ queryKey: ["growth-brand-studio", businessId] }),
                    )
                  }
                >
                  <Star className="size-3" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-6 px-1.5 text-destructive"
                  title="Remove from gallery"
                  onClick={() =>
                    void removeFn({ data: { businessId, id: item.id } })
                      .then(() => {
                        toast.success("Removed from gallery (original asset kept safe)");
                        return qc.invalidateQueries({
                          queryKey: ["growth-brand-studio", businessId],
                        });
                      })
                      .catch((e) => toast.error(errorMessage(e)))
                  }
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
