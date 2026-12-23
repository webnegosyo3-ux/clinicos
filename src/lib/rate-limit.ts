/**
 * Minimal in-memory rate limiter for the public booking endpoints.
 * Good enough for a single Next.js server process; restarts reset the window.
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 30;

const hits = new Map<string, number[]>();

export function tooManyRequests(
  key: string,
  maxRequests = MAX_REQUESTS,
  windowMs = WINDOW_MS
): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter(
    (time) => now - time < windowMs
  );
  if (recent.length >= maxRequests) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}
