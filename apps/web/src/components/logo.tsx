export function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-secondary" />
      <rect x="7" y="7" width="8" height="8" rx="2.5" className="fill-input" />
      <rect x="17" y="7" width="8" height="8" rx="2.5" className="fill-input" />
      <rect x="7" y="17" width="8" height="8" rx="2.5" className="fill-input" />
      <rect x="17" y="17" width="8" height="8" rx="2.5" className="fill-primary" />
    </svg>
  );
}

export function Logo() {
  return (
    <span translate="no" className="inline-flex items-center gap-2.5 text-lg font-bold">
      <LogoMark />
      ZeenPanel
    </span>
  );
}
