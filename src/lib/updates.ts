import type { UpdateCheckResult } from "../types/models";

export const APP_VERSION = "0.5.2";
export const RELEASES_API_URL =
  "https://api.github.com/repos/thomasthomas882/BetterTaskManager/releases/latest";
export const RELEASES_PAGE_URL =
  "https://github.com/thomasthomas882/BetterTaskManager/releases/latest";

function parseSemver(raw: string): [number, number, number] {
  const clean = raw.trim().replace(/^v/i, "").split("-")[0];
  const [a = "0", b = "0", c = "0"] = clean.split(".");
  return [
    Number.parseInt(a, 10) || 0,
    Number.parseInt(b, 10) || 0,
    Number.parseInt(c, 10) || 0,
  ];
}

export function compareSemver(current: string, latest: string): number {
  const [cMaj, cMin, cPat] = parseSemver(current);
  const [lMaj, lMin, lPat] = parseSemver(latest);
  if (lMaj !== cMaj) return lMaj > cMaj ? 1 : -1;
  if (lMin !== cMin) return lMin > cMin ? 1 : -1;
  if (lPat !== cPat) return lPat > cPat ? 1 : -1;
  return 0;
}

interface GithubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GithubReleasePayload {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  assets?: GithubAsset[];
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const checkedAtMs = Date.now();
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(RELEASES_API_URL, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!resp.ok) {
      return {
        currentVersion: APP_VERSION,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: RELEASES_PAGE_URL,
        portableUrl: null,
        setupUrl: null,
        publishedAt: null,
        checkedAtMs,
        error: `GitHub API returned HTTP ${resp.status}`,
      };
    }

    const data = (await resp.json()) as GithubReleasePayload;
    const tag = (data.tag_name ?? "").trim();
    const latestVersion = tag ? tag.replace(/^v/i, "") : null;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const portableUrl =
      assets.find((a) => a.name?.toLowerCase().includes("portable"))?.browser_download_url ??
      null;
    const setupUrl =
      assets.find((a) => a.name?.toLowerCase().includes("setup"))?.browser_download_url ??
      null;

    return {
      currentVersion: APP_VERSION,
      latestVersion,
      updateAvailable: latestVersion ? compareSemver(APP_VERSION, latestVersion) > 0 : false,
      releaseUrl: data.html_url || RELEASES_PAGE_URL,
      portableUrl,
      setupUrl,
      publishedAt: data.published_at ?? null,
      checkedAtMs,
      error: null,
    };
  } catch (err) {
    return {
      currentVersion: APP_VERSION,
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: RELEASES_PAGE_URL,
      portableUrl: null,
      setupUrl: null,
      publishedAt: null,
      checkedAtMs,
      error: err instanceof Error ? err.message : "Could not reach GitHub releases.",
    };
  }
}
