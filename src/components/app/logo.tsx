import { useId } from "react";
import { cn } from "cn";

/** The Trippy mark: a sun going down over the sea. */
export function LogoMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      <defs>
        <clipPath id={id}>
          <rect width="32" height="32" rx="10" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="32" height="32" fill="#f2735a" />
        <circle cx="16" cy="17" r="7.5" fill="#f7cf4a" />
        <path d="M0 19 Q4 16 8 19 T16 19 T24 19 T32 19 V32 H0Z" fill="#0a7c8c" />
        <path d="M0 25 Q4 22 8 25 T16 25 T24 25 T32 25 V32 H0Z" fill="#3bbcc0" />
      </g>
    </svg>
  );
}

export function Logo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-heading text-[1.375rem] leading-none font-bold tracking-tight", className)}>
      <LogoMark className={markClassName} />
      Trippy
    </span>
  );
}
