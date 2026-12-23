-- Qo'lda qo'shilgan: WITHOUT ROWID har yozuvda bitta qator tejaydi (kunlik yozish limiti uchun)
CREATE TABLE `admin_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`admin_id` integer NOT NULL,
	`action` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `blocks` (
	`value` text PRIMARY KEY NOT NULL,
	`admin_id` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `counters` (
	`day` text NOT NULL,
	`name` text NOT NULL,
	`value` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `name`)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `districts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name_lat` text NOT NULL,
	`name_cyr` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `group_messages` (
	`post_id` integer NOT NULL,
	`chat_id` integer NOT NULL,
	`is_group` integer NOT NULL,
	`message_id` integer,
	`want_rev` integer NOT NULL,
	`shown_rev` integer DEFAULT 0 NOT NULL,
	`next_at` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`post_id`, `chat_id`),
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX `gm_dirty` ON `group_messages` (`next_at`) WHERE want_rev > shown_rev;--> statement-breakpoint
CREATE TABLE `group_routes` (
	`chat_id` integer NOT NULL,
	`from_district` integer NOT NULL,
	`to_district` integer NOT NULL,
	PRIMARY KEY(`chat_id`, `from_district`, `to_district`),
	FOREIGN KEY (`chat_id`) REFERENCES `groups`(`chat_id`) ON UPDATE cascade ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `groups` (
	`chat_id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`alphabet` text DEFAULT 'lat' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`prio` integer NOT NULL,
	`payload` text NOT NULL,
	`dedupe` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`not_before` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_dedupe_unique` ON `outbox` (`dedupe`);--> statement-breakpoint
CREATE INDEX `outbox_due` ON `outbox` (`prio`) WHERE status = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_match` ON `outbox` (`user_id`) WHERE kind = 'match' AND status = 'pending';--> statement-breakpoint
CREATE TABLE `phone_views` (
	`user_id` integer NOT NULL,
	`post_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `post_id`)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `post_events` (
	`post_id` integer NOT NULL,
	`key` text NOT NULL,
	`actor_id` integer NOT NULL,
	`action` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`post_id`, `key`),
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `posts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` integer NOT NULL,
	`kind` text NOT NULL,
	`from_district` integer NOT NULL,
	`from_stop` integer NOT NULL,
	`to_district` integer NOT NULL,
	`to_stop` integer NOT NULL,
	`price` integer,
	`depart_at` integer,
	`seats_total` integer DEFAULT 0 NOT NULL,
	`seats_free` integer DEFAULT 0 NOT NULL,
	`people` integer DEFAULT 0 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`hide_phone` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`close_reason` text,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`rev` integer DEFAULT 1 NOT NULL,
	`last_key` text,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "seats_range" CHECK("posts"."seats_free" >= 0 AND "posts"."seats_free" <= "posts"."seats_total"),
	CONSTRAINT "two_stops" CHECK("posts"."from_stop" <> "posts"."to_stop")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `posts_open` ON `posts` (`owner_id`,`kind`) WHERE status <> 'closed';--> statement-breakpoint
CREATE INDEX `posts_owner` ON `posts` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `posts_route` ON `posts` (`from_district`,`to_district`) WHERE status <> 'closed';--> statement-breakpoint
CREATE INDEX `posts_expiry` ON `posts` (`expires_at`) WHERE status <> 'closed';--> statement-breakpoint
CREATE TABLE `reports` (
	`post_id` integer NOT NULL,
	`reporter_id` integer NOT NULL,
	`reason` text NOT NULL,
	`done` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`post_id`, `reporter_id`),
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stops` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`district_id` integer NOT NULL,
	`name_lat` text NOT NULL,
	`name_cyr` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`district_id`) REFERENCES `districts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`phone` text,
	`role` text,
	`alphabet` text,
	`notify` integer DEFAULT 1 NOT NULL,
	`bot_ok` integer DEFAULT 0 NOT NULL,
	`last_from` integer,
	`last_to` integer,
	`last_match_at` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_phone_unique` ON `users` (`phone`);--> statement-breakpoint
CREATE TABLE `vehicles` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`brand` text NOT NULL,
	`color` text NOT NULL,
	`plate` text NOT NULL,
	`seats` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "vehicle_seats" CHECK("vehicles"."seats" BETWEEN 1 AND 20)
);
