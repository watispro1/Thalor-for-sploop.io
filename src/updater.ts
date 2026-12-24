export const UPDATE_RAW_URL =
  "https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js";

export interface UpdateCheckResult {
  checkedAt: number;
  currentVersion: string;
  remoteVersion: string | null;
  updateAvailable: boolean;
  downloadUrl: string;
  error?: string;
}

export function parseUserscriptVersion(source: string): string | null {
  const match = source.match(/\/\/\s*@version\s+([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)/);
  return match ? match[1]! : null;
}

export function compareSemver(a: string, b: string): number {
  const clean = (v: string) => v.split("-")[0]!.split(".").map((n) => parseInt(n, 10) || 0);
  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export async function checkForUpdates(
  currentVersion: string,
  fetchImpl: typeof fetch = fetch,
): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();
  try {
    const res = await fetchImpl(`${UPDATE_RAW_URL}?t=${checkedAt}`, { cache: "no-store" });
    if (!res.ok) {
      return {
        checkedAt,
        currentVersion,
        remoteVersion: null,
        updateAvailable: false,
        downloadUrl: UPDATE_RAW_URL,
        error: `HTTP ${res.status}`,
      };
    }
    const text = await res.text();
    const remoteVersion = parseUserscriptVersion(text.slice(0, 1500));
    if (!remoteVersion) {
      return {
        checkedAt,
        currentVersion,
        remoteVersion: null,
        updateAvailable: false,
        downloadUrl: UPDATE_RAW_URL,
        error: "Could not parse @version",
      };
    }
    return {
      checkedAt,
      currentVersion,
      remoteVersion,
      updateAvailable: compareSemver(remoteVersion, currentVersion) > 0,
      downloadUrl: UPDATE_RAW_URL,
    };
  } catch (err) {
    return {
      checkedAt,
      currentVersion,
      remoteVersion: null,
      updateAvailable: false,
      downloadUrl: UPDATE_RAW_URL,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}
