const DEFAULT_PUBLIC_ORIGIN = "https://nounstudyhub.online";

function firstHeaderValue(value: string | null) {
  return value?.split(",")[0]?.trim() ?? "";
}

function isLocalHostname(hostname: string) {
  const normalizedHostname = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return normalizedHostname === "localhost"
    || normalizedHostname === "127.0.0.1"
    || normalizedHostname === "::1"
    || normalizedHostname.endsWith(".localhost");
}

function originFromHost(host: string, protocol: string) {
  if (!host || /[\s,/@\\?#]/.test(host)) return null;

  try {
    const url = new URL(`${protocol}://${host}`);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    if (isLocalHostname(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function originFromSiteUrl(value: string | undefined) {
  if (!value?.trim()) return null;

  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || isLocalHostname(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getPublicOrigin(request: Request) {
  const requestUrl = new URL(request.url);
  const forwardedProtocol = firstHeaderValue(request.headers.get("x-forwarded-proto")).toLowerCase();
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? forwardedProtocol
    : requestUrl.protocol.slice(0, -1);
  const forwardedHost = firstHeaderValue(request.headers.get("x-forwarded-host"));
  const host = firstHeaderValue(request.headers.get("host"));

  for (const candidateHost of [forwardedHost, host]) {
    const origin = originFromHost(candidateHost, protocol);
    if (origin) return origin;
  }

  if (isLocalHostname(requestUrl.hostname) && requestUrl.port !== "10000") {
    return requestUrl.origin;
  }

  return originFromSiteUrl(process.env.NEXT_PUBLIC_SITE_URL) ?? DEFAULT_PUBLIC_ORIGIN;
}
