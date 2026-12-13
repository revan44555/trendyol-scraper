# Trendyol Qiymət İzləyicisi — Məhsul Vizyonu və Texniki Spesifikasiya

> **Məqsəd:** Trendyol üçün CamelCamelCamel tipli qiymət izləmə platforması qurmaq. İstifadəçi məhsulu izləməyə əlavə edir, sistem qiymət tarixçəsini toplayır, hədəf qiymətə və digər şərtlərə çatanda Telegram vasitəsilə xəbər verir.

- Sənədin statusu: məhsul və texniki plan
- Hədəf platforma: Trendyol
- Mövcud sayt: GitHub Pages
- Backend hostinqi: Render
- Verilənlər bazası: mövcud Supabase layihəsi
- Bildiriş kanalı: mövcud Telegram bildiriş axını qorunmalı və əsas kanal kimi istifadə edilməlidir

---

## 1. Məhsulun mahiyyəti

Bu layihə sadəcə Trendyol məhsullarını axtaran scraper və ya statik dashboard deyil. Əsas məhsul **qiymət tarixçəsi + avtomatik monitorinq + şərt əsaslı xəbərdarlıq** sistemidir.

CamelCamelCamel-in əsas dəyəri üç hissədən ibarətdir:

1. Məhsulun zaman üzrə qiymət tarixçəsi.
2. İstifadəçinin təyin etdiyi qiymət həddinə çatanda bildiriş.
3. Qiymətin indiki səviyyəsini keçmiş minimum, maksimum və orta göstəricilərlə müqayisə etmək.

Biz eyni istifadəçi problemini Trendyol üçün həll edirik. CamelCamelCamel-in Amazon-a xas satıcı/qiymət kateqoriyalarını olduğu kimi köçürmək yox, Trendyol-un məhsul, variant, satıcı və stok modelinə uyğunlaşdırmaq lazımdır.

**Əsas istifadəçi sualı:** “Bu məhsul nə vaxt ucuzlaşacaq və indiki qiymət həqiqətən sərfəlidirmi?”

## 2. Məhsul prinsipləri

- **Telegram artıq mövcud iş axınının bir hissəsidir:** hazırkı Telegram xatırlatma/bildiriş davranışı araşdırılmadan silinməməli, dəyişdirilməməli və paralel ikinci sistemlə əvəz olunmamalıdır.
- **Qiymət tarixçəsi birinci dərəcəli məlumatdır:** yalnız cari qiyməti göstərmək kifayət deyil.
- **Dəqiq məhsul identifikasiyası:** eyni məhsulun fərqli ölçü, rəng, SKU və satıcı təklifləri qarışdırılmamalıdır.
- **İzləniş və etibarlılıq:** hər qiymət qeydi mənbə, valyuta və müşahidə vaxtı ilə saxlanmalıdır.
- **Təhlükəsizlik:** Supabase service_role açarı və Telegram bot tokeni brauzerə göndərilməməlidir.
- **Şəffaflıq:** son yoxlama vaxtı və məlumatın köhnəlmə vəziyyəti istifadəçiyə göstərilməlidir.

## 3. Hədəf istifadəçi ssenarisi

1. İstifadəçi Trendyol məhsul linkini sayta yapışdırır.
2. Backend məhsul ID-sini çıxarır və scraper vasitəsilə məhsul məlumatını alır.
3. İstifadəçi məhsulu izləmə siyahısına əlavə edir.
4. İstifadəçi hədəf qiymət təyin edir (məsələn, 500 TRY-dən aşağı).
5. Sistem planlı yoxlamalarda cari qiyməti və stok vəziyyətini alır.
6. Hər müşahidə Supabase-də tarixçə kimi saxlanır.
7. Qayda ödənəndə Telegram-a bildiriş göndərilir.
8. Dashboard cari qiyməti, dəyişimi, minimum/maksimum/orta qiyməti və qrafiki göstərir.
9. İstifadəçi bildirişi dayandıra, hədəf qiyməti dəyişə və ya məhsulu izləmədən çıxara bilir.

## 4. Funksional əhatə

### 4.1 Məhsul izləmə

