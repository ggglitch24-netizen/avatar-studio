# Avatar Studio — STATUS

> Rules (from MASTER PROMPT): one task at a time, tests first, show real
> output, commit after each task, update this file. Never claim "done"
> without fresh verification evidence.

## Current state

- **Done: T0 (partial — environment differs from target)**
- **Next: User approves PLAN_AR.md → then T1 (Skeleton + first installer)**
- **Blocked for full T0 pass: Windows PC checks (see Known problems)**

## T0 evidence (run 2026-12-25 in the Arena sandbox)

Sandbox is **Linux (Debian 13)**, not the target Windows 10/11 PC. Results:

| Check | Result |
| --- | --- |
| OS | Linux x86_64, Debian GNU/Linux 13 (trixie) — NOT Windows |
| git | `git version 2.47.3` ✅ |
| system node | `v20.20.2` ❌ (below required 24 LTS) |
| portable node (downloaded from nodejs.org into `/tmp` for this session only) | `v24.24.0`, npm `11.21.3` ✅ |
| gh (GitHub CLI) | `command not found` ❌ in sandbox |
| GitHub API | HTTP 403 rate-limit from the sandbox shared IP (skills CLI fell back to `git clone`; security audit skipped) ⚠️ |
| REA CLI | `npx -y rea-agents@latest --help` → `rea@7.2.0` with full command list, exit 0 ✅ (CLI mode works without MCP registration) |
| REA setup | **Not run**: `npx rea-agents setup` is interactive (agent selection + approval + restart). Must be run on the user's Windows PC / agent. See `WINDOWS_SETUP_AR.md`. ⚠️ |
| Skills CLI | `npx -y skills --help` works; `skills find electron/webrtc/"web audio"/playwright/typescript` work non-interactively with stdin closed ✅ |
| VS Build Tools (C++) | N/A on Linux ❌ — Windows-only step |

### Skills installed (project scope, `.agents/skills/`, see `skills-lock.json`)

From the MASTER PROMPT, all installed with `--copy -p` and verified with
`npx skills list -p`:

- `find-skills` (vercel-labs/skills)
- superpowers (obra/superpowers): brainstorming, diagnosing-superpowers,
  dispatching-parallel-agents, executing-plans, finishing-a-development-branch,
  receiving-code-review, requesting-code-review, subagent-driven-development,
  systematic-debugging, test-driven-development, using-git-worktrees,
  using-superpowers, verification-before-completion, writing-plans,
  writing-skills
- `frontend-design`, `webapp-testing` (anthropics/skills)

`SKILL.md` read and followed so far: `find-skills`, `using-superpowers`,
`verification-before-completion`, `frontend-design`, `webapp-testing`,
and the opening sections of `brainstorming` + `writing-plans`.
The remaining installed skills (e.g. `test-driven-development`,
`systematic-debugging`) must be read in full **before** their task uses them.

### Skills found but NOT installed (decision deferred to their task)

Per `find-skills` quality rules (install count, source reputation, read
before trusting), none of these third-party skills was installed blindly:

- Electron: `buruviqis88/agent-skills-kit@electron` (7K installs),
  `electron/electron@electron-chromium-upgrade` (642) — evaluate at T1.
- WebRTC: `buruviqis88/agent-skills-kit@webrtc` (7K) — evaluate at T6.
- Web Audio: `martinholovsky/claude-skills-generator@web-audio-api` (495)
  — below the 1K preference; evaluate at T7 or skip.
- Playwright: `microsoft/playwright-cli@playwright-cli` (251.8K) exists, but
  Anthropic `webapp-testing` already covers the prompt's need.

## Research done in T0

See `RESEARCH.md` (veadotube mini behavior + WebSocket API, OBS concepts,
library version snapshot taken 2026-12-25 — re-check every version and
README again at install time in T1; those numbers are a snapshot, not a pin).

## Known problems / blockers

1. **Sandbox ≠ Windows.** WASAPI per-app loopback audio, NSIS installer,
   global hotkeys while a game is focused, real microphone/phone tests
   cannot be verified here. Options: build/test on the user's Windows PC,
   and/or a GitHub Actions `windows-latest` runner for build + automated
   tests (T10 workflow can be pulled forward if needed). Manual tests
   (hearing audio, real phone) always need the user.
2. **System Node is 20** in the sandbox; the app requires Node 24 LTS
   (24.11+). Portable Node 24.24.0 in `/tmp` was used only to prove REA /
   skills CLIs respond. On Windows: install Node 24 LTS officially.
3. **gh missing + GitHub API rate limit (403)** in the sandbox. On Windows:
   `winget install GitHub.cli` then `gh auth login`.
4. **REA `setup` not run** (interactive agent registration). CLI use via
   `npx rea-agents@latest` / npm package works today. Setup on Windows
   writes agent config and asks for approval — do it with the user present.
5. **Windows installer from Linux is doubtful** (electron-builder NSIS
   cross-build usually needs Wine). T1's packaging test is therefore a
   Windows/CI gate, not a sandbox gate.
6. **Per-app audio libraries untested**: `loopback-capture@5.0.0` and
   `@ventsin/audio-capture@0.1.0` both claim WASAPI process loopback on
   Windows; the prompt requires testing both and keeping the one that works
   (T3). `ffmpeg-static` is GPL — do **not** bundle it; an LGPL FFmpeg build
   still needs sourcing + license review if required (see
   `THIRD_PARTY_NOTICES.md`).
7. Unsigned installer → Windows SmartScreen warning (expected; see T10).

## Task board

- [x] T0 Setup + research (partial: Windows-only items pending on user PC)
- [ ] T1 Skeleton + first installer
- [ ] T2 Screen recording
- [ ] T3 Audio sources
- [ ] T4 Character engine
- [ ] T5 Emotions + hotkeys
- [ ] T6 Phone microphone page
- [ ] T7 Voice effects
- [ ] T8 AI voice plugin (optional, after T7)
- [ ] T9 Design polish
- [ ] T10 Updates + website
- [ ] T11 veadotube mini link (optional)
- [ ] T12 Final verification
