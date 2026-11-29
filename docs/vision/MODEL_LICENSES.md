# SafeOps Vision: model and runtime licences (Edge Agent)

Owner: Edge Agent workstream. Last verified: 2026-11-30. This record covers every model and runtime
library in the Edge Agent image (`safeops_360_bakend/edge-agent`), including a SHA-256 for each
weights file. Licences were read from the source repositories and package metadata on that date.

## Policy applied (non-negotiable #5)

- **Not allowed:** Ultralytics packages or weights, any AGPL or GPL code in the shipped image, and
  GPL codec libraries such as libx264 and libx265. Two independent gates enforce this:
  - **At runtime**, `edge_agent/evidence.py` refuses any `libx264*`, `libx265*`, `libxvid*` or
    `libxavs*` encoder, even when the local FFmpeg offers one.
  - **At build time**, `docker/check_image.sh` fails the image build when any GPL codec library is
    present, when PyAV's FFmpeg was configured with `--enable-gpl` or `--enable-nonfree`, or when
    OpenCV's bundled libavcodec was.
- **Allowed:**
  - Permissive licences: MIT, BSD, Apache-2.0, Zlib, CC0.
  - Weak-copyleft libraries (LGPL) that are dynamically linked, unmodified and replaceable. Each is
    marked **[copyleft: LGPL]** below, with the reason it is acceptable to ship.
- The PPE slot accepts a site-supplied model only through `edge-agent models install`. That
  command requires a licence statement, refuses GPL and AGPL text, and refuses ONNX files that
  carry Ultralytics or AGPL metadata.
- No weights are committed to git. `edge-agent models fetch` downloads the pinned URLs into a
  gitignored store and checks each SHA-256. The image bakes the same files, verified the same way.
  The agent re-checks the hash every time it loads a model.

## 1. Models

| Key (`model_id@version`) | Role | Licence of code and weights | Training data | File and SHA-256 | Shipped |
|---|---|---|---|---|---|
| `yolox_s@0.1.1rc0` | base detector (person, vehicle, object). Default on GPU. | **Apache-2.0** (Megvii; the repo `LICENSE` covers the official release assets) | COCO 2017 | `yolox_s.onnx`, 35,858,002 B<br>`c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063` | yes (baked) |
| `yolox_tiny@0.1.1rc0` | base detector. Default on CPU. | **Apache-2.0** | COCO 2017 | `yolox_tiny.onnx`, 20,219,662 B<br>`427cc366d34e27ff7a03e2899b5e3671425c262ea2291f88bb942bc1cc70b0f7` | yes (baked) |
| `yolox_nano@0.1.1rc0` | base detector (optional, weakest) | **Apache-2.0** | COCO 2017 | `yolox_nano.onnx`, 3,659,407 B<br>`c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d` | yes (baked) |
| `yunet@2023mar` | face detector for blurring only (`blurModelVersion` = `yunet-2023mar`) | **MIT**, Copyright (c) 2020 Shiqi Yu (`models/face_detection_yunet/LICENSE` in opencv_zoo) | WIDER FACE (see note 2) | `face_detection_yunet_2023mar.onnx`, 232,589 B<br>`8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` | yes (baked) |

Sources:

