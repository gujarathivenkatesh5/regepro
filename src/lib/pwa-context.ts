export function isPwaPreview(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"].some((domain) => host === domain || host.endsWith(`.${domain}`))) return true;
  const suffix = ["lovable.app", "gpt-eng.com", "gptengineer.run"].find((domain) => host.endsWith(`.${domain}`));
  if (!suffix) return false;
  const label = host.slice(0, -(suffix.length + 1));
  if (/^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(label.split(".")[0] ?? "")) return true;
  if (/^project--.+-dev$/.test(label)) return true;
  return /^live--[0-9a-f-]{36}(?:-thr[_-][a-z0-9]+)?\.[^.]+$/.test(label);
}

export function mayRegisterPwa(production: boolean, hostname: string, embedded: boolean, disabled: boolean): boolean {
  return production && !embedded && !disabled && !isPwaPreview(hostname);
}