# Texniki audit — cari layihə vəziyyəti

**Yenilənmə tarixi:** 2026-12-13  
**Repo:** `revan44555/trendyol-scraper`  
**Əhatə:** repozitoriyada görünən kod, migration-lar və workflow. Supabase/Telegram canlı konfiqurasiyası ayrıca yoxlanmalıdır.

## 1. Qısa nəticə

Repo artıq yalnız ümumi Trendyol scraper deyil. İki əlaqəli funksional hissə var:

1. 14 endpoint-li Python Trendyol scraper API.
2. Supabase, GitHub Actions, Telegram və GitHub Pages dashboard-u ilə qiymət izləmə sistemi.

Dashboard-un aktiv giriş faylı `docs/index.html`-dir. `dashboard/index.html` adlı köhnə statik prototip bu təmizləmə branch-ində silinib; `dashboard/README.md` yalnız aktiv yayımın `docs/` qovluğundan edildiyini izah edir.

## 2. Komponent inventarı

| Komponent | Cari rolu | Kod sübutu |
|---|---|---|
| Python scraper | Məhsul, axtarış, rəy, sual, variant, mağaza, kateqoriya və reytinq məlumatı | `trendyol/`, `routes.py` |
| Lokal HTTP API | Scraper funksiyalarını HTTP endpoint kimi təqdim edir | `run.py`, `routes.py` |
| Qiymət yoxlama körpüsü | Trendyol qiymətini alıb Supabase Edge Function-a ötürür | `bridge_check_price.py` |
| Planlı iş | Hər 3 saatdan bir qiymət yoxlaması; CI və Pages deploy | `.github/workflows/check-price.yml` |
| Supabase qiymət funksiyası | Tarixçə, qiymət müqayisəsi və Telegram bildirişi | `supabase/functions/check-price/index.ts` |
| Supabase məhsul funksiyası | Auth yoxlaması ilə preview/create/update/delete | `supabase/functions/manage-products/index.ts` |
| Database dəyişiklikləri | Qiymət tarixçəsi, RLS və məhsul metadata-sı | `supabase/migrations/` |
| Aktiv dashboard | Auth, məhsullar, qiymət tarixçəsi və məhsul idarəsi | `docs/index.html` |
| Testlər | Python scraper və bridge testləri | `tests/`, `trendyol/test_*.py`, `scraper_utils/test_*.py` |

## 3. Məlumat axını

### Planlı qiymət yoxlaması

1. GitHub Actions `bridge_check_price.py` skriptini işə salır.
2. Körpü Supabase-dən izlənən məhsulları oxuyur.
3. Python scraper Trendyol TR məhsul səhifəsindən cari qiyməti alır.
4. Qiymət və məhsul identifikatoru `check-price` Edge Function-a ötürülür.
5. Function `price_history` cədvəlinə müşahidəni yazır.
6. Hədəf qiymət və ya minimum 3% dəyişiklik şərti ödənirsə Telegram mesajı göndərir.
7. Telegram mesajı qəbul edildikdən sonra cari qiymət və bildiriş vəziyyəti yenilənir.

### Dashboard məhsul idarəsi

1. İstifadəçi Supabase Auth ilə daxil olur.
2. Dashboard RLS ilə yalnız həmin istifadəçiyə aid məhsul və tarixçəni oxuyur.
3. Məhsul preview/create/update/delete əməliyyatları `manage-products` Edge Function-a göndərilir.
4. Function JWT-dən istifadəçinin ID-sini təsdiqləyir və yazma əməliyyatlarını həmin istifadəçinin sətirləri ilə məhdudlaşdırır.

## 4. Scraper əhatəsi

`routes.py` 14 GET endpoint-i qeyd edir:

- Məhsul: details, search, reviews, questions, variants, similar.
- Kateqoriya: list, products.
- Brend: products.
- Mağaza: details, products, reviews.
- Reytinq: categories, products.

Endpoint-lər həm `/path`, həm də `/trendyol/path` prefiksi ilə mount edilir. Scraper API lokal olaraq `python run.py` ilə başladılır; `PORT` və `TRENDYOL_PROXY` konfiqurasiya dəyişənləri mövcuddur.

## 5. Database və giriş nəzarəti

Migration-lar:

- `202612130001_price_history.sql`: `price_history` cədvəli və indeks.
- `202612130002_secure_dashboard_read_access.sql`: `tracked_products.user_id`, tarixçə foreign key/RLS və authenticated read icazələri.
- `202612130003_product_management.sql`: `image_url`, `trendyol_product_id`, sahiblik indeksləri və istifadəçi üzrə dublikatı bloklayan unique index.

Əsas `tracked_products` cədvəlinin başlanğıc sxemi bu repoda yaradılmır; o, mövcud Supabase layihəsində əvvəlcədən mövcud olan cədvəldir. Migration-lar mövcud məlumatı silmək üçün nəzərdə tutulmayıb.

**İstifadəçi tərəfindən əvvəlki söhbətdə bildirilən, lakin bu audit zamanı canlı Supabase-ə qoşularaq müstəqil təsdiqlənməyən addımlar:** migration 002 və 003-ün icrası, Auth istifadəçisinin yaradılması və `manage-products` deploy-u. Canlı vəziyyət Supabase panelində yoxlanmalıdır.

