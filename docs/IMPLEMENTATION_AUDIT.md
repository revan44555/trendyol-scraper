# Texniki audit — cari layihə vəziyyəti

**Yenilənmə tarixi:** 2026-12-13  
**Repo:** `revan44555/trendyol-scraper`  
**Əhatə:** `master` kodu, Supabase production sxemi və Edge Function statusu. Telegram webhook-un faktiki istiqaməti və GitHub Actions icra tarixçəsi ayrıca qeyd olunur.

## 1. Qısa nəticə

Layihə iki əsas hissədən ibarətdir:

1. Python əsaslı Trendyol scraper API-si.
2. Supabase, GitHub Actions, Telegram və GitHub Pages dashboard-u ilə qiymət izləmə sistemi.

Aktiv dashboard `docs/index.html` faylıdır və GitHub Pages `docs/` qovluğundan yayımlanır. `dashboard/` qovluğu aktiv frontend deyil.

## 2. Komponentlər

| Komponent | Cari imkanlar |
|---|---|
| Python scraper | Məhsul detalları, axtarış, rəylər, suallar, variantlar, oxşar məhsullar, mağaza, kateqoriya və reytinq endpoint-ləri |
| Scraper HTTP API | `routes.py`, `run.py`, `main.py` |
| Qiymət yoxlama körpüsü | `bridge_check_price.py`; izlənən məhsulları Supabase-dən oxuyur, Trendyol qiymətini alır və `check-price` funksiyasına ötürür |
| Dashboard | Auth, məhsul preview, satıcı/variant seçimi, hədəf qiymət, tarixçə, analitika və Telegram hesab bağlantısı |
| Məhsul Edge Function | `manage-products`; istifadəçi JWT-si ilə preview/create/update/delete və Telegram link idarəsi |
| Qiymət Edge Function | `check-price`; qiymət tarixçəsi, hədəf qiymət qaydaları və bildiriş outbox-u |
| Telegram link Edge Function | `telegram-link`; private-chat `/start` challenge təsdiqi |
| Database | Məhsullar, qiymət tarixçəsi, Telegram əlaqələri və bildiriş outbox-u |
| CI/CD | Python/Deno/dashboard yoxlamaları, Pages deploy və Edge Function deploy |

## 3. Məhsul, satıcı və variant izləmə

### Satıcı seçimi

- Dashboard məhsul preview zamanı Trendyol-un mövcud satıcı təkliflərini göstərir.
- Seçilmiş satıcının `merchant_id` və `merchant_name` dəyərləri `tracked_products` cədvəlində saxlanılır.
- Eyni Trendyol məhsulu fərqli satıcılarla ayrıca izlənə bilər.
- Legacy satıcı seçimi olmayan sətirlər üçün ayrıca partial unique index saxlanılır.
- Planlı yoxlama zamanı `bridge_check_price.py` məhz izlənən `merchant_id` təklifinin qiymətini seçir; satıcı qiyməti tapılmadıqda başqa satıcının qiymətinə səssiz keçid etmir.

### Ölçü/rəng variantı

- `manage-products` preview zamanı Trendyol slicing-attributes endpoint-indən variantları alır.
- Dashboard seçilmiş variantın öz Trendyol məhsul URL-ni açır.
- Variant ayrıca Trendyol məhsul ID-si kimi saxlanılır; sxemdə ayrıca `variant_id`/`variant_name` sütunu yoxdur.
- Buna görə variant izləmə faktiki məhsul ID-si üzərindən işləyir; variantın ayrıca atribut tarixçəsi saxlanılmır.

## 4. TRY/AZN məzənnəsi

- Dashboard TRY→AZN gündəlik istinad məzənnəsini `open.er-api.com/v6/latest/TRY` mənbəyindən alır.
- Cavabın `base_code`, `result`, yenilənmə vaxtları və AZN dəyəri yoxlanılır.
- Brauzerdə local cache istifadə olunur; maksimum qəbul edilən yaş 72 saatdır.
- Şəbəkə xətasında etibarlı cache varsa köhnə olduğu göstərilməklə istifadə edilir; cache yoxdursa AZN dəyəri göstərilmir.
- Məhsul qiymətinin əsas saxlanması və müqayisəsi TRY ilədir. Məzənnə AZN qarşılığını göstərmək üçündür.

## 5. Bildiriş outbox-u

Migration `202612130005_notification_outbox.sql` aşağıdakı mexanizmi yaradır:

- `event_key` unikal açarı ilə dublikat event-in təkrar insert edilməsinin qarşısı alınır.
- `record_price_observation` qiymət müşahidəsi, tarixçə, məhsul snapshot-u və bildiriş event-ini atomik yazır.
- `claim_notification_outbox` event-i atomik olaraq `sending` statusuna keçirir və iki dəqiqəlik lease verir.
- Telegram göndərişi uğursuz olarsa event yenidən `pending` edilir.
- Telegram uğurlu göndərildikdən sonra status `sent` edilir.

**Çatdırılma zəmanəti:** Telegram Bot API idempotency key təqdim etmədiyindən göndəriş uğurlu olduqdan sonra DB-də `sent` statusunun yazılması uğursuz olarsa təkrar mesaj ehtimalı qalır. Bu mexanizm exactly-once deyil, at-least-once yanaşmasıdır.

## 6. Telegram bağlantısı və production vəziyyəti

