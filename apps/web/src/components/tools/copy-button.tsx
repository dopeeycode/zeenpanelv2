"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopyButton({ text, label }: { text: string; label: string }) {
  // Guarda o texto copiado: se ele mudar, o botão volta ao normal.
  const [result, setResult] = useState<{ text: string; ok: boolean }>();
  const current = result?.text === text ? result : undefined;
  async function copy() {
    const ok = await navigator.clipboard.writeText(text).then(() => true, () => false);
    setResult({ text, ok });
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={copy} disabled={!text}>
        {current?.ok ? <CheckIcon data-icon="inline-start" aria-hidden="true" /> : <CopyIcon data-icon="inline-start" aria-hidden="true" />}
        {current?.ok ? "Copiado" : label}
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {current && !current.ok ? "Não foi possível copiar. Selecione o texto e copie." : null}
      </span>
    </div>
  );
}
