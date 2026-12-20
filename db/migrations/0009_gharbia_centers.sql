-- مراكز الغربية: قاموس أماكن + مصادر Bing News لكل مركز (نفس صيغة المصادر المحلية المُتحقَّق منها).
-- كل رابط هنا رجع عناصر فعلية في فحص 2026-12-20، ويُتحقَّق منه مرة أخرى من داخل الـWorker بعد النشر.

INSERT OR IGNORE INTO locations (name,aliases_json,kind,governorate,scope,needs_review,notes) VALUES
('كفر الزيات','["كفر الزيات","كفرالزيات","مركز كفر الزيات"]','city','الغربية','gharbia',0,'مركز ومدينة كفر الزيات.'),
('زفتى','["زفتى","زفتي","مركز زفتى"]','city','الغربية','gharbia',0,'مركز ومدينة زفتى.'),
('سمنود','["سمنود","مركز سمنود"]','city','الغربية','gharbia',0,'مركز ومدينة سمنود.'),
('بسيون','["بسيون","مركز بسيون"]','city','الغربية','gharbia',0,'مركز ومدينة بسيون.'),
('قطور','["قطور","مركز قطور"]','city','الغربية','gharbia',0,'مركز ومدينة قطور.'),
('السنطة','["السنطة","السنطه","مركز السنطة"]','city','الغربية','gharbia',0,'مركز ومدينة السنطة.'),
('ههيا','["ههيا","مركز ههيا"]','city','الغربية','gharbia',0,'مركز ومدينة ههيا.'),
('الشهداء','["الشهداء","مركز الشهداء"]','city','الغربية','gharbia',0,'مركز ومدينة الشهداء.'),
('طنطا','["طنطا","طنطا الغربية","مركز طنطا"]','city','الغربية','gharbia',0,'عاصمة المحافظة.');

INSERT OR IGNORE INTO sources (key,name,platform,kind,url,homepage,category,scope,access,status,interval_minutes,enabled,notes) VALUES
('bing-kafr-el-zayat','Bing News — كفر الزيات','rss','search','https://www.bing.com/news/search?q=%D9%83%D9%81%D8%B1+%D8%A7%D9%84%D8%B2%D9%8A%D8%A7%D8%AA&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 11 عنصرًا.'),
('bing-zefta','Bing News — زفتى','rss','search','https://www.bing.com/news/search?q=%D8%B2%D9%81%D8%AA%D9%89&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 8 عناصر.'),
('bing-samanoud','Bing News — سمنود','rss','search','https://www.bing.com/news/search?q=%D8%B3%D9%85%D9%86%D9%88%D8%AF&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 10 عناصر.'),
('bing-basyoun','Bing News — بسيون','rss','search','https://www.bing.com/news/search?q=%D8%A8%D8%B3%D9%8A%D9%88%D9%86&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 6 عناصر.'),
('bing-qutur','Bing News — قطور','rss','search','https://www.bing.com/news/search?q=%D9%82%D8%B7%D9%88%D8%B1&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 4 عناصر.'),
('bing-el-santa','Bing News — السنطة','rss','search','https://www.bing.com/news/search?q=%D8%A7%D9%84%D8%B3%D9%86%D8%B7%D8%A9&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 11 عنصرًا.'),
('bing-hehia','Bing News — ههيا','rss','search','https://www.bing.com/news/search?q=%D9%87%D9%87%D9%8A%D8%A7&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 5 عناصر.'),
('bing-el-shohada','Bing News — الشهداء','rss','search','https://www.bing.com/news/search?q=%D8%A7%D9%84%D8%B4%D9%87%D8%AF%D8%A7%D8%A1+%D8%A7%D9%84%D8%BA%D8%B1%D8%A8%D9%8A%D8%A9&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'مركز الغربية — فحص 2026-12-20: 12 عنصرًا.'),
('bing-tanta','Bing News — طنطا','rss','search','https://www.bing.com/news/search?q=%D8%B7%D9%86%D8%B7%D8%A7&format=rss','https://www.bing.com/news','local','gharbia','public','active',45,1,'عاصمة الغربية — سياق للمقارنة مع المحلة.');

-- موقع محلي حقيقي لمراكز الغربية، لكنه متوقف: آخر منشور 14 سبتمبر 2026. مسجَّل ومطفأ حتى يعود للنشر.
INSERT OR IGNORE INTO sources (key,name,platform,kind,url,homepage,category,scope,access,status,interval_minutes,enabled,notes) VALUES
('algharbiaonline-kafr-el-zayat','الغربية أون لاين — كفر الزيات','rss','feed','https://algharbiaonline.com/algharbia-news/kafr-el-zayat/feed/','https://algharbiaonline.com','local','gharbia','public','limited',120,0,'خلاصة حقيقية لكل مركز، لكن الموقع متوقف: آخر منشور 14 سبتمبر 2026. مطفأ حتى يعود للنشر.'),
('algharbiaonline-zefta','الغربية أون لاين — زفتى','rss','feed','https://algharbiaonline.com/algharbia-news/zefta/feed/','https://algharbiaonline.com','local','gharbia','public','limited',120,0,'الموقع متوقف — آخر منشور 14 سبتمبر 2026.'),
('algharbiaonline-samanoud','الغربية أون لاين — سمنود','rss','feed','https://algharbiaonline.com/algharbia-news/samanoud/feed/','https://algharbiaonline.com','local','gharbia','public','limited',120,0,'الموقع متوقف — آخر منشور 14 سبتمبر 2026.');
