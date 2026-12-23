"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GaugeIcon, LogOutIcon, SettingsIcon, UserPenIcon, Volume2Icon, WalletIcon } from "lucide-react";
import { UserAvatar } from "@/components/panel/user-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { setPreference, usePreferences } from "@/lib/preferences";
import { send } from "@/lib/send";
import type { User } from "@/lib/types";

export function UserMenu({ user }: { user: Pick<User, "name" | "username" | "avatarVersion"> }) {
  const router = useRouter();
  const { sounds, light } = usePreferences();
  const [status, setStatus] = useState<"idle" | "sending" | "failed">("idle");

  async function logout() {
    setStatus("sending");
    const result = await send("POST", "/auth/logout");
    if (!result.ok) return setStatus("failed");
    router.replace("/");
    router.refresh();
  }

  return (
    <div className="flex items-center">
      <p role="status" className="text-sm not-empty:mr-3 text-muted-foreground">
        {status === "failed" ? "Não foi possível sair. Tente de novo." : status === "sending" ? "Saindo…" : ""}
      </p>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Sua conta" />}>
          <UserAvatar user={user} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="truncate">{user.username}</DropdownMenuLabel>
            <DropdownMenuItem render={<Link href="/painel/conta/perfil" />}>
              <UserPenIcon aria-hidden="true" />
              Editar perfil
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/painel/conta" />}>
              <SettingsIcon aria-hidden="true" />
              Ajustes da conta
            </DropdownMenuItem>
            <DropdownMenuItem render={<Link href="/painel/carteira" />}>
              <WalletIcon aria-hidden="true" />
              Carteira
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuCheckboxItem checked={sounds} onCheckedChange={(on) => setPreference("sounds", on)}>
              <Volume2Icon aria-hidden="true" />
              Efeitos sonoros
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={light} onCheckedChange={(on) => setPreference("light", on)}>
              <GaugeIcon aria-hidden="true" />
              Modo leve
            </DropdownMenuCheckboxItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={logout} disabled={status === "sending"}>
              <LogOutIcon aria-hidden="true" />
              Sair
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
