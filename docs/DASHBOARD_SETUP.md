# Dashboard və Supabase quraşdırılması

Bu sənəd hazırkı GitHub Pages dashboard-unu, Supabase Auth girişini, məhsul idarəsini və mövcud qiymət yoxlama/Telegram avtomatlaşdırmasını təsvir edir.

Aktiv dashboard:
https://revan44555.github.io/trendyol-scraper/

## 1. Supabase Auth istifadəçisi

Supabase Dashboard-da **Authentication → Users** bölməsinə keçin və **Add user** ilə hesab yaradın. Parolu təhlükəsiz saxlayın. İstifadəçinin UUID-si məhsul sətirlərinin sahibini müəyyənləşdirmək üçün istifadə olunur.

## 2. SQL migration-ları

SQL Editor-də migration fayllarını aşağıdakı ardıcıllıqla tətbiq edin:

- `202612120000_tracked_products_base.sql` — ilkin `tracked_products` cədvəlini və əsas sütunları yaradır. Yalnız bu baza cədvəli hələ mövcud deyilsə icra edin; mövcud məlumatlı cədvəli drop etməyin.
- `202612130001_price_history.sql` — qiymət tarixçəsi cədvəlini/indeksini yaradır və server tərəfdə yazma üçün `service_role` INSERT icazəsini verir. Əgər cədvəl artıq mövcuddursa, onu silməyin və yenidən yaratmayın.
- `202612130002_secure_dashboard_read_access.sql` — `user_id`, tarixçə foreign key/RLS siyasətləri və authenticated oxu icazələrini qurur.
- `202612130003_product_management.sql` — `image_url` və `trendyol_product_id` sütunlarını, məhsul sahibinə görə indeksləri və eyni Trendyol məhsulunun eyni istifadəçi tərəfindən təkrar izlənməsini önləyən unique index-i əlavə edir.
- `202612130004_telegram_user_links.sql` — təsdiqlənmiş Telegram chat əlaqələri və 10 dəqiqəlik birdəfəlik link tokenləri üçün cədvəlləri yaradır. Brauzer rollarına bu cədvəllərə birbaşa giriş verilmir.
- `202612130005_notification_outbox.sql` — Telegram bildirişləri üçün server-only outbox cədvəlini və müşahidə/outbox yazılarını atomik edən, bildiriş göndərilməsini lease ilə idarə edən RPC funksiyalarını yaradır.
- `202612130006_alternate_seller_tracking.sql` — eyni Trendyol məhsulunun müxtəlif satıcı təkliflərini eyni istifadəçi üçün ayrıca izləməyə imkan verən `merchant_id`/`merchant_name` sütunlarını və uyğun unique indeksləri yaradır.
- `202612130007_cleanup_supabase_index_advisories.sql` — qiymət tarixçəsindəki eyni indeksin təkrarını silir və bildiriş outbox-ının `user_id` foreign key-i üçün indeks yaradır.

Hər faylın tam məzmununu SQL Editor-ə ayrıca köçürüb icra edin və nəticənin uğurlu olduğunu yoxlayın. Bu migration-lar mövcud məhsul və qiymət tarixçəsi sətirlərini silmək üçün nəzərdə tutulmayıb.

**Əvvəlki əl ilə yaradılmış tarixçə cədvəli:** `price_history` artıq yaradılıbsa, migration 001-i kor-koranə təkrar qurmaq əvəzinə mövcud sxemi yoxlayın. Migration 002 tarixçə vaxt sütununu `recorded_at` adına uyğunlaşdırır və tələb olunan foreign key/RLS quruluşunu təmin edir. Mövcud məlumatları saxlamadan cədvəli drop/recreate etməyin.

## 3. Mövcud məhsulları istifadəçiyə bağlamaq

Əgər `tracked_products.user_id` sütununda hələ sahib təyin edilməmiş köhnə məhsullar varsa və bütün bu məhsullar bir hesaba aiddirsə, SQL Editor-də həmin Auth istifadəçisinin UUID-si ilə aşağıdakı əməliyyatı icra edin:

