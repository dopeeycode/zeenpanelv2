"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { ToolItem } from "@/components/tools/tool-item";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useToolUsage, type ToolUsage } from "@/lib/tool-usage";
import { FEATURED_TOOL, toolCategories, tools, type Tool, type ToolCategory } from "@/lib/tools";
import { cn, plainText } from "@/lib/utils";

const orders = {
  used: { label: "Mais usadas", compare: (usage: ToolUsage) => (a: Tool, b: Tool) => (usage[b.slug]?.count ?? 0) - (usage[a.slug]?.count ?? 0) },
  recent: { label: "Usadas por último", compare: (usage: ToolUsage) => (a: Tool, b: Tool) => (usage[b.slug]?.last ?? 0) - (usage[a.slug]?.last ?? 0) },
  name: { label: "De A a Z", compare: () => (a: Tool, b: Tool) => a.name.localeCompare(b.name, "pt-BR") },
};
type Order = keyof typeof orders;

export function ToolCatalog() {
  const usage = useToolUsage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ToolCategory | null>(null);
  const [order, setOrder] = useState<Order>("used");

  // A tecla / leva à busca, menos quando a pessoa já está escrevendo em outro campo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]");
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || typing) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const words = plainText(query).split(/\s+/).filter(Boolean);
  const matches = tools.filter((tool) => {
    const text = plainText(`${tool.name} ${tool.description} ${tool.category}`);
    return words.every((word) => text.includes(word));
  });
  const shown = matches.filter((tool) => !category || tool.category === category);
  const fresh = words.length === 0 && !category;
  const featured = fresh ? tools.find(({ slug }) => slug === FEATURED_TOOL) : undefined;
  // As que já funcionam vêm primeiro em qualquer ordem.
  const list = shown
    .filter((tool) => tool !== featured)
    .toSorted((a, b) => Number(b.ready) - Number(a.ready) || orders[order].compare(usage)(a, b));

  const clear = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col gap-6">
      <InputGroup role="search" className="mx-auto h-12 max-w-2xl rounded-full border-transparent bg-card px-2 dark:bg-card">
        <InputGroupAddon>
          <SearchIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          ref={inputRef}
          aria-label="Buscar ferramentas"
          placeholder="Buscar ferramentas"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") clear();
          }}
        />
        <InputGroupAddon align="inline-end">
          <span role="status" className="text-xs">
            {words.length > 0 ? `${shown.length} ${shown.length === 1 ? "resultado" : "resultados"}` : null}
          </span>
          {query ? (
            <InputGroupButton size="icon-xs" aria-label="Limpar busca" onClick={clear}>
              <XIcon aria-hidden="true" />
            </InputGroupButton>
          ) : (
            <kbd aria-hidden="true" className="rounded-md bg-muted px-2 py-0.5 text-xs pointer-coarse:hidden">
              /
            </kbd>
          )}
        </InputGroupAddon>
      </InputGroup>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Categoria"
          className="-mx-4 flex gap-1 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:px-1"
        >
          {[null, ...toolCategories.filter((name) => tools.some((tool) => tool.category === name))].map((item) => {
            const active = item === category;
            const empty = item !== null && !active && !matches.some((tool) => tool.category === item);
            return (
              <Button
                key={item ?? "todas"}
                variant={active ? "secondary" : "ghost"}
                aria-pressed={active}
                disabled={empty}
                onClick={() => setCategory(item)}
                className={cn("h-9", active ? undefined : "text-muted-foreground")}
              >
                {item ?? "Todas"}
              </Button>
            );
          })}
        </div>
        <NativeSelect aria-label="Ordenar por" value={order} onChange={(event) => setOrder(event.target.value as Order)} className="shrink-0">
          {Object.entries(orders).map(([value, { label }]) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {featured ? (
        <section aria-label="Destaque" className="rounded-xl bg-card">
          <ToolItem tool={featured} usage={usage[featured.slug]} featured />
        </section>
      ) : null}
      {list.length > 0 ? (
        <ul aria-label="Ferramentas" data-fresh={fresh || undefined} className="tool-list grid gap-x-8 gap-y-2 md:grid-cols-2">
          {list.map((tool, index) => (
            <li key={tool.slug} style={{ "--i": index } as CSSProperties}>
              <ToolItem tool={tool} usage={usage[tool.slug]} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty className="min-h-60 bg-card">
          <EmptyHeader>
            <EmptyTitle>Nada encontrado</EmptyTitle>
            <EmptyDescription>Tente outra palavra ou veja todas as ferramentas.</EmptyDescription>
          </EmptyHeader>
          <Button
            variant="secondary"
            onClick={() => {
              setCategory(null);
              clear();
            }}
          >
            Ver todas
          </Button>
        </Empty>
      )}
    </div>
  );
}
