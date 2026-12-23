const pattern = /^(?:(https?|socks[45]):\/\/)?(?:([^:@\s/]+)(?::([^@\s]*))?@)?([^:@\s/]+):(\d{1,5})\/?$/i;

/** Lê "http://usuario:senha@host:porta". Protocolo e credenciais são opcionais; null quando não dá para entender. */
export function parseProxyUrl(text: string) {
  const match = pattern.exec(text.trim());
  if (!match || !isPort(match[5])) return null;
  const [, type = "http", user = "", password = "", host, port] = match;
  return { type: type.toLowerCase(), user, password, host, port };
}

export function isPort(text: string) {
  return /^\d{1,5}$/.test(text) && Number(text) >= 1 && Number(text) <= 65535;
}