```sql
update public.tracked_products
set user_id = 'AUTH_USER_UUID'::uuid
where user_id is null;
```

Bu əməliyyat yalnız sahiblik sütununu doldurur. Məhsullar fərqli istifadəçilərə aiddirsə, toplu əməliyyat etməyin; sətirləri ayrıca təyin edin.

Yoxlama:

```sql
select
  count(*) as total_products,
  count(*) filter (where user_id is not null) as assigned_products
from public.tracked_products;
```

## 4. Dashboard-un public Supabase konfiqurasiyası

Supabase **Project Settings → API** bölməsindən Project URL və publishable key (və ya legacy anon/public key) götürün. Aktiv dashboard faylı `docs/index.html` daxilindəki aşağıdakı sabitlərə uyğun olmalıdır:

```js
const SUPABASE_URL = "YOUR_SUPABASE_PROJECT_URL";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY";
```

Bu iki dəyər brauzerdə istifadə üçün nəzərdə tutulub. **Service-role key, secret key, database password və Telegram tokenini HTML/JavaScript-ə yerləşdirməyin.**

## 5. Məhsul variantının seçilməsi

Məhsul əlavə etmə dialoqu Trendyol slicing-attributes endpoint-indən rəng/ölçü variantlarını və məhsul səhifəsindəki `merchantListing.otherMerchants` sahəsindən alternativ satıcı təkliflərini yükləyir. Variant və ya satıcı seçildikdə preview yenidən aparılır; seçilmiş məhsul ID-si və satıcı ID-si ayrıca izləmə sətri kimi saxlanılır. Satıcı təklifi artıq mövcud deyilsə scheduler başqa satıcının qiymətinə səssiz keçmir, həmin yoxlamanı xəta kimi qeyd edir. Variant/satıcı məlumatı upstream-də əlçatan olmadıqda əsas məhsul preview-u işləməyə davam edir.

## 6. TRY→AZN məzənnəsi

Dashboard AZN qarşılığını ExchangeRate-API-nin `https://open.er-api.com/v6/latest/TRY` endpoint-indən alır. Bu açarsız endpoint gündəlik yenilənən istinad məzənnəsi qaytarır; cavabın `time_last_update_unix` və `time_next_update_unix` sahələri yoxlanılır. Brauzer cavabı növbəti yenilənmə vaxtına qədər `localStorage`-da keşləyir. Şəbəkə xətasında yalnız 72 saatdan köhnə olmayan keş istifadə edilir; etibarlı məzənnə yoxdursa dashboard AZN məbləğini göstərmir və yeni məhsul yaratmağı məzənnə gələnədək saxlayır. TRY qiymətləri və qiymət tarixçəsi dəyişdirilmir. Məzənnə bankın icra məzənnəsi deyil, gündəlik indikativ göstəricidir. Səhifədə mənbəyə attribution linki göstərilir.

## 7. `manage-products` Edge Function

Supabase-ə `supabase/functions/manage-products/index.ts` faylındakı kodu `manage-products` adı ilə deploy edin.

- JWT verification aktiv saxlanmalıdır.
- Function Supabase server mühitindəki `SUPABASE_URL` və `SUPABASE_SERVICE_ROLE_KEY` dəyərlərindən istifadə edir.
- Bu açarları browser-ə və ya GitHub Pages-ə köçürməyin.

Function aşağıdakı autentifikasiyalı əməliyyatları təmin edir:
- Trendyol məhsul linkinin preview edilməsi;
- məhsulun istifadəçinin izləmə siyahısına əlavə edilməsi;
- hədəf qiymətin yenilənməsi;
- məhsulun silinməsi.

Məhsul yaradıldıqda ilk qiymət müşahidəsi `price_history` cədvəlinə yazılır. İzləmə sətri `merchant_id` saxlayır; scheduler əsas satıcı üçün `merchant` qiymətini, alternativ satıcı üçün `other_merchants` içində həmin ID-yə uyğun qiyməti seçir. Satıcı dəyişərsə, təklif itərsə və ya qiymət tapılmazsa köhnə/başqa satıcının qiyməti ilə əvəz etmir. Telegram bildirişində satıcı adı göstərilir. Eyni məhsulun fərqli satıcıları eyni hesabda ayrıca izlənə bilər.

