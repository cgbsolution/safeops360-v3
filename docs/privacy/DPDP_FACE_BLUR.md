# DPDP: faces are blurred before a photo is stored or read by the AI

**Rule.** Whenever an image that contains a human face is uploaded, by a person or by an AI bot, every face is
blurred before the image is stored. The portal applies the same rule before a photo reaches an AI model.

Status: built on 2026-12-04. Not yet deployed (see "Before deploying").

## How it is enforced

There are three layers. The first one does the blurring; the second and third make it impossible to skip by accident.

1. **Blur on the device (browser).** `src/lib/privacy/face-blur.ts` → `protectPhoto(file)`.
   - Faces are found with **YuNet 2023mar** in onnxruntime-web, from `/vendor/yunet` and `/vendor/ort`. These are
     the same model and settings as the SafeOps Vision edge gateways: score 0.55, NMS 0.3, a 30 % margin, and the
     whole frame plus overlapping 640 px tiles so that distant faces are found too.
   - Each face is pixelated to at most 8×8 blocks and then blurred. This is irreversible.
   - The picture is re-encoded at no more than 2560 px. JPEG stays JPEG and PNG stays PNG. This also removes the
     camera's EXIF block (GPS, device and owner). Forms that need GPS or the time taken read them from the
     original first.
   - **Fail closed.** If the photo can't be opened (for example HEIC or TIFF in Chrome), or the face model can't
     load, `protectPhoto` throws a `FaceBlurError` with a plain message, and nothing is uploaded.
   - Each picked file is blurred once (memoised). A file that is already blurred passes straight through.
     PDFs, videos, SVG drawings and other documents pass through unchanged (see "Open items").

2. **Server gate on every upload.** `safeops_360_bakend/app/core/face_blur.py`.
   - The browser sends `x-face-blur: yunet-2023mar` (`FACE_BLUR_HEADERS`) on the request that starts a photo
     upload. Both proxies forward it: `app/api/[...path]` and `lib/copilot-proxy.ts`.
   - `FaceBlurMiddleware` reads the header into a request-scoped context.
   - `require_face_blur(path, mime)` returns **422** "…Refresh the page and add the photo again" for any image that
     arrives without the header. The image is recognised by extension or by MIME type.
   - Every one of the 17 routes that signs an upload calls it first, and so do the chunked-upload init and complete
     routes and the PTW layout upload.
   - `storage.create_signed_upload_url` and `storage.upload_object` check again as a backstop.
   - SafeOps Vision passes its own proof (`face_blur=` the evidence's `blurModelVersion`, backed by the database
     check `blurApplied = true`).
   - The result: a browser tab still running an older build cannot store an unblurred photo. The user is told to
     refresh.

3. **AI endpoints.** A photo reaches a model only with the header:
   - Copilot chat (`copilot/photos.validate_photos`);
   - both paper-permit scanners (`ptw_scan.decode_files`);
   - Guided Capture's AI hazard suggestion;
   - Snap & Report analyse and refine.

   The four photo prompts (Copilot, Snap & Report, Guided Capture, Vision) say that faces are blurred. The model
   must not report a blurred face as a defect, or claim that eye or face protection is missing when it can't be seen.

## Coverage: every place a photo can enter

