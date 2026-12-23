import { UserAvatar } from "@/components/panel/user-avatar";
import type { PersonCard } from "@/lib/types";
import { cn } from "@/lib/utils";

const HEX = /^#[0-9a-f]{6}$/i;

export function OnlineDot({ online, className }: { online: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-3.5 rounded-full border-2 border-card", online ? "bg-success" : "bg-muted-foreground", className)}
    />
  );
}

/** Faixa na cor que a pessoa escolheu, com a foto por cima. */
export function ProfileBanner({
  profile,
  online,
  className,
  avatarClassName,
}: {
  profile: PersonCard & { accent: string };
  online?: boolean;
  className?: string;
  avatarClassName?: string;
}) {
  // Enquanto a pessoa digita, a cor pode estar incompleta.
  const accent = HEX.test(profile.accent) ? profile.accent : "var(--primary)";
  return (
    <>
      <div className={cn("h-24", className)} style={{ backgroundImage: `linear-gradient(135deg, ${accent}, transparent)` }} />
      <div className={cn("relative -mt-8 ml-4 w-fit rounded-full border-3 bg-card", avatarClassName)} style={{ borderColor: accent }}>
        <UserAvatar user={{ ...profile, accent: HEX.test(profile.accent) ? profile.accent : undefined }} className="size-16" />
        {online === undefined ? null : (
          <>
            <OnlineDot online={online} className="absolute right-0 bottom-0" />
            <span className="sr-only">{online ? "Online" : "Offline"}</span>
          </>
        )}
      </div>
    </>
  );
}
