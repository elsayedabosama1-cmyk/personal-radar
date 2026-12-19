-- مصادر المرحلة الأولى — كل رابط هنا اتفحص فعليًا بتاريخ 2026-12-20 من بيئة التشغيل.
-- المصادر التي تحتاج مفاتيح أو موافقات مسجّلة كـ needs_setup ومطفأة، ولا تُدّعي كمتاحة.

INSERT OR IGNORE INTO sources (key,name,platform,kind,url,homepage,category,scope,access,status,interval_minutes,enabled,notes) VALUES
('gnews-mahalla','أخبار المحلة الكبرى (Google News)','rss','search','https://news.google.com/rss/search?q=%D8%A7%D9%84%D9%85%D8%AD%D9%84%D8%A9+%D8%A7%D9%84%D9%83%D8%A8%D8%B1%D9%89+when:3d&hl=ar&gl=EG&ceid=EG:ar','https://news.google.com','local','mahalla','public','active',30,1,'خلاصة بحث عامة. تغطي ما يفهرسه Google News فقط وليست تغطية كاملة للمحلة.'),
('gnews-ghazl','غزل المحلة (Google News)','rss','search','https://news.google.com/rss/search?q=%D8%BA%D8%B2%D9%84+%D8%A7%D9%84%D9%85%D8%AD%D9%84%D8%A9+when:3d&hl=ar&gl=EG&ceid=EG:ar','https://news.google.com','sports','mahalla','public','active',30,1,'نادي وشركة غزل المحلة.'),
('gnews-gharbia','أخبار الغربية (Google News)','rss','search','https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%BA%D8%B1%D8%A8%D9%8A%D8%A9+%D9%85%D8%B5%D8%B1+when:3d&hl=ar&gl=EG&ceid=EG:ar','https://news.google.com','local','gharbia','public','active',30,1,'محافظة الغربية — سياق أوسع للمحلة.'),
('gnews-egypt','أخبار مصر (Google News)','rss','search','https://news.google.com/rss/search?q=%D9%85%D8%B5%D8%B1+when:1d&hl=ar&gl=EG&ceid=EG:ar','https://news.google.com','news','egypt','public','active',60,1,'سياق وطني عام.'),
('aljazeera','الجزيرة نت','rss','feed','https://www.aljazeera.com/xml/rss/all.xml','https://www.aljazeera.com','news','regional','public','active',60,1,'خلاصة عامة (إنجليزية).'),
('bbc-arabic','BBC عربي','rss','feed','https://feeds.bbci.co.uk/arabic/rss.xml','https://www.bbc.com/arabic','news','regional','public','active',60,1,NULL),
('france24-ar','فرانس 24 عربي','rss','feed','https://www.france24.com/ar/rss','https://www.france24.com/ar','news','regional','public','active',60,1,NULL),
('madamasr','مدى مصر','rss','feed','https://www.madamasr.com/feed/','https://www.madamasr.com','news','egypt','public','active',45,1,NULL),
('egyptindependent','Egypt Independent','rss','feed','https://www.egyptindependent.com/feed/','https://www.egyptindependent.com','news','egypt','public','active',45,1,'موقع إنجليزي مصري مستقل.'),
('masrawy-home','مصراوي — الصفحة الرئيسية','website','page','https://www.masrawy.com/','https://www.masrawy.com','news','egypt','public','active',60,1,'استخراج روابط الأخبار من الصفحة العامة.'),
('yt-onsport','ON Sport (YouTube)','youtube','channel','https://www.youtube.com/feeds/videos.xml?channel_id=UCo2TvjBHS1BtyIkeGGTMe6w','https://www.youtube.com/@ONSport','sports','egypt','public','limited',60,0,'قناة رياضية عامة — ليست محلية بالكامل. مطفأة حتى يقرر المستخدم.'),
('yt-koraplus','Kora Plus (YouTube)','youtube','channel','https://www.youtube.com/feeds/videos.xml?channel_id=UCoTREVo1yJwXXDY0TbTA4EQ','https://www.youtube.com/@KoraPlus','sports','egypt','public','limited',60,0,'قناة رياضية عامة. مطفأة افتراضيًا.');

INSERT OR IGNORE INTO sources (key,name,platform,kind,url,homepage,category,scope,access,status,interval_minutes,enabled,notes) VALUES
('yt-search-mahalla','YouTube — بحث المحلة الكبرى (صفحة عامة)','youtube','search','https://www.youtube.com/results?search_query=%D8%A7%D9%84%D9%85%D8%AD%D9%84%D8%A9+%D8%A7%D9%84%D9%83%D8%A8%D8%B1%D9%89','https://www.youtube.com','local','mahalla','public','limited',60,0,'يقرأ صفحة نتائج البحث العامة بدون أي API أو مفتاح. التغطية جزئية ووقت النشر غير متاح. مطفأ افتراضيًا حتى يقرر المستخدم.'),
('facebook-mahalla','فيسبوك — صفحات المحلة','facebook','profile','https://www.facebook.com/','https://www.facebook.com','local','mahalla','requires_approval','needs_setup',120,0,'يحتاج صلاحية رسمية من Meta (تسجيل تطبيق ومراجعة). لم يُنفّذ جمع تلقائي.'),
('instagram-mahalla','إنستجرام — المحلة','instagram','profile','https://www.instagram.com/','https://www.instagram.com','local','mahalla','requires_approval','needs_setup',120,0,'يحتاج Instagram Graph API وصلاحيات. لم يُنفّذ جمع تلقائي.'),
('tiktok-mahalla','تيك توك — المحلة','tiktok','search','https://www.tiktok.com/','https://www.tiktok.com','local','mahalla','requires_approval','needs_setup',120,0,'TikTok Research API للمشروعات البحثية المؤهلة فقط. لم يُنفّذ جمع تلقائي.'),
('x-mahalla','X — المحلة','x','search','https://x.com/','https://x.com','local','mahalla','requires_key','needs_setup',120,0,'X API بخطط مدفوعة بحسب الاستخدام. معطّل (الخدمات المدفوعة مطفأة افتراضيًا).'),
('telegram-mahalla','تيليجرام — قنوات عامة','telegram','profile','https://t.me/','https://t.me','local','mahalla','public_preview','needs_setup',60,0,'يدعم قراءة المعاينة العامة t.me/s/<channel> بعد إضافة أسماء القنوات في config_json.');
