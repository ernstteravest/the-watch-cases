# Database (Supabase)

| File | What |
| --- | --- |
| `migrations/20261119120000_initial_schema.sql` | Shop tables, triggers and Row Level Security |
| `migrations/20261120090000_logo_option_prices.sql` | Logo option prices (configurator V2) |
| `migrations/20261120120000_checkout.sql` | Shipping rates, logo review, private logo storage |
| `migrations/20261123100000_admin_foundation.sql` | **Phase 2:** administrators, roles, permissions, audit log, payments, administrator access to the shop tables |
| `migrations/20261123100100_cms.sql` | **Phase 2:** website content (drafts, publishing, revisions), media library, settings, image storage |
| `migrations/20261123100200_analytics_privacy.sql` | **Phase 2:** own analytics (no cookies), GDPR requests, rate limits |
| `migrations/20261221100000_order_management.sql` | **Phase 2, step 6:** track & trace, allowed status steps, logo check, refunds |
| `migrations/20261222100000_analytics_daily_salt.sql` | **Phase 2, step 8:** daily secret for anonymous visitor statistics |
| `migrations/20261223100000_dashboard.sql` | **Phase 2, step 9:** summary functions for the dashboard |
| `migrations/20261224100000_content_sections.sql` | **Phase 2, step 10:** the sections of the website texts page. Safe to run more than once. |
| `migrations/20261225100000_media_video.sql` | **Phase 2, step 11:** films (MP4, up to 50 MB) in the media library; photo and film slots. Safe to run more than once. |
| `migrations/20261226100000_customers_invoices.sql` | **Phase 2, step 12:** invoices and credit notes (gapless numbers, cannot be changed), GDPR anonymising of customers. Safe to run more than once. |
| `migrations/20261227100000_discount_codes.sql` | **Phase 2, step 13:** discount codes (percentage, amount, free shipping) with limits, checked again by the database for every order. Safe to run more than once. |
| `migrations/20261228100000_cofounder_role.sql` | Roles: manager, editor and support merged into **Mede-oprichter** (everything except administrators, business settings, deleting customer data and the audit log); existing accounts move over. Safe to run more than once. |
| `migrations/20261229100000_configurator_colors.sql` | **Phase 2, step 14:** configurator colours (outside/inside, names, shades, defaults), starting with today's colours. Safe to run more than once. |
| `migrations/20261230100000_notifications.sql` | **Phase 2, step 15:** notifications to the shop (problem alerts, daily check, weekly summary), kept for /beheer/meldingen. Safe to run more than once. |
| `seed.sql` | The two models (prices empty until decided). Safe to run more than once. |
| `tests/schema.test.sql` | Checks for the shop rules, for a **test** database |
| `tests/admin.test.sql` | Checks for the Phase 2 rules (roles, MFA, content, audit log), for a **test** database |
| `tests/orders.test.sql` | Checks for the order rules (status steps, logo check, shipping, refunds), for a **test** database |
| `tests/analytics.test.sql` | Checks for the visitor statistics (daily secret, server-only writes), for a **test** database |
| `tests/dashboard.test.sql` | Checks for the dashboard figures and who may see them, for a **test** database |
| `tests/content.test.sql` | Checks for the website texts (drafts, publishing, standard text), for a **test** database |
| `tests/media.test.sql` | Checks for photos and films (file limits, slots, publishing), for a **test** database |
| `tests/invoices.test.sql` | Checks for invoices, credit notes and anonymising, for a **test** database |
| `tests/discounts.test.sql` | Checks for discount codes (rights, limits, amounts, holding a use for 1 hour), for a **test** database |
| `tests/colors.test.sql` | Checks for configurator colours (rights, defaults, always a colour on both sides), for a **test** database |
| `tests/notifications.test.sql` | Checks for notifications (only the server records them, repeats counted, who may read and change the settings), for a **test** database |
| `tests/local-supabase-stub.sql` | Stand-in for Supabase on a plain local PostgreSQL, for the tests only |

## Apply to your Supabase project

Run the migrations **in the order above**, each once, in **SQL Editor → New query**
(paste the full file, click **Run**, expect "Success. No rows returned").
Make a backup first (**Database → Backups**, or **Table Editor → export** on the free plan).

