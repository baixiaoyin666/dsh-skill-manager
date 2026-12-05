import type { IncomingMessage } from "node:http";

export function isIPv4Loopback(v4: string): boolean {
  const parts = v4.split(".");
  return parts.length === 4 && parts[0] === "127" &&
    parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (address === undefined) return false;
  const normalized = address.toLowerCase();
  if (normalized === "::1") return true;
  if (normalized.startsWith("::ffff:")) return isIPv4Loopback(normalized.slice("::ffff:".length));
  return isIPv4Loopback(normalized);
}

export function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  return isIPv4Loopback(hostname);
}

export function isProxiedRequest(request: IncomingMessage): boolean {
  return request.headers["cf-connecting-ip"] !== undefined ||
    request.headers["x-forwarded-for"] !== undefined;
}

export function isLoopbackRequest(request: IncomingMessage): boolean {
  if (isProxiedRequest(request)) return false;
  if (!isLoopbackAddress(request.socket.remoteAddress)) return false;
  const host = request.headers.host;
  if (host) {
    const hostname = host.split(":")[0].toLowerCase();
    if (!isLoopbackHostname(hostname)) return false;
  }
  const secFetchSite = request.headers["sec-fetch-site"];
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") return false;
  return true;
}

export function denyIfNotLoopback(request: IncomingMessage): boolean {
  return !isLoopbackRequest(request);
}
