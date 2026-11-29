# SafeOps Vision — privacy notice TEMPLATE (CCTV safety analytics)

> **This is a template, not legal advice.** It is drafted to align with India's Digital Personal Data Protection Act, 2023 (DPDP Act) and the rules made under it. The client's legal team must review and adapt it, and approve it before use.
>
> - Placeholders are in `[square brackets]`.
> - Settings marked *(configurable)* must match what the deployment actually uses: check VisionSettings / VisionPlantSettings before publishing.
> - Do not publish a statement that the configuration does not make true.
> - Local language versions are required wherever the workforce does not read English.
> - The notice must be available at the time, and in the place, where cameras are in use.

There are three parts:
- **A**: short signage for the camera zones;
- **B**: the full notice for workers, contractors and visitors;
- **C**: the deployer's checklist.

---

## A. Site signage (short form)

Place at every entrance to a monitored area, at eye level, in English and `[local language(s)]`.

> **CCTV SAFETY MONITORING IN THIS AREA**
>
> Cameras in this area are analysed automatically to spot safety hazards: missing PPE, people in restricted or vehicle zones, blocked exits, smoke.
>
> **Faces are blurred on site before any image is stored or sent. There is no face recognition and no biometric identification.**
>
> Findings are reviewed by the safety team and recorded as safety observations. They are used to fix hazards.
>
> This system **supports, and does not replace**, fire alarms, emergency systems or emergency response. In an emergency, follow the site emergency procedure.
>
> **Data fiduciary:** `[Company legal name]`. Full notice: `[intranet link / QR code / where the printed notice is kept]`. Questions or complaints: `[Grievance Officer name, phone, email]`.

---

## B. Notice to workers, contractors and visitors

**`[Company legal name]` — notice on CCTV safety analytics ("SafeOps Vision")**
- Effective from: `[date]`
- Version: `[n]`

### 1. Who we are

`[Company legal name]`, `[registered address]`, is the **Data Fiduciary** for the personal data described here. `[If a Data Protection Officer or Consent Manager is appointed, give details.]` Our software provider processes the data on our instructions as a **Data Processor**, under a written contract.

### 2. What this system does

Some of our CCTV cameras at `[plant / site name(s)]` are connected to a safety analytics system. It looks for specific unsafe acts and conditions, for example:
- a safety helmet or hi-vis vest not worn where required;
- a person in a restricted zone, or too close to a moving vehicle;
- an emergency exit blocked;
- hot work without a permit;
- entry into a machine guard area without a lockout;
- a person down;
- smoke or flame.

The list in use at your site is `[link / annex]`.

When it sees one, it records a **camera finding**. A member of the safety team reviews the finding and either:
- records it as a **safety observation**, so the hazard can be corrected, or
- rejects it with a reason.

`[If auto-promotion is enabled for any rule:]` For a small number of rules that have proven reliable at a specific camera, findings may be recorded as observations automatically. A sample is still checked by a person.

### 3. What personal data is processed

- **Blurred images and short clips** around the moment of a finding (a few seconds before and after). **Faces are blurred on the camera gateway at the site, before anything is stored or leaves the site.** `[If full-body blur is enabled for some areas, say which.]`
- **Detection metadata:** the camera, zone, time, type of finding, the system's confidence, and a temporary track number. The track number only tells the system that the same person is still in view; it is **not linked to your identity** and is not compared across cameras.
- **Review records:** who reviewed a finding, their decision and any notes. This applies to the reviewing staff.
- **Access records:** every time anyone views or downloads an image or clip, this is logged (who, when).

**We do not:**
- use face recognition;
- create face templates or other biometric data;
- identify you from the images automatically;
- track you across cameras or over time;
- record audio.

**Naming a person.** `[Choose one:]`
- `[Person attribution is OFF: the safety observation created from a camera finding does not name anyone.]`
- `[Person attribution is ON: a reviewer who personally knows who was involved may name them on the safety observation, as they would for an observation made in person. The camera system never does this itself.]`

### 4. Why, and on what basis

**Purposes:**
- workplace health and safety;
- preventing injury and loss of life;
- correcting hazards;
- meeting our safety obligations under `[Factories Act, 1948 / OSH Code, 2020 / applicable State rules / sector regulations]`.

