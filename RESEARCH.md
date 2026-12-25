# Research notes (T0) — what we learned, from official docs only

> We implement our own app. We do NOT copy veadotube's code, art, name or UI,
> and we do NOT bundle its executable. OBS is GPL: learn concepts
> (sources/scenes/encoding), do not paste its code.

## 1. veadotube mini behavior (officialdocs, read 2026-12-25)

Source: https://veado.tube/docs/usage/mini/ (v2.2 guide)

- Core idea: per **state** (emotion), the avatar switches images based on
  microphone activation, plus optional blinking.
- Per state there are up to **4 image slots**:
  1. mouth closed + eyes open ("idle/silent")
  2. mouth open + eyes open ("talking")
  3. mouth closed + eyes closed (blink while silent)
  4. mouth open + eyes closed (blink while talking)
  Fewer slots are fine (2 or even 1 image + motion effects).
- **Animated images are supported**: `.gif`, animated PNG/WebP.
  Animations stay **synchronized** when switching between open/closed
  mouth (a GIF does not restart from frame 0 on speech). Optional
  "play from start on state change". A non-looping animation plays once
  and stops at the last frame.
- **Unlimited states** (different emotions), each with its own images,
  effects and shortcut. Shortcut modes include **while-pressed (hold)**.
  Shortcuts can come from keyboard, mouse, gamepad, MIDI.
- Effects per state (shake, wave, darken, ...) can be restricted to the
  open-mouth or closed-mouth condition only.
- Microphone: sensitivity slider (how loud to open the mouth) and a
  second slider (delay before returning to closed mouth). Noise filtering
  algorithm selectable. Push-to-talk supported. Can also listen to a
  Discord/TeamSpeak user instead of a mic.
- Recommended image size ~1024×1024, max ~2048×2048 (RAM: every frame is
  decompressed in memory; big animated images are expensive).
- Saves avatar as `.veado` files; program settings saved separately.
- Display: position, scale, background color/image; pixelated mode for
  pixel art. Intended to be captured by OBS (window / virtual cam).

**Our improvements over this (per user request):** record the screen
itself (OBS-like) with the avatar composited in, choose *which* audio is
recorded (mic / system / one app), talking media can be a **video loop**
(not only GIF), any number of custom emotion states each with idle +
talking media and its own hotkey (press/hold/toggle), phone mic input,
voice effects. That matches MASTER PROMPT tasks T2–T7.

## 2. veadotube mini WebSocket API (for optional T11)

Sources:
- https://veado.tube/docs/tech/api/
- https://veado.tube/docs/tech/api/nodes/

- veadotube programs expose a WebSocket server (default `127.0.0.1:2424`
  in examples). Clients must pass a display name or they are rejected.
  Messages are prefixed with a channel name + `:` then JSON, e.g.
  `nodes: {"event":"list"}`.
- Instances are discoverable via files in the data folder's `instances`
  folder (id = `mini-<16 hex launch ts>-<8 hex pid>`), or the CLI
  (`./veadotube-mini -i 0 ...`), or plain GET requests
  (`http://127.0.0.1:2424/?cmd0=nodes&cmd1=boolean&cmd2=mini`).
- **mini always exposes exactly two nodes:**
  - `boolean` id `mini`, name "push-to-talk" — get/set/toggle/clear.
  - `stateEvents` id `mini`, name "avatar state" — a **state stack**:
    `list` states; `push` / `pop` / `toggle` / `clear` / `set` events.
    Top of stack = current state. State id == name (modern versions);
    list payload includes `thumbHash`.
- So T11 = a small WebSocket client: list states, then send
  push/pop/toggle/set payloads, and set the push-to-talk boolean.

## 3. OBS concepts we borrow (not code)

- **Sources** (screen capture, window capture, audio source) arranged
  into **scenes**; recording = encode the composed scene to a file.
