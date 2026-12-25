-- Guruhga post chiqarish olib tashlandi. Faqat e'lon egasining bot chatidagi xabari qoladi
DROP TABLE `group_routes`;--> statement-breakpoint
DROP TABLE `groups`;--> statement-breakpoint
DELETE FROM `group_messages` WHERE is_group = 1;--> statement-breakpoint
ALTER TABLE `group_messages` DROP COLUMN `is_group`;--> statement-breakpoint
ALTER TABLE `group_messages` RENAME TO `bot_messages`;
