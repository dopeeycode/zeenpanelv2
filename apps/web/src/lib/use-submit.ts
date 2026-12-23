"use client";

import { useRef, useState, type FormEvent } from "react";
import { send, type Failure } from "@/lib/send";

const NO_ERRORS: Failure = { ok: false, fields: {} };

/** Envio de formulário: estado, erros por campo, foco no primeiro erro e tremida. */
export function useSubmit<T = unknown>({
  method,
  path,
  extra,
  onSuccess,
}: {
  method: "POST" | "PUT";
  path: string;
  extra?: Record<string, string>;
  onSuccess: (data: T, form: HTMLFormElement) => void;
}) {
  const shakeRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [errors, setErrors] = useState(NO_ERRORS);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;
    const form = event.currentTarget;
    setStatus("sending");
    setErrors(NO_ERRORS);

    const result = await send<T>(method, path, { ...Object.fromEntries(new FormData(form)), ...extra });
    if (result.ok) {
      setStatus("done");
      onSuccess(result.data, form);
      return;
    }

    setStatus("idle");
    setErrors(result);
    const controls = Array.from(form.querySelectorAll<HTMLElement>("input, textarea, select"));
    controls.find((control) => result.fields[control.getAttribute("name") ?? ""])?.focus();
    const group = shakeRef.current;
    if (group) {
      group.classList.remove("is-shaking");
      void group.offsetWidth; // reinicia a animação
      group.classList.add("is-shaking");
    }
  }

  return { status, errors, handleSubmit, shakeRef, markChanged: () => setStatus((now) => (now === "done" ? "idle" : now)) };
}
