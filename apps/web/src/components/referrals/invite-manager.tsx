"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, PlusIcon, XIcon } from "lucide-react";
import { FormError } from "@/components/form-fields";
import { SectionCard } from "@/components/panel/section-card";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { formatDay } from "@/lib/format";
import { playSound } from "@/lib/preferences";
import { send } from "@/lib/send";
import type { Referrals } from "@/lib/types";

const linkFor = (code: string) => `${window.location.origin}/?invitation_code=${encodeURIComponent(code)}`;

export function InviteManager({ invites, maxOpen }: Pick<Referrals, "invites" | "maxOpen">) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<string>();
  const full = invites.length >= maxOpen;

  async function copy(code: string) {
    setError(undefined);
    setNotice("");
    try {
      await navigator.clipboard.writeText(linkFor(code));
      setCopied(code);
      setNotice("Link copiado.");
      playSound();
    } catch {
      setError(`Não deu para copiar. Selecione o link: ${linkFor(code)}`);
    }
  }

  async function change(method: "POST" | "DELETE", path: string, success: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setNotice("");
    const result = await send(method, path);
    setBusy(false);
    if (result.ok) {
      setNotice(success);
      playSound();
    } else {
      setError(result.message);
    }
    // Também depois de um erro: o convite pode ter sido usado enquanto a página estava aberta.
    router.refresh();
  }

  return (
    <SectionCard
      title="Seus convites"
      description={`Cada link cria uma conta. Você pode ter até ${maxOpen} sem uso.`}
      action={
        <Button aria-disabled={busy} disabled={full} onClick={() => change("POST", "/referrals/invites", "Convite criado. Copie o link e envie.")}>
          <PlusIcon data-icon="inline-start" aria-hidden="true" />
          Criar convite
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <FormError message={error} />
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {notice}
        </p>
        {invites.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {invites.map(({ code, createdAt }) => (
              <li key={code} className="flex flex-wrap items-center gap-3 rounded-lg bg-muted px-4 py-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm font-medium break-all">{code}</p>
                  <p className="text-xs text-muted-foreground">Criado em {formatDay(createdAt)}</p>
                </div>
                <Button variant="secondary" size="sm" aria-label={`Copiar link do convite ${code}`} onClick={() => copy(code)}>
                  {copied === code ? (
                    <CheckIcon data-icon="inline-start" aria-hidden="true" />
                  ) : (
                    <CopyIcon data-icon="inline-start" aria-hidden="true" />
                  )}
                  Copiar link
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Cancelar convite ${code}`}
                  aria-disabled={busy}
                  onClick={() => change("DELETE", `/referrals/invites/${encodeURIComponent(code)}`, "Convite cancelado. O link não funciona mais.")}
                >
                  <XIcon data-icon="inline-start" aria-hidden="true" />
                  Cancelar
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Nenhum convite aberto</EmptyTitle>
              <EmptyDescription>Crie um convite e envie o link para quem você quer trazer.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>
    </SectionCard>
  );
}