- Trendyol URL ilə əlavə etmə.
- Eyni məhsulun təkrar əlavə edilməsinin qarşısını alma.
- Məhsul adı, şəkli, məhsul ID-si, linki və valyutanı saxlamaq.
- Variant/SKU izləməsini dəstəkləmək; variant seçilməyibsə izləmə qaydasının bütün məhsula, yoxsa seçilmiş standart təklifə aid olduğu aydın olmalıdır.
- İzləməni aktiv/deaktiv etmək.
- Məhsulu silmək; silmə zamanı tarixçənin saxlanması və ya tam silinməsi siyasəti ayrıca müəyyənləşdirilməlidir.
- İstifadəçinin izləmə siyahısı və məhsul detalları.

### 4.2 Qiymət tarixçəsi və analitika

Hər yoxlamada ən azı aşağıdakılar saxlanmalıdır:

- məhsul və varsa variant/SKU;
- müşahidə edilən qiymət və valyuta;
- əvvəlki qiymətlə müqayisədə fərq və faiz;
- stokda olub-olmaması;
- satıcı/merchant identifikatoru, scraper bunu etibarlı qaytarırsa;
- mənbə və yoxlama vaxtı;
- yoxlamanın uğurlu/uğursuz statusu.

Məhsul səhifəsində göstəriləcək metriklər:

- cari qiymət;
- son müşahidədən bəri dəyişiklik;
- seçilmiş dövr üzrə minimum və maksimum;
- orta qiymət;
- tarixi minimuma fərq;
- qiymət qrafiki (7 gün, 30 gün, 90 gün, bütün tarixçə);
- son uğurlu yoxlama vaxtı.

Qiymət məlumatı olmayan və ya uğursuz sorğu sıfır qiymət kimi yazılmamalıdır. Scraper xətası qiymət dəyişikliyi deyil.

### 4.3 Qiymət xatırlatmaları və Telegram

Mövcud Telegram inteqrasiyası layihənin hazır funksiyası kimi qəbul edilir və qorunmalıdır. Yeni arxitektura onu yenidən qurmazdan əvvəl mövcud bot, chat mapping, command-lər, bildiriş formatı və trigger məntiqi audit edilməlidir.

Hədəf bildiriş qaydaları:

- qiymət konkret məbləğə bərabər və ya ondan aşağı düşəndə;
- qiymət müəyyən faiz qədər enəndə;
- məhsul yenidən stokda olanda;
- qiymət əvvəlki müşahidəyə görə artanda (istifadəçi aktivləşdirərsə);
- gündəlik və ya həftəlik xülasə (istifadəçi aktivləşdirərsə).

Bildirişin təkrarlanmasının qarşısı alınmalıdır:

- eyni qayda eyni qiymət vəziyyəti üçün hər yoxlamada təkrar mesaj göndərməməlidir;
- qayda yenidən trigger ola bilməsi üçün qiymət həddindən yuxarı qayıtma və yenidən aşağı düşmə kimi reset davranışı müəyyən edilməlidir;
- göndərilməmiş bildirişlər və Telegram API xətaları izlənməlidir;
- hər göndərişin nəticəsi audit qeydi kimi saxlanmalıdır.

Bildiriş məzmununda məhsul adı, cari qiymət, hədəf qiymət, əvvəlki qiymətlə fərq, müşahidə vaxtı və məhsul linki olmalıdır.

### 4.4 İstifadəçi hesabı və fərdiləşdirmə

İlkin mərhələdə yalnız mövcud istifadə ssenarisinin tələb etdiyi hesab modeli qurulmalıdır. Əgər bir neçə istifadəçi dəstəklənəcəksə, bütün izləmə siyahıları, qaydalar və Telegram əlaqələri istifadəçi ID-si ilə ayrılmalıdır.

Gələcək parametrlər:

- bildiriş kanalı və Telegram əlaqələndirməsi;
- yoxlama tezliyi;
- valyuta/göstərilmə formatı;
- aktiv və pauzada olan izləmələr;
- səssiz saatlar və bildiriş tezliyi.

## 5. CamelCamelCamel ilə funksional müqayisə

| Funksiya | CamelCamelCamel-dəki model | Bizim Trendyol versiyamız |
|---|---|---|
| Qiymət tarixçəsi | Məhsul üzrə qrafik | Məhsul və lazım gəldikdə variant/satıcı üzrə tarixçə |
| Hədəf qiymət | Qiymət həddinə email xəbərdarlığı | Hədəf qiymətə Telegram xəbərdarlığı |
| Qiymət xülasəsi | High / low / average | Minimum / maksimum / orta / cari / tarixi minimuma fərq |
| Məhsul siyahısı | Price watches | İzlənən Trendyol məhsulları |
| Mövcudluq | Availability alert | Stokda yoxdur → stokda var bildirişi |
| Brauzer əlavəsi | Camelizer | Sonrakı mərhələdə browser extension və ya share-link axını |
| Bazar əhatəsi | Amazon locale-ları | İlkin mərhələdə Trendyol; ölkə/storefront ayrıca konfiqurasiya edilir |
| Bildiriş | Email | Mövcud Telegram əsas kanal; email sonrakı seçim |

