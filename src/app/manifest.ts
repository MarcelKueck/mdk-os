import type { MetadataRoute } from "next";

/**
 * Installable as a PWA, so the timer is one tap from the phone's home screen.
 * No service worker: timer state lives on the server and should never be
 * served stale from a cache.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MDK OS",
    short_name: "MDK OS",
    description: "Zeiterfassung, Kunden und Monatsabschluss",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0a0e1a",
    theme_color: "#0a0e1a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
