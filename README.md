# Trendyol Scraper və Qiymət İzləyicisi

Trendyol məhsul məlumatlarını əldə etmək və seçilmiş məhsulların qiymətini izləmək üçün Python əsaslı scraper və Supabase/GitHub Actions üzərində qurulmuş avtomatlaşdırma.

Bu repozitoriyada iki əlaqəli hissə var:

1. **Scraper API** — Trendyol məhsulları, axtarış nəticələri, rəylər, suallar, variantlar, mağazalar, kateqoriyalar və reytinqlər üçün 14 HTTP endpoint.
2. **Qiymət izləyicisi** — izlənən məhsulların qiymətini periodik yoxlayır, tarixçəni Supabase-də saxlayır və şərtlər ödənəndə Telegram bildirişi göndərir. GitHub Pages dashboard-u məhsulların idarəsi və qiymət tarixçəsi üçündür.

## Funksiyalar

- Trendyol məhsul detalları, axtarış, rəylər, suallar və variantlar.
- Kateqoriya, brend və mağaza məlumatları.
- Bestseller kateqoriyaları və məhsulları.
- Python API və birbaşa Python funksiyaları ilə istifadə.
- Supabase-də məhsul siyahısı və qiymət tarixçəsi.
- Autentifikasiyalı dashboard: məhsul əlavə etmək, hədəf qiyməti dəyişmək və məhsulu silmək.
- Dashboard-da AZN qarşılığı üçün ExchangeRate-API-dən gündəlik TRY→AZN istinad məzənnəsi alınır, brauzerdə yenilənmə vaxtına qədər keşlənir və şəbəkə xətasında maksimum 72 saatlıq keş istifadə olunur.
- Məhsul əlavə etmə pəncərəsi Trendyol-un rəng/ölçü variantlarını və alternativ satıcı təkliflərini göstərə bilər; seçilən variant və satıcı ayrıca qiymət izləmə sətri kimi saxlanılır. Scheduler yalnız həmin satıcının qiymətini izləyir və satıcı təklifi itərsə başqa satıcının qiymətinə keçmir.
- GitHub Actions vasitəsilə hər 3 saatdan bir qiymət yoxlaması.
- Qiymət dəyişməsi və hədəf qiymət bildirişləri Telegram-a göndərilir.
- Hər hesab öz Telegram şəxsi çatını birdəfəlik təsdiq linki ilə bağlaya bilər; məhsul xəbərdarlıqları sahibinin çatına yönləndirilir.
- Telegram xəbərdarlıqları server-side outbox-da saxlanılır, göndəriş cəhdləri izlənir və uğursuz göndərişlər növbəti planlı yoxlamada təkrar edilir.

## Arxitektura

```text
Trendyol
  ├─ Python scraper API (run.py / trendyol/)
  └─ Dashboard məhsul preview (Supabase manage-products Edge Function)
          |
          v
GitHub Actions ── bridge_check_price.py ── Supabase
                                             ├─ tracked_products
                                             ├─ price_history
                                             └─ check-price Edge Function
                                                       |
                                                       v
                                                    Telegram

GitHub Pages (docs/index.html) ── Supabase Auth + manage-products
```

Dashboard məhsul preview-u Trendyol səhifəsinin paylaşılan məlumatlarını Edge Function daxilində oxuyur. Planlı qiymət yoxlaması isə mövcud Python scraper vasitəsilə aparılır. Bunlar eyni məqsədə xidmət edən, lakin hazırda ayrı məlumat çıxarma yollarıdır.

## Scraper API-ni lokal işə salmaq

Tələblər: Python 3.11 və pip.

```bash
git clone https://github.com/revan44555/trendyol-scraper.git
cd trendyol-scraper
python -m pip install -r requirements.txt
python run.py
```

Docker ilə işə salmaq üçün image-ə API açarını runtime-da ötürün və portu yalnız lokal interfeysə publish edin:

```bash
docker build -t trendyol-scraper .
docker run --rm -p 127.0.0.1:8000:8000 \
  -e API_KEY='uzun-təsadüfi-və-məxfi-açar' trendyol-scraper
```

