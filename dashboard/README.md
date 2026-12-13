# Qiymət İzləyicisi — Dashboard

Bu qovluq GitHub Pages üçün mobil uyğun idarə panelinin ilkin interfeysidir.

## Hazırkı vəziyyət

- İcmal, qiymət tarixçəsi və statistika görünüşləri hazırlanıb.
- Hazırda səhifə yalnız interfeys önizləməsidir; real Supabase məlumatı göstərmir.
- Canlı məlumat qoşulmazdan əvvəl təhlükəsiz oxu API-si və price_history cədvəli qurulmalıdır.
- Supabase Service Role Key və Telegram bot tokeni heç vaxt bu qovluğa, brauzer JavaScript-inə və ya GitHub Pages-ə yerləşdirilməməlidir.

## Deploy

dashboard qovluğu master branch-inə daxil edildikdən sonra .github/workflows/pages.yml GitHub Pages-ə deploy edəcək. Repository Settings → Pages bölməsində Build and deployment source olaraq GitHub Actions seçilməlidir.

## Növbəti backend mərhələsi

1. price_history cədvəli: product UUID, qiymət (TL), yoxlama vaxtı.
2. check-price Edge Function: qiymət tarixçəsini yazmaq, əvvəlki qiymətlə müqayisə etmək, qiymət dəyişməsi və hədəf bildirişi göndərmək.
3. Dashboard üçün yalnız oxuma icazəsi olan, autentifikasiya edilmiş API.
4. Minimum, maksimum, orta qiymət və tarixçə qrafiki.

Canlı məlumat bağlantısı yalnız backend və giriş nəzarəti qurulduqdan sonra aktivləşdirilməlidir.
