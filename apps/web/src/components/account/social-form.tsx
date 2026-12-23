"use client";

import { useRouter } from "next/navigation";
import { SaveButton } from "@/components/account/save-button";
import { FormError, TextField } from "@/components/form-fields";
import { FieldGroup } from "@/components/ui/field";
import { playSound } from "@/lib/preferences";
import type { Social } from "@/lib/types";
import { useSubmit } from "@/lib/use-submit";

const networks = [
  { name: "instagram", label: "Instagram" },
  { name: "discord", label: "Discord" },
  { name: "telegram", label: "Telegram" },
] as const;

export function SocialForm({ social }: { social: Social }) {
  const router = useRouter();
  const { status, errors, handleSubmit, shakeRef, markChanged } = useSubmit({
    method: "PUT",
    path: "/account/social",
    onSuccess() {
      playSound();
      router.refresh();
    },
  });

  return (
    <form method="post" noValidate onSubmit={handleSubmit} onChange={markChanged}>
      <FieldGroup ref={shakeRef}>
        <FormError message={errors.message} />
        {networks.map(({ name, label }) => (
          <TextField
            key={name}
            name={name}
            label={label}
            defaultValue={social[name]}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            error={errors.fields[name]}
          />
        ))}
        <SaveButton status={status} label="Salvar redes" done="Redes salvas." />
      </FieldGroup>
    </form>
  );
}
