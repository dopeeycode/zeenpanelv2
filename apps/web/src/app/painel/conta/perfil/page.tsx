import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ProfileEditor } from "@/components/account/profile-editor";
import { LoadingCard } from "@/components/panel/loading-card";
import { SectionCard } from "@/components/panel/section-card";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/api";

export const metadata: Metadata = { title: "Perfil" };

async function Editor() {
  const user = await requireUser();
  if (!user) return null;
  return (
    <>
      <SectionCard
        title="Perfil público"
        description="É assim que as outras pessoas com conta no painel veem você."
        action={
          <Link href={`/painel/perfil/${encodeURIComponent(user.username)}`} className={buttonVariants({ variant: "secondary" })}>
            Ver perfil
          </Link>
        }
      />
      <ProfileEditor user={user} />
    </>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<LoadingCard className="h-128" />}>
      <Editor />
    </Suspense>
  );
}
