import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const TILES = Array.from({ length: 12 }, (_, index) => index);
const LIT = 8;

/** Mosaico decorativo da entrada: cada peça é um espaço do painel. */
export function TileGrid({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("grid grid-cols-6 gap-2 sm:gap-3", className)}>
      {TILES.map((index) => (
        <span
          key={index}
          data-lit={index === LIT ? "" : undefined}
          style={{ "--i": index } as CSSProperties}
          className="tile aspect-square rounded-lg sm:rounded-xl"
        />
      ))}
    </div>
  );
}
