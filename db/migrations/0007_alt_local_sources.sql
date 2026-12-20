-- بدائل محلية لمصادر Google News المحجوبة من شبكة Cloudflare.
-- كل مصدر هنا تم اختباره بطلب حقيقي من الـWorker المنشور وأعاد عناصر فعلية.
INSERT OR IGNORE INTO sources (key,name,platform,kind,url,homepage,category,scope,access,status,interval_minutes,enabled,notes) VALUES
('bing-mahalla','Bing News — المحلة الكبرى','rss','search','https://www.bing.com/news/search?q=%D8%A7%D9%84%D9%85%D8%AD%D9%84%D8%A9+%D8%A7%D9%84%D9%83%D8%A8%D8%B1%D9%89&format=rss','https://www.bing.com/news','local','mahalla','public','active',30,1,'بديل Google News — مُتحقَّق من داخل الـWorker (12 عنصرًا).'),
('bing-gharbia','Bing News — الغربية','rss','search','https://www.bing.com/news/search?q=%D8%A7%D9%84%D8%BA%D8%B1%D8%A8%D9%8A%D8%A9+%D9%85%D8%B5%D8%B1&format=rss','https://www.bing.com/news','local','gharbia','public','active',30,1,'بديل Google News — مُتحقَّق من داخل الـWorker (10 عناصر).'),
('bing-ghazl','Bing News — غزل المحلة','rss','search','https://www.bing.com/news/search?q=%D8%BA%D8%B2%D9%84+%D8%A7%D9%84%D9%85%D8%AD%D9%84%D8%A9&format=rss','https://www.bing.com/news','sports','mahalla','public','active',30,1,'بديل Google News — مُتحقَّق من داخل الـWorker (11 عنصرًا).'),
('vetogate','فيتو','rss','feed','https://www.vetogate.com/rss','https://www.vetogate.com','news','egypt','public','active',45,1,'موقع مصري عام — مُتحقَّق من داخل الـWorker (30 عنصرًا).');

UPDATE sources SET enabled = 0, status = 'limited',
  notes = 'محجوب من شبكة Cloudflare (HTTP 503). البدائل المحلية مفعّلة: Bing News ×3 + فيتو.'
WHERE key IN ('gnews-mahalla','gnews-ghazl','gnews-gharbia','gnews-egypt');
