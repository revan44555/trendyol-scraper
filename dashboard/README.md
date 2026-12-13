# Qiymət İzləyicisi — Dashboard

Bu qovluq bizim Trendyol qiymət izləmə idarə panelinin mənbəyidir.

## Yayınlama

GitHub Pages branch əsaslı yayınlama üçün `master/docs` qovluğundan istifadə edir. Yayınlanan giriş səhifəsi `docs/index.html`-dir; bu fayl dashboard interfeysinin eyni versiyasıdır.

GitHub repository Settings → Pages → Build and deployment:
- Source: Deploy from a branch
- Branch: master
- Folder: /docs

Bu üsul üçün ayrıca Pages deploy workflow-u lazım deyil. `.github/workflows/check-price.yml` qiymət yoxlama scraper avtomatlaşdırmasıdır və saxlanılır.

## Hazırkı vəziyyət

- İcmal, qiymət tarixçəsi və statistika görünüşləri hazırlanıb.
- Hazırda səhifə yalnız interfeys önizləməsidir; real Supabase məlumatı göstərmir.
- Canlı məlumat qoşulmazdan əvvəl təhlükəsiz oxu API-si və `price_history` cədvəli qurulmalıdır.
- Supabase Service Role Key və Telegram bot tokeni heç vaxt bu qovluğa, brauzer JavaScript-inə və ya GitHub Pages-ə yerləşdirilməməlidir.

## Backend mərhələsi

1. `price_history` cədvəli: məhsul UUID-si, qiymət (TL), yoxlama vaxtı.
2. `check-price` Edge Function: qiymət tarixçəsini yazmaq, əvvəlki qiymətlə müqayisə etmək, qiymət dəyişməsi və hədəf bildirişi göndərmək.
3. Dashboard üçün yalnız oxuma icazəsi olan, autentifikasiya edilmiş API.
4. Minimum, maksimum, orta qiymət və tarixçə qrafiki.

Canlı məlumat bağlantısı yalnız backend və giriş nəzarəti qurulduqdan sonra aktivləşdirilməlidir.
