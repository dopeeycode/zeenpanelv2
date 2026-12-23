import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { PersonCard } from "@/lib/types";

/** Iniciais do primeiro e do último nome. */
function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => Array.from(word ?? "")[0] ?? "").join("").toUpperCase();
}

/** Decorativo: o nome sempre aparece ao lado ou no rótulo do botão. */
export function UserAvatar({ user, className }: { user: PersonCard & { accent?: string }; className?: string }) {
  return (
    <Avatar aria-hidden="true" className={className}>
      {user.avatarVersion ? (
        <AvatarImage src={`/api/profiles/${encodeURIComponent(user.username)}/avatar?v=${user.avatarVersion}`} alt="" />
      ) : null}
      <AvatarFallback
        className={user.accent ? "text-foreground" : undefined}
        style={user.accent ? { backgroundColor: `color-mix(in oklab, ${user.accent} 35%, var(--card))` } : undefined}
      >
        {initials(user.name)}
      </AvatarFallback>
    </Avatar>
  );
}