**Rəqabət mövqeyi:** “CamelCamelCamel-in Trendyol üçün uyğunlaşdırılmış alternativi” — fokus məhsul qiymət tarixçəsi, hədəf qiymət, avtomatik izləmə və Telegram bildirişləridir.

## 6. Mövcud texniki baza və audit qeydləri

Repozitoriyanın əvvəlki mənbə kodu baxışında aşağıdakılar görünürdü:

- routes.py daxilində Trendyol üçün 14 GET scraper endpoint-i mövcuddur.
- run.py Bottle + Cheroot serverini başladır.
- config.py PORT və TRENDYOL_PROXY mühit dəyişənlərini oxuyur.
- Dockerfile mövcuddur.
- docs/index.html hazırda statik dashboard-dur; real məhsul və qiymət məlumatı göstərmir.
- Bu baxışda repo kod axtarışında Telegram, Supabase, price alert və notification implementasiyası tapılmadı.

**Vacib fərq:** istifadəçinin bildirdiyinə görə Telegram xatırlatma/bildiriş sistemi artıq qurulub. Hazırkı repo-nun default branch mənbə axtarışında onun implementasiyası görünmədiyindən, bu funksiya başqa servis/branch-də ola bilər və ya kod axtarışının indeksləmədiyi yerdə yerləşə bilər. Ona görə ilk texniki iş Telegram sisteminin faktiki yerini və necə işlədiyini tapmaqdır. Bu audit bitmədən “mövcud deyil” qərarı verilməməlidir.

Mövcud 14 scraper endpoint-i monitorinqin məlumat mənbəyi kimi istifadə oluna bilər; lakin onların özləri istifadəçi məhsul siyahısı, qiymət tarixçəsi, alert qaydası və planlı yoxlama sistemi deyil.

## 7. Tövsiyə olunan arxitektura

~~~
GitHub Pages (frontend)
        |
        | HTTPS API
        v
Render Web Service (Bottle backend / management API)
        |
        +---- Trendyol Scraper API functions
        |
        +---- Supabase PostgreSQL
        |       - products
        |       - tracked_items
        |       - price_history
        |       - alert_rules
        |       - alert_events
        |       - telegram_links
        |
        +---- Telegram Bot API
        |
        v
Render Background Worker / Scheduled Job
        - due tracking items seçir
        - Trendyol qiymətini yoxlayır
        - tarixçəni yazır
        - qaydaları qiymətləndirir
        - Telegram bildirişini göndərir
~~~

### Komponentlərin məsuliyyəti

- **GitHub Pages:** interfeys; gizli açar saxlamır.
- **Render Web Service:** istifadəçi sorğuları, məhsul əlavə/silmə, qayda idarəsi, dashboard API.
- **Render Worker və ya Cron Job:** vaxtı çatmış məhsulları yoxlayır və bildirişləri emal edir.
- **Supabase:** daimi məlumat bazası, istifadəçi identifikasiyası və RLS.
- **Trendyol scraper:** məhsulun aktual məlumatını alır.
- **Telegram:** istifadəçiyə bildiriş çatdırır.

Mövcud Bottle tətbiqini səbəbsiz yerə FastAPI-yə köçürmək lazım deyil. İlk mərhələdə mövcud serveri qoruyub management endpoint-ləri əlavə etmək daha az risklidir. Worker eyni Python modullarını paylaşa bilər.

## 8. Supabase məlumat modeli — ilkin təklif

Aşağıdakı sxem konseptualdır; mövcud Supabase cədvəlləri araşdırılmadan migration icra edilməməlidir.

### products

Kanonik Trendyol məhsulu.

- id UUID primary key
- trendyol_product_id TEXT UNIQUE
- name TEXT
- product_url TEXT
- image_url TEXT NULL
- brand_name TEXT NULL
- category_name TEXT NULL
- country_code TEXT
- currency TEXT
- created_at, updated_at TIMESTAMPTZ

### tracked_items

