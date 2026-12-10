// HAZOP "Suggest deviations": one AI call that drafts worksheet rows for a node,
// often 20-40 s. The catch-all proxy (api/[...path]) cuts every call off at 26 s
// ("Backend timed out"), so this call has its own route with the 120 s that
// vercel.json allows it (see lib/ptw/long-read-proxy.ts).
import type { NextRequest } from "next/server";
import { proxyLongRead } from "@/lib/ptw/long-read-proxy";

export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyLongRead(
    req, `/api/pha/nodes/${encodeURIComponent(id)}/ai-suggest`, "pha ai-suggest",
    "Drafting deviations took too long. Try again in a minute.",
  );
}
