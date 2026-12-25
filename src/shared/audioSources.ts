// Microphone-list normalization for the Audio tab (T3).
// Chromium returns empty labels (and often empty deviceIds) until the
// user grants microphone permission, and may list the same device more
// than once — the UI needs a clean, de-duplicated option list either way.

export interface DeviceLike {
  deviceId: string;
  kind: string;
  label?: string;
}

export interface MicOption {
  /** deviceId to pass to getUserMedia ({ exact: id }); "" means default device. */
  id: string;
  label: string;
}

/**
 * Filters an enumerateDevices() result down to microphone options:
 * audioinput only, de-duplicated by deviceId (entries with an empty
 * deviceId are kept as separate pre-permission placeholders), labels
 * trimmed, with a generated fallback label for blank ones.
 */
export function listMicrophones(
  devices: readonly DeviceLike[],
  unlabelled: (index: number) => string,
): MicOption[] {
  const seen = new Set<string>();
  const out: MicOption[] = [];
  for (const d of devices) {
    if (d.kind !== "audioinput") continue;
    if (d.deviceId) {
      if (seen.has(d.deviceId)) continue;
      seen.add(d.deviceId);
    }
    const label = (d.label ?? "").trim();
    out.push({ id: d.deviceId, label: label || unlabelled(out.length) });
  }
  return out;
}
