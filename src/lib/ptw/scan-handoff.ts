// Photos of a paper permit carried from one New Permit screen to another
// without uploading them again: the standard wizard's "Scan paper permit"
// hands a JSL Hisar paper to the JSL form of that plant (/ptw/new?plantId=…&scan=1),
// which reads it straight away. Kept in memory only, so it survives a
// client-side navigation and nothing else; it expires after a few minutes.

const TTL_MS = 5 * 60_000;
let pending: { plantId: string; files: File[]; at: number } | null = null;

export function handOffScanFiles(plantId: string, files: File[]): void {
  pending = files.length ? { plantId, files: [...files], at: Date.now() } : null;
}

/** The files handed to `plantId`, once: a second call returns null. */
export function takeScanFiles(plantId: string, now: number = Date.now()): File[] | null {
  const p = pending;
  if (!p || p.plantId !== plantId) return null;
  pending = null;
  return now - p.at <= TTL_MS ? p.files : null;
}
