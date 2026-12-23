import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export function SaveButton({ status, label, done }: { status: "idle" | "sending" | "done"; label: string; done: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-4">
      <p role="status" className="text-sm text-muted-foreground">
        {status === "done" ? done : ""}
      </p>
      <Button type="submit" aria-disabled={status === "sending"}>
        {status === "sending" ? <Spinner data-icon="inline-start" /> : null}
        {status === "sending" ? "Salvando…" : label}
      </Button>
    </div>
  );
}
