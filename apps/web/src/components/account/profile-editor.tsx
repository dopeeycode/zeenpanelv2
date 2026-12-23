"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { AvatarUpload } from "@/components/account/avatar-upload";
import { ProfileCard } from "@/components/account/profile-card";
import { SaveButton } from "@/components/account/save-button";
import { controlProps, FieldShell, FormError, TextField } from "@/components/form-fields";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { playSound } from "@/lib/preferences";
import type { User } from "@/lib/types";
import { useSubmit } from "@/lib/use-submit";

const countries = [
  ["55", "Brasil"],
  ["54", "Argentina"],
  ["56", "Chile"],
  ["57", "Colômbia"],
  ["34", "Espanha"],
  ["1", "EUA e Canadá"],
  ["52", "México"],
  ["595", "Paraguai"],
  ["351", "Portugal"],
  ["44", "Reino Unido"],
  ["598", "Uruguai"],
];

/* São dados do perfil de cada pessoa, não cores da interface. */
const swatches = [
  ["#8b5cf6", "Roxo"],
  ["#3b82f6", "Azul"],
  ["#22d3ee", "Ciano"],
  ["#16a34a", "Verde"],
  ["#facc15", "Amarelo"],
  ["#bf6332", "Cobre"],
  ["#ef4444", "Vermelho"],
  ["#f472b6", "Rosa"],
  ["#94a3b8", "Cinza"],
] as const;

type Draft = Pick<User, "name" | "pronouns" | "bio" | "phoneCountry" | "phoneArea" | "phoneNumber" | "accent">;

export function ProfileEditor({ user }: { user: User }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => {
    // Só os campos do formulário: a foto precisa continuar vindo de `user`.
    const { name, pronouns, bio, phoneCountry, phoneArea, phoneNumber, accent } = user;
    return { name, pronouns, bio, phoneCountry, phoneArea, phoneNumber, accent };
  });
  const { status, errors, handleSubmit, shakeRef, markChanged } = useSubmit({
    method: "PUT",
    path: "/account/profile",
    onSuccess() {
      playSound();
      router.refresh();
    },
  });

  function change(name: keyof Draft, value: string) {
    setDraft((current) => ({ ...current, [name]: value }));
    markChanged();
  }
  const bind = (name: keyof Draft) => ({
    name,
    value: draft[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => change(name, event.target.value),
  });
  const { fields } = errors;
  const bio = { name: "bio", label: "Sobre você", error: fields.bio };
  const country = { name: "phoneCountry", label: "País", error: fields.phoneCountry };
  const accentIsValid = /^#[0-9a-f]{6}$/i.test(draft.accent);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Dados do perfil</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form method="post" noValidate onSubmit={handleSubmit}>
              <FieldGroup ref={shakeRef}>
                <FormError message={errors.message} />
                <div className="grid items-start gap-5 sm:grid-cols-2">
                  <TextField
                    label="Nome de exibição"
                    maxLength={32}
                    autoComplete="off"
                    error={fields.name}
                    hint={`Seu usuário continua ${user.username}.`}
                    {...bind("name")}
                  />
                  <TextField
                    label="Pronomes"
                    maxLength={24}
                    autoComplete="off"
                    placeholder="ela/dela, ele/dele…"
                    error={fields.pronouns}
                    {...bind("pronouns")}
                  />
                </div>
                <FieldShell {...bio} count={[Array.from(draft.bio).length, 300]}>
                  <Textarea {...controlProps(bio)} maxLength={300} className="min-h-24" {...bind("bio")} />
                </FieldShell>
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-3 xl:grid-cols-[12rem_6rem_minmax(0,1fr)]">
                    <FieldShell {...country} className="col-span-full xl:col-span-1">
                      <NativeSelect className="w-full" {...controlProps(country)} {...bind("phoneCountry")}>
                        {countries.map(([code, name]) => (
                          <NativeSelectOption key={code} value={code}>
                            +{code} {name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </FieldShell>
                    <TextField label="DDD" inputMode="numeric" autoComplete="off" error={fields.phoneArea} {...bind("phoneArea")} />
                    <TextField label="Telefone" type="tel" autoComplete="off" error={fields.phoneNumber} {...bind("phoneNumber")} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Opcional. Quem tem conta no painel consegue ver seu telefone no seu perfil.
                  </p>
                </div>
                <fieldset className="flex flex-col gap-3">
                  <legend className="mb-3 text-sm font-medium">Cor de destaque</legend>
                  <div className="flex flex-wrap items-center gap-2">
                    {swatches.map(([color, name]) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={name}
                        aria-pressed={draft.accent.toLowerCase() === color}
                        onClick={() => change("accent", color)}
                        style={{ backgroundColor: color }}
                        className="t-press size-8 rounded-lg outline-offset-2 outline-ring focus-visible:outline-3 aria-pressed:outline-2 aria-pressed:outline-foreground"
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Escolher outra cor"
                      value={accentIsValid ? draft.accent : "#000000"}
                      onChange={(event) => change("accent", event.target.value)}
                      className="size-8 cursor-pointer rounded-lg bg-transparent"
                    />
                  </div>
                  <TextField
                    className="max-w-40"
                    label="Código da cor"
                    autoComplete="off"
                    spellCheck={false}
                    error={fields.accent}
                    {...bind("accent")}
                  />
                </fieldset>
                <SaveButton status={status} label="Salvar perfil" done="Perfil salvo." />
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Foto</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AvatarUpload hasAvatar={user.avatarVersion !== null} />
          </CardContent>
        </Card>
      </div>
      <section aria-labelledby="previa" className="lg:sticky lg:top-6">
        <h2 id="previa" className="mb-3 text-sm font-medium text-muted-foreground">
          Prévia do perfil
        </h2>
        <ProfileCard profile={{ ...user, ...draft }} />
      </section>
    </div>
  );
}
