"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/** Marca o card quando ele aparece na tela, e só então as animações do pódio começam. */
export function SeenCard(props: ComponentProps<"section">) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        card.setAttribute("data-seen", "");
        observer.disconnect();
      },
      { threshold: 0.25 },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  return <section ref={ref} {...props} />;
}
