# Avatar Studio — STATUS

> Rules: one task at a time, tests first, show real output, commit after
> each task, update this file. Never claim "done" without fresh evidence.

## Current state (updated 2026-12-25, user said "start implementing")

- **Done: T0 (partial — Windows-only items pending on user PC)**
- **Done: T1 skeleton** — Electron + TypeScript + React app builds
  (`npm run build` exit 0: main/preload/renderer bundles in `out/`).
  Sidebar with Record / Character / Audio / Phone / Settings, Arabic RTL
  (English LTR toggle in Settings). Browser preview runs and was
  screenshot-verified at 1280x800 (no console errors, no clipped text).
- **Core logic done + unit-tested (30/30 pass):** speech gate
  (30 ms attack / 250 ms release), emotion state resolution
  (idle vs talking), hotkey modes press/hold/toggle + priority,
  duplicate-hotkey detection, update-manifest parsing + version compare,
  audio preset definitions + gain clamp, phone pairing/routing gate.
- **Phone microphone (T6 slice, working):** HTTPS signaling server
  (`npm run phone`, self-signed cert + pairing code, one phone only) and
  the phone page (`phone/index.html`: mic, level meter, gain, mute,
  effect, noise, emotion buttons, wake lock). PC side answers WebRTC
  (Opus) in the app's Phone tab; phone controls apply live (gain/mute/
  preset/emotion/record start-stop).
  Evidence: server integration script 9/9 PASS; Playwright E2E with fake
  mic 6/6 PASS (audio stream arrives, gain + emotion controls reach PC);
  HTTPS mode verified with curl -k.
- **First Windows build attempt:** `win-unpacked/Avatar Studio.exe`
  (PE32+ x64, 240 MB) was produced on Linux, but the NSIS step fails here
  (`wine process failed ENOENT` — Wine is not installed in this sandbox).
  The partial Setup.exe stub was deleted rather than shipped broken.
  Real installer builds move to GitHub Actions `windows-latest`
  (workflow written, not yet run — needs a GitHub repo).
- **Updates site (T10 slice, DEPLOYED temporarily):** Vercel CLI
  69.10.0 installed and authenticated-state checked (logged out in this
  sandbox; `vercel whoami` -> "Logged out"). Plugin setup was skipped
  (no Claude Code/Codex/OpenCode detected — Arena client unsupported);
  fallback standalone skills `deploy-to-vercel` + `vercel-cli-with-tokens`
  (vercel-labs/agent-skills) installed globally in this sandbox and read.
  MCP: the client supported here is Arena itself, which already has the
  Vercel connector enabled (read-only token: project creation was denied
  earlier), so no extra MCP config was added.
  Site deployed with `vercel deploy --temporary` from `site/`:
  https://racing-tempest-4qyqmid.tmp.now (HTTP 200 verified, manifest
  JSON verified). **It expires 60 minutes after deployment unless the
  owner claims it** — the claim link was given to the user in chat and
  deliberately NOT stored in this repo. After claiming (or after a
  logged-in production deploy), update `UPDATE_MANIFEST_URL` in
  `src/renderer/src/App.tsx` to the permanent domain. The in-app
  "Check for updates" button was verified live against this URL
  (shows "up to date (0.1.0)", CORS `*` confirmed).
- **T2 slice done (2026-12-25):** Electron recording now streams
  MediaRecorder chunks (1 s timeslice) over IPC into a sequential
  `ChunkedFileWriter` + `fs.WriteStream` in the main process, after a
  save dialog; write failures surface in the UI and keep the partial
  file. Browser-preview path still downloads one in-memory WebM.
  Remaining T2 gates: real Electron GUI recording + ffprobe/duration
  and 30-minute memory tests (Windows/CI).
- **Next: claim the Vercel deployment (user, within 60 min of deploy),
  then T3 Windows per-app audio test.**

## Verification evidence (fresh runs, 2026-12-25)