Not sure which ones already ran? Check in **Table Editor**:

| If this exists… | …this migration already ran |
| --- | --- |
| table `option_prices` allows option kind `logo` (or simply: run it again, it is safe) | `20261120090000_logo_option_prices.sql` |
| table `shipping_rates` | `20261120120000_checkout.sql` |
| table `profiles` | `20261123100000_admin_foundation.sql` |
| table `content_entries` | `20261123100100_cms.sql` |
| table `analytics_events` | `20261123100200_analytics_privacy.sql` |
| column `tracking_code` in table `orders` | `20261221100000_order_management.sql` |
| table `analytics_salts` | `20261222100000_analytics_daily_salt.sql` |
| function `dashboard_sales` (Database → Functions) | `20261223100000_dashboard.sql` |
| table `content_pages` has a row `pages` (or simply: run it again, it is safe) | `20261224100000_content_sections.sql` |
| function `check_content_media` (Database → Functions; or simply: run it again, it is safe) | `20261225100000_media_video.sql` |
| table `invoices` (Table Editor) | `20261226100000_customers_invoices.sql` |
| table `discount_codes` (Table Editor) | `20261227100000_discount_codes.sql` |
| role `cofounder` in table `roles` | `20261228100000_cofounder_role.sql` |
| table `configurator_colors` (Table Editor) | `20261229100000_configurator_colors.sql` |
| table `notifications` (Table Editor) | `20261230100000_notifications.sql` |

Never run anything in `tests/` on the real database: it creates test data and,
for the stub, fake Supabase objects.

## Setting prices

**Table Editor** → `products` → fill in `price_from_cents` (in cents, including VAT:
€349.00 = `34900`). The website picks up the new price within a few minutes.
While a price is empty, the site shows €xxx.xx and that model cannot be ordered.
(Once `/beheer` exists, prices are changed there.)

## Who can see what

- **Visitors** (public key): active products, option prices and shipping rates,
  published website content (only through `published_content()`) and settings
  marked public. Read-only.
- **The website server** (secret key, never in the browser): everything, for
  checkout, payments, e-mail and analytics. Even the server cannot change or
  delete the audit log.
- **Administrators**: a signed-in user with an active row in `profiles`, **and**
  a session that passed two-factor authentication (MFA). What they can do comes
  from their role:

| Permission | Owner | Manager | Editor | Support |
| --- | :-: | :-: | :-: | :-: |
| Dashboard | ✓ | ✓ | ✓ | ✓ |
| Read orders, payments, logo files | ✓ | ✓ | | ✓ |
| Change order status, notes, logo review | ✓ | ✓ | | ✓ |
| Refunds | ✓ | ✓ | | |
| Read and edit customers, privacy requests | ✓ | ✓ | | ✓ |
| Export customer data (GDPR) | ✓ | ✓ | | ✓ |
| Anonymise customers, remove subscribers | ✓ | | | |
| Prices, availability, shipping rates | ✓ | ✓ | | |
| Edit and publish website content, media | ✓ | ✓ | ✓ | |
| Statistics | ✓ | ✓ | ✓ | |
| Read settings | ✓ | ✓ | | |
| Change settings | ✓ | | | |
| Manage administrators, read audit log | ✓ | | | |

- **Everyone else**, including signed-in users without an administrator profile
  or without MFA: nothing.
- There is always at least one active owner; the database refuses to remove the last one.

## Testing locally

On a plain PostgreSQL 15+ (no Docker), as a superuser, in a **new, empty** database:

```bash
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/local-supabase-stub.sql
for f in supabase/migrations/*.sql; do psql -d twc_test -v ON_ERROR_STOP=1 -f "$f"; done
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/seed.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/schema.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/admin.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/orders.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/analytics.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/dashboard.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/content.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/media.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/invoices.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/discounts.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/colors.test.sql
psql -d twc_test -v ON_ERROR_STOP=1 -f supabase/tests/notifications.test.sql
```

All test files end with "ALL … TESTS PASSED". With Docker you can use
`npx supabase start` instead of the stub.
