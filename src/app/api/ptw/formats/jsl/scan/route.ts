// Reading a filled-in paper JSL permit: two AI reads of the photos that take 15–25 s,
// sometimes more. Has its own route so it gets the 120 s vercel.json allows it, not the
// catch-all's 26 s (see lib/ptw/long-read-proxy.ts).
import type { NextRequest } from "next/server";
import { proxyLongRead } from "@/lib/ptw/long-read-proxy";

export const maxDuration = 120;

export function POST(req: NextRequest) {
  return proxyLongRead(req, "/api/ptw/formats/jsl/scan", "jsl scan");
}
