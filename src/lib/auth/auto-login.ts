// Server only. Optional "no login page" mode: when AUTO_LOGIN_EMAIL and
// AUTO_LOGIN_PASSWORD are both set, every visitor is signed in as that account.

export type AutoLoginAccount = { email: string; password: string };

/** The configured account, or null when auto login is off (the default). */
export function autoLoginAccount(): AutoLoginAccount | null {
  const email = process.env.AUTO_LOGIN_EMAIL?.trim().toLowerCase();
  const password = process.env.AUTO_LOGIN_PASSWORD;
  return email && password ? { email, password } : null;
}

/** True when this session belongs to the auto-login account and its backend token is still valid. */
export function isAutoLoginSession(token: { email?: string | null; backendAccessToken?: unknown }): boolean {
  if (token.email?.toLowerCase() !== autoLoginAccount()?.email) return false;
  const jwt = token.backendAccessToken;
  if (typeof jwt !== "string") return false;
  try {
    const { exp } = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
    return typeof exp !== "number" || exp * 1000 > Date.now();
  } catch {
    return false;
  }
}
