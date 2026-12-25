// Update-manifest parsing + semver-ish comparison for the in-app
// "Check for updates" button. The downloadable artifacts themselves are
// served from GitHub Releases; the static updates site (Vercel) hosts the
// manifest at /updates/latest.json. electron-updater handles the actual
// installer download/quit-and-install (see main process, T10).

export interface UpdateManifest {
  version: string;
  downloadUrl?: string;
  notes?: string;
  publishedAt?: string;
}

export type UpdateCheckResult =
  | { status: "update-available"; latestVersion: string; downloadUrl: string; notes: string }
  | { status: "up-to-date"; latestVersion: string }
  | { status: "invalid"; error: string };

interface ParsedVersion {
  parts: number[];
  prerelease: string[];
}

function parseVersion(v: string): ParsedVersion | null {
  const clean = v.trim().replace(/^v/i, "");
  const [core, pre] = clean.split("-", 2);
  if (!core || !/^\d+(\.\d+)*$/.test(core)) return null;
  if (pre !== undefined && !/^[0-9A-Za-z-.]+$/.test(pre)) return null;
  return {
    parts: core.split(".").map(Number),
    prerelease: pre ? pre.split(".") : [],
  };
}

/** Returns >0 if a>b, <0 if a<b, 0 if equal. Release > prerelease. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  const len = Math.max(pa.parts.length, pb.parts.length);
  for (let i = 0; i < len; i++) {
    const d = (pa.parts[i] ?? 0) - (pb.parts[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const plen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < plen; i++) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = Number(x);
    const yn = Number(y);
    if (Number.isFinite(xn) && Number.isFinite(yn)) {
      if (xn !== yn) return xn - yn;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function parseUpdateManifest(input: unknown, currentVersion: string): UpdateCheckResult {
  if (typeof input !== "object" || input === null) {
    return { status: "invalid", error: "manifest is not an object" };
  }
  const m = input as Record<string, unknown>;
  if (typeof m.version !== "string" || !parseVersion(m.version)) {
    return { status: "invalid", error: "manifest version missing or malformed" };
  }
  if (compareVersions(m.version, currentVersion) > 0) {
    return {
      status: "update-available",
      latestVersion: m.version,
      downloadUrl: typeof m.downloadUrl === "string" ? m.downloadUrl : "",
      notes: typeof m.notes === "string" ? m.notes : "",
    };
  }
  return { status: "up-to-date", latestVersion: m.version };
}
