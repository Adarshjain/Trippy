import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Trippy",
    short_name: "Trippy",
    description: "Plan trips together.",
    start_url: "/",
    display: "standalone",
    background_color: "#fdf9f0",
    theme_color: "#fdf9f0",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
