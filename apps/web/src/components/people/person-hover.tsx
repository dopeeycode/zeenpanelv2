"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { IdCardIcon, MessageCircleIcon } from "lucide-react";
import { CountUp } from "@/components/count-up";
import { useChat } from "@/components/chat/chat-provider";
import { FriendButtons, VoteButtons } from "@/components/people/relation-buttons";
import { useRelation } from "@/components/people/use-relation";
import { ProfileBanner } from "@/components/people/profile-banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMonth } from "@/lib/format";
import { send } from "@/lib/send";
import type { PersonCard, PersonDetails } from "@/lib/types";
import { cn } from "@/lib/utils";

export const profilePath = (username: string) => `/painel/perfil/${encodeURIComponent(username)}`;

function Stat({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("rounded-lg bg-muted px-3 py-2", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

function Details({ details, onClose }: { details: PersonDetails; onClose: () => void }) {
  const { profile, stats, online } = details;
  const relation = useRelation(profile.username, details.relation);
  const { openChat } = useChat();
  const { self, blocked } = relation.relation;
  return (
    <section aria-label={`Resumo de ${profile.name}`}>
      <ProfileBanner profile={profile} online={online} className="h-20" avatarClassName="preview-pop" />
      <div className="preview-stagger flex flex-col gap-3 px-4 pt-2 pb-4">
        <div>
          <p className="truncate text-base font-bold">{profile.name}</p>
          <p className="truncate text-xs text-muted-foreground">{profile.username}</p>
          <p className="mt-1 text-xs text-muted-foreground">Membro desde {formatMonth(profile.createdAt)}</p>
        </div>
        <dl className="grid grid-cols-2 gap-2">
          <Stat label="Contas indicadas"><CountUp value={stats.referrals} delay={150} /></Stat>
          <Stat label="Nível"><CountUp value={stats.level} delay={150} /></Stat>
          <Stat label="Recarregado este mês" className="col-span-2">
            <CountUp value={stats.rechargedThisMonth} delay={150} /> tokens
          </Stat>
        </dl>
        {self || blocked ? null : (
          <>
            <div className="flex flex-wrap gap-2">
              <VoteButtons {...relation} />
              <FriendButtons {...relation} />
            </div>
            <Button
              onClick={() => {
                onClose();
                openChat(profile);
              }}
            >
              <MessageCircleIcon data-icon="inline-start" aria-hidden="true" />
              Mensagem
            </Button>
          </>
        )}
        {blocked ? <p className="text-muted-foreground">Você bloqueou esta pessoa.</p> : null}
        {relation.error ? <p role="alert" className="text-destructive">{relation.error}</p> : null}
        <Link href={profilePath(profile.username)} onClick={onClose} className={buttonVariants({ variant: "secondary" })}>
          <IdCardIcon data-icon="inline-start" aria-hidden="true" />
          Ver perfil
        </Link>
      </div>
    </section>
  );
}

function Preview({ username, onClose }: { username: string; onClose: () => void }) {
  const [details, setDetails] = useState<PersonDetails | "failed">();
  useEffect(() => {
    let active = true;
    void send<PersonDetails>("GET", `/profiles/${encodeURIComponent(username)}`).then((result) => {
      if (active) setDetails(result.ok ? result.data : "failed");
    });
    return () => {
      active = false;
    };
  }, [username]);

  if (details === "failed") return <p className="p-4">Não foi possível carregar o perfil. Tente de novo.</p>;
  if (details) return <Details details={details} onClose={onClose} />;
  return (
    <div aria-hidden="true">
      <Skeleton className="h-20 rounded-none" />
      <div className="flex h-98 flex-col gap-3 p-4 pt-10">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-28" />
        <Skeleton className="h-10 rounded-full" />
      </div>
    </div>
  );
}

/** Link para o perfil que mostra um resumo ao passar o mouse ou focar. No toque, abre o perfil direto. */
export function PersonHover({ person, className, children }: { person: PersonCard; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <HoverCard open={open} onOpenChange={setOpen}>
      <HoverCardTrigger
        delay={250}
        closeDelay={200}
        href={profilePath(person.username)}
        className={className}
        // O Next guarda a página anterior: sem fechar aqui, o cartão reapareceria na volta.
        onClick={() => setOpen(false)}
        render={<Link href={profilePath(person.username)} />}
      >
        {children}
      </HoverCardTrigger>
      <HoverCardContent className="w-76 overflow-hidden p-0 ease-(--motion-ease-pop) data-open:duration-300 data-open:zoom-in-85 data-closed:duration-150 motion-reduce:animate-none!">
        <Preview username={person.username} onClose={() => setOpen(false)} />
      </HoverCardContent>
    </HoverCard>
  );
}
