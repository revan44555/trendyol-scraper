# Dashboard qovluğu

GitHub Pages-də yayımlanan aktiv dashboard bu qovluqda deyil, **`docs/index.html`** faylındadır.

## Aktiv yayım

- GitHub Pages workflow-u `docs/` qovluğunu yayımlayır.
- Aktiv ünvan: https://revan44555.github.io/trendyol-scraper/
- Dashboard Supabase Auth ilə giriş edir.
- Məhsul əlavə etmə, hədəf qiyməti yeniləmə və silmə əməliyyatları `manage-products` Edge Function vasitəsilə aparılır.
- Məhsul və qiymət tarixçəsi oxunuşu Supabase RLS siyasətləri ilə istifadəçi hesabına məhdudlaşdırılır.

Bu qovluqdakı əvvəlki `index.html` statik prototip idi və aktiv yayımda istifadə olunmur. Qarışıqlığın qarşısını almaq üçün prototip silinib. Dashboard quraşdırma addımları üçün [DASHBOARD_SETUP.md](../docs/DASHBOARD_SETUP.md) sənədinə baxın.

**Açarların qorunması:** service-role secret, Telegram tokeni və digər server sirləri heç vaxt brauzer koduna və GitHub Pages-ə yerləşdirilməməlidir.
