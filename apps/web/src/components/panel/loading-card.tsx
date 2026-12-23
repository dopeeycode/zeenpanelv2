import { Skeleton } from "@/components/ui/skeleton";

export function LoadingCard({ className = "h-64" }: { className?: string }) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">Carregando…</span>
      <Skeleton className="size-full rounded-xl" />
    </div>
  );
}
