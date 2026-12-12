"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { safeCallbackPath } from "./callback-path";

// Shown in place of the login form when auto login is on. The account is chosen
// on the server; nothing about it is sent from here.
export function AutoLogin() {
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  const start = useCallback(async () => {
    setFailed(false);
    try {
      const res = await signIn("auto-login", { redirect: false });
      if (!res?.ok || res.error) {
        setFailed(true);
        return;
      }
      // Full load, so the server renders the next page with the new session.
      window.location.replace(safeCallbackPath() ?? "/inbox");
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      {failed ? (
        <div role="alert" className="space-y-4 text-center">
          <p className="text-sm text-slate-600">SafeOps360 couldn&apos;t be opened. Please try again.</p>
          <Button onClick={() => void start()}>Try again</Button>
        </div>
      ) : (
        <div role="status" className="flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="size-4 animate-spin" /> Opening SafeOps360…
        </div>
      )}
    </div>
  );
}
