"use client";

import { useState } from "react";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { cn } from "cn";
import type { CoverPhoto, TripCover as Cover } from "@/lib/trip/types";

/**
 * What sits at the top of a trip: a photo of the place (from Unsplash or Wikimedia Commons, with its author credited),
 * or, when there is none, a flat drawn scene picked from the trip's name, and otherwise from its id
 * so it never changes between visits.
 */
export const SCENES = ["beach", "mountains", "city", "hills", "desert", "night"] as const;
export type Scene = (typeof SCENES)[number];

const HINTS: [Scene, RegExp][] = [
  ["beach", /beach|coast|island|goa|bali|maldiv|phuket|andaman|hawaii|krabi|lakshadweep|gokarna|pondi|sri lanka|seychell|mauritius|zanzibar/i],
  ["mountains", /mountain|himal|trek|alps|manali|ladakh|leh|spiti|kashmir|sikkim|nepal|swiss|shimla|kasol|darjeeling|uttarakhand|patagonia|ski/i],
  ["hills", /hill|valley|wayanad|munnar|ooty|coorg|kodai|tea|meghalaya|shillong|kerala|countryside|tuscany|road ?trip|forest|safari|jungle/i],
  ["desert", /desert|dune|jaisalmer|rajasthan|jodhpur|dubai|sahara|egypt|jordan|petra|morocco|kutch|arizona|vegas/i],
  ["night", /camp|aurora|northern lights|iceland|norway|finland|lapland|stargaz|new year|night/i],
  ["city", /city|tokyo|kyoto|york|london|paris|mumbai|delhi|bengaluru|bangalore|singapore|bangkok|hong kong|seoul|berlin|rome|barcelona|amsterdam|istanbul|weekend/i],
];

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function sceneFor(seed: string, title = ""): Scene {
  for (const [scene, pattern] of HINTS) if (pattern.test(title)) return scene;
  return SCENES[hash(seed) % SCENES.length];
}

/** "In 12 days", "Happening now", "Memories": a friendly read on when the trip is. */
export function tripMoment(startDate: string | null, endDate: string | null, today = new Date()): { label: string; tone: "soon" | "now" | "past" | "someday" } {
  if (!startDate) return { label: "Someday", tone: "someday" };
  const untilStart = differenceInCalendarDays(parseISO(startDate), today);
  const untilEnd = differenceInCalendarDays(parseISO(endDate ?? startDate), today);
  if (untilStart > 1) return { label: untilStart > 60 ? `In ${Math.round(untilStart / 30)} months` : `In ${untilStart} days`, tone: "soon" };
  if (untilStart === 1) return { label: "Tomorrow!", tone: "soon" };
  if (untilEnd >= 0) return { label: untilStart === 0 ? "Starts today" : "Happening now", tone: "now" };
  return { label: "Memories", tone: "past" };
}

const withUtm = (url: string) => `${url}${url.includes("?") ? "&" : "?"}utm_source=trippy&utm_medium=referral`;

/** An Unsplash image address cropped to the size we show it at. Wikimedia ones are already 1600px wide and stay as they are. */
function sized(photo: CoverPhoto, w: number, h: number) {
  if (photo.source === "wikimedia") return photo.url;
  return `${photo.url}${photo.url.includes("?") ? "&" : "?"}w=${w}&h=${h}&fit=crop&crop=entropy&q=70&auto=format`;
}

export const coverPhoto = (cover: Cover | null | undefined): CoverPhoto | null => (cover?.kind === "photo" ? cover : null);

/**
 * Fills its box with the trip's photo or drawn scene. `wide` asks for a larger image (banners);
 * cards use the smaller one.
 */