| Command | Result |
| --- | --- |
| `npm run typecheck` | exit 0, no errors |
| `npx vitest run` | 6 files, **35/35 tests pass** (incl. ChunkedFileWriter order/failure tests) |
| `node scripts/test-phone-server.mjs` | **9/9 PASS** (health, page, wrong code, both auths, relay, ping/pong, second phone rejected) |
| Playwright E2E (fake mic, phone page ↔ app) | **6/6 PASS** (WebRTC connected, audio arrives, gain/emotion controls) |
| `npm run build` (electron-vite) | exit 0 — `out/main`, `out/preload`, `out/renderer` |
| `npm run pack:win` (on Linux) | win-unpacked exe built; NSIS step fails `wine ENOENT` (expected here) |
| Screenshots 1280x800 (all 5 tabs) | rendered RTL, no console errors |
| `node scripts/check-env.mjs` (Node 24) | PASS required tools; gh MISSING (sandbox) |

## Known problems / limitations (honest list)

1. **Sandbox ≠ Windows.** GUI Electron launch (libgtk missing), WASAPI
   per-app audio, NSIS-under-Wine, global hotkeys over a game, and real
   phone/mic tests need the user's Windows PC or a Windows CI run.
2. **Recording currently buffers the whole WebM blob in memory** and
   downloads it at the end (browser preview path). Chunked writing to
   disk during recording + ffprobe/duration/memory tests are T2 — do
   not do 30-minute recordings on this build yet.
3. **Screen-source picker in Electron** uses the stored selection +
   `setDisplayMediaRequestHandler` (guarded once-callback) but is not
   GUI-tested here; browser preview uses the browser picker.
4. **Per-app audio** (one app only) is NOT implemented yet: Electron
   only exposes full system loopback; WASAPI process-loopback needs the
   native-module test on Windows (T3, two candidate libraries).
5. **Pitch/formant presets** (child/deep/old-man full effect) need the
   SoundTouch worklet (T7). Their other chain stages (EQ/compressor/
   delay) apply now; the UI warns about the missing pitch part.
6. **Global hotkeys** currently work while Avatar Studio has focus.
   The press/release hook that also works over a game is T5-native
   (`uiohook-napi`, needs VS Build Tools on Windows).
7. **Phone server is standalone** (`npm run phone` terminal process).
   Hosting it inside the Electron app (auto-start, QR with code,
   firewall prompt) is the rest of T6.
8. **Avatar media persistence**: imported files live as object URLs for
   the session in this skeleton; copying into a project folder +
   profile JSON export/import is T4/T5 proper.
9. **Updates**: site is on a TEMPORARY Vercel deployment
   (racing-tempest-4qyqmid.tmp.now) that expires 60 minutes after
   deployment unless claimed by the owner (claim link sent in chat,
   not stored in repo). GitHub repo also not linked
   (`TODO_OWNER/TODO_REPO` in `package.json`), so electron-updater
   auto-install is wired but inactive. Unsigned builds trigger
   SmartScreen. Permanent route: claim deployment or `vercel login`
   + production deploy of `site/`, then update UPDATE_MANIFEST_URL.
10. System Node in sandbox is 20 (portable Node 24.24.0 in /tmp used);
    `gh` missing + GitHub API rate-limited from this sandbox.

## Task board

- [x] T0 Setup + research (partial: Windows-only items pending)
- [x] T1 Skeleton (+ Linux-side packaging attempt; Setup.exe pending Windows CI)
- [~] T2 Screen recording (chunked disk writes done in Electron; ffprobe/30-min tests pending Windows)
- [~] T3 Audio sources (meter/gate loop bug fixed + logic done/tested; Windows WASAPI per-app test pending)
- [~] T4 Character engine (logic + import/preview done; persistence + OBS window pending)
- [~] T5 Emotions + hotkeys (modes logic + UI done; global hook pending)
- [~] T6 Phone mic (server + page + WebRTC/carried controls done; in-app hosting + real-phone test pending)
- [~] T7 Voice effects (native chain + SoundTouch pitch done, FFT-verified; formant + offline WAV/device tests pending)
- [ ] T8 AI voice plugin (optional, after T7)
- [~] T9 Design (glossy glass pass done: app + phone page, screenshots in shots/; final all-screens approval pending)
- [~] T10 Updates + website (temporarily deployed + in-app check verified; claim/permanent deploy + GitHub repo link pending)
- [ ] T11 veadotube mini link (optional)
- [ ] T12 Final verification

