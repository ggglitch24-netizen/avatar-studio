# Third-party notices

Every library, binary or asset we ship or link to gets an entry here
with its license **before** it is bundled. Re-check each license at
install time in the task that introduces it — this file is a ledger,
not just a snapshot.

## Studied (not bundled, not copied)

- **veadotube / veadotube mini** (veado.tube) — behavior and WebSocket
  API studied from official docs (https://veado.tube/docs/usage/mini/,
  https://veado.tube/docs/tech/api/nodes/). We do NOT copy its code,
  art, name or UI, and do NOT ship its executable. Optional T11 links
  to a running instance over its documented WebSocket API only.
- **OBS Studio** — GPL. Concepts only (sources / scenes / encoding);
  no code pasted into this project.

## Skills installed (development only, not shipped in the app)

- `vercel-labs/skills` (find-skills), `obra/superpowers`,
  `anthropics/skills` (frontend-design, webapp-testing) —
  installed under `.agents/skills/`, recorded in `skills-lock.json`.
  Review each `SKILL.md` before use.

## Planned runtime dependencies — verify license before bundling (T1/T3/T7)

- Electron, electron-vite, electron-builder, React, Vite, TypeScript,
  Vitest, Playwright — check each README/repo license at T1.
- `uiohook-napi` (T5) — confirm license + Windows build requirements.
- `@sapphi-red/web-noise-suppressor` (T7) — confirm license.
- `@soundtouchjs/audio-worklet` (T7) — MPL-2.0 per MASTER PROMPT; verify.
- `loopback-capture` / `@ventsin/audio-capture` (T3) — test both,
  keep the working one; record its license here.
- `ws`, `selfsigned`, `qrcode` (T6) — confirm licenses.
- `electron-updater` (T10) — confirm license.
- **FFmpeg**: `npm ffmpeg-static` is a GPL build. Per the MASTER
  PROMPT, if FFmpeg is bundled it must be an LGPL build — source,
  version and license text must be recorded here first, or don't
  bundle FFmpeg at all.
- **w-okada VCClient** (T8, optional) — MIT, separate optional download,
  not bundled; only use voice models whose terms allow it.
- **VB-CABLE** (T6 guide only) — never bundled; users download it from
  vb-audio.com themselves.

## @soundtouchjs/audio-worklet 2.1.1 — MPL-2.0 (added 2026-12-25)

Real-time pitch-shifting AudioWorklet from the SoundTouchJS project
(cutterbl/SoundTouchJS), used for the pitch (درجة الصوت) stage of the
voice chain. Its dependencies `@soundtouchjs/core`,
`@soundtouchjs/worklet-base`, and
`@soundtouchjs/interpolation-strategy-lanczos` (all 2.1.1, MPL-2.0) are
bundled with it. The worklet processor module is loaded as a Vite `?url`
asset. Full license text ships in the package LICENSE file.
