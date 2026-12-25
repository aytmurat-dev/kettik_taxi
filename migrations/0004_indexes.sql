-- Yo'nalish bo'yicha qidiruv jonli ro'yxat xotirasida bajariladi: indeks faqat yozish limitini yeydi
DROP INDEX `posts_route`;--> statement-breakpoint
-- O'chirilgan hisoblarni tozalash har soat butun jadvalni o'qimasin
CREATE INDEX `users_deleted` ON `users` (`deleted_at`) WHERE deleted_at IS NOT NULL;
