# Dashboard setup (Supabase Auth)

This branch adds a read-only, authenticated dashboard. It does not change the price-check worker or Telegram notification flow.

## 1. Create the dashboard user

In Supabase Dashboard, open **Authentication → Users → Add user** and create the account. Keep the password private. Copy the new user's UUID (the id field).

## 2. Apply the database migration

For the existing project where price_history was created manually with recorded_at, open **SQL Editor** and execute the complete contents of:

supabase/migrations/202612130002_secure_dashboard_read_access.sql

The migration:
- adds nullable tracked_products.user_id;
- normalizes the history timestamp to recorded_at;
- adds missing history constraints/indexes without deleting rows;
- enables owner-scoped SELECT policies for authenticated users;
- grants the browser role read-only access;
- leaves service_role access intact for the existing scheduled worker.

Do not drop or recreate either table. Do not create a public/anon SELECT policy.

For a brand-new database, apply migration 001 first, then 002. For the already-running database described in the project audit, apply migration 002 only.

## 3. Assign existing products to the account

For a single-owner installation, replace the UUID below with the UUID copied in step 1 and execute:

```sql
update public.tracked_products
set user_id = 'PASTE_AUTH_USER_UUID_HERE'::uuid
where user_id is null;
```

This does not alter product prices, URLs, history, or Telegram settings. It only assigns currently unowned rows to the account. If products belong to different people, do not run this bulk update; assign rows individually.

Verify the result without exposing product details:

```sql
select
  count(*) as total_products,
  count(*) filter (where user_id is not null) as assigned_products
from public.tracked_products;
```

## 4. Configure the browser's public Supabase credentials

Open **Project Settings → API** in Supabase and copy:
- Project URL
- Publishable key (or legacy anon/public key)

In docs/index.html, replace these two placeholders near the top of the script:

```js
const SUPABASE_URL = "YOUR_SUPABASE_PROJECT_URL";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY";
```

Only the Project URL and publishable/anon key belong in the browser. Never use service_role, a secret key, database password, or Telegram bot token in docs/index.html.

## 5. Deploy the dashboard

Merge this branch into master. The existing GitHub Actions workflow deploys the docs/ directory to GitHub Pages on a push to master.

Open:

https://revan44555.github.io/trendyol-scraper/

Sign in using the account created in step 1. If the page says the Supabase connection is not configured, the two frontend placeholders were not replaced or the new Pages deployment has not completed.


## 7. Product management deployment

This iteration adds authenticated product preview, create, target-price update, and delete operations.

1. In Supabase **SQL Editor**, execute the complete migration:
   `supabase/migrations/202612130003_product_management.sql`.
   It adds only `tracked_products.image_url` and an owner/update-time index. It does not delete or rewrite existing rows.
2. Deploy the new Edge Function `manage-products` from `supabase/functions/manage-products/index.ts` using the Supabase Dashboard or Supabase CLI.
   - Function name: `manage-products`
   - Keep JWT verification enabled.
   - The function uses the project's built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` server environment variables.
   - Never add the service-role key to GitHub Pages or browser JavaScript.
3. Wait for the GitHub Pages deployment triggered by the merge to complete.
4. Sign in to the dashboard, open **Məhsullarım**, paste a full HTTPS Trendyol product URL, choose **Məhsulu tanı**, review the name/image/current TRY price, enter a target price, and save.
5. Verify that the product appears in `tracked_products` with your Auth user ID and that one initial row exists in `price_history`.

The Edge Function accepts only Trendyol product URLs on supported Trendyol domains, checks the signed-in user, and scopes updates/deletes to that user's rows. The browser continues to have read-only table permissions; product writes are performed server-side.

Current product-preview scope:
- The initial release reads the default/winning offer shown on the Turkish Trendyol product page.
- It records TRY prices. It does not yet let the user select size/color variants or a different seller offer.
- The dashboard's AZN display uses the explicitly shown approximate default rate of 0.05 AZN per TRY; it is not a live exchange-rate feed.
- Deleting a tracked product also deletes its history only if the deployed foreign key has the configured `ON DELETE CASCADE` behavior. Confirm this before using delete on records whose history must be retained.

## 8. Verify isolation and existing automation

In a private/incognito browser window:
- signed out: dashboard must show the login screen;
- signed in as the owner: only rows with that user's user_id should appear;
- the dashboard can read but cannot insert/update/delete product or history rows;
- the scheduled GitHub Action must continue to run with its existing SUPABASE_SERVICE_ROLE_KEY;
- Telegram alerts must continue through the existing check-price Edge Function.

The dashboard is intentionally read-only in this iteration. Product creation, target-price edits, and deletion should be added later through authenticated, validated server-side operations—not by granting unrestricted browser writes.
