# Texniki audit — Trendyol qiymət izləyicisi

**Tarix:** 2026-12-13  
**Repo:** `revan44555/trendyol-scraper`  
**Audit tipi:** yalnız oxu; mövcud kod və işləmə konfiqurasiyası dəyişdirilməyib.

## 1. Qısa nəticə

Layihədə qiymət izləmə zəncirinin işlək hissələri artıq mövcuddur. Yeni scraper və ya yeni Telegram bot yazmaq lazım deyil. Növbəti iş dashboard-u real məlumatlara bağlamaqdan əvvəl Supabase sxemini və istifadəçi giriş modelini təsdiqləməkdir.

## 2. Təsdiqlənmiş komponentlər

| Komponent | Repo sübutu | Audit nəticəsi |
|---|---|---|
| Trendyol scraper | `trendyol/api.py`, `bridge_check_price.py` | Mövcuddur |
| Məhsul siyahısının oxunması | `bridge_check_price.py` — `tracked_products` REST sorğusu | Mövcuddur |
| Planlı qiymət yoxlaması | `.github/workflows/check-price.yml` | Hər 3 saatdan bir (`17 */3 * * *`) |
| Qiymət yoxlama körpüsü | `bridge_check_price.py` | Mövcuddur |
| Supabase Edge Function | `supabase/functions/check-price/index.ts` | Mövcuddur |
| Qiymət tarixçəsi | `supabase/migrations/202612130001_price_history.sql` | Migration repoda mövcuddur |
| Telegram göndərişi | `check-price/index.ts` | Telegram Bot API `sendMessage` çağırışı mövcuddur |
| Dashboard | `docs/index.html` | Statik önizləmə; real məlumat qoşulmayıb |

## 3. GitHub Actions icra yoxlaması

Audit zamanı GitHub Actions tarixçəsində son manual icra (`workflow_dispatch`) uğurla tamamlanıb.