İstifadəçinin izləmə obyekti. Məhsulun hamısı və ya konkret variant/SKU ola bilər.

- id UUID primary key
- user_id UUID
- product_id UUID FK
- variant_id TEXT NULL
- variant_label TEXT NULL
- merchant_id TEXT NULL
- is_active BOOLEAN
- check_interval_minutes INTEGER
- last_checked_at TIMESTAMPTZ NULL
- created_at, updated_at TIMESTAMPTZ

### price_history

Dəyişdirilməyən müşahidə qeydləri.

- id BIGINT/UUID primary key
- tracked_item_id UUID FK
- price NUMERIC(12,2)
- currency TEXT
- in_stock BOOLEAN NULL
- merchant_id TEXT NULL
- observed_at TIMESTAMPTZ
- source TEXT
- check_status TEXT
- error_code TEXT NULL

Index: (tracked_item_id, observed_at DESC).

### alert_rules

- id UUID primary key
- tracked_item_id UUID FK
- rule_type TEXT (target_price, drop_percent, back_in_stock, price_increase)
- target_price NUMERIC(12,2) NULL
- drop_percent NUMERIC(5,2) NULL
- is_enabled BOOLEAN
- cooldown_minutes INTEGER
- last_triggered_at TIMESTAMPTZ NULL
- created_at, updated_at TIMESTAMPTZ

### alert_events

Bildirişin təkrarlanmaması və audit üçün.

- id UUID primary key
- alert_rule_id UUID FK
- tracked_item_id UUID FK
- observed_price NUMERIC(12,2) NULL
- event_type TEXT
- dedupe_key TEXT UNIQUE
- delivery_status TEXT (pending, sent, failed)
- telegram_message_id TEXT NULL
- attempt_count INTEGER
- last_error TEXT NULL
- created_at, sent_at TIMESTAMPTZ NULL

### telegram_links

- id UUID primary key
- user_id UUID UNIQUE
- telegram_chat_id TEXT UNIQUE
- telegram_user_id TEXT NULL
- is_active BOOLEAN
- linked_at TIMESTAMPTZ

Telegram tokeni bu cədvəldə saxlanmamalıdır; Render secret/environment variable kimi qalmalıdır. Mövcud Telegram əlaqələndirmə sxemi varsa, yeni cədvəl yaratmaq əvəzinə onu uyğunlaşdırmaq lazımdır.

## 9. API dizaynı — təklif

Bunlar yeni idarəetmə API-sinin nümunə marşrutlarıdır; hazırda implementasiya olunduğu iddia edilmir.

| Method | Path | Təyinat |
|---|---|---|
| POST | /api/tracked-items | Trendyol linkindən izləmə yaratmaq |
| GET | /api/tracked-items | İstifadəçinin izləmə siyahısı |
| GET | /api/tracked-items/{id} | Məhsul və analitika detalı |
| PATCH | /api/tracked-items/{id} | Aktivlik və yoxlama parametrləri |
| DELETE | /api/tracked-items/{id} | İzləməni dayandırmaq/silmək |
| GET | /api/tracked-items/{id}/history | Qiymət tarixçəsi |
| POST | /api/tracked-items/{id}/alerts | Xəbərdarlıq qaydası yaratmaq |
| PATCH | /api/alerts/{id} | Qaydanı dəyişmək |
| DELETE | /api/alerts/{id} | Qaydanı silmək |
| POST | /api/telegram/link | Mövcud Telegram əlaqələndirmə axınını başlatmaq |
| GET | /api/dashboard/summary | Ümumi statistika |

Bütün istifadəçi endpoint-ləri autentifikasiya və sahiblik yoxlaması etməlidir. Bir istifadəçi başqa istifadəçinin məhsulunu, tarixçəsini və Telegram məlumatını oxuya bilməməlidir.

## 10. Planlı qiymət yoxlaması və etibarlılıq

- İstifadəçi məhsul əlavə edən kimi ilkin qiymət müşahidəsi alınmalıdır.
- Sonrakı yoxlamalar scheduler/worker vasitəsilə aparılmalıdır.
- Hər məhsulu eyni saniyədə yoxlamaq əvəzinə işlər növbələnməli və aralıqlarla paylanmalıdır.
- Scraper retry/backoff mexanizmi istifadə edilməlidir.
- Müvəqqəti Trendyol xətası qiymət tarixçəsinə normal qiymət kimi yazılmamalıdır.
- Eyni məhsulun eyni intervalda paralel iki yoxlaması lock/idempotency ilə bloklanmalıdır.
- Rate limit və Trendyol bloklanması müşahidə edilməlidir; aqressiv yoxlama tezliyi seçilməməlidir.
- Render Cron Job və ya Background Worker seçimi faktiki iş həcminə görə edilməlidir. Uzunmüddətli queue üçün worker üstün tutulur; sadə periodik yoxlama üçün cron kifayət edə bilər.
- last_checked_at, next_check_at, last_success_at kimi vaxtlar izlənməlidir.

