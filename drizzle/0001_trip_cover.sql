ALTER TABLE "sections" ALTER COLUMN "color" SET DEFAULT '#0a7c8c';--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "cover" jsonb;--> statement-breakpoint
UPDATE "sections" SET "color" = CASE "color"
  WHEN '#ef4444' THEN '#c9452c'
  WHEN '#f97316' THEN '#a16207'
  WHEN '#eab308' THEN '#44567a'
  WHEN '#22c55e' THEN '#2a7d63'
  WHEN '#14b8a6' THEN '#0a7c8c'
  WHEN '#3b82f6' THEN '#3b6fd4'
  WHEN '#8b5cf6' THEN '#7c5cd6'
  WHEN '#ec4899' THEN '#c2377a'
  ELSE "color" END;