| Where | How the photo arrives | Blurred in browser | Server check |
|---|---|---|---|
| Observations: new form, gallery, workflow action evidence | `components/observations/upload-helper.ts`, `multi-file-upload.tsx` | yes | `observations.py` |
| Snap & Report | `snap-report.tsx` (preview, AI read and upload all use the blurred copy) | yes | `observations.py` + `observation_reporting.py` (AI) |
| Near Miss: form, gallery, CAPA evidence | `components/near-miss/upload-helper.ts` | yes | `near_miss.py` |
| Incidents: form photos, attachments | `incident-form.tsx`, `components/incidents/multi-file-upload.tsx` | yes | `incidents.py` |
| PTW: lifecycle evidence, accept/close/isolation photos, scanned source permits | `components/ptw/evidence-capture.tsx` | yes | `ptw_lifecycle.py` |
| PTW paper-permit scan (Control Center, JSL format), read by AI | `scan-permit-dialog.tsx` `encodeForScan` | yes | `ptw_scan.decode_files` |
| PTW plant layout image | `ptw/impairments/zone-setup.tsx` (SVG passes as a drawing) | yes | `ptw_ops.py` |
| Guided Field Capture: photos, offline queue, AI suggestion | `capture/wizard.tsx`, `capture/upload.ts` `mediaBytes`, `lib/capture/chunk-upload.ts` | yes, at capture; a photo queued before this release is blurred again at upload | `capture.py` (signed, chunked init and complete, AI) |
| Copilot photos (AI bot), then attached to the form | `lib/copilot-photos.ts` | yes | `copilot/photos.py` |
| Shared evidence attachments (ERM, BCM, Kaizen and others) | `components/evidence/EvidenceAttachment.tsx` | yes | `attachments.py` |
| Kaizen before/after | `kaizen/[id]/before-after.tsx` | yes | `attachments.py` |
| ERM risk and control attachments | `components/erm/*-attachments.tsx` | yes | `erm_attachments.py` |
| MOC attachments | `moc/[id]/moc-attachments.tsx` | yes | `moc.py` |
| Audits (CAMS): checkpoint photos and the annotated copy | `cams/audits/upload-photo.ts`; conduct screen blurs before the annotator opens | yes | `audit_compliance.py` |
| Fire inspections (portal and QR field page) | `components/fire/inspection-form.tsx` | yes | `fire_safety.py` |
| Knowledge Bank documents | `lib/knowledge-bank/api.ts` | yes | `knowledge_bank.py` |
| PSSR/PSI documents, chemical register SDS | `lib/pssr-psi/api.ts` | yes | `psi.py` |
| Contractor documents (HSE and the contractor's link) | `components/csm/document-upload.tsx` | yes | `csm.py`, `csm_portal.py` |
| Supplier portal evidence (external link) | `(external)/supplier/[token]/portal-view.tsx` | yes | `supplier_portal.py` |
| SafeOps Vision: CCTV keyframes and clips | edge gateway (`edge_agent/privacy.py`) | on site | `vision/evidence.py` + DB check |
| SafeOps Vision: "Analyse a video" | `lib/vision/video-browser.ts` | yes | `vision/patrol.py` |

These have no photo upload:

- signatures (drawn, not photos);
- CSV imports (EPC workers, man-hours);
- the licence file;
- EPC worker, induction and gate-pass photo fields, which take a link only and have no upload screen.

If an upload is built for any of these, it must use `protectPhoto` and `FACE_BLUR_HEADERS`.

## How it was checked (2026-12-04)

- **Backend.** `tests/test_face_blur.py` has 38 tests:
  - the rule itself;
  - the header reaching async, threadpool and `to_thread` endpoints, with no leak into the next request;
  - both storage backstops;
  - Copilot and the scanners;
  - a static guard that every signing route checks first, and that every server-side image write carries a proof.

  In all, 386 tests pass across the suites this change touches.
- **Frontend.** `src/lib/privacy/photo-rules.test.ts` (in `npm run test:unit`) passes, and `tsc --noEmit` is clean.
- **Real browser.** The bundled `face-blur.ts` ran in headless Chromium with the repo's `/vendor` files:
  - a real face (the public-domain NASA portrait) was found and blurred, in a close-up and as a small, distant face
    in a 3000×2000 photo;
  - the change inside the face box was about 37–40, against 0.4–5.5 elsewhere;
  - afterwards the detector finds no face;
  - EXIF and GPS are removed, PNG stays PNG, PDF and SVG pass through, and HEIC in Chrome is refused with a message;
  - with the face model blocked, the upload is refused;
  - blurring a 2560 px photo takes about 2 s once the model has loaded.

## Open items: decisions for the product owner

1. **Videos** are not blurred. Incident, Near Miss, Observation, Guided Capture and workflow evidence accept
   `video/*`, and a video of a person is the same personal data. The options:
   - refuse video uploads;
   - blur every frame in the browser (slow on site phones, and the sound is dropped);
   - accept video only with a notice and consent.
2. **Images inside PDFs and Office documents** (ID cards in contractor documents, for example) are not blurred.
3. **Photos stored before this release** are still unblurred. This includes signed photo links that the outbound
   integration shares. A one-off backfill would download each stored image, blur it with the same model and
   overwrite it, either from an admin page in the browser or with a backend job that needs onnxruntime. It needs:
   - written approval, because it overwrites evidence;
   - Supabase egress, which is restricted on 2026-12-04 (402, `exceed_egress_quota`).
4. **The server trusts the header.** It does not re-examine pixels: the bytes go from the browser straight to
   storage on a signed URL. A signed-in user who deliberately forges the header with developer tools could still
   store a face. Closing this means either routing photos through the backend or checking them after upload,
   with a face model on the server (new dependencies, more egress).
5. **Detector limits.** YuNet can miss faces in profile, faces smaller than about 10 px, or faces that are heavily
   covered. Other identifiers stay readable: name badges, names on helmets, ID cards and vehicle number plates.
6. **Formats.** Chrome and Edge cannot open HEIC or TIFF, so those photos are now refused with "save as JPG or PNG".
   Before this release they uploaded unchanged. This mainly affects PSI drawings saved as TIFF.
7. **Identity photos.** If a future feature needs a recognisable face (a gate pass, an ID badge), it conflicts with
   "always blur". That needs a separate purpose and consent decision under DPDP before it is built.

## Before deploying

- No database change is needed.
- Deploy the **frontend first**. The old backend ignores the new header, so nothing breaks. Keep the Vercel build on
  `npm run build`: it copies `/vendor/ort`, which is gitignored.
- Then deploy the **backend**, which switches enforcement on. From then on, an open tab still on an older build gets
  the 422 "refresh" message for photos. Documents are not affected.
- A browser downloads the face model and runtime once, about 10 MB, and caches them. The first photo upload on a
  new device takes a few seconds longer.
