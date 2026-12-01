import { useEffect, useState } from "react";
import type { CardData, CardDesign } from "@/lib/print-card/model";
import type { ResolvedImage, Urls } from "@/lib/print-card/svg";
import { resolveCardImages } from "@/lib/print-card/export";
import { CardCanvas } from "./CardCanvas";

export function CardThumb({ design, w, h, data, urls, side = "front", label }: { design: CardDesign; w: number; h: number; data: CardData; urls: Urls; side?: "front" | "back"; label: string }) {
  const [images, setImages] = useState<Record<string, ResolvedImage>>({});
  useEffect(() => {
    let alive = true;
    void resolveCardImages({ design, data }).then((r) => alive && setImages(r));
    return () => {
      alive = false;
    };
  }, [design, data]);
  return <CardCanvas design={design} side={side} w={w} h={h} data={data} urls={urls} images={images} guides={false} rounded zoom={1} actualSize={false} rotate={0} label={label} />;
}
