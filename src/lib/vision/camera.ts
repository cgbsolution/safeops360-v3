// Camera form validation. Pure. Mirrors the server and the DB CHECK on
// VisionCamera.streamUriRef, which rejects anything shaped like
// `scheme://user@host` — camera credentials never leave the gateway; the
// server stores only an opaque reference the gateway resolves locally.

import type { CameraInput } from "./types";

export const CREDENTIAL_URI = /^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i;

export function validateCameraInput(c: Partial<CameraInput>): string[] {
  const issues: string[] = [];
  if (!c.name?.trim()) issues.push("Give the camera a name.");
  if (!c.gatewayId) issues.push("Choose the gateway that reads this camera.");
  if (!c.areaId) issues.push("Choose the area the camera covers.");
  const ref = c.streamUriRef?.trim() ?? "";
  if (!ref) issues.push("Enter the stream reference configured on the gateway.");
  else if (CREDENTIAL_URI.test(ref))
    issues.push("The stream reference contains credentials. Store the RTSP URL and its login on the gateway, and enter only its reference name here.");
  const fps = Number(c.sampleFps);
  if (!Number.isFinite(fps) || fps < 1 || fps > 10) issues.push("Sample rate must be between 1 and 10 frames per second.");
  return issues;
}