## 6. Telegram bildirişləri

`check-price` Edge Function server secrets-dən istifadə edir:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`

Telegram göndərişi uğursuz olarsa, cari qiymətin DB update-i baş vermir və növbəti yoxlamada yenidən cəhd imkanı qalır. Telegram mesajı uğurla qəbul edildikdən sonra DB update uğursuz olarsa, eyni bildirişin təkrarlanması mümkündür. Daha güclü çatdırılma zəmanəti üçün gələcəkdə outbox/idempotency mexanizmi nəzərdən keçirilməlidir.

Hazırkı Telegram konfiqurasiyası bir `TELEGRAM_CHAT_ID` istifadə edir; bu, fərdi Telegram əlaqəsi olan tam multi-user bildiriş sistemindən fərqlidir.

## 7. Məlum məhdudiyyətlər və texniki risklər

### Məhsul məlumatının çıxarılması iki ayrı yolla aparılır

- Planlı qiymət yoxlaması Python scraper modulundan istifadə edir.
- Dashboard preview/create Edge Function Trendyol HTML-indəki `__envoy__SHARED_PROPS` məlumatını ayrıca parse edir.

Bu iki mexanizm hazırda eyni parser-i paylaşmır. Trendyol səhifə strukturu dəyişərsə, preview və planlı yoxlama fərqli vaxtlarda sıradan çıxa bilər. Gələcəkdə parser-lərin vahidləşdirilməsi nəzərdən keçirilməlidir; Edge Function-dan qorunmayan daxili API açmaqla bunu həll etmək olmaz.

### Məhsul preview əhatəsi

- Türkiyə Trendyol səhifəsindəki əsas/winning offer qiyməti götürülür.
- TRY/TL qiymətləri izlənir.
- Ölçü/rəng variantı və alternativ satıcı təklifi seçimi yoxdur.
- AZN qarşılığı məhsulun saxlanmış məzənnəsi ilə hesablanır; ilkin dəyər 0.05 AZN/TRY-dir və canlı FX məzənnəsi deyil.

### Scheduler və bildirişlər

- Cron hər 3 saatdan bir nəzərdə tutulub; GitHub Actions gecikməsi və ya buraxılmış icra mümkündür.
- Outbox yoxdur; Telegram uğurundan sonra DB update xətası təkrar bildiriş yarada bilər.
- Son uğurlu yoxlama vaxtı, retry statistikası və scraper xətalarının ayrıca monitorinqi gələcək təkmilləşdirmədir.

## 8. Təhlükəsizlik yoxlama siyahısı

- [ ] Supabase service-role secret yalnız GitHub Actions/Supabase server secrets-dədir.
- [ ] Telegram bot tokeni yalnız Supabase Function secrets-dədir.
- [ ] Dashboard-da yalnız Project URL və publishable/anon key mövcuddur.
- [ ] `manage-products` üçün JWT verification aktivdir.
- [ ] `check-price` `x-scheduler-secret` başlığı olmadan 401 qaytarır və `SCHEDULER_SECRET` Supabase secrets-dədir (`supabase/config.toml` ilə JWT ayarı kodda sənədləşdirilib).
- [ ] Şifrə bərpası: Site URL və Redirect URLs `https://revan44555.github.io/trendyol-scraper/` olaraq təyin olunub, SMTP konfiqurasiya edilib (bax: DASHBOARD_SETUP.md §9).
- [ ] RLS yalnız istifadəçinin öz məhsul və tarixçəsini oxumasına icazə verir.
- [ ] Browser-dən cədvəllərə birbaşa insert/update/delete icazəsi verilmir.
- [ ] Başqa istifadəçiyə aid məhsul ID-si ilə update/delete uğursuz olur.
- [ ] Heç bir secret commit və ya build artefaktına daxil edilməyib.

## 9. CI nəyi təsdiqləyir və nəyi təsdiqləmir

Workflow aşağıdakı avtomatik yoxlamaları aparır:

- Python compileall və pytest.
- Supabase Edge Function TypeScript yoxlaması.
- Dashboard inline JavaScript sintaksis yoxlaması.
- GitHub Pages deploy.

Bunlar real Trendyol məhsul preview-unun, deploy olunmuş Edge Function secrets-lərinin, Supabase RLS-nin və Telegram çatdırılmasının canlı işlədiyini öz-özlüyündə sübut etmir. Bu hissələr ayrıca inteqrasiya testi tələb edir.

## 10. Təmizləmə sərhədi

Bu layihə təmizlənərkən qorunmalı komponentlər:

- `trendyol/` və `scraper_utils/` scraper mühərriki;
- `routes.py`, `run.py`, `main.py`;
- `bridge_check_price.py`;
- mövcud `check-price` Edge Function və Telegram bildiriş məntiqi;
- Supabase cədvəlləri və migration-lar;
- GitHub Actions schedule və Pages deploy;
- orijinal MIT lisenziyasının müəlliflik bildirişi.

Köhnə sahibə aid reklam/əlaqə məlumatları layihə sənədlərindən çıxarılır; scraper-in mənşəyini və lisenziya öhdəliklərini göstərən hüquqi bildirişlər saxlanılır.
