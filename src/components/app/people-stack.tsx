import { cn } from "cn";
import { initials } from "@/lib/format";

const TINTS = ["#f7cf4a", "#bfe9e6", "#ffd3c8", "#d9d0f5"];

/** Overlapping round initials (or photos) for the people on a trip. */
export function PeopleStack({
  people,
  total,
  size = 26,
  ring = "border-card",
  className,
}: {
  people: { name: string; image: string | null }[];
  /** How many people there are in all, when `people` is only the first few. */
  total?: number;
  size?: number;
  /** Border colour class: match whatever the stack sits on. */
  ring?: string;
  className?: string;
}) {
  const extra = Math.max(0, (total ?? people.length) - people.length);
  const bubble = cn("box-border grid shrink-0 place-items-center overflow-hidden rounded-full border-2 font-bold text-[#1b2738]", ring);
  const style = (i: number) => ({ width: size, height: size, fontSize: Math.round(size * 0.42), marginLeft: i ? -Math.round(size * 0.3) : 0 });
  return (
    <span className={cn("flex items-center", className)} aria-hidden="true">
      {people.map((p, i) => (
        <span key={i} className={bubble} style={{ ...style(i), backgroundColor: TINTS[i % TINTS.length] }}>
          {p.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.image} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
          ) : (
            initials(p.name).slice(0, 1)
          )}
        </span>
      ))}
      {extra ? (
        <span className={cn(bubble, "bg-secondary text-foreground")} style={{ ...style(people.length), fontSize: Math.round(size * 0.38) }}>
          +{extra}
        </span>
      ) : null}
    </span>
  );
}
