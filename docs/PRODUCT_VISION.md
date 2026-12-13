# Trendyol Qiymət İzləyicisi — məhsul vizyonu

**Məqsəd:** Trendyol məhsulları üçün qiymət tarixçəsi, avtomatik monitorinq və şərt əsaslı Telegram bildirişləri təqdim etmək.

**Hazırkı texniki baza:** Python scraper API, Supabase PostgreSQL/Auth/Edge Functions, GitHub Actions və GitHub Pages. Layihənin aktiv dashboard-u `docs/index.html` faylıdır.

## 1. Məhsulun mahiyyəti

Layihə iki əlaqəli imkan təqdim edir:

1. Trendyol məhsul məlumatlarını əldə etmək üçün scraper API.
2. İstifadəçinin seçdiyi məhsulların qiymətini izləyən, tarixçə saxlayan və şərt ödənəndə Telegram-a bildiriş göndərən sistem.

Əsas istifadəçi sualı: **“Bu məhsulun qiyməti necə dəyişir və təyin etdiyim həddə nə vaxt çatır?”**

## 2. Hazırda mövcud olan funksiyalar

- 14 Trendyol scraper HTTP endpoint-i və birbaşa Python API.
- Supabase-də izlənən məhsullar və qiymət tarixçəsi.
- Supabase Auth ilə dashboard giriş modeli.
- Dashboard-da məhsul preview, əlavə etmə, hədəf qiyməti redaktə etmə və silmə.
- İstifadəçi sahiblik yoxlaması və RLS əsaslı oxu məhdudiyyəti.
- GitHub Actions vasitəsilə hər 3 saatdan bir planlı qiymət yoxlaması.
- Qiymət tarixçəsi, hədəf qiymət və ən azı 3% qiymət dəyişikliyi üzrə Telegram bildirişləri.
- GitHub Pages üzərindən yayımlanan dashboard.

Bu funksiyaların kodda olması canlı Supabase/Telegram konfiqurasiyasının və deploy edilmiş servislərin hər zaman sağlam olduğunu avtomatik təsdiqləmir; canlı inteqrasiya ayrıca yoxlanmalıdır.

## 3. İstifadəçi ssenarisi

1. İstifadəçi dashboard-a Supabase Auth hesabı ilə daxil olur.
2. Trendyol məhsul linkini daxil edib preview alır.
3. Məhsulun adı, şəkli və cari TRY qiymətini yoxlayır.
4. Hədəf qiymət daxil edib məhsulu izləmə siyahısına əlavə edir.
5. Sistem planlı yoxlamalarda qiyməti yeniləyir.
6. Hər uğurlu müşahidə qiymət tarixçəsinə yazılır.
7. Hədəf qiymətə çatma və ya əhəmiyyətli qiymət dəyişikliyi olduqda Telegram mesajı göndərilir.
8. İstifadəçi dashboard-da məhsul siyahısını və qiymət qrafikini izləyir, hədəf qiyməti dəyişir və ya məhsulu silir.

## 4. Arxitektura

```text
Trendyol
  ├─ Python scraper API
  └─ manage-products Edge Function (məhsul preview)
             |
             v
GitHub Actions ─ bridge_check_price.py ─ Supabase
                                           ├─ tracked_products
                                           ├─ price_history
                                           └─ check-price Edge Function
                                                     |
                                                     v
                                                  Telegram

GitHub Pages (docs/index.html)
  └─ Supabase Auth + RLS + manage-products Edge Function
```

### Komponent məsuliyyətləri

- **Python scraper:** Trendyol məlumatlarını əldə edir; lokal HTTP API və Python funksiyaları təqdim edir.
- **GitHub Actions:** planlı qiymət yoxlamasını və CI/Pages deploy prosesini idarə edir.
- **Supabase PostgreSQL:** məhsul və qiymət müşahidələrini saxlayır.
- **Supabase Auth/RLS:** dashboard istifadəçisini və məlumat sahiblik sərhədlərini idarə edir.
- **manage-products:** autentifikasiyalı preview/create/update/delete əməliyyatlarını yerinə yetirir.
- **check-price:** qiymət müşahidəsini, bildiriş şərtlərini və Telegram göndərişini idarə edir.
- **GitHub Pages:** dashboard frontend-ini yayımlayır.

## 5. Qiymət və məhsul identikliyi

Hazırkı izləmə modeli Trendyol məhsul ID-si və əsas/winning offer qiyməti üzərində qurulub.

Mövcud məhdudiyyətlər:
- ölçü/rəng variantı ayrıca izlənmir;
- alternativ satıcı təklifini seçmək olmur;
- qiymətlər TRY ilə saxlanılır;
- AZN qarşılığı saxlanmış məzənnə ilə hesablanır və canlı valyuta məzənnəsi deyil.

Gələcəkdə variant/SKU və satıcı səviyyəsində izləmə əlavə edilərsə, hər qiymət tarixçəsi qeydi dəqiq izləmə obyektinə bağlanmalıdır. Eyni məhsulun müxtəlif variant və satıcı qiymətləri bir tarixçədə qarışdırılmamalıdır.

