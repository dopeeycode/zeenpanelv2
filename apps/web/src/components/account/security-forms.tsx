"use client";

import { useState } from "react";
import { SaveButton } from "@/components/account/save-button";
import { FormError, PasswordField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { playSound } from "@/lib/preferences";
import { send } from "@/lib/send";
import { useSubmit } from "@/lib/use-submit";

type Closed = { closedSessions: number };

export function PasswordForm() {
  const { status, errors, handleSubmit, shakeRef, markChanged } = useSubmit<Closed>({
    method: "PUT",
    path: "/account/password",
    onSuccess(_data, form) {
      playSound();
      form.reset();
    },
  });

  return (
    <form method="post" noValidate onSubmit={handleSubmit} onChange={markChanged}>
      <FieldGroup ref={shakeRef}>
        <FormError message={errors.message} />
        <PasswordField
          name="currentPassword"
          label="Senha atual"
          autoComplete="current-password"
          error={errors.fields.currentPassword}
        />
        <PasswordField
          name="newPassword"
          label="Nova senha"
          autoComplete="new-password"
          hint="Use pelo menos 10 caracteres."
          error={errors.fields.newPassword}
        />
        <SaveButton status={status} label="Trocar senha" done="Senha trocada. Os outros aparelhos foram desconectados." />
      </FieldGroup>
    </form>
  );
}

export function CloseSessions() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState("");

  async function close() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const result = await send<Closed>("DELETE", "/account/sessions/others");
    setBusy(false);
    if (!result.ok) return setError(result.message);
    const count = result.data.closedSessions;
    playSound();
    setNotice(count === 0 ? "Não havia outro aparelho conectado." : count === 1 ? "1 sessão encerrada." : `${count} sessões encerradas.`);
  }

  return (
    <div className="flex flex-col items-start gap-4">
      <FormError message={error} />
      <Button variant="secondary" onClick={close} aria-disabled={busy}>
        {busy ? "Desconectando…" : "Desconectar outros aparelhos"}
      </Button>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>
    </div>
  );
}
