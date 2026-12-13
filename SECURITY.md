# Təhlükəsizlik siyasəti

Bu repozitoriya Python scraper, Supabase Edge Function-ları, GitHub Actions workflow-u və GitHub Pages dashboard-u ehtiva edir.

## Dəstəklənən versiya

Təhlükəsizlik düzəlişləri hazırda `master` branch-indəki versiya üçün hazırlanır. İstifadə etdiyiniz kodun commit tarixçəsini və quraşdırma təlimatını yoxlayın.

## Zəifliyin bildirilməsi

Təhlükəsizlik zəifliyini, açar sızmasını, autentifikasiya və ya icazə problemini aşkar etsəniz, onu ictimai GitHub Issue və ya Pull Request-də dərc etməyin.

GitHub repozitoriyasının **Security** bölməsində **Report a vulnerability** seçimi mövcuddursa, zəifliyi həmin şəxsi kanalla göndərin. Bu seçim görünmürsə, repozitoriya sahibinə GitHub üzərindən şəxsi əlaqə quraraq təhlükəsizlik hesabatı üçün məxfi kanal istəyin. Həssas detalların ictimai şərhlərdə paylaşılmasından çəkinin.

Hesabata mümkün olduqda bunları əlavə edin:
- təsirlənən fayl və ya komponent;
- problemin təsviri və təsir dairəsi;
- təkrar yaratmaq üçün minimal addımlar;
- təhlükəsiz şəkildə paylaşılması mümkün olan sübut və loglar.

Heç vaxt canlı API açarlarını, Supabase service-role secret-ini, Telegram bot tokenini, istifadəçi parollarını və ya şəxsi məlumatları hesabatda açıq şəkildə göndərməyin.

## Təhlükəsizlik prinsipləri

- Supabase service-role açarı və Telegram tokeni yalnız server-side secrets kimi saxlanmalıdır.
- GitHub Pages-də yalnız Supabase Project URL və publishable/anon key ola bilər.
- Dashboard yazma əməliyyatları JWT yoxlaması və istifadəçi sahiblik yoxlaması ilə Edge Function üzərindən aparılmalıdır.
- Yeni SQL policy-ləri ictimai/anon oxu və yazı icazəsi yaratmamalıdır.
- Trendyol URL-ləri və yönləndirmələri server tərəfində yoxlanmalıdır.

## Zəmanət

Proqram təminatı olduğu kimi təqdim olunur; təhlükəsizlik və fasiləsiz işləmə ilə bağlı açıq və ya dolayı zəmanət verilmir.
