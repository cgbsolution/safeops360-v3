import { autoLoginAccount } from "@/lib/auth/auto-login";
import { AutoLogin } from "./auto-login";
import { LoginForm } from "./login-form";

// Read the auto-login setting per request, not once at build time.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return autoLoginAccount() ? <AutoLogin /> : <LoginForm />;
}