**Legal basis:**
- `[Legal team to confirm:]` legitimate uses under **Section 7 of the DPDP Act**, in particular:
  - for the purposes of employment and safeguarding the employer from loss or liability (Section 7(i)), and
  - compliance with law (Section 7(c) / (d), as applicable);
- `[and/or consent where legal advice requires it, e.g. for visitors]`.

**Limits:**
- Images are **not** used for attendance, productivity measurement or performance rating. `[Confirm.]`
- Images are **not** used for disciplinary action except as a safety observation reviewed under our normal safety process. `[Confirm / adapt to the client's policy.]`

### 5. Who can see the data

Access is limited by role and by plant:
- safety officers, supervisors and HSE managers for their own plant;
- `[corporate HSE]`;
- system administrators.

Only staff holding a specific permission can open clips, and every view is logged. Downloading clips is `[switched off / allowed only to named roles]` *(configurable)*.

Data is shared with:
- our software provider and hosting provider, as Data Processors;
- authorities when the law requires it.

Data is **not** sold, and **not** used to train AI models. `[If dataset export for model improvement is enabled: describe it, its safeguards, and the basis; otherwise state "dataset export is switched off".]` *(configurable)*

`[If an optional AI enrichment service is switched on:]` For some findings, a blurred still frame may be sent to `[provider / region]` to help describe the finding. This is **switched off by default**, and is never used at air-gapped sites. *(configurable)*

### 6. Where it is stored and for how long

- **Storage location:** `[on-premise at the site / cloud region: e.g. India — confirm data residency]`.
- **Retention** *(configurable; defaults shown)*:
  - images and clips of findings recorded as safety observations: `[365]` days;
  - images and clips of rejected findings: `[30]` days;
  - detection metadata of rejected findings: `[180]` days.
- **Holds:** images linked to an open corrective action (CAPA) or an incident investigation are kept until that record closes.
- **Deletion:** after the retention period, the image files are deleted automatically. A minimal record that the file existed, with no image, is kept for audit.
- The underlying CCTV recordings are kept under `[the site's existing CCTV policy]`, which is separate from this system.

### 7. How it is protected

- Faces are blurred on site.
- Camera passwords never leave the site gateway.
- Data is encrypted in transit.
- Access is by role and plant.
- Image links expire within 5 minutes.
- Every view is logged.
- Review and access records cannot be altered.

`[Add the client's ISMS / certification references.]`

### 8. Your rights

Under the DPDP Act you may:
- ask what personal data about you is processed and with whom it is shared;
- ask for correction or erasure, where the law allows. Some records must be kept for safety, legal or investigation reasons, and we will tell you if that applies;
- nominate someone to exercise your rights if you die or become incapable;
- raise a grievance with us, and if you are not satisfied, complain to the **Data Protection Board of India**.

Because faces are blurred and the system does not identify people, we may need details from you (date, time, place) to find any record that relates to you.

**Grievance Officer:**
- name: `[name]`
- phone: `[phone]`
- email: `[email]`
- address: `[address]`
- we will respond within `[period required by the DPDP Rules / internal SLA]`.

### 9. Safety, not surveillance

This system exists to find hazards and fix them. It supplements, and **does not replace**, fire detection systems, emergency alarms or the site's emergency response. If you see a hazard, report it as you normally would.

### 10. Changes

We will update this notice if the system, the rules in use or the retention periods change. The current version is always at `[location]`.

---

## C. Deployer's checklist (remove before publishing)

| Check | Where to verify |
|---|---|
| Face blur is on, on every gateway; full-body blur areas listed if used | Gateway config (`privacy.faceBlur`), camera/zone `fullBodyBlur` |
| Person attribution statement matches the setting | VisionSettings `personAttributionEnabled` |
| Clip download statement matches | VisionSettings `clipDownloadAllowed` + who holds `VISION_CLIP.DOWNLOAD` |
| Retention numbers match | VisionSettings / VisionPlantSettings `retentionDays*` |
| Enrichment statement matches (off by default; never when air-gapped) | VisionSettings / VisionPlantSettings `enrichmentEnabled`, deployment `AIRGAPPED` |
| Dataset export statement matches | VisionSettings `datasetExportEnabled` |
| Auto-promotion statement matches | Rule Performance screen (bindings in state ON) |
| Signage posted at every monitored area, in local languages | Site walk |
| The notice text is stored in VisionSettings `privacyNoticeText` for the in-app view | Privacy & Retention settings |
| Legal review recorded: name, date, version | `[client's records]` |
