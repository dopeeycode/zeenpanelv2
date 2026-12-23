"use client";

import { useState, type ReactNode } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** Janela central com título fixo; só o formulário rola. Ao fechar, o conteúdo é descartado. */
export function SupplyDialog({ trigger, title, subtitle, children }: {
  trigger: string;
  title: string;
  subtitle: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" aria-hidden="true" />
        {trigger}
      </SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-xl gap-0 overflow-hidden rounded-2xl border bg-card data-[side=bottom]:inset-0 data-[side=bottom]:h-fit"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 p-4 sm:px-6 sm:pt-6">
          <div>
            <SheetTitle className="text-xl font-semibold">{title}</SheetTitle>
            <SheetDescription className="mt-1">{subtitle}</SheetDescription>
          </div>
          <SheetClose render={<Button variant="secondary" size="icon" aria-label="Fechar" />}>
            <XIcon aria-hidden="true" />
          </SheetClose>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-1 pb-4 sm:px-6 sm:pb-6">{children(() => setOpen(false))}</div>
      </SheetContent>
    </Sheet>
  );
}

export const storageError = "O navegador não deixou salvar. Libere espaço ou saia da janela anônima e tente de novo.";