## 11. Dashboard UX

### İcmal

- izlənən məhsul sayı;
- qiyməti düşən məhsullar;
- hədəf qiymətə çatanlar;
- son yoxlama statusu;
- son qiymət dəyişiklikləri.

### Məhsul kartı

- şəkil, ad və Trendyol linki;
- cari qiymət və valyuta;
- son qiymət dəyişikliyi;
- hədəf qiymət;
- son yoxlama vaxtı;
- bildiriş qaydasının statusu;
- tarixçə səhifəsinə keçid.

### Məhsul detalı

- qiymət qrafiki;
- cari / minimum / maksimum / orta qiymət;
- tarix aralığı seçimi;
- hədəf qiymət redaktəsi;
- Telegram bildirişini aç/bağla;
- variant/SKU və satıcı məlumatı mövcud olduqda seçim.

### Vacib UX qaydası

Məlumat yenilənməyibsə “Canlı” kimi göstərilməməlidir. Son uğurlu yoxlama vaxtı görünməli, xəta və köhnə məlumat statusu fərqləndirilməlidir.

## 12. Təhlükəsizlik

- Supabase service_role yalnız Render backend/worker secret-lərində saxlanmalıdır.
- Telegram bot tokeni yalnız Render secret-lərində saxlanmalıdır.
- Frontend-də yalnız məhdud public config istifadə oluna bilər; üstünlük backend proxy API-yə verilir.
- Supabase RLS bütün istifadəçi məlumatı cədvəllərində aktiv olmalıdır.
- Backend hər sorğuda istifadəçinin resursa sahib olduğunu yoxlamalıdır.
- Telegram webhook istifadə edilirsə, secret token/header yoxlaması olmalıdır.
- URL qəbulunda yalnız etibarlı Trendyol domenləri qəbul edilməli, SSRF riskinə yol verilməməlidir.
- Log-larda bot tokeni, service role açarı və şəxsi chat məlumatları göstərilməməlidir.
- Silmə, bildiriş göndərmə və qayda dəyişmə əməliyyatları audit edilə bilməlidir.

## 13. İcra mərhələləri

### Mərhələ 0 — mövcud sistemin inventarlaşdırılması

- [ ] Telegram botunun kodunu, hostinqini və hazırkı trigger-lərini tap.
- [ ] Mövcud Telegram command-lərini, chat ID mapping-i və mesaj formatını sənədləşdir.
- [ ] Mövcud Supabase layihəsinin cədvəllərini, RLS siyasətlərini və auth modelini yoxla.
- [ ] Render hesabında mövcud servis olub-olmadığını yoxla.
- [ ] Mövcud scraper endpoint-lərini test et.
- [ ] Mövcud işlək axının heç bir hissəsini audit bitmədən silmə.

### Mərhələ 1 — məlumat bazası və backend bazası

- [ ] Mövcud Supabase sxemini nəzərdən keçir.
- [ ] Lazım olan minimal migration-ları hazırla.
- [ ] Backend üçün Supabase bağlantısı və autentifikasiya əlavə et.
- [ ] Sağlamlıq yoxlaması və strukturlaşdırılmış log-lar yarat.
- [ ] Render Web Service deploy konfiqurasiyasını hazırla.

### Mərhələ 2 — məhsul izləmə

- [ ] Trendyol URL parser.
- [ ] Məhsul məlumatını scraper-dən alma.
- [ ] Məhsulu izləmə siyahısına əlavə/sil/aktiv-pauza.
- [ ] Dublikat və variant identifikasiyası.
- [ ] İlk qiymət müşahidəsini yaz.

### Mərhələ 3 — qiymət tarixçəsi

- [ ] Planlı yoxlama worker-i.
- [ ] Qiymət müşahidələrinin saxlanması.
- [ ] Min/max/average hesablamaları.
- [ ] Qrafik API-si və frontend qrafiki.
- [ ] Köhnə məlumat və scraper xətası statusları.

