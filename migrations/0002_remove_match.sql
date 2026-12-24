DROP INDEX `outbox_match`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `notify`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `last_match_at`;