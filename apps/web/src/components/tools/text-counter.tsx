"use client";

import { useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { formatNumber } from "@/lib/format";

const WORDS_PER_MINUTE = 200;

export function TextCounter() {
  const [text, setText] = useState("");
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const minutes = Math.ceil(words / WORDS_PER_MINUTE);
  const facts = [
    { label: "Palavras", value: formatNumber(words) },
    { label: "Caracteres", value: formatNumber(Array.from(text).length) },
    { label: "Sem espaços", value: formatNumber(Array.from(text.replace(/\s/g, "")).length) },
    { label: "Linhas", value: formatNumber(text ? text.split("\n").length : 0) },
    { label: "Leitura", value: `${minutes} min` },
  ];
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {facts.map(({ label, value }) => (
          <div key={label} className="rounded-lg bg-muted px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Field>
        <FieldLabel htmlFor="texto">Seu texto</FieldLabel>
        <Textarea id="texto" value={text} onChange={(event) => setText(event.target.value)} className="max-h-96 min-h-60" />
      </Field>
    </div>
  );
}
