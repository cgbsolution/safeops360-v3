// Return to the page that sent the user here (e.g. a QR label scanned while
// signed out). Same-site relative paths only, so this can't become an open
// redirect: must start with "/" but not "//" or "/\\".
export function safeCallbackPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("callbackUrl");
  if (!raw) return null;
  let path = raw;
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin) return null;
    path = u.pathname + u.search + u.hash;
  } catch {
    return null;
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || path.startsWith("/login")) return null;
  return path;
}
