import { UserAvatar } from "@/components/panel/user-avatar";
import { PersonHover } from "@/components/people/person-hover";
import type { PersonCard } from "@/lib/types";

/** Foto e nome que levam ao perfil. */
export function PersonLink({ person }: { person: PersonCard }) {
  return (
    <PersonHover
      person={person}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-lg outline-ring hover:text-primary-hover focus-visible:outline-3"
    >
      <UserAvatar user={person} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{person.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{person.username}</span>
      </span>
    </PersonHover>
  );
}
