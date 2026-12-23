"use client";

import { useState } from "react";
import { CopyButton } from "@/components/tools/copy-button";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { randomBelow } from "@/lib/random";

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const NUMBERS = "0123456789";
const SYMBOLS = "!@#$%&*+-_=?";

function generate(length: number, sets: string[]) {
  const alphabet = sets.join("");
  let password: string;
  // Sorteia de novo até ter ao menos um caractere de cada tipo escolhido.
  do {
    password = Array.from({ length }, () => alphabet[randomBelow(alphabet.length)]).join("");
  } while (!sets.every((set) => [...password].some((character) => set.includes(character))));
  return password;
}

export function PasswordGenerator() {
  const [length, setLength] = useState(16);
  const [numbers, setNumbers] = useState(true);
  const [symbols, setSymbols] = useState(true);
  const [password, setPassword] = useState("");
  return (
    <div className="flex flex-col gap-6">
      <output className="flex min-h-16 items-center rounded-xl bg-muted px-4 py-3 text-lg font-semibold break-all">
        {password || <span className="text-sm font-normal text-muted-foreground">Clique em Gerar senha.</span>}
      </output>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="tamanho">Tamanho</FieldLabel>
          <NativeSelect id="tamanho" className="w-full" value={length} onChange={(event) => setLength(Number(event.target.value))}>
            {[12, 16, 20, 24, 32].map((size) => (
              <NativeSelectOption key={size} value={size}>
                {size} caracteres
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field orientation="horizontal">
          <FieldLabel htmlFor="numeros">Incluir números</FieldLabel>
          <Switch id="numeros" checked={numbers} onCheckedChange={setNumbers} />
        </Field>
        <Field orientation="horizontal">
          <FieldLabel htmlFor="simbolos">Incluir símbolos</FieldLabel>
          <Switch id="simbolos" checked={symbols} onCheckedChange={setSymbols} />
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap gap-3">
        <Button
          variant={password ? "secondary" : "default"}
          onClick={() => setPassword(generate(length, [LETTERS, ...(numbers ? [NUMBERS] : []), ...(symbols ? [SYMBOLS] : [])]))}
        >
          Gerar senha
        </Button>
        {password ? <CopyButton text={password} label="Copiar senha" /> : null}
      </div>
    </div>
  );
}
