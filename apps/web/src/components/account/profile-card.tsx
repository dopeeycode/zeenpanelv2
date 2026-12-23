import { ProfileBanner } from "@/components/people/profile-banner";
import { formatMonth, formatPhone } from "@/lib/format";
import type { Profile } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Telefone e redes. null quando a pessoa não preencheu nenhum. */
export function ProfileContacts({ profile, className }: { profile: Profile; className?: string }) {
  const { instagram, discord, telegram } = profile.social;
  const phone = profile.phoneNumber.replace(/\D/g, "");
  const facts = [
    phone ? { label: "Telefone", value: formatPhone(profile.phoneCountry, profile.phoneArea, phone) } : null,
    instagram ? { label: "Instagram", value: `@${instagram}`, href: `https://instagram.com/${instagram}` } : null,
    telegram ? { label: "Telegram", value: `@${telegram}`, href: `https://t.me/${telegram}` } : null,
    discord ? { label: "Discord", value: discord } : null,
  ].filter((fact) => fact !== null);
  if (facts.length === 0) return null;
  return (
    <dl className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm", className)}>
      {facts.map((fact) => (
        <div key={fact.label} className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-muted-foreground">{fact.label}</dt>
          <dd className="break-words">
            {fact.href ? (
              <a href={fact.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-primary-hover">
                {fact.value}
              </a>
            ) : (
              fact.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ProfileCard({
  profile,
  heading: Heading = "p",
  online,
  contacts = true,
}: {
  profile: Profile;
  heading?: "p" | "h1";
  online?: boolean;
  /** false quando a tela mostra os contatos em outro lugar. */
  contacts?: boolean;
}) {
  return (
    <article className="overflow-hidden rounded-xl bg-card">
      <ProfileBanner profile={profile} online={online} />
      <div className="px-4 pb-5">
        <Heading className="mt-3 text-lg font-bold break-words">{profile.name || "Seu nome"}</Heading>
        <p className="text-sm break-all text-muted-foreground">
          {profile.username}
          {profile.pronouns ? <span className="ml-2">({profile.pronouns})</span> : null}
        </p>
        {profile.bio ? <p className="mt-4 text-sm break-words whitespace-pre-line">{profile.bio}</p> : null}
        {contacts ? <ProfileContacts profile={profile} className="mt-4" /> : null}
        <p className="mt-5 text-xs text-muted-foreground">Membro desde {formatMonth(profile.createdAt)}</p>
      </div>
    </article>
  );
}
