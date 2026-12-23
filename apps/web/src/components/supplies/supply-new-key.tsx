"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2Icon, XIcon } from "lucide-react";
import { FieldShell, controlProps, FormError } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { addKey } from "@/lib/supplies";
import type { SupplyKind } from "@/lib/supply-kinds";

type Errors = { provider?: string; apiKey?: string; geral?: string };

export function SupplyNewKey({ kind }: { kind: SupplyKind }) {
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const provider = String(data.get("provider")).trim();
    const nickname = String(data.get("nickname")).trim();
    const apiKey = String(data.get("apiKey")).trim();

    const found: Errors = {};
    if (!provider || provider === "__none__") found.provider = "Escolha um provedor.";
    if (!apiKey) found.apiKey = "Cole a chave de API.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const ok = addKey(kind.slug, provider, nickname || kind.providers.find((p) => p.id === provider)?.name || provider);
    if (!ok) {
      setErrors({ geral: "O navegador não deixou salvar. Libere espaço ou saia da janela anônima e tente de novo." });
      return;
    }
    setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={(next) => { setOpen(next); setErrors({}); }}>
      <SheetTrigger render={<Button />}>+ Nova chave</SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg gap-6 overflow-y-auto rounded-2xl border bg-card p-6 data-[side=bottom]:inset-0 data-[side=bottom]:h-fit"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <SheetTitle className="text-xl font-semibold">{kind.modalTitle}</SheetTitle>
            <SheetDescription className="mt-1">{kind.modalSubtitle}</SheetDescription>
          </div>
          <SheetClose render={<Button variant="secondary" size="icon" aria-label="Fechar" />}>
            <XIcon aria-hidden="true" />
          </SheetClose>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-green-950/40 p-3 text-sm text-green-400">
          <CheckCircle2Icon aria-hidden="true" className="size-4 shrink-0" />
          <span>Validamos a chave com o provedor e lemos o saldo ao vivo assim que você salvar.</span>
        </div>

        <form onSubmit={save} noValidate>
          <FieldGroup>
            <div className="grid gap-5 sm:grid-cols-2">
              <FieldShell name="provider" label="Provedor" error={errors.provider}>
                <select
                  {...controlProps({ name: "provider", label: "Provedor", error: errors.provider })}
                  defaultValue="__none__"
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <option value="__none__" disabled>----------</option>
                  {kind.providers.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </FieldShell>
              <FieldShell name="nickname" label="Nome identificador (opcional)">
                <Input id="nickname" name="nickname" placeholder="Ex: Hero principal" autoComplete="off" />
              </FieldShell>
            </div>
            <FieldShell name="apiKey" label="Chave de API" error={errors.apiKey}>
              <Input
                {...controlProps({ name: "apiKey", label: "Chave de API", error: errors.apiKey })}
                placeholder="Cole a chave de API do seu provedor"
                autoComplete="off"
                spellCheck={false}
              />
            </FieldShell>
            <FormError message={errors.geral} />
            <Button type="submit" size="lg">Registrar e verificar chave</Button>
          </FieldGroup>
        </form>
      </SheetContent>
    </Sheet>
  );
}
