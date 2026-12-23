"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BoxesIcon, ChartNoAxesColumnIcon, GiftIcon, LayoutDashboardIcon, type LucideIcon, TrophyIcon, WalletIcon, WrenchIcon } from "lucide-react";
import { LogoMark } from "@/components/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { readyTools } from "@/lib/tools";

const links: { href: string; label: string; icon: LucideIcon; count?: number }[] = [
  { href: "/painel", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/painel/ferramentas", label: "Ferramentas", icon: WrenchIcon, count: readyTools.length },
  { href: "/painel/consumiveis", label: "Consumíveis", icon: BoxesIcon },
  { href: "/painel/carteira", label: "Carteira", icon: WalletIcon },
  { href: "/painel/financeiro", label: "Financeiro", icon: ChartNoAxesColumnIcon },
  { href: "/painel/indicacoes", label: "Indicações", icon: GiftIcon },
  { href: "/painel/ranking", label: "Ranking", icon: TrophyIcon },
];

export function AppSidebar() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center">
        <header translate="no" className="flex items-center gap-2.5 overflow-hidden text-lg font-bold text-foreground">
          <LogoMark />
          <span className="group-data-[collapsible=icon]:hidden">ZeenPanel</span>
        </header>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label="Principal">
            <SidebarMenu>
              {links.map(({ href, label, icon: Icon, count }) => {
                const active = href === "/painel" ? pathname === href : pathname.startsWith(href);
                return (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={label}
                      render={
                        <Link
                          href={href}
                          aria-current={pathname === href ? "page" : undefined}
                          onClick={() => setOpenMobile(false)}
                        />
                      }
                    >
                      <Icon aria-hidden="true" />
                      <span>{label}</span>
                    </SidebarMenuButton>
                    {count ? (
                      <SidebarMenuBadge className="top-1/2! -translate-y-1/2">
                        {count}
                        <span className="sr-only"> disponíveis</span>
                      </SidebarMenuBadge>
                    ) : null}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
