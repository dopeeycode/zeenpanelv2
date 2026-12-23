import type { Metadata } from "next";
import { Suspense } from "react";
import { SocialForm } from "@/components/account/social-form";
import { LoadingCard } from "@/components/panel/loading-card";
import { SectionCard } from "@/components/panel/section-card";
import { requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Social" };

async function Networks() {
  const user = await requireUser();
  return user ? <SocialForm social={user.social} /> : null;
}

export default function SocialPage() {
  return (
    <SectionCard className="max-w-2xl" title="Redes sociais" description="Opcional. Aparecem no seu perfil. Digite só o nome de usuário.">
      <Suspense fallback={<LoadingCard />}>
        <Networks />
      </Suspense>
    </SectionCard>
  );
}