API standart olaraq `http://localhost:8000` ünvanında işləyir. Loopback ünvanında (`127.0.0.1`, `::1`, `localhost`) API key olmadan lokal inkişaf mümkündür. API hər IP üçün standart olaraq 60 saniyə ərzində 60 sorğuya icazə verir.

### Public və ya şəbəkəyə açıq deployment

Qeyri-loopback interfeysə bind etmək üçün `API_KEY` məcburidir. Açar konfiqurasiya edildikdə bütün scraper endpoint-ləri (health endpoint-i istisna olmaqla) `Authorization: Bearer <API_KEY>` başlığı tələb edir. Müqayisə constant-time qaydada aparılır.

```bash
export HOST=0.0.0.0
export API_KEY='uzun-təsadüfi-və-məxfi-açar'
export RATE_LIMIT_REQUESTS=60
export RATE_LIMIT_WINDOW_SECONDS=60
# Optional: configure the same managed Redis URL on every API replica.
export RATE_LIMIT_REDIS_URL='rediss://default:password@redis.example:6379'
python run.py
```

`API_KEY` və `RATE_LIMIT_REDIS_URL` dəyərlərini source control-a, README-yə, HTML/JavaScript-ə və ya client-side tətbiqə yerləşdirməyin; onları yalnız server mühit dəyişəni və ya secret manager vasitəsilə ötürün. `RATE_LIMIT_REDIS_URL` verilmədikdə limiter prosesdaxili rolling window istifadə edir və yalnız bir instansiya üçün uyğundur. Çoxinstansiyalı deployment-da bütün instansiyalara eyni managed Redis URL verin: limit Redis Lua skripti ilə atomik və instansiyalar arasında ortaq tətbiq olunur. Redis konfiqurasiya edilib əlçatmaz olduqda API təhlükəsizlik üçün local limiter-ə səssiz keçmir, qorunan sorğuları HTTP 503 ilə dayandırır. Redis açarı daxilində IP ünvanı hash-lənir. Proxy arxasında real client IP-ni düzgün ötürən etibarlı proxy konfiqurasiyası tələb olunur.

Sağlamlıq yoxlaması autentifikasiyasızdır:

```bash
curl "http://localhost:8000/health"
```

Qorunan endpoint nümunəsi:

```bash
curl -H "Authorization: Bearer $API_KEY" \
  "http://localhost:8000/products/details?product=905790695"
```

Portu dəyişmək üçün `PORT=9000 python run.py` istifadə edin. Proxy yalnız ehtiyac olduqda `TRENDYOL_PROXY` mühit dəyişəni ilə verilə bilər.

### API endpoint-ləri

| Sahə | Endpoint |
|---|---|
| Məhsul | `/products/details`, `/products/search`, `/products/reviews`, `/products/questions`, `/products/variants`, `/products/similar` |
| Kateqoriya | `/categories/list`, `/categories/products` |
| Brend | `/brands/products` |
| Mağaza | `/stores/details`, `/stores/products`, `/stores/reviews` |
| Reytinq | `/rankings/categories`, `/rankings/products` |

Hər endpoint həm birbaşa `/...`, həm də `/trendyol/...` prefiksi ilə mövcuddur. Parametrlər və cavab sxemləri `trendyol/schemas.py` və `trendyol/api.py` fayllarında müəyyən edilir.

### Python-dan birbaşa istifadə

HTTP server açmadan scraper funksiyalarını çağırmaq mümkündür:

```python
from trendyol.api import product_details, products_search

product = product_details(product="905790695", country="TR")
results = products_search(query="airpods", page=1, country="TR")
print(product)
print(results)
```

Nümunə skript `main.py` faylındadır.

## Qiymət izləyicisini qurmaq

Ətraflı Supabase Auth, SQL migration, Edge Function və GitHub Pages quraşdırma təlimatı:

[`docs/DASHBOARD_SETUP.md`](docs/DASHBOARD_SETUP.md)

Canlı dashboard:

