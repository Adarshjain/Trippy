import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree, Geist_Mono } from "next/font/google";
import { PullToRefresh } from "@/components/app/pull-to-refresh";
import { ThemeProvider } from "@/components/app/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const sans = Figtree({ variable: "--font-sans", subsets: ["latin"] });
const heading = Bricolage_Grotesque({ variable: "--font-heading", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Trippy", template: "%s · Trippy" },
  description: "Plan trips together: places, days, maps, bookings and budget in one place.",
  applicationName: "Trippy",
  appleWebApp: { capable: true, title: "Trippy", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Bottom sheets hold forms: let the on-screen keyboard shrink the page instead of covering them.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fdf9f0" },
    { media: "(prefers-color-scheme: dark)", color: "#111a2e" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${heading.variable} ${mono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col bg-background text-foreground">
        {/* Sits behind every page; a trip lays its own photo over it. */}
        <div className="backdrop" aria-hidden="true">
          <div className="backdrop-wash" />
        </div>
        <ThemeProvider>
          <TooltipProvider delay={300}>{children}</TooltipProvider>
          <Toaster position="top-center" />
          <PullToRefresh />
        </ThemeProvider>
      </body>
    </html>
  );
}