- Workflow: **Trendyol scraper and Pages**
- Run: [49088642212](https://github.com/revan44555/trendyol-scraper/actions/runs/49088642212)
- Qiymət yoxlama job-u: **success**
- Nəticə: **2 məhsul yoxlanıb, 0 xəta**
- Hər iki məhsul üçün Trendyol TR qiyməti alınıb və `check-price` funksiyasına ötürülüb.
- Həmin yoxlamada hədəf qiymət bildirişi tələb olunmadığı üçün Telegram mesajı göndərilməyib.

Sonrakı commit yalnız `docs/**` dəyişdirdiyi üçün həmin push-da `check-prices` job-u workflow şərtinə əsasən **skipped** olub; Pages deploy uğurlu olub. Bu, planlı schedule yoxlamasının uğursuz olması demək deyil.

## 4. Mövcud qiymət və bildiriş məntiqi

`bridge_check_price.py`:
1. Supabase-dən URL-i olan `tracked_products` sətirlərini oxuyur.
2. Trendyol URL-dən məhsul ID-sini çıxarır.
3. Scraper vasitəsilə TR qiymətini alır.
4. Müsbət qiymət və TRY/TL valyutasını yoxlayır.
5. Məhsul UUID-si, qiymət və başlığı `check-price` Edge Function-a ötürür.

`check-price/index.ts`:
1. Məhsulun cari və hədəf qiymətini oxuyur.
2. Uğurlu qiymət müşahidəsini `price_history` cədvəlinə yazır.
3. `tracked_products.current_price_tl` dəyərini yeniləyir.
4. Hədəf qiymətə çatma və ya ən azı 3% dəyişiklik üçün Telegram mesajı göndərir.

Telegram konfiqurasiyası hazırda `TELEGRAM_BOT_TOKEN` və tək `TELEGRAM_CHAT_ID` server secret-lərindən oxunur. Bu model mövcud şəxsi bildiriş axınını saxlayır, amma çoxistifadəçili məhsul üçün fərdi Telegram əlaqəsi deyil.

## 5. Aşkarlanmış risklər

### P1 — Bildirişin itmə riski

Edge Function əvvəlcə qiymət tarixçəsini yazır və cari qiyməti yeniləyir, sonra Telegram mesajını göndərir. Telegram göndərişi uğursuz olarsa, növbəti yoxlamada əvvəlki qiymət artıq dəyişdiyindən qiymət dəyişməsi bildirişi yenidən yaranmaya bilər.

**Tövsiyə:** bildiriş hadisəsini qiymət yeniləməsindən asılı olmayan `notification_outbox` cədvəlinə yazmaq; ayrıca göndəriş/retry prosesi qurmaq. Mövcud bildiriş məntiqi audit və test edilmədən dəyişdirilməməlidir.

### P1 — Dashboard üçün autentifikasiya və oxu siyasəti

Dashboard hazırda yalnız statik HTML-dir. `price_history` migration-ı RLS-i aktivləşdirir və public read policy yaratmır. Bu, təhlükəsiz başlanğıcdır, lakin dashboard-un real məlumatı oxuması üçün autentifikasiya və uyğun RLS/API modeli lazımdır.

**Tövsiyə:** Supabase Auth + istifadəçiyə aid məhsullar + RLS. `service_role` açarı heç vaxt brauzerə verilməməlidir.

### P1 — Əsas cədvəlin sxemi təsdiqlənməyib

Kod `tracked_products` cədvəlində ən azı bu sahələri gözləyir: `id`, `title`, `url`, `current_price_tl`, `target_price_tl`, `tl_to_azn_rate`, `last_notified_price_tl`, `updated_at`. Lakin repoda bu cədvəli yaradan migration tapılmayıb.

**Tövsiyə:** Supabase SQL Editor-dən cədvəl sütunları, constraint-lər və RLS siyasətləri yoxlanılsın. Bu məlumat olmadan yeni migration yazılmasın.

### P2 — Çoxistifadəçili Telegram

Tək `TELEGRAM_CHAT_ID` bütün bildirişləri bir söhbətə göndərir. İctimai məhsula çevriləndə hər istifadəçi öz Telegram hesabını bağlamalı və yalnız öz izlədiyi məhsulların bildirişini almalıdır.

### P2 — Məhsul identikliyi

Mövcud körpü məhsulu Trendyol məhsul ID-si ilə müəyyən edir. Variant, ölçü/rəng və satıcı səviyyəsində izləmə ayrıca modelləşdirilməyib. Bu, gələcəkdə qiymət müqayisəsinin dəqiqliyinə təsir edə bilər.

### P2 — Cron etibarlılığı və monitorinq

3 saatlıq GitHub Actions schedule MVP üçün kifayətdir. Lakin gecikmiş/buraxılmış icralar, retry, son uğurlu yoxlama vaxtı və xəta monitorinqi dashboard-da görünməlidir.

## 6. Növbəti icra ardıcıllığı

1. Supabase-də `tracked_products` və `price_history` real sxemini, RLS siyasətlərini təsdiqləmək.
2. Mövcud məhsulların sayı və son qiymət qeydlərinin vaxtını yoxlamaq.
3. `check-price` funksiyasının deploy olunmuş versiyasının repo kodu ilə uyğunluğunu yoxlamaq.
4. Dashboard üçün Auth və RLS dizaynını seçmək.
5. Təhlükəsiz read API / Supabase client bağlantısını qurmaq.
6. Dashboard-u real məhsul siyahısı, statistika və qrafiklərlə işlətmək.
7. Bildiriş outbox/retry mexanizmini ayrıca test edib tətbiq etmək.

## 7. Supabase panelində lazım olan yoxlama

Supabase SQL Editor-də aşağıdakı sorğu yalnız sxem və RLS metadata-sını oxuyur; sətir məlumatlarını və secret-ləri çıxarmır:

```sql
select
  c.table_name,
  c.column_name,
  c.data_type,
  c.is_nullable,
  c.column_default
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name in ('tracked_products', 'price_history')
order by c.table_name, c.ordinal_position;

select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd
from pg_policies
where schemaname = 'public'
  and tablename in ('tracked_products', 'price_history')
order by tablename, policyname;
```

Nəticələri paylaşarkən heç bir API key, token, parol və ya məhsul üzrə şəxsi məlumat göndərmək lazım deyil.

## 8. Dəyişdirilməyənlər

Bu audit zamanı heç bir cədvəl, migration, workflow, Telegram secret və ya mövcud qiymət yoxlama kodu dəyişdirilməyib. Mövcud Telegram bildiriş axını qorunur.
