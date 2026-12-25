import { describe, expect, it } from "vitest";
import { compareVersions, parseUpdateManifest } from "../src/shared/updateCheck";

describe("compareVersions", () => {
  it("compares numeric components", () => {
    expect(compareVersions("1.0.1", "1.0.0")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.1")).toBeLessThan(0);
    expect(compareVersions("2.0.0", "10.0.0")).toBeLessThan(0);
  });

  it("treats missing components as zero and ignores a v prefix", () => {
    expect(compareVersions("v1.2", "1.2.0")).toBe(0);
  });

  it("a release sorts after its prerelease", () => {
    expect(compareVersions("1.0.0", "1.0.0-beta.1")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0-beta.2", "1.0.0-beta.1")).toBeGreaterThan(0);
  });
});

describe("parseUpdateManifest", () => {
  const manifest = {
    version: "1.2.0",
    downloadUrl: "https://example.com/Setup.exe",
    notes: "fixes",
    publishedAt: "2026-12-25",
  };

  it("reports update-available for a newer version", () => {
    const r = parseUpdateManifest(manifest, "1.1.0");
    expect(r.status).toBe("update-available");
    if (r.status === "update-available") {
      expect(r.latestVersion).toBe("1.2.0");
      expect(r.downloadUrl).toBe("https://example.com/Setup.exe");
    }
  });

  it("reports up-to-date for the same or older version", () => {
    expect(parseUpdateManifest(manifest, "1.2.0").status).toBe("up-to-date");
    expect(parseUpdateManifest(manifest, "1.3.0").status).toBe("up-to-date");
  });

  it("reports invalid for malformed manifests", () => {
    expect(parseUpdateManifest(null, "1.0.0").status).toBe("invalid");
    expect(parseUpdateManifest({ version: 42 }, "1.0.0").status).toBe("invalid");
    expect(parseUpdateManifest({}, "1.0.0").status).toBe("invalid");
    expect(parseUpdateManifest({ version: "not-a-version!!" }, "1.0.0").status).toBe("invalid");
  });
});
