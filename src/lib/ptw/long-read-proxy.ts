// A POST to the backend that may take up to ~110 s: reading a paper permit with the AI
// (two reads of the photos, 15–25 s each, sometimes more, plus one retry when the AI
// service is busy). The catch-all proxy (api/[...path]) gives every call 26 s, which cut
// long reads off with an error, so each such call has its own route that uses this, and
// vercel.json allows that function 120 s. Everything else about the call is the same as
// the catch-all: a fresh backend token, the active plant, the face-blur flag.
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { mintBackendToken } from "@/lib/backend-token";
import { backendFetch } from "@/lib/backend-fetch";
import { backendCandidates } from "@/lib/backend-hosts";

const DEADLINE_MS = 110_000;

/** Forwards the request to `backendPath` (with the request's query string). */
export async function proxyLongRead(
  req: NextRequest, backendPath: string, what: string,
  timeoutMessage = "Reading the permit took too long. Try again, or type it in from the paper.",
): Promise<NextResponse> {
  const base = backendCandidates()[0];
  if (!base) {
    return NextResponse.json({ detail: "BACKEND_URL is not configured for this deployment." }, { status: 503 });
  }
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; role?: string; backendAccessToken?: string } | undefined;
  const token = (user?.id ? await mintBackendToken(user.id, user.role ?? "WORKER") : null) ?? user?.backendAccessToken;

  const headers: Record<string, string> = { "content-type": req.headers.get("content-type") ?? "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  for (const h of ["x-forwarded-for", "x-face-blur"]) {
    const v = req.headers.get(h);
    if (v) headers[h] = v;
  }
  const activePlant = req.cookies.get("safeops_active_plant")?.value;
  if (activePlant) headers["x-active-plant"] = activePlant;

  try {
    const res = await backendFetch(`${base}${backendPath}${req.nextUrl.search}`, {
      method: "POST", headers, body: await req.text(), cache: "no-store", timeoutMs: DEADLINE_MS,
    });
    return new NextResponse(await res.text(), {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json" },
    });
  } catch (err: any) {
    const timedOut = err?.name === "AbortError" || err?.code === "AbortError";
    // eslint-disable-next-line no-console
    console.error(`[${what} proxy] upstream failed`, { message: err?.message, timedOut });
    return NextResponse.json(
      { detail: timedOut ? timeoutMessage : "Could not reach the server. Check the connection and try again." },
      { status: timedOut ? 504 : 502 }
    );
  }
}
