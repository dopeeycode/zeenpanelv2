"use client";

import { useState } from "react";
import { CopyButton } from "@/components/tools/copy-button";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { formatNumber } from "@/lib/format";
import { randomBelow } from "@/lib/random";

const actions: { label: string; run: (lines: string[]) => string[] }[] = [
  { label: "Remover repetidas", run: (lines) => [...new Set(lines)] },
  { label: "Remover vazias", run: (lines) => lines.filter((line) => line.trim()) },
  { label: "Ordenar de A a Z", run: (lines) => lines.toSorted((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })) },
  {
    label: "Embaralhar",
    run: (lines) => {
      const mixed = [...lines];
      for (let i = mixed.length - 1; i > 0; i--) {
        const j = randomBelow(i + 1);
        [mixed[i], mixed[j]] = [mixed[j]!, mixed[i]!];
      }
      return mixed;
    },
  },
];

export function CleanList() {
  const [text, setText] = useState("");
  const [previous, setPrevious] = useState<string>();
  const count = text ? text.split("\n").length : 0;
  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="lista">Sua lista, um item por linha</FieldLabel>
        <Textarea id="lista" value={text} onChange={(event) => setText(event.target.value)} className="max-h-96 min-h-60" />
      </Field>
      <p role="status" className="text-sm text-muted-foreground">
        {formatNumber(count)} {count === 1 ? "linha" : "linhas"}
      </p>
      <div className="flex flex-wrap gap-2">
        {actions.map(({ label, run }) => (
          <Button
            key={label}
            variant="secondary"
            disabled={!text}
            onClick={() => {
              setPrevious(text);
              setText(run(text.split("\n")).join("\n"));
            }}
          >
            {label}
          </Button>
        ))}
        {previous === undefined ? null : (
          <Button
            variant="ghost"
            onClick={() => {
              setText(previous);
              setPrevious(undefined);
            }}
          >
            Desfazer
          </Button>
        )}
      </div>
      <CopyButton text={text} label="Copiar lista" />
    </div>
  );
}