- Dashboard hər istifadəçi üçün təsadüfi challenge yaradır; DB-də challenge-in SHA-256 hash-i və 10 dəqiqəlik bitmə vaxtı saxlanılır.
- `telegram-link` yalnız private chat, dəqiq `/start` əmri, düzgün challenge və sender/chat ID uyğunluğunu qəbul edir.
- User-owned məhsulların bildirişləri yalnız həmin istifadəçinin təsdiqlənmiş Telegram chat ID-sinə göndərilməlidir.
- Köhnə, user-ə bağlanmamış sətirlər legacy `TELEGRAM_CHAT_ID` konfiqurasiyasından istifadə edə bilər.

**Canlı yoxlamanın nəticəsi (son 24 saatlıq log sorğusu):**
- `check-price`: 54 request.
- Legacy `telegram-webhook`: 11 request.
- Yeni `telegram-link`: 0 request.

Bu müşahidə yeni `telegram-link` funksiyasının deploy edildiyini, lakin Telegram bot webhook-unun hələ yeni endpoint-ə yönəldildiyinin təsdiqlənmədiyini göstərir. Webhook-u dəyişməkdən əvvəl legacy bot komandalarının (`/add`, `/list`, `/remove`) davranışı və istifadəçi axını ayrıca miqrasiya edilməlidir. Bot tokenini chat-də paylaşmaq olmaz; yalnız Supabase secrets-də saxlanmalıdır.

## 7. Supabase production yoxlaması

Layihə: `gmckzuwjjjqpokqygqbn`  
Status: `ACTIVE_HEALTHY`

Production-da görünən migration-lar:
- `202612120000_tracked_products_base`
- `202612130001_price_history`
- `202612130002_secure_dashboard_read_access`
- `202612130003_product_management`
- `202612130004_telegram_user_links`
- `202612130005_notification_outbox`
- `202612130006_alternate_seller_tracking`
- `202612130007_cleanup_supabase_index_advisories`

Aktiv Edge Function-lar:
- `check-price`: version 23.
- `manage-products`: version 20.
- `telegram-link`: version 12.
- `telegram-webhook`: version 3 (legacy).

Audit zamanı database-dən alınan müşahidə:
- `tracked_products`: 1 sətir.
- `price_history`: 5 sətir.
- `notification_outbox`: 0 sətir.
- Satıcı sütunları: `merchant_id`, `merchant_name`.
- `price_history` üçün primary key və `(product_id, recorded_at DESC)` indeksi mövcuddur.
- Outbox üçün event key, primary key, pending-product və user foreign-key indeksləri mövcuddur.

Bu saylar audit anındakı snapshot-dır; daimi göstərici deyil.

## 8. GitHub Actions və deploy

Repo-da aktiv workflow-lar:
- `.github/workflows/check-price.yml`: Python compile/test, Deno type-check/test, dashboard JS syntax yoxlaması; schedule, push, PR və manual trigger.
- `.github/workflows/deploy-edge-functions.yml`: yalnız Supabase function/config/workflow dəyişiklikləri master-ə push ediləndə Edge Function deploy-u; manual trigger də var.

Deploy üçün GitHub repository secret `SUPABASE_ACCESS_TOKEN` tələb olunur. Qiymət yoxlaması üçün `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` və `SCHEDULER_SECRET` tələb olunur.

**Audit məhdudiyyəti:** audit sorğusu zamanı GitHub API master üçün workflow run qaytarmadı və son master commit-i üçün status check siyahısı boş idi. Buna görə workflow fayllarının aktiv olması son master build-inin uğurla icra olunduğunun sübutu deyil. PR-larda əvvəlki CI nəticələri ayrıca run tarixçəsindən yoxlanmalıdır.

## 9. Qalan risklər və manual addımlar

- [ ] Telegram bot webhook-u təhlükəsiz şəkildə `telegram-link` endpoint-inə miqrasiya etmək; legacy komandaların itirilmədiyini yoxlamaq.
- [ ] İki ayrı Telegram hesabı ilə user-specific link və bildiriş testini tamamlamaq.
- [ ] Real Trendyol məhsulunda əsas təklif, alternativ satıcı, ölçü/rəng variantı və qiymət dəyişməsi axınını sınaqdan keçirmək.
- [ ] GitHub Actions master workflow run-larının faktiki işlədiyini və deploy secret-lərinin mövcudluğunu təsdiqləmək.
- [ ] `master` branch protection və required status checks qurmaq. Branch siyahısında `master` protected görünmür; audit inteqrasiyasının branch-protection endpoint-ə admin icazəsi yoxdur.
- [ ] Supabase Auth üçün Leaked Password Protection xəbərdarlığını paneldə aradan qaldırmaq.
- [ ] Production-da scheduler-in real icrasını, outbox retry davranışını və Telegram çatdırılmasını monitorinq etmək.

## 10. Yekun qiymətləndirmə

Kod, migration-lar və Edge Function deploy-ları bir-biri ilə böyük ölçüdə uyğun görünür. Lakin **production inteqrasiyasının tam işlədiyi hələ təsdiqlənməyib**: yeni Telegram webhook trafik almır, son master CI run/status məlumatı görünmür və real məhsul/iki-hesab sınaqları aparılmayıb. Bu səbəbdən layihəni “tam hazırdır” kimi qiymətləndirmək düzgün deyil.
