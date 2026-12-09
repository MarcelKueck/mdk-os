/**
 * Readies a connection string for postgres.js. The driver sends URL parameters
 * it does not know to the server as settings, and Postgres rejects
 * `channel_binding`, a libpq-only option that Neon puts in its connection
 * strings. postgres.js has no channel binding, so the parameter is dropped;
 * every other URL comes back unchanged.
 */
export function forPostgresJs(url: string): string {
  const start = url.indexOf("?");
  if (start === -1) return url;
  const params = new URLSearchParams(url.slice(start + 1));
  if (!params.has("channel_binding")) return url;
  params.delete("channel_binding");
  const rest = params.toString();
  return rest ? `${url.slice(0, start)}?${rest}` : url.slice(0, start);
}
