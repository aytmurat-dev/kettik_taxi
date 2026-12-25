-- CHECK yangi ustun bilan birga qo'shiladi. Jadval qayta qurilmaydi: DROP TABLE posts/users ON DELETE CASCADE
-- orqali amallar, shikoyatlar va mashinalarni ham o'chirib yuborardi. Mos kelmaydigan eski qator bo'lsa,
-- migratsiya xato beradi va hech narsa o'zgarmaydi
ALTER TABLE `posts` ADD `ops_at` integer DEFAULT 0 NOT NULL
	CONSTRAINT `posts_valid` CHECK (kind IN ('now', 'sched', 'pass') AND status IN ('active', 'closed') AND people >= 0);--> statement-breakpoint
-- ops_at, ops_n: joriy daqiqadagi amallar soni. post_events dan sanash e'lonning butun tarixini o'qirdi
ALTER TABLE `posts` ADD `ops_n` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Kod uni o'qimaydi. posts.close_reason, post_events.actor_id va action esa faqat yoziladi: nizoda qo'lda tekshirish uchun
ALTER TABLE `posts` DROP COLUMN `hide_phone`;--> statement-breakpoint
-- ops_day, ops_n: shu odamning kunlik o'zgarishlari (UTC kuni, 05:00 da yangilanadi)
ALTER TABLE `users` ADD `ops_day` integer DEFAULT 0 NOT NULL
	CONSTRAINT `users_valid` CHECK (role IN ('passenger', 'driver') AND alphabet IN ('lat', 'cyr'));--> statement-breakpoint
ALTER TABLE `users` ADD `ops_n` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Raqam Telegram orqali oxirgi marta tasdiqlangan vaqt
ALTER TABLE `users` ADD `phone_at` integer;--> statement-breakpoint
-- Ko'rilmagan shikoyati bor hisob o'chirilsa, blok uchun vaqtincha saqlangan raqam
ALTER TABLE `users` ADD `phone_kept` text;--> statement-breakpoint
UPDATE `users` SET `phone_at` = unixepoch() WHERE phone IS NOT NULL;--> statement-breakpoint
ALTER TABLE `vehicles` ADD `created_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `vehicles_plate` ON `vehicles` (`plate`);--> statement-breakpoint
CREATE INDEX `reports_by` ON `reports` (`reporter_id`,`created_at`);--> statement-breakpoint
-- Jurnalda ism o'rniga ID turadi, ism ko'rsatishda olinadi: hisob o'chsa, u ham yo'qoladi
ALTER TABLE `admin_log` ADD `user_id` integer;