export function TripCover({
  cover,
  seed,
  title,
  wide = false,
  className,
}: {
  cover?: Cover | null;
  seed: string;
  title?: string;
  wide?: boolean;
  className?: string;
}) {
  const photo = coverPhoto(cover);
  const [failedId, setFailedId] = useState<string | null>(null);
  if (photo && failedId !== photo.id) {
    const [w, h] = wide ? [1200, 400] : [640, 320];
    return (
      <div className={cn("size-full overflow-hidden bg-primary-soft", className)} style={photo.color ? { backgroundColor: photo.color } : undefined}>
        {/* Unsplash asks for its photos to be loaded straight from its own addresses, and Wikimedia's are already sized thumbnails, so no image optimiser here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={photo.id}
          src={sized(photo, w, h)}
          srcSet={photo.source === "wikimedia" ? undefined : `${sized(photo, w, h)} 1x, ${sized(photo, w * 2, h * 2)} 2x`}
          alt=""
          decoding="async"
          className="block size-full object-cover"
          onError={() => setFailedId(photo.id)}
        />
      </div>
    );
  }
  const Art = ART[sceneFor(seed, title)];
  return (
    <svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className={cn("block size-full", className)}>
      <Art />
    </svg>
  );
}

/**
 * The trip's photo blurred past recognition, behind the whole page, so the glass panes over it pick up its colours.
 * Renders nothing for a drawn scene: the app's usual wash stays.
 */
export function TripBackdrop({ cover }: { cover?: Cover | null }) {
  const photo = coverPhoto(cover);
  const [failedId, setFailedId] = useState<string | null>(null);
  if (!photo || failedId === photo.id) return null;
  return (
    <div className="backdrop backdrop-photo" aria-hidden="true">
      {/* A tiny copy is enough for something this blurred. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={photo.id} src={sized(photo, 160, 160)} alt="" decoding="async" onError={() => setFailedId(photo.id)} />
    </div>
  );
}

/**
 * "Photo: Name / Unsplash", linking to both, as Unsplash asks; or "Photo: Name / Wikimedia Commons (licence)",
 * linking to the file page. Renders nothing for a drawn scene.
 */
export function CoverCredit({ cover, className }: { cover?: Cover | null; className?: string }) {
  const photo = coverPhoto(cover);
  if (!photo) return null;
  const link = "rounded-sm underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none";
  if (photo.source === "wikimedia") {
    return (
      <span
        className={cn(
          "inline-flex max-w-full items-center gap-1 rounded-full bg-[rgb(16_24_40/0.72)] px-2 py-[3px] text-[11px] leading-4 font-medium text-white",
          className,
        )}
      >
        <a href={photo.pageUrl} target="_blank" rel="noreferrer" className={cn(link, "truncate")}>
          Photo: {photo.author} / Wikimedia Commons{photo.license ? ` (${photo.license})` : ""}
        </a>
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full bg-[rgb(16_24_40/0.72)] px-2 py-[3px] text-[11px] leading-4 font-medium text-white",
        className,
      )}
    >
      <span className="truncate">
        Photo:{" "}
        <a href={withUtm(photo.authorUrl)} target="_blank" rel="noreferrer" className={link}>
          {photo.author}
        </a>
      </span>
      <span aria-hidden="true">/</span>
      <a href={withUtm("https://unsplash.com/")} target="_blank" rel="noreferrer" className={link}>
        Unsplash
      </a>
    </span>
  );
}

function Beach() {
  return (
    <>
      <rect width="400" height="200" fill="#fde6a8" />
      <circle cx="282" cy="104" r="46" fill="#f2735a" />
      <rect y="104" width="400" height="96" fill="#3bbcc0" />
      <path d="M0 128 Q50 116 100 128 T200 128 T300 128 T400 128 V146 H0Z" fill="#7fd6d6" />
      <path d="M0 200 V158 C80 138 170 150 250 200Z" fill="#fff4d6" />
    </>
  );
}

function Mountains() {
  return (
    <>
      <rect width="400" height="200" fill="#d9eef0" />
      <circle cx="306" cy="66" r="26" fill="#f7cf4a" />
      <path d="M-20 200 L110 70 L190 150 L260 90 L420 200Z" fill="#7fb8c4" />
      <path d="M110 70 L130 90 L118 85 L108 95 L98 85 L90 90Z" fill="#ffffff" />
      <path d="M120 200 L280 100 L440 200Z" fill="#0a7c8c" />
      <path d="M0 200 V178 C100 162 240 188 400 170 V200Z" fill="#075e6b" />
    </>
  );
}

function City() {
  return (
    <>
      <rect width="400" height="200" fill="#f9a58f" />
      <circle cx="200" cy="124" r="52" fill="#fde6a8" />
      <g fill="#44567a">
        <rect x="20" y="96" width="44" height="104" rx="2" />
        <rect x="96" y="70" width="36" height="130" rx="2" />
        <rect x="170" y="104" width="50" height="96" rx="2" />
        <rect x="250" y="62" width="40" height="138" rx="2" />
        <rect x="320" y="90" width="48" height="110" rx="2" />
      </g>
      <g fill="#1b2738">
        <rect x="0" y="130" width="60" height="70" rx="2" />
        <rect x="70" y="112" width="44" height="88" rx="2" />
        <rect x="132" y="140" width="56" height="60" rx="2" />
        <rect x="204" y="120" width="40" height="80" rx="2" />
        <rect x="262" y="136" width="60" height="64" rx="2" />
        <rect x="336" y="116" width="64" height="84" rx="2" />
      </g>
    </>
  );
}

function Hills() {
  return (
    <>
      <rect width="400" height="200" fill="#d9eef0" />
      <circle cx="96" cy="70" r="26" fill="#f7cf4a" />
      <path d="M0 200 V124 C70 94 140 104 200 128 C260 152 330 120 400 104 V200Z" fill="#a9dcc0" />
      <path d="M0 200 V150 C80 124 160 142 220 156 C290 174 350 150 400 140 V200Z" fill="#5bb592" />
      <path d="M0 200 V176 C90 158 180 182 260 172 C320 166 370 172 400 166 V200Z" fill="#2a7d63" />
    </>
  );
}

function Desert() {
  return (
    <>
      <rect width="400" height="200" fill="#fde6a8" />
      <circle cx="112" cy="88" r="30" fill="#f2735a" />
      <path d="M0 200 V132 C80 102 150 112 210 136 C270 160 340 130 400 112 V200Z" fill="#f4b860" />
      <path d="M0 200 V160 C90 134 170 154 240 166 C310 178 360 160 400 150 V200Z" fill="#e8953f" />
      <path d="M0 200 V184 C100 170 200 190 290 180 C340 176 380 180 400 178 V200Z" fill="#c9722b" />
    </>
  );
}

function Night() {
  return (
    <>
      <rect width="400" height="200" fill="#1b2738" />
      <path d="M-20 84 C80 44 170 104 260 64 C320 40 380 64 420 50" fill="none" stroke="#3bbcc0" strokeWidth="16" strokeLinecap="round" opacity="0.4" />
      <circle cx="304" cy="68" r="20" fill="#fde6a8" />
      <g fill="#ffffff">
        <circle cx="50" cy="56" r="1.8" />
        <circle cx="120" cy="48" r="1.4" />
        <circle cx="186" cy="62" r="1.8" />
        <circle cx="238" cy="46" r="1.4" />
        <circle cx="366" cy="54" r="1.8" />
      </g>
      <path d="M-20 200 L100 104 L170 152 L250 90 L420 200Z" fill="#2f4567" />
      <path d="M0 200 V176 C100 160 240 186 400 168 V200Z" fill="#0f1a2b" />
    </>
  );
}

const ART: Record<Scene, () => React.ReactNode> = {
  beach: Beach,
  mountains: Mountains,
  city: City,
  hills: Hills,
  desert: Desert,
  night: Night,
};
