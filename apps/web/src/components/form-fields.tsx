"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { CircleAlertIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";

export type FieldInfo = { name: string; label: string; error?: string; hint?: string };

/** Atributos que ligam o controle ao erro ou à dica. */
export const controlProps = ({ name, error, hint }: FieldInfo) => ({
  id: name,
  name,
  "aria-invalid": Boolean(error),
  "aria-describedby": error ? `${name}-error` : hint ? `${name}-hint` : undefined,
});

export function FieldShell({ name, label, error, hint, count, className, children }: FieldInfo & {
  /** Caracteres usados e limite, como [6, 32]. */
  count?: [number, number];
  className?: string;
  children: ReactNode;
}) {
  return (
    <Field data-invalid={Boolean(error)} className={className}>
      <div className="flex items-baseline justify-between gap-2">
        <FieldLabel htmlFor={name}>{label}</FieldLabel>
        {count ? (
          <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">
            {count[0]}/{count[1]}
          </span>
        ) : null}
      </div>
      {children}
      {error ? <FieldError id={`${name}-error`}>{error}</FieldError> : null}
      {hint && !error ? <FieldDescription id={`${name}-hint`}>{hint}</FieldDescription> : null}
    </Field>
  );
}

export function TextField({ name, label, error, hint, className, ...input }: FieldInfo & ComponentProps<"input"> & { name: string }) {
  const info = { name, label, error, hint };
  const { value, maxLength } = input;
  const count: [number, number] | undefined =
    typeof value === "string" && maxLength ? [Array.from(value).length, maxLength] : undefined;
  return (
    <FieldShell {...info} count={count} className={className}>
      <Input {...controlProps(info)} {...input} />
    </FieldShell>
  );
}

export function PasswordField({
  name = "password",
  label = "Senha",
  error,
  hint,
  autoComplete,
}: Partial<FieldInfo> & { autoComplete: "current-password" | "new-password" }) {
  const [visible, setVisible] = useState(false);
  const info = { name, label, error, hint };
  return (
    <FieldShell {...info}>
      <InputGroup>
        <InputGroupInput
          {...controlProps(info)}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-sm"
            aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
            onClick={() => setVisible((current) => !current)}
          >
            {visible ? <EyeOffIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </FieldShell>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
