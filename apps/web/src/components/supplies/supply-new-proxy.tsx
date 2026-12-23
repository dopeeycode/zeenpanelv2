"use client";

import { useState, type FormEvent } from "react";
import { XIcon, ZapIcon } from "lucide-react";
import { FieldShell, controlProps, FormError } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { addKey } from "@/lib/supplies";

type Errors = { proxyUrl?: string; geral?: string };

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function SupplyNewProxy() {
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const proxyUrl = String(data.get("proxyUrl")).trim();
    const nome = String(data.get("nome")).trim();

    const found: Errors = {};
    if (!proxyUrl) found.proxyUrl = "Cole a URL do proxy.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const ok = addKey("proxies", "generico", nome || "Proxy sem nome");
    if (!ok) {
      setErrors({ geral: "O navegador não deixou salvar. Libere espaço ou saia da janela anônima e tente de novo." });
      return;
    }
    setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={(next) => { setOpen(next); setErrors({}); }}>
      <SheetTrigger render={<Button />}>+ Novo proxy</SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg gap-5 overflow-y-auto rounded-2xl border bg-card p-6 data-[side=bottom]:inset-0 data-[side=bottom]:h-fit"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <SheetTitle className="text-xl font-semibold">Novo Proxy</SheetTitle>
            <SheetDescription className="mt-1">Configuração de rede</SheetDescription>
          </div>
          <SheetClose render={<Button variant="secondary" size="icon" aria-label="Fechar" />}>
            <XIcon aria-hidden="true" />
          </SheetClose>
        </div>

        <div className="rounded-lg bg-muted p-3">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <ZapIcon aria-hidden="true" className="size-4 text-primary" />
            <span>Cadastro rápido</span>
          </div>
          <p className="mb-2 text-xs text-muted-foreground">Cole a URL do proxy para preencher tudo</p>
        </div>

        <form onSubmit={save} noValidate>
          <FieldGroup>
            <FieldShell name="proxyUrl" label="URL do proxy" error={errors.proxyUrl}>
              <Input
                {...controlProps({ name: "proxyUrl", label: "URL do proxy", error: errors.proxyUrl })}
                placeholder="http://user:pass@host:port"
                autoComplete="off"
                spellCheck={false}
              />
            </FieldShell>

            <FieldShell name="nome" label="Nome do proxy">
              <Input id="nome" name="nome" placeholder="Ex: Proxy residencial" autoComplete="off" />
            </FieldShell>

            <div className="rounded-lg border border-border p-4">
              <p className="text-xs text-muted-foreground">Provedor · autodetectado pelo host</p>
              <div className="mt-2 flex items-center gap-2 text-sm">
                <span className="grid size-6 place-items-center rounded-full bg-muted text-xs">🌐</span>
                <span className="font-medium">Outro provedor</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Genérico</span>
              </div>

              <label htmlFor="poolType" className="mt-4 block text-sm font-medium text-primary">Tipo de Pool</label>
              <select name="poolType" id="poolType" defaultValue="residencial" className={`mt-1 ${selectClass}`}>
                <option value="anonimo">Anônimo</option>
                <option value="residencial">Residencial</option>
                <option value="movel">Móvel</option>
                <option value="isp">ISP / Estático</option>
                <option value="datacenter">Datacenter</option>
              </select>
              <p className="mt-2 text-xs text-muted-foreground">
                O tipo de saída que o seu plano usa — um mesmo fornecedor serve vários no mesmo gateway, então só você sabe qual foi contratado.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Proxy genérico — sem controle de localização.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <FieldShell name="proxyType" label="Tipo">
                <select name="proxyType" id="proxyType" defaultValue="http" className={selectClass}>
                  <option value="http">HTTP</option>
                  <option value="https">HTTPS</option>
                  <option value="socks5">SOCKS5</option>
                  <option value="socks4">SOCKS4</option>
                </select>
              </FieldShell>
              <FieldShell name="porta" label="Porta">
                <Input id="porta" name="porta" placeholder="8080" type="number" autoComplete="off" />
              </FieldShell>
            </div>

            <FieldShell name="host" label="Host / IP">
              <Input id="host" name="host" placeholder="127.0.0.1" autoComplete="off" spellCheck={false} />
            </FieldShell>

            <div className="grid grid-cols-2 gap-4">
              <FieldShell name="usuario" label="Usuário (opcional)">
                <Input id="usuario" name="usuario" placeholder="Opcional…" autoComplete="off" />
              </FieldShell>
              <FieldShell name="senha" label="Senha (opcional)">
                <Input id="senha" name="senha" placeholder="Opcional…" type="password" autoComplete="off" />
              </FieldShell>
            </div>

            <FormError message={errors.geral} />
            <Button type="submit" size="lg">Registrar proxy</Button>
          </FieldGroup>
        </form>
      </SheetContent>
    </Sheet>
  );
}
