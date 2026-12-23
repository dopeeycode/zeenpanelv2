"use client";

import { useState, type FormEvent } from "react";
import { InfoIcon } from "lucide-react";
import { FieldShell, FormError, TextField, controlProps } from "@/components/form-fields";
import { SupplyDialog, storageError } from "@/components/supplies/supply-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { addKey } from "@/lib/supplies";
import type { SupplyKind } from "@/lib/supply-kinds";

type Errors = { provider?: string; apiKey?: string; geral?: string };

function KeyForm({ kind, onSaved }: { kind: SupplyKind; onSaved: () => void }) {
  const [errors, setErrors] = useState<Errors>({});

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const provider = kind.providers.find(({ id }) => id === data.get("provider"));
    const found: Errors = {};
    if (!provider) found.provider = "Escolha um provedor.";
    if (!String(data.get("apiKey")).trim()) found.apiKey = "Cole a chave de API.";
    setErrors(found);
    if (!provider || found.apiKey) {
      form.querySelector<HTMLElement>(provider ? "#apiKey" : "#provider")?.focus();
      return;
    }
    const nickname = String(data.get("nickname")).trim() || provider.name;
    if (addKey({ kind: kind.slug, provider: provider.id, nickname })) onSaved();
    else setErrors({ geral: storageError });
  }

  return (
    <form onSubmit={save} noValidate>
      <FieldGroup>
        <Alert>
          <InfoIcon aria-hidden="true" />
          <AlertDescription>
            Por enquanto guardamos só o provedor e o nome, neste navegador. A chave não é salva nem verificada.
          </AlertDescription>
        </Alert>
        <div className="grid gap-5 sm:grid-cols-2">
          <FieldShell name="provider" label="Provedor" error={errors.provider}>
            <NativeSelect {...controlProps({ name: "provider", label: "Provedor", error: errors.provider })} className="w-full" defaultValue="">
              <NativeSelectOption value="" disabled>Escolha um provedor</NativeSelectOption>
              {kind.providers.map(({ id, name }) => (
                <NativeSelectOption key={id} value={id}>{name}</NativeSelectOption>
              ))}
            </NativeSelect>
          </FieldShell>
          <TextField name="nickname" label="Nome (opcional)" placeholder="Ex.: Conta principal" autoComplete="off" />
        </div>
        <TextField
          name="apiKey"
          label="Chave de API"
          error={errors.apiKey}
          placeholder="Cole a chave do seu provedor"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <FormError message={errors.geral} />
        <Button type="submit" size="lg">Registrar chave</Button>
      </FieldGroup>
    </form>
  );
}

export function SupplyNewKey({ kind }: { kind: SupplyKind }) {
  return (
    <SupplyDialog trigger="Nova chave" title={kind.modalTitle} subtitle={kind.modalSubtitle}>
      {(close) => <KeyForm kind={kind} onSaved={close} />}
    </SupplyDialog>
  );
}
