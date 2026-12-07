// Reading the closed paper of a JSL paper permit (its closure signatures and ticks) to
// close it: an AI read of the photos, 15–30 s. Has its own route so it gets the 120 s
// vercel.json allows it, not the catch-all's 26 s (see lib/ptw/long-read-proxy.ts).
import type { NextRequest } from "next/server";
import { proxyLongRead } from "@/lib/ptw/long-read-proxy";

export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyLongRead(req, `/api/ptw/${encodeURIComponent(id)}/form/closure-scan`, "jsl closure scan");
}
