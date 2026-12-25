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
- **Updates site (T10 slice, files ready, NOT deployed):** `site/` +
  `updates/latest.json` v0.1.0. Vercel connector token can read but
  project creation was denied (`Access denied`); deployment is one
  manual step by the user (see `docs/UPDATES_AR.md`). Until then the
  in-app check button reports a fetch error honestly.
- **Next: T2 hardening** (chunked-to-disk recording in Electron +
  ffprobe test), then T3 Windows per-app audio test. Windows/CI gates in
  Known problems.

## Verification evidence (fresh runs, 2026-12-25)

| Command | Result |
| --- | --- |
| `npm run typecheck` | exit 0, no errors |
| `npx vitest run` | 5 files, **30/30 tests pass** |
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
9. **Updates**: site not deployed yet (Vercel token read-only), GitHub
   repo not linked (`TODO_OWNER/TODO_REPO` in `package.json` publish
   config), so electron-updater auto-install is wired but inactive.
   Unsigned builds will trigger SmartScreen.
10. System Node in sandbox is 20 (portable Node 24.24.0 in /tmp used);
    `gh` missing + GitHub API rate-limited from this sandbox.

## Task board

- [x] T0 Setup + research (partial: Windows-only items pending)
- [x] T1 Skeleton (+ Linux-side packaging attempt; Setup.exe pending Windows CI)
- [ ] T2 Screen recording hardening (chunked disk writes, ffprobe tests)
- [ ] T3 Audio sources (Windows per-app WASAPI test)
- [~] T4 Character engine (logic + import/preview done; persistence + OBS window pending)
- [~] T5 Emotions + hotkeys (modes logic + UI done; global hook pending)
- [~] T6 Phone mic (server + page + WebRTC/carried controls done; in-app hosting + real-phone test pending)
- [~] T7 Voice effects (preset defs + chain stages done; pitch worklet + device tests pending)
- [ ] T8 AI voice plugin (optional, after T7)
- [~] T9 Design (first pass done; approval screenshots of every screen pending)
- [~] T10 Updates + website (site files + CI workflow ready; deploy + repo link pending)
- [ ] T11 veadotube mini link (optional)
- [ ] T12 Final verification
