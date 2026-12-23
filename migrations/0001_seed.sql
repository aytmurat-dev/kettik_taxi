-- Nókis shahri va 16 ta tuman. Boshida faqat Nókis va Kegeyli yoqilgan.
INSERT INTO districts (name_lat, name_cyr, sort, enabled) VALUES
 ('Nókis', 'Нөкис', 1, 1), ('Kegeyli', 'Кегейли', 2, 1),
 ('Ámiwdárya', 'Әмиўдәрья', 3, 0), ('Beruniy', 'Беруний', 4, 0), ('Bozataw', 'Бозатаў', 5, 0),
 ('Shımbay', 'Шымбай', 6, 0), ('Ellikqala', 'Елликқала', 7, 0), ('Moynaq', 'Мойнақ', 8, 0),
 ('Nókis rayonı', 'Нөкис районы', 9, 0), ('Qanlıkól', 'Қанлыкөл', 10, 0), ('Qaraózek', 'Қараөзек', 11, 0),
 ('Qońırat', 'Қоңырат', 12, 0), ('Shomanay', 'Шоманай', 13, 0), ('Taqıyatas', 'Тақыятас', 14, 0),
 ('Taxtakópir', 'Тахтакөпир', 15, 0), ('Tórtkúl', 'Төрткүл', 16, 0), ('Xojeli', 'Хожели', 17, 0);
--> statement-breakpoint
INSERT INTO settings (key, value) VALUES ('duration', '90'), ('warn', '15'), ('places_v', '1');
