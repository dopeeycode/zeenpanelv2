"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { ZapIcon } from "lucide-react";
import { FieldShell, FormError, TextField, controlProps } from "@/components/form-fields";
import { ProviderIcon } from "@/components/supplies/provider-icon";
import { SupplyDialog, storageError } from "@/components/supplies/supply-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { isPort, parseProxyUrl } from "@/lib/proxy-url";
import { addKey } from "@/lib/supplies";
import type { SupplyKind } from "@/lib/supply-kinds";

const pools = ["Anônimo", "Residencial", "Móvel", "ISP / Estático", "Datacenter"];
const types = ["http", "https", "socks5", "socks4"];
const blank = { url: "", name: "", pool: "Residencial", type: "http", port: "", host: "", user: "", password: "" };
type Errors = { url?: string; port?: string; host?: string; geral?: string };

function ProxyForm({ kind, onSaved }: { kind: SupplyKind; onSaved: () => void }) {
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState<Errors>({});
  const host = values.host.trim();
  const provider = kind.providers.find(({ id }) => host.toLowerCase().includes(id));

  const bind = (name: keyof typeof blank) => ({
    value: values[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues({ ...values, [name]: event.target.value }),
  });

  function readUrl(event: ChangeEvent<HTMLInputElement>) {
    const url = event.target.value;
    setValues({ ...values, url, ...parseProxyUrl(url) });
    setErrors({});
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const port = values.port.trim();
    const found: Errors = {};
    if (values.url.trim() && !parseProxyUrl(values.url)) found.url = "Use o formato http://usuario:senha@host:porta.";
    if (!isPort(port)) found.port = "Digite uma porta de 1 a 65535.";
    if (!host || /\s/.test(host)) found.host = "Digite o host ou o IP, sem espaços.";
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      event.currentTarget.querySelector<HTMLElement>(`#${first}`)?.focus();
      return;
    }
    const saved = addKey({
      kind: kind.slug,
      provider: provider?.id ?? "generico",
      nickname: values.name.trim() || host,
      detail: `${values.type.toUpperCase()} · ${host}:${port} · ${values.pool}`,
    });
    if (saved) onSaved();
    else setErrors({ geral: storageError });
  }

  const technical = { autoComplete: "off", autoCapitalize: "none", spellCheck: false } as const;

  return (
    <form onSubmit={save} noValidate>
      <FieldGroup>
        <div className="flex flex-col gap-4 rounded-xl bg-muted p-4">
          <div className="flex items-center gap-3">
            <ZapIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">Cadastro rápido</p>
              <p className="text-xs text-muted-foreground">Cole a URL do proxy para preencher tudo</p>
            </div>
          </div>
          <TextField name="url" label="URL do proxy" error={errors.url} placeholder="http://usuario:senha@host:porta" inputMode="url" {...technical} value={values.url} onChange={readUrl} />
        </div>

        <TextField name="name" label="Nome do proxy (opcional)" placeholder="Ex.: Proxy residencial" autoComplete="off" {...bind("name")} />

        <div className="flex flex-col gap-4 rounded-xl bg-muted p-4">
          <div>
            <p className="text-xs text-muted-foreground">Provedor, detectado pelo host</p>
            <div className="mt-2 flex items-center gap-3">
              <ProviderIcon provider={provider} />
              <p role="status" className="text-sm font-semibold">{provider?.name ?? "Outro provedor"}</p>
              {provider ? null : <Badge variant="outline">Genérico</Badge>}
            </div>
          </div>
          <FieldShell name="pool" label="Tipo de Pool" hint="O tipo de saída do seu plano. O mesmo fornecedor pode ter vários, então confira qual você contratou.">
            <NativeSelect {...controlProps({ name: "pool", label: "Tipo de Pool", hint: "sim" })} className="w-full" {...bind("pool")}>
              {pools.map((pool) => <NativeSelectOption key={pool}>{pool}</NativeSelectOption>)}
            </NativeSelect>
          </FieldShell>
        </div>

        <div className="grid grid-cols-2 items-start gap-4">
          <FieldShell name="type" label="Tipo">
            <NativeSelect {...controlProps({ name: "type", label: "Tipo" })} className="w-full" {...bind("type")}>
              {types.map((type) => <NativeSelectOption key={type} value={type}>{type.toUpperCase()}</NativeSelectOption>)}
            </NativeSelect>
          </FieldShell>
          <TextField name="port" label="Porta" error={errors.port} placeholder="8080" inputMode="numeric" autoComplete="off" {...bind("port")} />
        </div>
        <TextField name="host" label="Host / IP" error={errors.host} placeholder="127.0.0.1" {...technical} {...bind("host")} />
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
          <TextField name="user" label="Usuário (opcional)" {...technical} {...bind("user")} />
          <TextField name="password" label="Senha (opcional)" type="password" {...technical} autoComplete="new-password" {...bind("password")} />
        </div>
        <p className="text-xs/relaxed text-muted-foreground">
          Por enquanto o proxy fica salvo só neste navegador, sem usuário e senha, e a conexão não é testada.
        </p>
        <FormError message={errors.geral} />
        <Button type="submit" size="lg">Registrar proxy</Button>
      </FieldGroup>
    </form>
  );
}

export function SupplyNewProxy({ kind }: { kind: SupplyKind }) {
  return (
    <SupplyDialog trigger="Adicionar proxy" title={kind.modalTitle} subtitle={kind.modalSubtitle}>
      {(close) => <ProxyForm kind={kind} onSaved={close} />}
    </SupplyDialog>
  );
}