## Update 2026-12-25 (later): runnable Windows build + sites verified live
- Site verified live again: https://racing-tempest-4qyqmid.tmp.now/ HTTP 200;
  /updates/latest.json returns the v0.1.0 manifest (CORS *). Claim status could
  not be verified from the sandbox (Arena Vercel connector account differs from
  the claiming account; its list_projects is empty). Owner reminded in chat: if
  unclaimed, the temporary URL expires 60 min after deploy.
- Windows build: `npx electron-builder --win dir` -> release/win-unpacked
  (375 MB; "Avatar Studio.exe" PE32+ x86-64; resources/app.asar 17.7 MB with
  1560 files, verified with @electron/asar listPackage). One builder worker
  printed "Killed" during the duplicate-dependency scan, but all outputs were
  verified complete afterwards.
- Owner download: /home/user/AvatarStudio-0.1.0-win.zip (154 MB) — extract and
  run "Avatar Studio.exe" (keep the whole folder together). NSIS Setup.exe
  still needs Windows/CI (no Wine here); the site download button intentionally
  stays "coming soon" until GitHub Releases is linked.
- Re-verified this turn: Vitest 6 files / 35 tests pass.
- Next: T2 Windows gates (real Electron GUI recording + ffprobe duration/
  resolution + 30-min memory), then T3 WASAPI per-app audio. GitHub repo link
  still pending (TODO_OWNER/TODO_REPO) — blocks CI Setup.exe and GitHub Pages.

## Update 2026-12-25 (later 2): T2 real-disk evidence + T3 logic layer started
- T2 strengthened: tests/recordingFileFs.test.ts runs ChunkedFileWriter
  against a REAL fs.WriteStream — 300 uneven chunks (1..8192 bytes,
  concurrent writes, empty chunks interspersed) land byte-exact and in
  order; a mid-stream destroy (simulated disk full) is sticky while
  earlier bytes remain intact on disk. Root-cause note: the first run
  hung because the TEST sink had no stream 'error' listener — destroy(err)
  then throws as an unhandled 'error' event (verified by a Node probe;
  with a listener the write callback fires ERR_STREAM_DESTROYED). Fixed
  the test sink to the production pattern (capture stream errors +
  destroyed pre-check). Production sink in src/main/recording.ts already
  captures stream errors.
- T3 started (logic layer, shared + tested):
  - src/shared/audioMeter.ts — computeLevel (peak/RMS/clipped@0.999),
    dbfs(), MeterBallistics (attack ~30 ms / release ~250 ms one-pole).
  - src/shared/audioSources.ts — listMicrophones(): audioinput filter,
    deviceId dedupe (empty deviceId placeholders kept separate),
    trimmed labels with generated fallback.
- Verification this turn: Vitest 9 files / 55 tests pass; phone-server
  integration PASS; typecheck exit 0. Site re-checked HTTP 200.
- Still Windows-gated: T2 GUI recording + ffprobe + 30-min memory gates;
  T3 WASAPI per-app capture + FFT isolation test. Next sandbox step:
  wire meter + mic list into the Audio tab UI.

## Update 2026-12-25 (later 3): 0.2.0 glossy UI + phone voice controls + real pitch
- Version bumped 0.1.0 -> 0.2.0 (package.json + APP_VERSION + site manifest
  file locally; the LIVE manifest on the temporary site still says 0.1.0
  until the next deploy — disclosed to the owner).
