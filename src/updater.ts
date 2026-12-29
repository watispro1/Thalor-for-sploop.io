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
  const match = source.match(/\/\/\s*@version\s+([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)(?:\+[0-9A-Za-z.-]+)?\s*$/m);
  return match ? match[1]! : null;
}

interface Semver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(version: string): Semver | null {
  const identifier = "(?:0|[1-9]\\d*|(?=[0-9A-Za-z-]*[A-Za-z-])[0-9A-Za-z-]+)";
  const match = version.match(new RegExp(`^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${identifier}(?:\\.${identifier})*))?(?:\\+[0-9A-Za-z.-]+)?$`));
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4]?.split(".") ?? [],
  };
}

/** Compares Semantic Versioning 2.0.0 versions. Invalid values compare as equal. */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return 0;
  for (const key of ["major", "minor", "patch"] as const) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    if (left.prerelease.length !== right.prerelease.length) return left.prerelease.length === 0 ? 1 : -1;
    return 0;
  }
  const len = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < len; i++) {
    const l = left.prerelease[i];
    const r = right.prerelease[i];
    if (l === undefined || r === undefined) return l === undefined ? -1 : 1;
    if (l === r) continue;
    const lNumeric = /^\d+$/.test(l);
    const rNumeric = /^\d+$/.test(r);
    if (lNumeric && rNumeric) return Number(l) > Number(r) ? 1 : -1;
    if (lNumeric !== rNumeric) return lNumeric ? -1 : 1;
    return l > r ? 1 : -1;
  }
  return 0;
}

export async function checkForUpdates(
  currentVersion: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();
  const controller = typeof AbortController === "undefined" ? null : new AbortController();
  const timeout = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(`${UPDATE_RAW_URL}?t=${checkedAt}`, { cache: "no-store", signal: controller?.signal });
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
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