## 8. `check-price` və Telegram secrets

Mövcud `check-price` Edge Function-u saxlayın və Supabase Function secrets bölməsində bunların mövcudluğunu yoxlayın:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`
- `SCHEDULER_SECRET` — GitHub Actions-dakı `SCHEDULER_SECRET` ilə eyni uzun təsadüfi dəyər (məs. `openssl rand -hex 32`).
- `TELEGRAM_WEBHOOK_SECRET` — Telegram webhook sorğularının `x-telegram-bot-api-secret-token` başlığında göndərdiyi ayrıca təsadüfi secret.
- `TELEGRAM_BOT_USERNAME` — botun `@` işarəsi olmadan username-i (məs. `MyPriceAlertBot`).

Bu function qiymət müşahidəsini və bildiriş outbox event-ini bir DB transaction-da saxlayır. Telegram göndərilməsi ayrıca icra olunur; uğursuz göndərişlər növbəti qiymət yoxlamasında yenidən cəhd edilir. Outbox yalnız service role üçün açıqdır. Telegram `sendMessage` idempotency key qəbul etmədiyindən, Telegram mesajı qəbul etdikdən sonra `sent` statusu yazılmamış proses dayanarsa, lease bitəndən sonra nadir halda təkrar mesaj riski qalır. Outbox tam olaraq bir dəfə göndəriş zəmanəti vermir; göndəriş vəziyyətini, cəhd sayını və xətanı saxlayır.

## 9. Fərdi Telegram hesabını bağlamaq

Yeni Telegram əlaqələndirmə axını hər Supabase istifadəçisinə yalnız öz şəxsi Telegram çatını bağlamağa imkan verir.

1. Supabase SQL Editor-də `202612130004_telegram_user_links.sql` migration-ını tətbiq edin.
2. Supabase Edge Function secrets bölməsində `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` və `TELEGRAM_WEBHOOK_SECRET` dəyərlərini təyin edin. Webhook secret yaratmaq üçün `openssl rand -hex 32` istifadə edin.
3. `telegram-link` Edge Function-u deploy edin. `supabase/config.toml` daxilində bu function üçün `verify_jwt = false` olmalıdır: Telegram webhook Supabase JWT deyil, öz secret header-ını göndərir; function həmin header-ı constant-time müqayisə ilə yoxlayır.
4. Telegram bot webhook-unu aşağıdakı kimi qurun (project URL və secret dəyərlərini öz mühitinizdən götürün):

```bash
curl -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d "url=$SUPABASE_URL/functions/v1/telegram-link" \
  -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```

5. Dashboard-a daxil olun və **Telegram bağla** düyməsini basın. Açılan Telegram botunda **Start** düyməsini basın. Token 10 dəqiqə ərzində etibarlıdır və birdəfəlik istifadə olunur.
6. Dashboard-u yeniləyin. Telegram statusu bağlı hesabı göstərməlidir.

Webhook-u yoxlamaq üçün Telegram Bot API `getWebhookInfo` metodundan istifadə edin. Cavabdakı `url` mütləq `/functions/v1/telegram-link` ilə bitməlidir; `/functions/v1/telegram-webhook` köhnə handler-dir və yeni fərdi linkləmə axınını işə salmır. Köhnə handler-in `/add`, `/list`, `/remove` bot əmrləri yeni `telegram-link` handler-ində dəstəklənmir; məhsul idarəsini dashboard-dan edin. Yeni webhook-un düzgün işlədiyini təsdiqləyənədək köhnə Edge Function-u silməyin.

Bot tokenini heç vaxt brauzerə və ya repository-yə yazmayın. `getWebhookInfo` cavabında `last_error_message` və `pending_update_count` sahələrini də yoxlayın.

`check-price` artıq `tracked_products.user_id` vasitəsilə sahibin təsdiqlənmiş Telegram chat ID-sini tapır. İstifadəçi Telegram-ı bağlamayıbsa və həmin məhsul üçün bildiriş yaranıbsa, qiymət snapshot-u irəli çəkilmir; növbəti scheduler run eyni bildirişi yenidən yoxlayır. Beləliklə, bildiriş linkləmədən əvvəl yaranıbsa itmir. Sahibə bağlı məhsullar üçün qlobal `TELEGRAM_CHAT_ID` fallback kimi istifadə edilmir; bu dəyişən yalnız köhnə, `user_id`-si olmayan sətirlər üçündür.

Telegram hesabını başqa dashboard istifadəçisinə bağlamaq olmaz: chat ID unikal saxlanılır. Dashboard-da **Telegram ayır** əməliyyatı yalnız daxil olmuş istifadəçinin öz əlaqəsini silir. Başqa hesaba keçirmək üçün əvvəlki hesab sahibi əlaqəni ayırmalı, sonra yeni hesabdan yenidən təsdiq linki yaradılmalıdır.

## 8. Legacy Telegram konfiqurasiyası

`TELEGRAM_CHAT_ID` yalnız `tracked_products.user_id IS NULL` olan köhnə, hesaba bağlanmamış məhsullar üçün geriyə uyğunluq fallback-ıdır. `user_id` dəyəri olan məhsullarda bu dəyişən istifadə edilmir: `check-price` həmin məhsulun sahibinin `telegram_chat_links` cədvəlində təsdiqlənmiş şəxsi chat əlaqəsini tələb edir.

Yeni istifadəçilər dashboard-dan öz Telegram hesablarını ayrıca bağlamalıdır. Linklənməmiş hesabın məhsulu üçün bildiriş yaranarsa, qiymət müşahidəsi irəli çəkilmir və növbəti scheduler yoxlamasında bildiriş yenidən cəhd edilir. Eyni Telegram chat ID-si iki dashboard hesabına bağlana bilməz.

## 9. GitHub Actions secrets və plan

GitHub repository → **Settings → Secrets and variables → Actions** bölməsində aşağıdakı repository secrets-ləri yaradın:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SCHEDULER_SECRET`
- `SUPABASE_ACCESS_TOKEN` — Supabase account access token. Required by `.github/workflows/deploy-edge-functions.yml` to deploy the `check-price`, `manage-products` and `telegram-link` Edge Functions when function source/configuration changes are pushed to `master`, or when the workflow is started manually.

