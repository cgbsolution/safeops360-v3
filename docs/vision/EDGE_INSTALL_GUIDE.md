# SafeOps Vision Edge Gateway: installation guide

This guide is for the person setting up a SafeOps Vision gateway at a plant. It covers what the
gateway is, the hardware it needs, how to install and enrol it, how to add cameras, how to size it,
and how to run it day to day.

## Contents

1. [What the gateway is](#1-what-the-gateway-is)
2. [Requirements](#2-requirements)
3. [Install](#3-install)
4. [Enrol](#4-enrol)
5. [Add cameras](#5-add-cameras)
6. [Sizing: measure it with the bench tool](#6-sizing-measure-it-with-the-bench-tool)
7. [Operations](#7-operations)
8. [Hardening checklist](#8-hardening-checklist)

## 1. What the gateway is

A gateway is a single Docker container running the **SafeOps Vision Edge Agent** on a machine on
the camera network. It does five things:

- reads the RTSP streams of up to N cameras (see section 6 for N);
- detects people, vehicles and objects, and evaluates the zones and rules published from
  SafeOps360;
- **blurs faces on site, before anything is written to disk or sent**;
- sends events and blurred evidence to the SafeOps360 API over outbound HTTPS;
- keeps working when the API or the internet is down, queueing locally (store-and-forward) and
  sending everything once connectivity returns.

The gateway needs **no inbound ports**.

## 2. Requirements

| Item | Requirement |
|---|---|
| Host | x86-64 Linux with Docker Engine 24+ and Compose v2. Windows 11 with Docker Desktop (WSL2) works for pilots. |
| CPU / GPU | CPU-only works for a few streams. For more, use an NVIDIA GPU with driver ≥ 580, CUDA 13, and the NVIDIA Container Toolkit. Size it with section 6. |
| RAM | 8 GB minimum; plus about 25 MB per camera for the 20 s clip ring buffer at 1280 px. |
| Disk | 20 GB minimum for the data volume. The store-and-forward queue is capped by `queueMaxMb` (default 2 GB). |
| Network to cameras | RTSP (TCP 554 or the camera's port). ONVIF HTTP (80) only if you use `--onvif` or native events. Multicast UDP 3702 only for `discover`. |
| Network to SafeOps360 | Outbound HTTPS to the **backend URL** (not the web app URL). Optional certificate pinning. |
| Licence | The platform's signed offline licence file (`licence.lic`). |
| Images | `safeops-edge-agent:<version>-cpu` or `-cuda`, from your private registry. Weights are baked in, so no internet access is needed at the site. |

## 3. Install

```bash
mkdir -p /opt/safeops-edge && cd /opt/safeops-edge
# copy docker-compose.edge.yml from the release bundle, then:
mkdir license && cp /path/to/licence.lic license/licence.lic
cat > .env <<'EOF'
REGISTRY=registry.example.com/safeops
TAG=1.0.0
IMAGE_VARIANT=cpu            # or cuda (then uncomment the deploy: block in the compose file)
# EDGE_AGENT_PIN_SHA256=<sha256 of the SafeOps360 server certificate>
EOF
docker compose -f docker-compose.edge.yml pull
docker compose -f docker-compose.edge.yml run --rm edge-agent license    # prints the licence state
```

**Air-gapped sites.** Move the image with `docker save` and `docker load`. The weights are inside
the image (`BAKE_MODELS=1`, the default) and are verified by SHA-256 when they load. A site-supplied
PPE model is installed from a file (see section 5.4).

To confirm, before go-live, that the gateway needs no download:

```bash
docker run --rm --network none <image> models verify
```

Every baked model must print `OK`.

**Building the image yourself.** Run `scripts/build_image.sh` in `safeops_360_bakend/edge-agent`.
It builds only and never pushes. See `edge-agent/README.md` for details.

## 4. Enrol

1. In SafeOps360, open **SafeOps Vision → Gateways → Register gateway**. Copy the enrolment code
   (`VEC-…`). It is single-use and valid for 24 h.
2. On the gateway, run:
   ```bash
   docker compose -f docker-compose.edge.yml run --rm edge-agent enrol --api https://<backend-host> --code VEC-XXXX-XXXX-XXXX
   ```
   The device token is stored in the `edge-secrets` volume with 0600 permissions. The `secrets`
   directory is 0700, uid 10001.
3. Start the agent:
   ```bash
   docker compose -f docker-compose.edge.yml up -d
   ```
   Within about a minute, the gateway should show **ONLINE** in SafeOps360.

| Task | How |
|---|---|
| Revoke | **Gateways → Revoke** in SafeOps360. The token stops working on the next request. To bring the gateway back, re-enrol with a new code: `enrol --force …`. |
| Rotate the token | **Gateways → Rotate token**. The agent swaps the token on its next heartbeat; you don't need to do anything on site. |

## 5. Add cameras

### 5.1 Find the camera

Run discovery on the camera LAN:

```bash
docker compose -f docker-compose.edge.yml run --rm --network host edge-agent discover
```

### 5.2 Store the stream on the gateway

The stream is stored under an opaque reference, for example `bay4-north`. The same reference is
entered in SafeOps360; the server never sees the URL or the credentials.

Use either form:

```bash
# direct RTSP URL
docker compose -f docker-compose.edge.yml run --rm edge-agent streams add --ref bay4-north \
    --url 'rtsp://viewer:<password>@10.0.4.21:554/Streaming/Channels/102'
# or resolve it with ONVIF (GetProfiles/GetStreamUri, WS-Security digest)
docker compose -f docker-compose.edge.yml run --rm edge-agent streams add --ref bay4-north \
    --onvif 10.0.4.21 --username viewer --password '<password>' --profile 1
docker compose -f docker-compose.edge.yml run --rm edge-agent streams list   # credentials masked
```

**Use a sub-stream.** For example 1280×720 at 10–15 fps rather than 4K. Detection runs at
`sampleFps` (default 3) anyway, and decoding a sub-stream costs much less than decoding the main
stream.

**Use a read-only "viewer" account** on the camera, not admin.

### 5.3 Configure the camera in SafeOps360

1. In **SafeOps Vision → Cameras**, create the camera with the same `streamRef`. Then request a
   snapshot: the gateway returns a **blurred** frame.
2. Draw zones in the **Zone Editor**. For proximity rules, set the two-point distance calibration:
   two points on the floor a known distance apart, at the depth where people and vehicles meet.
3. **Bind rules** and **Publish config.** The gateway applies the new version atomically within
   `configPollSec` (300 s), or at once on the next heartbeat.
4. Check that the camera is online, `fps` is close to `sampleFps`, and `framesProcessed` is rising.
   You can see this in **Gateways** or with
   `docker compose -f docker-compose.edge.yml run --rm edge-agent status`.

### 5.4 PPE rules

No PPE model ships with the product (licence review: `MODEL_LICENSES.md`). Until one is installed,
these rules show **unavailable** and never fire:

- helmet
- vest
- harness
- phone
- smoke/fire
- hot-work flame

To install a site-supplied model whose code, weights and training-data licences have been
reviewed:

```bash
docker compose -f docker-compose.edge.yml run --rm -v $PWD/ppe:/in:ro edge-agent models install \
   --file /in/site_ppe.onnx --role ppe --classes head:no_helmet,helmet,vest,no_vest \
   --license "Apache-2.0 code; weights+data owned by <client>, reviewed by <name> <date>"
docker compose -f docker-compose.edge.yml restart edge-agent
```

### 5.5 NVR / camera native analytics (optional)

Set the camera's `nativeEvents` to `{"kind": "HIKVISION_ISAPI" | "ONVIF_PULLPOINT", "endpoint":
"http://<nvr>", "channel": 3}` and bind `NVR_NATIVE_EVENT` to the camera. The NVR credentials
come from the gateway stream table: set `credentialsRef` to a stored ref; it defaults to the
camera's own `streamRef`.

## 6. Sizing: measure it with the bench tool

**Do not size from guesses.** Run the bench on the candidate hardware, with the image and model
you will deploy:

```bash
docker compose -f docker-compose.edge.yml run --rm edge-agent bench --find-max --fps 3 --duration 20
docker compose -f docker-compose.edge.yml run --rm edge-agent bench --streams 8 --fps 3 --decode --source-fps 15 --json /data/bench.json
```

### What the bench measures

For N synthetic 1280×720 streams at F fps, the bench runs the real pipeline:

- the shared batching ONNX detector (the base model, plus the PPE model if one is installed);
- the tracker;
- six rule bindings per camera;
- the JPEG ring buffer.

`--decode` also decodes a VP8 stream at `--source-fps` per camera, to account for full-rate stream
decoding. Real H.264 sub-streams cost a similar order of magnitude; confirm on site with one real
camera. A trial is **sustainable** when every stream achieves at least 95% of F.

### The method

1. Run `--find-max` at your planned `sampleFps` (3 is the default and the recommendation). Use
   `--decode --source-fps <camera fps>`.
2. **Plan for at most 70% of the sustainable count.** The margin covers evidence encoding (blur
   plus a VP8 clip per episode, about 1–2 s of one core each), bursts, and the heartbeat and
   uplink.
3. If the count is too low, try these in order:
   1. Use `yolox_tiny` instead of `yolox_s` on CPU (`EDGE_AGENT_BASE_MODEL`).
   2. Lower `sampleFps` on low-risk cameras.
   3. Use camera sub-streams.
   4. Add a GPU gateway (the CUDA image).
4. Repeat the bench whenever the model set changes (for example, when a PPE model is added: it is
   a second network per frame).

### Measured numbers: dev laptop (NOT a production reference)

> Measured on 2026-11-30 on a **developer laptop**: Intel Core i5-10310U (4 cores / 8 threads,
> 1.7 GHz base, 15 W mobile part), 16 GB RAM, Intel UHD graphics (no CUDA), Windows 11, running
> from source on Python 3.12 / ONNX Runtime 1.32 CPU provider. A real gateway (desktop or server
> CPU, or an NVIDIA GPU) will be substantially faster. These numbers show the method, **not** a
> sizing promise.

Command: `python -m edge_agent bench --find-max --duration 15 --model <key> [--fps F] [--decode --source-fps 15]`.
Setup: 1280×720 synthetic frames, 6 synthetic tracks per frame, and six rule bindings per camera.

| Base model | Sample fps | Stream decode | **Sustainable streams** | Inference alone, 1 stream (p95) | At the max: detect incl. queue (mean / p95) | Track / rules p95 | Inference utilisation | CPU |
|---|---|---|---|---|---|---|---|---|
| yolox_tiny (CPU default) | 3 | no | **3** | 102 ms | 245 / 326 ms | 3.1 / 8.6 ms | 0.71 | 90% |
| yolox_tiny | 3 | VP8 1280×720 @ 15 fps per stream | **2** | 106 ms | 187 / 337 ms | 2.7 / 4.6 ms | 0.52 | 90% |
| yolox_tiny | 1 | no | **14** | 75 ms | 698 / 1033 ms | 2.7 / 14.2 ms | 0.91 | 81% |
| yolox_nano | 3 | no | **10** | 56 ms | 210 / 315 ms | 2.3 / 13.1 ms | 0.74 | 81% |
| yolox_s (GPU default) | 3 | no | **1** | 304 ms | 245 / 304 ms | 2.7 / 1.2 ms | 0.68 | 78% |

Raw trials (streams → minimum fps achieved), at 3 fps unless noted. A trial needs at least 2.85 fps
at 3 fps, or 0.95 at 1 fps.

| Model | Trials | Result |
|---|---|---|
| tiny | 1 → 3.04, 2 → 3.02, 3 → 2.99, 4 → 1.32 | 3 |
| tiny + decode | 1 → 3.05, 2 → 3.03, 3 → 2.39, 4 → 1.58 | 2 |
| tiny, 1 fps | 8 → 1.03, 12 → 1.01, 14 → 0.99, 15 → 0.84, 16 → 0.79 | 14 |
| nano | 8 → 2.90, 10 → 2.99, 11 → 2.35, 12 → 2.48, 16 → 2.09 | 10 |
| s | 1 → 3.02, 2 → 1.92 | 1 |

What this shows:

- **The detector dominates.** Tracking and rules cost a few milliseconds per frame, against 50–300 ms
  for inference.
- **Full-rate stream decoding is a real cost on a CPU box.** It took one of the three tiny streams,
  so it must be included in sizing (`--decode`).
- **Accuracy versus throughput on CPU:** nano gives about 3× the streams of tiny, and tiny about 3×
  those of yolox_s. Pick the smallest model that passes acceptance on the client's own footage
  (replay harness).
- **Applying the 70% rule** on this laptop: about 2 cameras at 3 fps with yolox_tiny, or about
  7 with yolox_nano.

**A production gateway must be benched with the same command on its own hardware.** On a GPU
gateway, run the CUDA image: inference moves to the GPU and batches across streams, so the CPU
mostly decodes.

## 7. Operations

### Monitoring

- **Health in SafeOps360:** the heartbeat every 60 s shows agent, config and model versions,
  per-camera status, queue depth and licence state.
- **On the gateway:** `docker compose … run --rm edge-agent status` prints `health.json`. That
  includes the last uplink error, blur failures, evicted evidence, dead letters and native-event
  adapter state.
- **Container health:** the container HEALTHCHECK passes while the agent writes its health file
  (every 30 s).

### Offline behaviour

- Detection continues on the cached config.
- Events and evidence queue in SQLite. Above `queueMaxMb` the **oldest evidence** is evicted;
  **event metadata is never evicted**.
- Everything is delivered once the API is reachable. The idempotency key prevents duplicates.

### Licence states

| State | Behaviour |
|---|---|
| GRACE | runs normally; the state is shown |
| EXPIRED_LOCKED, INVALID, MISSING | **detection never stops.** Only the heartbeat and PERSON_DOWN / SMOKE_FIRE events are uplinked. Everything else is held locally until a valid licence file is placed in `./license/` (it is picked up within an hour, or immediately on restart). |

### Upgrades

```bash
docker compose -f docker-compose.edge.yml pull && docker compose -f docker-compose.edge.yml up -d
```

Volumes (queue, config, secrets, models) are kept. Stopping the agent closes open episodes and
flushes the queue (stop grace period: 60 s).

### Backups

The `edge-secrets` volume holds the device token, the gateway key and the encrypted stream table.
Losing it means you must re-enrol and re-enter the streams. It is not needed for anything else.

## 8. Hardening checklist

- [ ] Image pulled from the private registry, tag pinned, not `latest`.
- [ ] `licence.lic` present; `edge-agent license` shows ACTIVE.
- [ ] Camera accounts are read-only "viewer" users.
- [ ] Gateway firewall: no inbound rules; outbound only to the cameras and the SafeOps360 backend.
- [ ] TLS pin set (`EDGE_AGENT_PIN_SHA256`) for cloud deployments; `pin-only` only for self-signed
      on-prem servers.
- [ ] Bench run on the actual hardware; camera count at most 70% of the sustainable count.
- [ ] Privacy notice posted at the site (`PRIVACY_NOTICE_TEMPLATE.md`, legal-reviewed).
