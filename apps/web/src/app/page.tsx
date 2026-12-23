import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleAlertIcon } from "lucide-react";
import { LoginForm, RegisterForm } from "@/components/auth-form";
import { Logo } from "@/components/logo";
import { TileGrid } from "@/components/tile-grid";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { checkInvitation, getUser } from "@/lib/api";

const inviteProblems = {
  invalid: {
    title: "Este convite não é válido",
    text: "Ele pode já ter sido usado. Peça um novo link a quem convidou você.",
  },
  unavailable: {
    title: "Não deu para conferir o convite",
    text: "O servidor não respondeu. Atualize a página em instantes.",
  },
};

async function Access({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  // Com a API fora do ar, a tela de entrada ainda precisa aparecer.
  const user = await getUser().catch(() => null);
  if (user) redirect("/painel");

  const { invitation_code: param } = await searchParams;
  const code = (Array.isArray(param) ? param[0] : param)?.trim();
  const invite = code ? await checkInvitation(code) : null;

  if (code && invite === "valid") {
    return (
      <>
        <h2 className="text-2xl font-semibold">Crie sua conta</h2>
        <p className="mt-2 mb-7 text-muted-foreground">Seu convite está liberado e vale para uma conta.</p>
        <RegisterForm invitationCode={code} />
        <p className="mt-6 text-sm text-muted-foreground">
          Já tem conta?{" "}
          <Link href="/" className="font-semibold text-foreground underline underline-offset-4">
            Entrar
          </Link>
        </p>
      </>
    );
  }

  const problem = invite === "invalid" || invite === "unavailable" ? inviteProblems[invite] : null;
  return (
    <>
      <h2 className="mb-7 text-2xl font-semibold">Entre na sua conta</h2>
      {problem ? (
        <Alert className="mb-6 bg-muted">
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>{problem.title}</AlertTitle>
          <AlertDescription>{problem.text}</AlertDescription>
        </Alert>
      ) : null}
      <LoginForm />
      {problem ? null : (
        <p className="mt-6 text-sm text-pretty text-muted-foreground">
          Recebeu um convite? Abra o link que veio com ele para criar sua conta.
        </p>
      )}
    </>
  );
}

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-7xl content-start gap-x-16 gap-y-10 px-5 py-6 sm:px-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-[auto_1fr_auto] lg:py-10">
      <header className="lg:col-span-2">
        <Logo />
      </header>

      <div className="max-w-2xl self-center">
        <h1 className="text-[clamp(2.125rem,5vw,4rem)] leading-[1.06] font-bold tracking-tight">
          Suas ferramentas do dia a dia, num painel só.
        </h1>
        <p className="mt-5 max-w-md text-base text-pretty text-muted-foreground sm:text-lg">
          Estamos montando o <span translate="no">ZeenPanel</span>. Por enquanto, só entra quem tem conta ou convite.
        </p>
      </div>

      <section
        aria-label="Acesso"
        className="min-h-112 rounded-xl bg-card p-6 text-card-foreground sm:p-9 lg:col-start-2 lg:row-span-2 lg:row-start-2 lg:self-center"
      >
        <Suspense fallback={<p className="text-muted-foreground">Carregando…</p>}>
          <Access searchParams={searchParams} />
        </Suspense>
      </section>

      <TileGrid className="self-end lg:col-start-1 lg:max-w-2xl" />
    </main>
  );
}