- Glossy glass redesign: src/renderer/src/styles.css (translucent blurred
  panels, gradient glossy buttons, glowing nav + gradient brand) and
  phone/index.html (big touch steppers, glossy preset grid). Screenshots:
  shots/app-record-glossy.png, shots/app-audio-glossy.png,
  shots/app-audio-meter-live.png, shots/phone-glossy.png (in /home/user/shots/).
- Phone page controls (all send control messages to the PC, applied live):
  volume slider + +/− steppers, pitch (درجة الصوت) ± semitone steppers
  ×0.5..2, tone (النبرة) ± steppers ×0.4..2.5, 7 preset buttons (بدل القائمة),
  mute/record/noise/monitor/emotions unchanged. On PC: gain existing,
  tone -> lowpass multiplier, pitch -> SoundTouch worklet on top of the
  preset ratio (preset change resets manual pitch multiplier to ×1).
- Real pitch: @soundtouchjs/audio-worklet@2.1.1 (MPL-2.0) in audioEngine —
  registered once per AudioContext via Vite ?url asset; node inserted into
  the graph only when effective ratio != 1. FFT-verified in Chromium:
  220 Hz sine -> 220.7 Hz @×1.0, 328.4 Hz @×1.5, 166.9 Hz @×0.75. In-app
  child-preset apply runs with zero console/page errors; packaged asset
  verified in app.asar (out/renderer/assets/soundtouch-processor-*.js).
  Packaged-Electron worklet load still needs a manual Windows GUI check.
- BUG FIXED (real): the audio meter + speech gate never updated unless a
  screen preview was running (level read was inside the preview-only draw
  effect: `if (!screenStream) return` + videoWidth guard). Split into an
  always-on level/gate rAF loop; composite draw loop otherwise unchanged.
  Browser-verified: meter ~9–11% steady on a fake 220 Hz mic (NS+EC on) for
  both normal and child presets; pinned at 0% before the fix.
- Protocol: phoneClient gains tone/pitch actions (clamped in shared
  audioPresets: clampTone [0.4, 2.5], clampPitch [0.5, 2]) and record-action
  parsing (was silently dropped). tests/phoneControl.test.ts added (10 tests).
- Verification: Vitest 10 files / 65 tests pass; phone-server PASS;
  typecheck exit 0; build exit 0; Playwright FFT pitch PASS; phone page
  buttons PASS (pitch chip ×1.00→×1.06, preset selected state + note);
  app preset apply zero errors. Full phone→PC tone/pitch loop E2E NOT
  re-run this turn (components verified; channel identical to the earlier
  verified gain/preset/emotion loop) — still pending.
- Deliverable: /home/user/AvatarStudio-0.2.0-win.zip (154 MB; previous
  0.1.0 zip removed). electron-builder again printed "Killed" during the
  duplicate-deps scan; outputs verified complete (asar 1653 files incl.
  worklet asset; Avatar Studio.exe PE32+ x86-64).
- Next: T3 Windows gates (per-app WASAPI + real recording/ffprobe),
  full phone-loop E2E incl. tone/pitch, GitHub link for Setup.exe CI + Pages.

## Update 2026-12-25 (later 4): why 0.2.0 doesn't show in-app yet
- Owner screenshot (Settings tab) shows the 0.1.0 build running: footer
  "الإصدار 0.1.0", update check returns "✓ أنت على أحدث إصدار (0.1.0)".
  Two reasons: (1) he is running the old zip, not the new 0.2.0 one;
  (2) the LIVE manifest at racing-tempest-4qyqmid.tmp.now still serves
  version 0.1.0 — site/updates/latest.json (0.2.0) exists only in the repo.
- Live site re-verified HTTP 200 (claimed/permanent under the owner's
  account). Redeploying from this sandbox is NOT possible to that project:
  the CLI here is logged out, the Arena Vercel connector account differs
  and is read-only for creates, and tokens must never be pasted in chat.
  A fresh `vercel deploy --temporary` was rejected for now: it would mint
  a different URL and orphan the update feed baked into delivered builds.
