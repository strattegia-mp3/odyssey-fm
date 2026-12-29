import type { MetadataRoute } from "next";

/** PWA metadata makes Odyssey.fm installable with its proper mobile identity. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Odyssey.fm — sua jornada musical",
    short_name: "Odyssey.fm",
    description: "Explore sua jornada musical e suas faixas épicas.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#080b10",
    theme_color: "#080b10",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/odyssey-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/odyssey-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