### Mərhələ 4 — Telegram qaydaları

- [ ] Mövcud Telegram axınını yeni alert_rules modelinə bağla.
- [ ] Hədəf qiymət trigger-i.
- [ ] Faizlə enmə trigger-i.
- [ ] Stok bildirişi.
- [ ] Dedupe, cooldown, retry və delivery log.
- [ ] Mövcud istifadəçi təcrübəsinin geriyə uyğunluq testi.

### Mərhələ 5 — CamelCamelCamel səviyyəli istifadəçi təcrübəsi

- [ ] İzləmə siyahısı və filtr.
- [ ] Məhsul detalı və tarixçə qrafiki.
- [ ] Min/max/average və qiymət konteksti.
- [ ] Hədəf qiymət idarəsi.
- [ ] Dashboard analitikası.
- [ ] Mobil UX.

### Mərhələ 6 — əlavə üstünlüklər

- [ ] Brauzer əlavəsi və ya məhsul səhifəsindən sürətli əlavə.
- [ ] İstək siyahısı və toplu import.
- [ ] Telegram gündəlik/həftəlik xülasə.
- [ ] Ağıllı “yaxşı alış fürsəti” göstəricisi (yalnız kifayət qədər tarixçə olduqda).
- [ ] Çoxdilli interfeys və əlavə Trendyol storefront-ları.

## 14. MVP üçün prioritet

İlk buraxılışda aşağıdakılar tam işləməlidir:

1. Trendyol linki ilə məhsul əlavə etmək.
2. Cari qiyməti götürmək və Supabase-də saxlamaq.
3. Avtomatik periodik qiymət yoxlaması.
4. Qiymət tarixçəsini qrafikdə göstərmək.
5. Hədəf qiymətə çatanda mövcud Telegram sistemindən bir dəfə bildiriş göndərmək.
6. Məhsulu pauza etmək və silmək.
7. Son yoxlama vaxtını və xətaları göstərmək.

MVP üçün lazım olmayan işlər: browser extension, AI qiymət proqnozu, mürəkkəb sosial paylaşım, bütün e-ticarət saytlarının dəstəyi.

## 15. Qəbul meyarları

MVP hazır sayılmır, ta ki:

- məhsul URL-si düzgün məhsul ID-sinə çevrilməsin;
- ilk qiymət müşahidəsi bazaya yazılmasın;
- növbəti yoxlama yeni tarixçə qeydi yaratmasın;
- qiymət həddinə çatdıqda Telegram mesajı göndərilməsin;
- eyni şərt üçün təkrar mesajlar bloklanmasın;
- scraper xətası saxta qiymət kimi saxlanmasın;
- dashboard real Supabase məlumatını göstərməsin;
- bir istifadəçi digərinin məlumatına giriş əldə etməsin;
- mövcud Telegram axınının əvvəlki funksiyaları reqressiya testindən keçməsin.

## 16. Açıq texniki qərarlar

Bu qərarlar mövcud layihə auditindən sonra verilməlidir:

- Telegram bot hazırda hansı repo və hostinqdə işləyir?
- Supabase Auth istifadə olunur, yoxsa sistem tək istifadəçili olacaq?
- İzləmə məhsul səviyyəsindədir, yoxsa konkret variant/SKU səviyyəsində?
- Bir məhsul üçün bir satıcı, yoxsa bütün satıcı təklifləri izlənəcək?
- Default yoxlama intervalı nə olacaq?
- Qiymət tarixçəsi silinən məhsulla birlikdə silinəcək, yoxsa arxivdə qalacaq?
- Telegram bildirişləri mövcud chat əlaqələndirməsi ilə necə uyğunlaşdırılacaq?

## 17. Mənbələr və istinad

CamelCamelCamel-in öz xüsusiyyət səhifəsi qiymət düşməsi və mövcudluq xəbərdarlıqlarını, qiymət tarixçəsi qrafiklərini, yüksək/aşağı/orta göstəriciləri və izləmə idarəsini təsvir edir:

- [CamelCamelCamel — Features](https://camelcamelcamel.com/features)
- [CamelCamelCamel — Main site](https://camelcamelcamel.com/)

Bu sənəd CamelCamelCamel-in məhsul konsepsiyasını Trendyol-a uyğunlaşdıran daxili layihə spesifikasiyasıdır; CamelCamelCamel-in kodunu, brendini və ya dizaynını kopyalamaq məqsədi daşımır.