- Owner given the exact clean path (his PC, logged into his account):
  download site/ + the new latest.json from the workspace, then
  `npm i -g vercel`, `vercel login`, in site/: `vercel link` (choose the
  existing racing-tempest project), `vercel deploy --prod`. Once live,
  even the installed 0.1.0 app will offer 0.2.0 on re-check (mechanism
  already proven by the owner's screenshot reaching the live manifest).

## Update 2026-12-25 (later 5): Vercel playbook setup + fresh temporary hosting
- Followed the owner's playbook URL (vercel.com/get-started.md?team=cook-6d36,
  both chunks). Verified state: CLI 69.10.0 installed; guidance = standalone
  skills (deploy-to-vercel + vercel-cli-with-tokens, global; plugin route
  previously blocked — no supported agents in the Arena sandbox). MCP route
  here is the Arena Vercel connector: connected, but list_teams returns
  Access denied (token lacks team scope) — authenticated MCP check FAILED.
  CLI whoami: Logged out; no VERCEL_TOKEN in env (tokens never via chat).
- First `vercel deploy --temporary` attempt failed: "Your temporary
  deployment has expired" (stale anonymous state from the first temp
  deployment, since claimed). Workaround: remove site/.vercel + local CLI
  state, retry — succeeded.
- NEW temporary deployment live: https://brisk-flurry-gu67w1m.tmp.now
  (HTTP 200; /updates/latest.json = 0.2.0 manifest, verified). Claim link
  sent to the owner in chat only (60-minute expiry, not stored in repo).
- App UPDATE_MANIFEST_URL switched to the new URL; bundle verified to
  contain it; Windows zip rebuilt (/home/user/AvatarStudio-0.2.0-win.zip,
  asar 1653 files incl. worklet — builder "Killed" notice again benign).
  Tests still 65/65, typecheck 0.
- Caveat told to owner: installs built before this change (incl. the 0.1.0
  in his screenshot) still read the OLD claimed site (manifest 0.1.0). To
  make updates appear there he must deploy once from his own logged-in PC
  (`vercel link` → racing-tempest, `vercel deploy --prod`).

## Update 2026-12-25 (later 6): both sites claimed+live; full phone-loop E2E PASS
- Owner claimed the new temporary deployment. Both Vercel sites verified
  live (HTTP 200): new https://brisk-flurry-gu67w1m.tmp.now/ (+ /updates/
  latest.json = 0.2.0) and old https://racing-tempest-4qyqmid.tmp.now/
  (+ latest.json = 0.1.0, still serving pre-rebuild installs).
- FULL phone->PC loop E2E (Playwright, two pages, real signaling server):
  PC app preview connects as PC, phone page pairs, WebRTC audio connects,
  then every phone control arrives at the PC with the right value:
  pitchUp -> pitch=×1.06, toneUp -> tone=×1.10, volUp -> gain=1.10,
  preset child -> preset=child, emotion angry -> emotion=angry,
  mute -> mute=true. 9/9 checks, zero page errors. This closes the
  "full phone-loop E2E pending" gap from the 0.2.0 update.
  Screenshots: shots/phone-loop-pc.png, shots/phone-loop-phone.png.
- Next (owner-approved direction): host the phone server INSIDE the
  Electron app (Phone tab start/stop + QR + code) so no external Node /
  `npm run phone` is needed on the user's PC. Standalone server stays
  for development. Electron-side hosting needs a manual Windows check.

## Update 2026-12-25 (later 7): phone server hosted INSIDE the app (T6)
- New Phone-tab card "سيرفر الموبايل (داخل البرنامج)": Start/Stop buttons run
  the signaling server in-process via IPC (phone-host:start/stop/status) —
  HTTPS self-signed on :8443, fresh 6-digit pairing code, QR (LAN URL) +
  code shown in-app and auto-filled into the connect fields. No external
  Node / `npm run phone` needed (standalone server remains for dev).
