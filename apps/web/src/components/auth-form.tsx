"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FormError, PasswordField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { useSubmit } from "@/lib/use-submit";

/** Tempo para o mosaico acender antes de trocar de tela. */
const LIGHT_UP_MS = 500;

function AuthForm({
  path,
  extra,
  submitLabel,
  sendingLabel,
  children,
}: {
  path: string;
  extra?: Record<string, string>;
  submitLabel: string;
  sendingLabel: string;
  children: (errors: Record<string, string>) => ReactNode;
}) {
  const router = useRouter();
  const { status, errors, handleSubmit, shakeRef } = useSubmit({
    method: "POST",
    path,
    extra,
    onSuccess() {
      const still =
        window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.hasAttribute("data-light");
      setTimeout(() => router.push("/painel"), still ? 0 : LIGHT_UP_MS);
    },
  });

  return (
    // method="post" evita que a senha vá para a URL se o envio ocorrer antes de o JavaScript carregar.
    <form method="post" noValidate onSubmit={handleSubmit} data-entered={status === "done"}>
      <FieldGroup ref={shakeRef}>
        <FormError message={errors.message} />
        {children(errors.fields)}
        <Button type="submit" size="lg" className="w-full" aria-disabled={status !== "idle"}>
          {status === "sending" ? <Spinner data-icon="inline-start" /> : null}
          {status === "idle" ? submitLabel : status === "sending" ? sendingLabel : "Tudo certo"}
        </Button>
      </FieldGroup>
    </form>
  );
}

function UsernameField({ error, hint }: { error?: string; hint?: string }) {
  return (
    <TextField name="username" label="Usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} error={error} hint={hint} />
  );
}

export function LoginForm() {
  return (
    <AuthForm path="/auth/login" submitLabel="Entrar" sendingLabel="Entrando…">
      {(errors) => (
        <>
          <UsernameField error={errors.username} />
          <PasswordField autoComplete="current-password" error={errors.password} />
        </>
      )}
    </AuthForm>
  );
}

export function RegisterForm({ invitationCode }: { invitationCode: string }) {
  return (
    <AuthForm path="/auth/register" extra={{ invitationCode }} submitLabel="Criar conta" sendingLabel="Criando conta…">
      {(errors) => (
        <>
          <TextField name="name" label="Nome" autoComplete="name" error={errors.name} />
          <UsernameField hint="Você vai usar este nome para entrar." error={errors.username} />
          <PasswordField autoComplete="new-password" hint="Use pelo menos 10 caracteres." error={errors.password} />
        </>
      )}
    </AuthForm>
  );
}