If `SUPABASE_ACCESS_TOKEN` is missing or lacks access to the configured project, the Edge Function deployment workflow will fail. The project reference is configured as `gmckzuwjjjqpokqygqbn` in that workflow.

Workflow `.github/workflows/check-price.yml` hər 3 saatdan bir UTC vaxtı ilə saatın 17-ci dəqiqəsində işləyir. Qiymət yoxlama addımı Python scraper-i işə salır, nəticələri `bridge_check_price.py` vasitəsilə Supabase-ə ötürür. Telegram bildirişini mövcud `check-price` Edge Function göndərir.

Workflow-u GitHub Actions səhifəsindən manual başlatmaq mümkündür. Manual run zamanı `run_price_check` seçimi aktivdirsə, canlı qiymət yoxlaması və uyğun Telegram bildirişləri baş verə bilər.

## 10. GitHub Pages

Repository **Settings → Pages** bölməsində Pages-in GitHub Actions ilə deploy edildiyini yoxlayın. Mövcud workflow `docs/` qovluğunu yayımlayır; giriş faylı `docs/index.html`-dir.

Dashboard-a Auth hesabı ilə daxil olun. GitHub Pages deploy-u tamamlandıqdan sonra:
1. Giriş ekranının göründüyünü yoxlayın.
2. Hesabla daxil olun.
3. **Məhsullarım** bölməsində HTTPS Trendyol məhsul linki əlavə edin.
4. **Məhsulu tanı** preview nəticəsini yoxlayın.
5. Hədəf qiymət daxil edib məhsulu yadda saxlayın.
6. Məhsulun `tracked_products` cədvəlinə, ilkin qiymət müşahidəsinin `price_history` cədvəlinə yazıldığını yoxlayın.