https://revan44555.github.io/trendyol-scraper/

### Avtomatik qiymət yoxlaması

`.github/workflows/check-price.yml` planlı işi hər 3 saatdan bir, UTC vaxtı ilə saatın 17-ci dəqiqəsində başladır. Workflow üçün GitHub repository secrets bölməsində aşağıdakılar tələb olunur:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SCHEDULER_SECRET`
- `SUPABASE_ACCESS_TOKEN` — Edge Function deploy workflow-u üçün Supabase account access token; `supabase/functions/**`, `supabase/config.toml` və ya deploy workflow-u dəyişəndə `master`-ə push zamanı `check-price`, `manage-products` və `telegram-link` Edge Function-larını deploy edir. Manual workflow dispatch də mümkündür.

Telegram və Supabase server açarları yalnız uyğun server/CI secret-lərində saxlanmalıdır. Onları README-yə, HTML/JavaScript-ə, commit-ə və ya GitHub Pages-ə yerləşdirməyin.

Supabase Edge Function `check-price` üçün aşağıdakı server secrets də konfiqurasiya olunmalıdır:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID` — yalnız köhnə, istifadəçiyə bağlanmamış məhsullar üçün legacy fallback.
- `TELEGRAM_BOT_USERNAME` — bot username-i, `@` olmadan.
- `TELEGRAM_WEBHOOK_SECRET` — Telegram webhook-un secret header-ı.
- `SCHEDULER_SECRET` — GitHub Actions bridge ilə eyni dəyər; `check-price` bu başlıqsız çağırışları rədd edir.

Fərdi Telegram linkləmə üçün `supabase/migrations/202612130004_telegram_user_links.sql` migration-ını tətbiq edin, `telegram-link` Edge Function-u deploy edin və Bot API `setWebhook` metodunu `docs/DASHBOARD_SETUP.md` təlimatına uyğun konfiqurasiya edin. Alternativ satıcı izləməsi üçün `supabase/migrations/202612130006_alternate_seller_tracking.sql`, indeks düzəlişləri üçün isə `supabase/migrations/202612130007_cleanup_supabase_index_advisories.sql` migration-larını da tətbiq edin.

## Testlər

```bash
python -m pip install -r requirements.txt
python -m pytest -q
```

GitHub Actions əlavə olaraq Python mənbələrini compile edir, Edge Function TypeScript kodunu yoxlayır və dashboard JavaScript sintaksisini təsdiqləyir.

## Layihə strukturu

- `trendyol/`, `scraper_utils/` — scraper mühərriki və köməkçi modullar.
- `routes.py`, `run.py` — HTTP API.
- `main.py` — birbaşa Python nümunəsi.
- `bridge_check_price.py` — scraper nəticələrini Supabase-ə ötürən planlı körpü.
- `supabase/functions/check-price/` — qiymət tarixçəsi və Telegram bildirişləri.
- `supabase/functions/manage-products/` — autentifikasiyalı dashboard məhsul əməliyyatları.
- `supabase/migrations/` — verilənlər bazası dəyişiklikləri.
- `docs/index.html` — GitHub Pages-də yayımlanan dashboard.
- `tests/` — avtomatlaşdırılmış testlər.

## Hüquqi və istifadə qeydi

Scraper-i istifadə etməzdən əvvəl Trendyol-un istifadə şərtlərini, tətbiq olunan qanunları, məxfilik və məlumatların istifadəsi tələblərini yoxlayın. Sorğuların tezliyini məsuliyyətlə idarə edin. Bu layihə Trendyol ilə rəsmi əlaqəli və ya onun tərəfindən təsdiqlənmiş məhsul deyil.

## Lisenziya və mənşə

Layihədəki scraper komponentləri əvvəlki açıq mənbəli Trendyol scraper layihəsindən törəyir. Orijinal MIT lisenziyasının müəlliflik və bildiriş şərtləri `LICENSE` faylında saxlanılır. Yeni qiymət izləmə, Supabase və dashboard əlavələri bu repozitoriyanın ayrıca inkişafıdır.
