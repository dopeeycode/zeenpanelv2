import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import { PreferencesSync } from "@/components/preferences-sync";
import "./globals.css";

const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "ZeenPanel", template: "%s | ZeenPanel" },
  description: "Suas ferramentas do dia a dia, num painel só. Acesso por convite.",
};

export const viewport: Viewport = { themeColor: "#000000" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={montserrat.variable}>
      <body>
        <PreferencesSync />
        {children}
      </body>
    </html>
  );
}
