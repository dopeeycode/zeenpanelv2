"use client";

import { useState } from "react";
import { BitcoinIcon, CoinsIcon, InfoIcon, QrCodeIcon } from "lucide-react";
import { SectionCard } from "@/components/panel/section-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { formatMoney, formatNumber } from "@/lib/format";
import { quote } from "@/lib/recharge";
import type { Pricing } from "@/lib/types";
import { cn } from "@/lib/utils";

const methods = [
  { id: "pix", label: "Pix", text: "Pagamento em reais", icon: QrCodeIcon },
  { id: "crypto", label: "Cripto", text: "Pagamento em criptomoeda", icon: BitcoinIcon },
] as const;
const downSteps = [-50, -100, -500, -1000];
const upSteps = [1000, 500, 100, 50];
const START = 1000;

export function Recharge({ pricing }: { pricing: Pricing }) {
  const { min, max, tiers, packages, currency } = pricing;
  const [method, setMethod] = useState<(typeof methods)[number]["id"]>("pix");
  const [tokens, setTokens] = useState(START);
  // Texto separado do valor, para a pessoa poder apagar e digitar à vontade.
  const [typed, setTyped] = useState(String(START));
  const [asked, setAsked] = useState(false);

  const result = quote(tokens, pricing);

  function choose(value: number) {
    const safe = Math.min(max, Math.max(min, Math.round(value) || min));
    setTokens(safe);
    setTyped(String(safe));
    setAsked(false);
  }
  function type(text: string) {
    const digits = text.replace(/\D/g, "").slice(0, String(max).length);
    setTyped(digits);
    setAsked(false);
    const value = Number(digits);
    if (value >= min && value <= max) setTokens(value);
  }
  const step = (amount: number) => (
    <Button
      key={amount}
      variant="secondary"
      size="sm"
      aria-label={`${amount > 0 ? "Somar" : "Tirar"} ${formatNumber(Math.abs(amount))} tokens`}
      disabled={tokens + amount < min || tokens + amount > max}
      onClick={() => choose(tokens + amount)}
    >
      {amount > 0 ? "+" : "−"}
      {formatNumber(Math.abs(amount))}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="grid gap-1 rounded-xl bg-card p-1.5 sm:grid-cols-2">
        <legend className="sr-only">Forma de pagamento</legend>
        {methods.map(({ id, label, text, icon: Icon }) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-4 rounded-lg px-4 py-3 outline-ring has-checked:bg-accent has-focus-visible:outline-3"
          >
            <input type="radio" name="method" value={id} checked={method === id} onChange={() => setMethod(id)} className="sr-only" />
            <Icon aria-hidden="true" className={cn("size-5", method === id ? "text-primary" : "text-muted-foreground")} />
            <span>
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block text-sm text-muted-foreground">{text}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4">
          <SectionCard
            title="Quanto carregar"
            description="Digite, arraste ou escolha um pacote."
            action={
              <div aria-live="polite" className="text-right">
                <p className="text-sm text-muted-foreground">Você recebe</p>
                <p className="flex items-center justify-end gap-2 text-2xl font-bold text-primary-hover tabular-nums">
                  <CoinsIcon aria-hidden="true" className="size-5" />
                  {formatNumber(result.total)}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {result.bonus > 0 ? `${formatNumber(result.bonus)} de bônus (+${result.percent}%)` : "Sem bônus nesta faixa"}
                </p>
              </div>
            }
          >
            <div className="mt-4 flex flex-wrap items-center justify-center gap-4 sm:justify-between">
              <div className="flex gap-1.5">{downSteps.map(step)}</div>
              <div className="order-first w-full text-center sm:order-none sm:w-auto">
                <input
                  id="tokens"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-describedby="tokens-range"
                  value={typed}
                  onChange={(event) => type(event.target.value)}
                  onBlur={() => choose(Number(typed))}
                  className="w-44 rounded-lg bg-transparent text-center text-4xl font-bold tabular-nums outline-ring focus-visible:outline-3"
                />
                <label htmlFor="tokens" className="block text-sm text-muted-foreground">
                  tokens
                </label>
              </div>
              <div className="flex gap-1.5">{upSteps.map(step)}</div>
            </div>
            <Slider
              className="mt-6"
              aria-label="Quantidade de tokens"
              min={min}
              max={max}
              step={50}
              value={[tokens]}
              onValueChange={(value) => choose(Array.isArray(value) ? value[0] : value)}
            />
            <p id="tokens-range" className="mt-3 text-right text-sm text-muted-foreground">
              De {formatNumber(min)} a {formatNumber(max)}
            </p>
            <div className="mt-4 rounded-lg bg-muted p-4 text-sm">
              {result.next ? (
                <>
                  <p className="mb-3">
                    Faltam {formatNumber(result.next.missing)} tokens para +{result.next.bonus}% de bônus
                  </p>
                  <Progress aria-label="Caminho até a próxima faixa" value={result.next.progress} />
                </>
              ) : (
                <p>Você está na maior faixa de bônus.</p>
              )}
            </div>
          </SectionCard>

          <ul aria-label="Pacotes" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {packages.map((amount) => {
              const offer = quote(amount, pricing);
              return (
                <li key={amount}>
                  <button
                    type="button"
                    aria-pressed={tokens === amount}
                    onClick={() => choose(amount)}
                    className="t-press flex h-full w-full flex-col items-center gap-1 rounded-xl bg-card px-3 py-5 outline-ring hover:bg-muted focus-visible:outline-3 aria-pressed:bg-accent"
                  >
                    <span className="text-xl font-bold tabular-nums">{formatNumber(amount)}</span>
                    <span className="text-sm text-muted-foreground">tokens</span>
                    <span className={cn("text-sm tabular-nums", offer.bonus > 0 ? "text-success" : "text-muted-foreground")}>
                      {offer.bonus > 0 ? `recebe ${formatNumber(offer.total)}` : "sem bônus"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <Card>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div aria-live="polite">
                  <p className="text-sm text-muted-foreground">Você paga</p>
                  <p className="text-3xl font-bold tabular-nums">{formatMoney(result.cents, currency)}</p>
                </div>
                <Button size="lg" onClick={() => setAsked(true)}>
                  Recarregar agora
                </Button>
              </div>
              {asked ? (
                <Alert className="bg-muted">
                  <InfoIcon aria-hidden="true" />
                  <AlertTitle>As recargas ainda não estão disponíveis</AlertTitle>
                  <AlertDescription>Nada foi cobrado. O pagamento vai ser liberado em breve.</AlertDescription>
                </Alert>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <SectionCard title="Faixas de bônus" description="A recarga inteira recebe o bônus da faixa que ela alcançar.">
          <ul className="-mx-2 flex flex-col gap-1 text-sm tabular-nums">
            {tiers.map((tier, index) => {
              const end = tiers[index + 1];
              const current = index === result.tierIndex;
              return (
                <li
                  key={tier.from}
                  aria-current={current ? "true" : undefined}
                  className={cn("flex justify-between gap-3 rounded-lg px-3 py-2.5", current ? "bg-accent" : "text-muted-foreground")}
                >
                  <span>
                    {end
                      ? `${formatNumber(tier.from)} a ${formatNumber(end.from - 1)} tokens`
                      : `A partir de ${formatNumber(tier.from)} tokens`}
                  </span>
                  <span className={tier.bonus > 0 ? "font-semibold text-success" : undefined}>
                    {tier.bonus > 0 ? `+${tier.bonus}%` : "Sem bônus"}
                  </span>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      </div>
    </div>
  );
}