## 11. Təhlükəsizlik və əməliyyat yoxlamaları

- Çıxış edilmiş (signed-out) istifadəçi məhsul və tarixçə məlumatı görməməlidir.
- Daxil olmuş istifadəçi yalnız öz `user_id` dəyərinə aid məhsulları görməlidir.
- Brauzer birbaşa cədvəl insert/update/delete edə bilməməlidir; yazma əməliyyatları Edge Function üzərindən aparılır.
- Başqa istifadəçiyə aid məhsulun ID-si ilə update/delete cəhdi uğursuz olmalıdır.
- GitHub Actions qiymət yoxlaması üçün mövcud secrets-lərdən istifadə etməlidir.
- Telegram bot tokeni və Supabase service-role secret heç vaxt repository fayllarında olmamalıdır.
- Hazırkı ümumi `TELEGRAM_CHAT_ID` fərdi istifadəçi bildirişi kimi qəbul edilməməlidir.

## Qeydlər

- Qiymətlər TRY ilə saxlanılır.
- Dashboard AZN qarşılığını məhsulda saxlanan `tl_to_azn_rate` dəyəri ilə hesablayır. Yeni məhsul əlavə etmə ekranının ilkin dəyəri təxmini 0.05 AZN/TRY-dir; bu canlı valyuta məzənnəsi deyil.
- Məhsulun silinməsi migration-larda qurulan `ON DELETE CASCADE` foreign key vasitəsilə əlaqəli qiymət tarixçəsini də silir. Tarixçəni saxlamaq lazımdırsa, silmə əməliyyatından əvvəl ayrıca arxiv siyasəti qurun.
- GitHub Actions CI testləri sintaksis, Python testləri və TypeScript yoxlamalarını təsdiqləyir; bu yoxlamalar real Trendyol sorğusunu, deploy edilmiş Edge Function-u və Telegram çatdırılmasını avtomatik sübut etmir.

## 12. Şifrə bərpası (Supabase Auth ayarları)

Dashboard-dakı "Şifrəni unutdum?" axını kodda düzəldilib, lakin bərpa e-poçtunun gəlməsi Supabase layihəsinin ayarlarından asılıdır. Aşağıdakıları Supabase paneldə yoxlayın:

1. **Authentication → URL Configuration**
   - *Site URL*: `https://revan44555.github.io/trendyol-scraper/`
   - *Redirect URLs*: eyni ünvan əlavə olunmalıdır (sonunda `/` ilə). Dashboard `redirectTo` olaraq `window.location.origin + pathname` göndərir; bu ünvan siyahıda yoxdursa link səhv yerə gedir.
2. **Authentication → Users**: e-poçt ünvanı ilə istifadəçi mövcud olmalıdır. Mövcud olmayan ünvana Supabase xəta vermir və mesaj göndərmir (təhlükəsizlik üçün); UI bu səbəbdən hər halda "əgər qeydiyyatdan keçibsə" mesajı göstərir.
3. **Authentication → Emails → Reset password**: şablon aktiv olmalıdır və `{{ .ConfirmationURL }}` ehtiva etməlidir.
4. **Project Settings → Authentication → SMTP**: Supabase-in daxili e-poçt xidməti sayı baxımından məhduddur və məktublar çox vaxt spam-a düşür. İstehsalat üçün xüsusi SMTP (məs. Resend, SendGrid, Mailgun) qoşun.
5. **Authentication → Logs**: sıfırlama sorğusundan sonra həmin hadisənin qeyd olunub-olunmadığına baxın. Qeyd varsa, problem SMTP və ya spam tərəfindədir; yoxdursa, sorğu dashboard-a çatmayıb (Site URL/CORS yoxlayın).

Dashboard-un sıfırlama axını: bərpa linki açıldıqda yeni şifrə formu göstərilir, şifrə dəyişdirildikdən sonra çıxış edilir. Link köhnəlibsə və ya sessiya itibsa, yeni link göndərmək üçün aydın mesaj verilir.
