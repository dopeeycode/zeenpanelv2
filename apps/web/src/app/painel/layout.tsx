import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleAlertIcon, CoinsIcon } from "lucide-react";
import { ChatProvider } from "@/components/chat/chat-provider";
import { MessagesMenu } from "@/components/chat/messages-menu";
import { AppSidebar } from "@/components/panel/app-sidebar";
import { PanelContent } from "@/components/panel/panel-content";
import { UserMenu } from "@/components/panel/user-menu";
import { RideSummary } from "@/components/rides/ride-summary";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getUser } from "@/lib/api";
import { formatNumber } from "@/lib/format";

export const metadata: Metadata = { robots: { index: false } };

async function Shell({ children }: { children: ReactNode }) {
  const result = await getUser().then(
    (user) => ({ user }),
    () => "unavailable" as const,
  );
  if (result === "unavailable") {
    return (
      <main className="mx-auto max-w-xl px-5 py-16">
        <Alert>
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>O servidor não respondeu</AlertTitle>
          <AlertDescription>Atualize a página em instantes.</AlertDescription>
        </Alert>
      </main>
    );
  }
  if (!result.user) redirect("/");

  return (
    <TooltipProvider>
      <ChatProvider>
        <SidebarProvider>
          <AppSidebar />
          <SidebarInset>
            <header className="flex h-16 shrink-0 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4">
              <div className="flex items-center gap-3">
                <SidebarTrigger />
                <RideSummary demo={result.user.demo} className="max-lg:hidden" />
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                {result.user.demo ? (
                  <Badge variant="outline">
                    <span className="max-sm:hidden">Dados de exemplo</span>
                    <span className="sm:hidden">Exemplo</span>
                  </Badge>
                ) : null}
                <Link
                  href="/painel/carteira"
                  aria-label={`Saldo: ${formatNumber(result.user.balance)} tokens. Abrir carteira`}
                  className={buttonVariants({ variant: "secondary", className: "tabular-nums" })}
                >
                  <CoinsIcon data-icon="inline-start" aria-hidden="true" />
                  {formatNumber(result.user.balance)}
                </Link>
                <MessagesMenu />
                <UserMenu user={{ name: result.user.name, username: result.user.username, avatarVersion: result.user.avatarVersion }} />
              </div>
            </header>
            <PanelContent>{children}</PanelContent>
          </SidebarInset>
        </SidebarProvider>
      </ChatProvider>
    </TooltipProvider>
  );
}

export default function PanelLayout({ children }: LayoutProps<"/painel">) {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Carregando…</p>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
