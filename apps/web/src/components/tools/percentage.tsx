"use client";

import { useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

/** Aceita "1.234,5", "1234,5" e "1234.5". null quando não é um número. */
function parse(text: string) {
  const clean = text.replace(/\s/g, "");
  const normal = clean.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(clean) ? clean.replaceAll(".", "").replace(",", ".") : clean;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(normal) ? Number(normal) : null;
}

function NumberField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} inputMode="decimal" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

function Results({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl aria-live="polite" className="grid gap-2 sm:grid-cols-3">
      {items.map(({ label, value }) => (
        <div key={label} className="rounded-lg bg-muted px-3 py-2">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-lg font-semibold break-words tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Percentage() {
  const [percent, setPercent] = useState("10");
  const [base, setBase] = useState("250");
  const [from, setFrom] = useState("80");
  const [to, setTo] = useState("100");
  const [p, b, start, end] = [percent, base, from, to].map(parse);
  const part = p != null && b != null ? (b * p) / 100 : null;
  const show = (value: number | null) => (value === null ? "Confira os números" : decimal.format(value));
  const change =
    start == null || end == null
      ? "Confira os números"
      : start === 0
        ? "Não dá para calcular a partir de zero"
        : `${end > start ? "+" : ""}${decimal.format(((end - start) / Math.abs(start)) * 100)}%`;
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="desconto" className="flex flex-col gap-4">
        <h2 id="desconto" className="font-semibold">
          Desconto ou aumento
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField id="percentual" label="Porcentagem (%)" value={percent} onChange={setPercent} />
          <NumberField id="valor" label="Valor" value={base} onChange={setBase} />
        </div>
        <Results
          items={[
            { label: "Porcentagem do valor", value: show(part) },
            { label: "Com desconto", value: show(part === null ? null : b! - part) },
            { label: "Com aumento", value: show(part === null ? null : b! + part) },
          ]}
        />
      </section>
      <section aria-labelledby="variacao" className="flex flex-col gap-4">
        <h2 id="variacao" className="font-semibold">
          Quanto mudou
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField id="de" label="De" value={from} onChange={setFrom} />
          <NumberField id="para" label="Para" value={to} onChange={setTo} />
        </div>
        <Results items={[{ label: "Variação", value: change }]} />
      </section>
    </div>
  );
}