- For us: screen/window/region source + per-source audio (mic, system
  loopback, or one app's process loopback) + avatar layer on top;
  write encoded chunks to disk during recording (never buffer a whole
  long recording in RAM — T2 test: 30 min recording, stable memory).

## 4. REA (Reverse Engineer Anything) — T0 findings

Sources: https://github.com/morluto/rea , https://rea.tools ,
`docs/getting-started/installation.md` (read via search results).
Package: npm `rea-agents` **7.2.0** (snapshot 2026-12-25).

- Official sources only: `github.com/morluto/rea`, `rea.tools`, npm
  package `rea-agents`. Requires Node 22.x ≥22.19, 24.x ≥24.11, or 26+.
- `npx rea-agents setup` = interactive agent registration (MCP) + approval
  + optional Hopper install; back up config first; restart agent after.
  **Not run in sandbox** (non-interactive; also writes user config).
- CLI works without setup: `npx -y rea-agents@latest --help` → works
  (exit 0, `rea@7.2.0`). JS/Electron static analysis
  (`analyze-javascript-application`) needs no native engine.
- Use in this project: understand behavior of a *user-owned* artifact if
  needed (e.g. import user's own avatar files). Not needed to copy mini —
  official docs above already define the behavior + API we integrate with.

## 5. Library version snapshot (npm registry, 2026-12-25)

> Snapshot only. At T1 install time: re-read each README, check the
> then-current version, and pin exact versions in `package.json`.

| Package | Version seen | Used in |
| --- | --- | --- |
| electron | 45.8.2 | T1 |
| electron-vite | 6.0.0 | T1 |
| electron-builder | 26.18.0 | T1/T10 |
| react / react-dom | 19.3.1 | T1 |
| vite | 8.4.6 | T1 |
| typescript | 7.1.2 | T1 |
| vitest | 5.1.2 | T1+ |
| uiohook-napi | 1.5.5 | T5 (native; needs VS Build Tools on Windows) |
| @sapphi-red/web-noise-suppressor | 0.4.2 | T7 |
| @soundtouchjs/audio-worklet | 2.1.1 | T7 (MPL-2.0 per prompt — verify) |
| ws | 8.23.4 | T6 |
| selfsigned | 5.5.0 | T6 |
| qrcode | 1.5.4 | T6 |
| electron-updater | 6.8.11 | T10 |
| loopback-capture | 5.0.0 | T3 candidate A (claims WASAPI process loopback) |
| @ventsin/audio-capture | 0.1.0 | T3 candidate B (claims WASAPI process loopback) |
| ffmpeg-static | 5.3.0 | ⚠️ GPL build — prompt says do NOT bundle; source an LGPL build instead if FFmpeg is bundled at all |

Electron APIs named in the prompt (verify in current docs at T1):
`desktopCapturer`, `session.setDisplayMediaRequestHandler` with
`audio: 'loopback'` for system audio, `backgroundThrottling: false`
for hidden avatar window. `globalShortcut` has no key-release event,
hence `uiohook-napi` for press/release/hold detection (only matches our
configured shortcuts; never log/store/send keystrokes).

## 6. Implementation research (2026-12-25, before T1 code)

- **Screen + system audio (Electron):** `desktopCapturer.getSources` +
  `session.setDisplayMediaRequestHandler(cb)`; the callback must include a
  video source even for audio-only capture (`audio: 'loopback'`), must be
  answered exactly once (guard against cancelled requests throwing), and
  must answer `{}` on failure. Windows uses WASAPI loopback (no permission
  prompt); macOS 14.4+ uses ScreenCaptureKit. Sources:
  electronjs.org/docs desktopCapturer; Electron 45 docs via search.
- **Per-app audio:** Electron does NOT expose arbitrary-app audio capture
  yet (feature request electron/electron#54628, Oct 2026: `setDisplayMedia-
  RequestHandler` only supports system loopback / WebFrameMain). On Windows
  the supported route is WASAPI process loopback
  (`AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS` via `ActivateAudioInterfaceAsync`,
  INCLUDE/EXCLUDE target process tree; Microsoft's ApplicationLoopback
  sample requires Win10 build 20348+). Hence T3 = test native candidates
  (`loopback-capture`, `@ventsin/audio-capture`) on a real Windows PC.
- **Phone microphone:** WebRTC/Opus for the audio (UDP, jitter buffer,
  packet-loss concealment — clearly better than WebSocket/TCP streaming on
  Wi-Fi), WebSocket only for signaling + tiny control messages, HTTPS
  required for `getUserMedia`, `track.enabled=false` for instant mute
  without renegotiation. Sources: WebRTC explainers + Cartesia/taqari
  transport comparisons (searched 2026-12-25).
- **Updates:** electron-updater + GitHub Releases (NSIS exe + `latest.yml`
  + `.blockmap`) is the simplest reliable host; a generic-provider CDN
  (e.g. Vercel-hosted manifest) is the scalable variant, but binary
  artifacts with Range/blockmap semantics belong on a proper file host.
  Chosen hybrid: GitHub Releases for artifacts, Vercel site for the
  human download page + `latest.json` manifest; install-on-quit via
  electron-updater once the repo is linked (T10). Sources: electron.build
  publish docs, electron-updater guides (searched 2026-12-25).
- **Skills check (find-skills, verified before trusting):** Electron
  candidates are third-party (`buruviqis88/agent-skills-kit@electron` 7K
  installs etc.) — not installed; the official Electron docs + the
  already-installed superpowers/frontend/webapp-testing skills cover the
  need. Microsoft `playwright-cli` skill exists (251.8K) but Anthropic
  `webapp-testing` was already installed per the prompt.

## 7. T2 recording-to-disk + Vercel CLI setup (2026-12-25)

- **Skills searched for recording/ffmpeg:** `npx skills find "ffmpeg
  recording" / "screen recording" / "electron recording"` — top hits are
  video-editing/marketing or mobile-test skills (heygen media-use,
  software-mansion argent), none is a trustworthy Electron-recording
  skill, so nothing was installed. The proven implementation pattern
  (multiple independent reports) is: `MediaRecorder.start(1000)`, send
  each chunk over IPC as it arrives, append sequentially to a
  `fs.WriteStream` in the main process; holding the whole Blob/array in
  the renderer breaks long recordings (memory blow-up, `arrayBuffer()`
  failures past ~2 GiB). Implemented as `ChunkedFileWriter`
  (shared, unit-tested) + main-process handlers; Electron shows a save
  dialog first and surfaces disk-write failures in the UI.
- **Vercel agent setup (per vercel.com/get-started.md):** CLI 69.10.0
  installed; `vercel whoami` = logged out (no token in env — and per
  the `vercel-cli-with-tokens` skill, tokens must go through the
  `VERCEL_TOKEN` env var, never a `--token` flag, and never via chat).
  `vercel setup plugin` completed with all detected agents skipped
  (Claude Code/Codex/OpenCode not detected in this Arena sandbox), so
  the fallback was used: standalone skills `deploy-to-vercel` and
  `vercel-cli-with-tokens` from `vercel-labs/agent-skills`, installed
  globally in the sandbox and read before use. MCP section: this
  client's supported route is the already-connected Arena Vercel
  connector (read-only token observed earlier: creates denied), so no
  extra MCP config file was written.
- **Deploy:** with no credentials, `vercel deploy --temporary -y` from
  `site/` produced a temporary production URL (60-minute expiry, claim
  URL handed to the user in chat only). Verified live: homepage HTTP
  200 and `/updates/latest.json` returns the manifest with
  `access-control-allow-origin: *`. The app's manifest URL now points
  there; after the owner claims it (or does a logged-in production
  deploy), change `UPDATE_MANIFEST_URL` to the permanent domain.

## 8. SoundTouch pitch + meter-loop finding (2026-12-25)

- **@soundtouchjs/audio-worklet 2.1.1 (MPL-2.0):** `SoundTouchNode.register(ctx,
  processorUrl)` once per AudioContext; node params `pitch` / `playbackRate` /
  `pitchSemitones` are AudioParams. For a live stream keep
  `playbackRate = 1` so `pitch` applies directly. Vite:
  `import url from '@soundtouchjs/audio-worklet/processor?url'` emits a
  separate 72.9 kB asset that electron-builder packs into the asar.
  FFT check (220 Hz sine → node → analyser peak bin): ×1.0 → 220.7 Hz,
  ×1.5 → 328.4 Hz, ×0.75 → 166.9 Hz.
- **Meter/gate bug (fixed):** the level read + speech gate lived inside the
  preview draw effect (`if (!screenStream) return;` and a `videoWidth > 0`
  guard), so the Audio-tab meter stayed at 0 and avatar talking never fired
  until a screen preview ran. Split into an always-on level/gate rAF loop
  (refs only); the draw loop now only composites.
- **Headless fake-mic notes:** the builtin fake device is mostly silence;
  `--use-file-for-fake-audio-capture` with a 44.1 kHz wav works (a 48 kHz
  wav gave `NotSupportedError` in this Chromium build). With NS+EC on, a
  pure sine is attenuated ~3× at the source, but the meter still reads ~10%.

## 9. Vercel CLI anonymous-deploy state (2026-12-25)

- A second `vercel deploy --temporary` can fail with "Your temporary
  deployment has expired" when local anonymous state from a previous
  (claimed/expired) temporary deployment lingers. Removing `site/.vercel`
  and the local CLI state (`~/.config/vercel`, `~/.local/share/vercel`)
  and retrying minted a fresh temporary deployment successfully.
- The Arena Vercel connector token cannot list teams (Access denied) even
  with flat-arg calls, so it cannot deploy into the owner's team project;
  authenticated deploys require `vercel login` on the owner's machine.