## 6. Bildiriş davranışı

Hazırkı bildirişlər:
- hədəf qiymətə çatma;
- əvvəlki qiymətə nisbətən ən azı 3% dəyişiklik.

Telegram konfiqurasiyası hazırda server secret-lərində saxlanan bot tokeni və tək chat ID üzərində qurulub. Fərdi istifadəçilərin ayrıca Telegram hesabı bağlaması hazırkı funksional əhatəyə daxil deyil.

Etibarlılıq üçün gələcəkdə:
- notification outbox;
- idempotency/deduplication key;
- göndəriş cəhdlərinin sayı və nəticəsi;
- retry/backoff;
- istifadəçi üzrə Telegram əlaqələndirməsi
əlavə oluna bilər.

Mövcud Telegram axını qorunmalı, dəyişikliklər əvvəlcə test edilməlidir.

## 7. Dashboard təcrübəsi

### İcmal
- izlənən məhsul sayı;
- cari qiymətlər və hədəflər;
- qiymət tarixçəsi;
- ümumi qiymət dinamikası.

### Məhsullarım
- Trendyol linkindən preview;
- məhsulun izləməyə əlavə edilməsi;
- hədəf qiymətin dəyişdirilməsi;
- məhsulun izləmədən silinməsi.

### Qiymət tarixçəsi
- məhsul üzrə qiymət qrafiki;
- dövr seçimi;
- TRY qiymətlərinin zaman üzrə müqayisəsi.

Məlumatın son yenilənmə vaxtı və xətalı/ köhnəlmiş vəziyyəti gələcək UX təkmilləşdirməsi kimi daha aydın göstərilməlidir.

## 8. Təhlükəsizlik prinsipləri

- Supabase service-role secret yalnız server-side secrets-də saxlanmalıdır.
- Telegram bot tokeni yalnız Supabase Function secrets-də saxlanmalıdır.
- Brauzerdə yalnız Project URL və publishable/anon key istifadə oluna bilər.
- Dashboard yazma əməliyyatları autentifikasiyalı Edge Function-dan keçməlidir.
- Hər update/delete əməliyyatı istifadəçinin sahiblik ID-si ilə məhdudlaşdırılmalıdır.
- RLS digər istifadəçilərin məhsul və tarixçə məlumatını bloklamalıdır.
- Trendyol URL-ləri server tərəfində host və redirect yoxlamasından keçməlidir.

## 9. Prioritet yol xəritəsi

### P0 — Mövcud sistemin etibarlılığı
- [ ] Supabase migration və RLS vəziyyətini canlı mühitdə yoxlamaq.
- [ ] `manage-products` və `check-price` deploy versiyalarını repo ilə tutuşdurmaq.
- [ ] Məhsul preview və create əməliyyatını real Trendyol linki ilə yoxlamaq.
- [ ] Planlı qiymət yoxlaması və Telegram bildirişini kontrollu test etmək.
- [ ] Başqa istifadəçinin məhsuluna girişin bloklandığını yoxlamaq.

### P1 — Məlumat çıxarma mexanizmlərini uyğunlaşdırmaq
- [ ] Python scraper və Edge Function preview parser fərqini aradan qaldırmaq.
- [ ] Trendyol səhifə strukturu dəyişəndə daha etibarlı fallback və monitorinq əlavə etmək.
- [ ] Məhsulun son uğurlu yoxlama vaxtını dashboard-da göstərmək.

### P2 — Bildiriş və scheduler etibarlılığı
- [ ] Notification outbox və idempotency.
- [ ] Retry/backoff və göndəriş statusu.
- [ ] Buraxılmış və gecikmiş cron icralarının monitorinqi.
- [ ] İstifadəçi üzrə Telegram əlaqələndirməsi.

### P3 — Məhsul modelinin genişləndirilməsi
- [ ] Variant/SKU səviyyəsində izləmə.
- [ ] Satıcı təkliflərinin ayrıca qiymət tarixçəsi.
- [ ] Stok dəyişməsi bildirişləri.
- [ ] İstifadəçinin yoxlama intervalı və bildiriş qaydaları.

### P4 — Analitika
- [ ] Minimum, maksimum və orta qiymət.
- [ ] Tarixi minimuma nisbətən cari qiymət.
- [ ] 7/30/90 günlük analitika.
- [ ] Kifayət qədər müşahidə toplandıqdan sonra qiymət trendi göstəriciləri.

## 10. Layihənin hüdudları

Bu repozitoriya Trendyol scraper və qiymət izləyicisi layihəsidir. Başqa şirkətlərin reklamı, RapidAPI satış yönləndirmələri, WhatsApp dəstək kanalları və ya başqa scraper məhsullarının marketinqi layihənin funksional hissəsi deyil.

Scraper komponentlərinin orijinal lisenziya bildirişləri `LICENSE` faylında saxlanılır. Layihə Trendyol ilə rəsmi əlaqəli və ya onun tərəfindən təsdiqlənmiş məhsul deyil.