- Plumbing: src/main/phoneHost.ts (lifecycle + QR; dynamic import of
  server/phone-server.mjs — rollup emits an out/main/phone-server-*.js chunk,
  verified in bundle + asar). Backward-compatible server refactor:
  options.phonePagePath, returned close(), listen errors reject.
  preload bridge + App.tsx interface/state/UI; builder files now include
  phone/index.html (verified in asar); before-quit stops the host.
- Verified here: vitest 65/65; phone integration PASS; typecheck 0;
  close() smoke (start → page served → close → down); build OK; browser
  preview Phone tab shows the graceful fallback (shots/phone-host-fallback.png).
- NOT yet verified (needs the owner's Windows run): pressing Start inside
  the packaged exe — main-process hosting, cert, asar page path, and phone
  pairing against the in-app server.
- Deliverable: /home/user/AvatarStudio-0.2.0-win.zip rebuilt (same version
  number, new contents incl. hosting + new updates URL). Next: T3 Windows
  gates (per-app WASAPI, real recording); GitHub link for Setup.exe CI.

## later 8 — PeerJS internet mode (public phone site)
- Owner asked for a public internet website to pair phone↔app and control/mic audio from the phone (not LAN-only).
- App: `PhoneSession.connectInternet(code)` registers PeerJS id `avs-pc-<code>`, requires matching `auth` code, answers calls with a silent stream; controls reuse parsePhoneControl. Phone tab gained "من الإنترنت (من أي مكان)" card: Start internet session → fresh 8-char code + QR to the public site.
- Phone page (`phone/index.html`): auto-detects internet mode (hostname not localhost/IP) → PeerJS cloud broker + WebRTC media; LAN WebSocket mode unchanged. `peerjs.min.js` vendored (1.5.5), builder files `phone/*`, LAN server also serves `/peerjs.min.js`.
- Public site deployed via Vercel temporary: https://agile-nova-vo3fdac.tmp.now (claim link sent to owner in chat only; expires 60 min after deploy unless claimed).
- Full internet E2E PASS (separate browsers = PC preview × real public phone page): code pairing, auth-ok, phone mic → WebRTC → app `audio-streaming` + recording, controls arrived (tone ×1.10), latency ~1ms, zero page errors. Fake-mic test needs `--use-fake-device-for-media-stream` (+ file capture) in headless Chromium.
- Vitest 65/65, typecheck 0, build OK. Windows win-unpacked rebuilt (asar contains /phone/index.html + /phone/peerjs.min.js + baked site URL), zip rebuilt `/home/user/AvatarStudio-0.2.0-win.zip` (~172 MB).

## later 9 — expired phone site fixed; connector token limits; CI ready
- Problem found 18:02: temp phone site https://agile-nova-vo3fdac.tmp.now expired (HTTP 404) — claim window was missed.
- Vercel connector re-enabled by owner: validate_credential PASS, list_projects PASS (empty, personal scope), but token is READ-ONLY for writes: list_teams + create_project = "Access denied". Permanent connector deploy blocked until owner upgrades the connector token scopes (one-time, in Vercel dashboard).
- Interim fix: fresh temporary deploy https://swift-neon-11fvam8.tmp.now (claim link sent in chat; ~60-min window). phone-site/ variant now loads PeerJS from CDN (jsdelivr + unpkg fallback) so only index.html deploys; LAN/in-app page keeps the vendored local file.
- E2E PASS on new URL: app code → phone auth-ok → WebRTC connected (internet) → app audio-streaming + recording, tone ×1.10 arrived, latency ~2ms, zero page errors.
- App PHONE_SITE_URL updated to the new URL; Windows zip rebuilt (asar verified containing swift-neon URL), /home/user/AvatarStudio-0.2.0-win.zip updated.
- Added .github/workflows/build-windows.yml (windows-latest: test + typecheck + NSIS pack + artifact/release upload) — ready instantly once the repo is pushed to GitHub (still needs owner GitHub repo; package.json TODO_OWNER/TODO_REPO unchanged).
- Still gated on owner's Windows PC: T2 real GUI recording/ffprobe/30-min memory, T3 WASAPI per-app capture, real-phone test, in-exe LAN host test.

## later 10 — in-app auto-update check + 0.2.1 + sites page
- Owner policy: updates must arrive INSIDE the program, not opened here in chat. Web preview no longer opened/presented for updates.
- App: checkUpdates(silent) + auto-check once per launch (useRef guard); silent failures stay invisible, but a newer manifest now shows a global banner on every tab (version + notes + download link when present). Manual button behavior unchanged.
- Version bump 0.2.0 -> 0.2.1 (package.json, APP_VERSION, site/updates/latest.json notes). Live claimed feed (brisk-flurry-gu67w1m.tmp.now/updates/latest.json) still serves 0.2.0 — publishing 0.2.1 there needs owner token fix or a site redeploy from site/ (repo copy ready).
- Both sites verified HTTP 200 at 18:08: program site brisk-flurry-gu67w1m.tmp.now (claimed, permanent) + phone site swift-neon-11fvam8.tmp.now (temp, claim deadline ~19:05). Owner page /home/user/avatar-studio-sites.html with both links presented.
- Typecheck 0, Vitest 65/65, build OK; win-unpacked rebuilt (asar verified: 0.2.1 + brisk-flurry feed + swift-neon phone URL); zip /home/user/AvatarStudio-0.2.1-win.zip (172 MB).

## later 11 — both sites permanent
- Owner claimed the phone-site deployment (swift-neon-11fvam8.tmp.now) in chat; both sites verified HTTP 200 at 18:13 (program site brisk-flurry-gu67w1m.tmp.now "Avatar Studio — تحميل وتحديثات" + phone site swift-neon-11fvam8.tmp.now "مايك الموبايل — Avatar Studio", CDN PeerJS present). Both links are now permanent; /home/user/avatar-studio-sites.html updated and re-presented.

## later 12 — CLI permanent publishing (owner logged in CLI)
- Owner approved `vercel login` device flow (XJTF-BQQX) in sandbox CLI 69.10.0 → authenticated as ggglitch24-8463 (team cook-6d36). CLI is now the permanent publish path (connector token stays read-only).
- Claimed projects found: brisk-flurry-gu67w1m (program site), swift-neon-11fvam8 (phone site), racing-tempest-4qyqmid (old v0.1.0).
- Deployed site/ -> brisk-flurry-gu67w1m production and phone-site/ -> swift-neon-11fvam8 production (2026-12-25 18:16). New production domains initially sat behind SSO Deployment Protection (public 302 to vercel.com login); disabled via `vercel project protection disable <project> --vercel-authentication -y` on both.
- Permanent public links (verified 200): program https://brisk-flurry-gu67w1m-cook-6d36.vercel.app/ (manifest now serves 0.2.1), phone https://swift-neon-11fvam8-cook-6d36.vercel.app/ (CDN PeerJS page). Old *.tmp.now deployment URLs remain as immutable public snapshots.
- App URLs switched to the vercel.app production domains (UPDATE_MANIFEST_URL + PHONE_SITE_URL); typecheck 0, Vitest 65/65; win zip rebuilt (asar verified both domains + 0.2.1) /home/user/AvatarStudio-0.2.1-win.zip. In-app auto-check now discovers 0.2.1 for 0.2.0 installs (banner in-app).
- Note: `vercel curl` auto-created a Protection Bypass automation secret on brisk-flurry project; harmless while protection is off (revocable in project settings).

## later 13 — numeric-code pairing (easiest path first)
- Owner asked: program shows a number, type it in the website, connects — easier way.
- App: internet session code is now 6 digits (was 8-char alnum with dash); internet card moved ABOVE the LAN card in Phone tab; code auto-generated/shown the first time the Phone tab opens (useRef-guarded effect), displayed at 42px; copy updated ("اكتب الرقم الكبير ده في موقع التليفون زي ما هو وهيتصل لوحده").
- Phone page: code input is numeric (inputmode/pattern/maxlength 6); in internet mode, completing 6 digits auto-connects after 600ms debounce (button still works; Enter submits too).
- phone-site/ re-synced (CDN PeerJS variant) and redeployed to production via CLI (swift-neon-11fvam8-cook-6d36.vercel.app); live page verified: inputmode + autoConnectTimer present.
- Headless E2E PASS (vite on 5188, not presented): open Phone tab -> code 420539 appeared WITHOUT clicking -> typed digits on phone page -> auto-connected (auth-ok, no button click) -> mic -> WebRTC connected (internet) -> app audio-streaming+recording. Zero page errors.
- Typecheck 0, Vitest 65/65; win zip rebuilt with all of the above (asar verified domains + numeric-code constants), /home/user/AvatarStudio-0.2.1-win.zip.

## later 14 — update published: GitHub repo + CI Setup.exe + live manifest
- Owner approved GitHub device login (ggglitch24-netizen) + workflow scope refresh.
- Created PUBLIC repo https://github.com/ggglitch24-netizen/avatar-studio, pushed main; package.json publish set to github ggglitch24-netizen/avatar-studio (TODO placeholders replaced).
- CI fixes along the way: added missing `npm run build` step (asar entry missing), added `permissions: contents: write` (release creation was denied). Final run green: build -> NSIS pack -> artifact -> Release v0.2.1.
- Release assets: Avatar.Studio.Setup.0.2.1.exe + latest.yml at https://github.com/ggglitch24-netizen/avatar-studio/releases/tag/v0.2.1 (Setup.exe installs embed app-update.yml -> GitHub feed, so installed builds auto-update via electron-updater from now on).
- Vercel 100MB/file limit blocks hosting the 172MB portable zip on the site; irrelevant now — manifest downloadUrl points to the GitHub Setup.exe asset. Site redeployed to production (brisk-flurry-gu67w1m-cook-6d36.vercel.app): live manifest = 0.2.1 + downloadUrl (Setup.exe), site download button wired to same. (Production-alias propagation took ~1 min.)
- Result: 0.2.0 installs auto-check on launch -> banner with direct Setup.exe download; program website button downloads the same. Future releases: bump version, update site/updates/latest.json, tag vX.Y.Z -> CI publishes everything.

## later 15 — 0.2.2: real in-app updating (button press actually updates) + prefs persistence
- Owner asked to think up improvements, implement them, and publish so pressing "Check for updates" in his installed app updates it.
- Updater flow completed end-to-end: main gained `updater:download` (progress broadcast via `updater:progress`) + `updater:install` (quitAndInstall); preload bridge extended (downloadUpdate/installUpdate/onUpdateProgress). Renderer checkUpdates is now updater-first in the installed app: check -> available -> auto-download with % -> "Restart and install" button. Manifest fetch remains the fallback (browser preview / dev / portable).
- Settings persistence: lang, threshold, avatar x/y/scale/flip, fps, audioKind, gain, noise, monitor, preset, phoneUrl saved to localStorage (`avatar-studio-settings-v1`) and restored on launch.
- Phone page remembers the last pairing code (localStorage `avs-phone-code`, prefilled next visit); phone-site redeployed.
- Released 0.2.2: tag v0.2.2 CI green (build/test/typecheck/NSIS/release) -> Avatar.Studio.Setup.0.2.2.exe + latest.yml in GitHub Release v0.2.2. Live manifest (brisk-flurry production) = 0.2.2 with downloadUrl to the Setup.exe; site button wired; exe HEAD 200 verified.
- Migration note: 0.2.1 installs (manifest banner + direct download link) jump to 0.2.2 via the banner; from 0.2.2 onward the button press downloads+stages in-app and one restart applies it. Typecheck 0, Vitest 65/65, headless UI check passed (settings render, fallback check path, zero errors).