- **YOLOX:** https://github.com/Megvii-BaseDetection/YOLOX, official release
  [`0.1.1rc0`](https://github.com/Megvii-BaseDetection/YOLOX/releases/tag/0.1.1rc0). This is the
  original Megvii ONNX export. Preprocessing is BGR 0–255 with a top-left letterbox (pad value 114);
  the output is the raw grid, decoded in `edge_agent/detector.py`.
- **YuNet:** https://github.com/opencv/opencv_zoo, pinned to commit
  `f12e12798e8314f7c074a6656816c048dcc95b7a` (2023-06-06), path
  `models/face_detection_yunet/face_detection_yunet_2023mar.onnx`. The upstream training repo is
  https://github.com/ShiqiYu/libfacedetection.train (BSD-3-Clause).

How COCO classes map to agent classes (`detector.coco_class_map`):

| Agent class | COCO classes |
|---|---|
| `person` | person |
| `vehicle` | car, truck, bus, motorcycle. Forklifts are **not** a COCO class: a forklift is only detected when it happens to look like one of these. |
| `object` | every other COCO class (used by EXIT_BLOCKED) |

A COCO "cell phone" stays `object`. The agent only claims the `phone` class when a model trained
for it is installed.

Notes on training data (for legal review; these are upstream facts, not licence violations):

1. **COCO 2017** annotations are CC BY 4.0. The images are Flickr photos under per-image licences,
   some of them non-commercial. This applies to essentially every open COCO-pretrained detector
   (YOLOX, RT-DETR, DETR). The weights themselves are released under Apache-2.0 by the authors.
2. **WIDER FACE** states "Creative Common License (cc by-nc-nd)" on its site (checked 2026-11-30).
   The YuNet weights are released by their author under MIT. Whether a dataset's NC/ND terms
   carry over to trained weights is legally unsettled. YuNet is used **only** to find faces to blur
   (a privacy safeguard). It does no recognition and stores no embeddings, and every mainstream
   open face detector (RetinaFace, SCRFD, YuNet) is trained on WIDER FACE. **Action for legal:**
   confirm this is acceptable, or require `fullBodyBlur` instead of face blur on sites where it is
   not.

### PPE slot: research outcome (no pre-trained PPE model is shipped)

**Acceptance criteria.** All four had to hold, each verified from a primary source:

1. The code licence is permissive.
2. The weights licence is permissive and allows commercial use, stated explicitly.
3. The training-data licence is permissive, allows commercial use, and the image provenance is clear.
4. The model was not trained with Ultralytics, and is not under Roboflow-hosted, NVIDIA TAO or
   research-only terms.

**Result.** None of the 17 candidates checked passes all four. The agent therefore ships the
**PPE slot plus an installer**:

```
edge-agent models install --file ppe.onnx --role ppe --classes no_helmet,helmet,vest,no_vest \
  --license "<code / weights / training-data licence, reviewed by ... on ...>" [--format yolox|xyxysc|rtdetr]
```

With no PPE model installed, these rules report `UNAVAILABLE` in the heartbeat
`capabilities.rules`, set `capabilities.ppe: false`, and never fire:

- PPE_HELMET_MISSING
- PPE_VEST_MISSING
- WORK_AT_HEIGHT_NO_HARNESS
- PHONE_NEAR_MACHINERY
- SMOKE_FIRE
- HOT_WORK_NO_PERMIT

| # | Candidate (source read) | Code | Weights | Training data | Ultralytics | Verdict |
|---|---|---|---|---|---|---|
| 1 | keremberke/yolov8{n,s,m}-hard-hat-detection (HF card + API; dataset README) | AGPL (Ultralytics) | none stated | Roboflow `hard-hats-fhbh5`, CC BY 4.0, image origin unknown | yes | REJECT: Ultralytics, and the weights have no licence |
| 2 | DunnBC22/yolos-tiny-Hard_Hat_Detection (HF, now 401) | Apache | was Apache-2.0 | same Roboflow data, provenance unclear | no | REJECT: no longer published, and data unclear |
| 3 | KuBaN1900/rtdetr-v2-r50vd-hardhat (HF card, config; Harvard Dataverse doi:10.7910/DVN/7CBGOS) | Apache-2.0 | Apache-2.0 | `anindya64/hardhat` has no licence. It appears to be Xie's Hardhat set (CC0 on Dataverse), but the image provenance is undocumented. | no | REJECT (near-miss): data copy unlicensed, provenance unclear |
| 4 | MarianaMCruz/detr-finetuned-ppe (HF) | Apache | Apache-2.0 | RF100 `construction-safety-gsnvb`: "cc" with the variant unspecified, Roboflow-user images | no | REJECT: data licence unclear |
| 5 | abdullahzunorain/rt-detr-v2-fine-tuned-PPE-Det (HF) | Apache | MIT | 3,200 CCTV frames from one client site, with no release terms | no | REJECT: data rights unstated |
| 6 | Other HF fine-tunes (rf-detr-finetuned-ppe, rfdetr-ppe-detection, ~80 detr-resnet-50-hardhat, ppe-obj-detection, ppe_yolos_model, HelmetDETA, D-FINE) | various | none, or no weights | no dataset stated, or hf-vision/hardhat (no licence), or CPPE-5 ("unknown") | no | REJECT: weights unlicensed or data unclear |
| 7 | Qualcomm GearGuardNet / PPE-Detection (HF card + LICENSE; qualcomm/ai-hub-models manifest) | BSD-3 | **BSD-3** (explicit) | "trained by Qualcomm on a proprietary dataset", provenance undisclosed | not stated | REJECT (near-miss #1): data undisclosed |
| 8 | Intel safety-gear-detector (`worker_safety_mobilenet`) | BSD-3 (archived) | only implied | not documented | no | REJECT |
| 9 | Intel/worker-safety-detection (Geti) | MIT (samples) | no LICENSE in edge-ai-resources | unspecified | no | REJECT |
| 10 | SHWD (njvisionpower) | MIT | MIT (repo) | images "got from google or baidu" plus SCUT-HEAD | no | REJECT: scraped web images |
| 11 | Pictor-PPE | none | none | crowd-sourced and web-mined, no licence | no | REJECT |
| 12 | CHV (ZijianWang-ZW/PPE_detection) | none | none | "from the Internet and open datasets" | YOLOv5 | REJECT |
| 13 | SH17 | none | none | CC BY-NC-SA 4.0 (Pexels scrape, research only) | yes | REJECT |
| 14 | D-Fire + pedbrgs/Fire-Detection | MIT | none stated | third-party images "subject to the terms of their original providers" | YOLOv5 | REJECT |
| 15 | Pyronear yolo11s / rexnet1_0x | AGPL / Apache | AGPL / Apache (classifier only) | pyro-dataset / OpenFire (web search) | yolo: yes | REJECT |
| 16 | Intel/fire-and-smoke-detection | MIT samples | Qwen 2B (VLM, not a detector) | undisclosed | no | REJECT |
| 17 | Google Faster R-CNN Inception-ResNet-V2, Open Images V4 | Apache-2.0 | Apache-2.0 | OI annotations CC BY 4.0; images CC BY 2.0 "no warranties"; only a generic "Helmet" class | no | REJECT as PPE: no vest and no no-helmet class; TF1 |

Roboflow Universe pages return 403 to automated fetches, so their licence labels above come from
HF mirrors. **Ways forward for the owner:**

- Ask Qualcomm for a written data-provenance warranty for GearGuardNet. Its weights are BSD-3 and
  it ships as ONNX: 320×192 input, classes helmet and vest, YOLO-anchor layout. Its format would
  need a small decoder addition.
- Fine-tune an Apache-2.0 detector (YOLOX or RT-DETRv2) on the client's own CCTV under contract,
  using the `dataset/export` COCO feature. Then install it with `models install`.
- Note that criterion 3, read strictly, also catches COCO-pretrained backbones (see note 1). A
  written policy on upstream pretraining data is needed either way.

## 2. Clip codec decision and the FFmpeg builds

**Decision.** Evidence clips are **VP8 in WebM** (`video/webm`), encoded by **libvpx**. libvpx is
BSD-3-Clause and comes with Google's royalty-free patent grant for VP8. The contract accepts
`video/webm` for CLIP.

- **H.264 in MP4** is available on GPU gateways through **NVENC** (`h264_nvenc`, CUDA image only;
  set `EDGE_AGENT_CLIP_ENCODERS=h264_nvenc,libvpx`). NVENC is a hardware encoder; FFmpeg talks to
  it through the MIT nv-codec-headers, and the driver's `libnvidia-encode` is supplied by the host.
- **libopenh264 is not built.** It is BSD-licensed, but Cisco's H.264 patent coverage applies only
  to Cisco-distributed binaries, not to a build made from source. The agent would use it if an
  operator supplies an FFmpeg that has it.
- **libx264 and libx265 (GPL) are never used and are absent from the image.**

**Playback.** WebM VP8 plays in Chrome, Edge and Firefox. Recent Safari releases on macOS and
iOS also play WebM/VP8, but check the client's iPhone fleet for the mobile triage view. Where it
matters, use a GPU gateway with `h264_nvenc`.

**What FFmpeg actually contains:**

| Where | FFmpeg | Licence as built | GPL content | Shipped? |
|---|---|---|---|---|
| Dev venv on Windows: PyAV 19.0.2 **wheel** | 9.0.2, libavcodec 63.1.102 | reports "LGPL version 3 or later", **but** it was configured with `--enable-libx264 --enable-libx265` and `av.libs/` contains `libx264-165-*.dll` and `libx265-*.dll` (GPL-2.0+). It also enables nvenc, amf, qsv, mf, svtav1, dav1d, vpx, webp, mp3lame, opus. | **yes** (libx264, libx265) | **no.** Dev only. The agent refuses those encoders anyway. |
| Image: `/opt/ffmpeg` (built by `docker/Dockerfile.*`) | 9.0.2 from `https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz`, SHA-256 `8c3850283eb25fa026482078a04051e0be17347b09ef81a0849bec15a96e002e` | **LGPL-2.1-or-later.** `--disable-gpl --disable-nonfree --disable-everything --disable-autodetect`, plus only the needed decoders (h264, hevc, mjpeg, mpeg4, vp8, vp9), libvpx encoders, rtsp/rtp/mov/matroska/webm/mp4 (de)muxers and file/rtp/tcp/udp/http protocols. The CUDA image adds `--enable-ffnvcodec --enable-nvenc`. | **none** (`CONFIG_GPL 0`; the build gate checks this) | yes **[copyleft: LGPL]**: shared libraries, unmodified, replaceable; notice in `/opt/edge-agent/licenses` |
| Image: PyAV 19.0.2 | built **from the sdist** (`av-19.0.2.tar.gz`, SHA-256 `bebbc52598886480f4d861c575dc2b020785d6c04e1308680ddcc545e1b94c66`) against `/opt/ffmpeg` | BSD-3-Clause | none | yes |
| Image: OpenCV wheel (`opencv-python-headless` 5.1.0.95) | bundles its own prebuilt FFmpeg | the opencv-python project states "all wheels ship with FFmpeg licensed under the LGPLv2.1". The build gate greps every `libavcodec*.so*` for `--enable-gpl`. | none (gate) | yes **[copyleft: LGPL]**: unmodified wheel library. The agent does not use OpenCV video I/O. |

## 3. Runtime and build libraries

"Image" means the protected runtime image. "Build" means build stage only.

| Component | Version | Licence | In image | Notes |
|---|---|---|---|---|
| ONNX Runtime (`onnxruntime`, CPU) | 1.32.0 | MIT | yes (CPU) | CUDA/TensorRT providers are used when present, with CPU fallback |
| ONNX Runtime (`onnxruntime-gpu`) | 1.32.0 | MIT | yes (CUDA) | built for CUDA 13 + cuDNN 9 |
| OpenCV (`opencv-python-headless`) | 5.1.0.95 | Apache-2.0 (packaging MIT) | yes | used for image ops, JPEG and YuNet (`cv2.FaceDetectorYN`). See the FFmpeg row above. |
| PyAV (`av`) | 19.0.2 | BSD-3-Clause | yes (built from source) | stream decode and clip encode |
| FFmpeg | 9.0.2 | **LGPL-2.1+ [copyleft: LGPL]** | yes (shared libraries) | see section 2. Shipped because the LGPL allows dynamic linking of unmodified, replaceable libraries; no GPL parts. |
| libvpx | Debian trixie / Ubuntu 24.04 package | BSD-3-Clause + patent grant | yes | VP8/VP9 encoder for clips |
| nv-codec-headers | n13.0.19.1 (SHA-256 `c293161bd92dac53f2f8fab08abcd4f96773c3644a57b23c2260b4be2311ab2f`) | MIT | build (CUDA) | headers only |
| NumPy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | yes | Linux wheels bundle OpenBLAS (BSD-3) and **libgfortran (GPL-3.0 with the GCC Runtime Library Exception) [copyleft with exception]**. Shipped because the Runtime Library Exception expressly allows distributing it with non-GPL software. |
| shapely | 2.2.0 | BSD-3-Clause | yes | the wheel bundles **GEOS (LGPL-2.1) [copyleft: LGPL]**. Shipped because it is dynamically linked, unmodified and replaceable. |
| cryptography | 50.0.2 | Apache-2.0 OR BSD-3-Clause | yes | Fernet stream table, Ed25519 licence verify. Bundles OpenSSL 3 (Apache-2.0). |
| cffi, pycparser | 2.1.1, 3.12 | MIT-0, BSD-3-Clause | yes | cryptography dependencies |
| psutil | 7.2.2 | BSD-3-Clause | yes | CPU, RAM and disk for the heartbeat |
| tzdata | 2026.6 | Apache-2.0 | yes | plant-local schedules without OS tzdata |
| flatbuffers, protobuf, packaging | 25.12.19, 7.36.2, 26.4 | Apache-2.0, BSD-3-Clause, Apache-2.0 OR BSD-2-Clause | yes | ONNX Runtime dependencies |
| Cython | 3.3.2 | Apache-2.0 | **build only** (uninstalled before the runtime copy) | compiles every `edge_agent` module (code protection) and PyAV |
| setuptools, pip | as in the venv | MIT | yes (inert) | packaging tooling left in the venv |
| CPython | 3.12 | PSF-2.0 | yes | |
| pytest | 9.2.0 | MIT | test stage only | |
| Base image (CPU) | `python:3.12-slim-trixie@sha256:5b5fe805…5016` (Debian 13) | various OS licences | yes | Debian userland (bash and coreutils GPL; glibc LGPL) are separate programs aggregated in the image, not linked into the agent |
| Base image (CUDA) | `nvidia/cuda:13.0.3-cudnn-runtime-ubuntu24.04` | NVIDIA CUDA/cuDNN EULA (proprietary, redistributable runtime) plus Ubuntu packages | yes (CUDA) | **Not open source.** The NVIDIA terms need legal sign-off for redistribution through a private registry. |
| zeep, Ultralytics, x264, x265, GStreamer | — | — | **not used** | the ONVIF SOAP client is a small stdlib implementation (`edge_agent/onvif.py`) |

Licence files ship in `/opt/edge-agent/licenses/THIRD_PARTY_NOTICES.md`. The full upstream
licence texts are in each package's `*.dist-info` directory inside the venv.

## 4. Vendored code

`edge_agent/license.py` contains a minimal **copy** of the platform's offline licence verifier
(compact-JWS EdDSA verify, embedded public key, issuer pin, expiry, grace and clock high-water
mark). It is copied from `safeops_360_bakend/app/licensing/`; the SHA-256 of each source file is
recorded in the module header. This is first-party code, not a third-party licence.

## 5. How to re-verify

```
edge-agent models verify                       # SHA-256 of every installed / baked model
docker build -f docker/Dockerfile.cpu .        # the build fails on GPL codecs or shipped .py source
python -c "import av; from av import _core; print(_core.library_meta['libavcodec'])"
```
