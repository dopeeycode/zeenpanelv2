"use client";

import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { setPreference, usePreferences } from "@/lib/preferences";

const options = [
  { key: "sounds", label: "Efeitos sonoros", text: "Toca um som curto ao salvar e ao mudar ajustes." },
  { key: "light", label: "Modo leve", text: "Desliga as animações. Ajuda em aparelhos mais lentos." },
] as const;

export function PreferenceSwitches() {
  const preferences = usePreferences();
  return (
    <FieldGroup>
      {options.map(({ key, label, text }) => (
        <Field key={key} orientation="horizontal">
          <FieldContent>
            <FieldLabel id={`${key}-label`} htmlFor={key}>{label}</FieldLabel>
            <FieldDescription id={`${key}-hint`}>{text}</FieldDescription>
          </FieldContent>
          <Switch
            id={key}
            aria-labelledby={`${key}-label`}
            aria-describedby={`${key}-hint`}
            checked={preferences[key]}
            onCheckedChange={(on) => setPreference(key, on)}
          />
        </Field>
      ))}
    </FieldGroup>
  );
}
