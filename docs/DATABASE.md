# Database — Twiggy Genie X

## 1. Engine & ORM

- **Database:** Supabase PostgreSQL
- **ORM:** Prisma ORM (`@prisma/client` + `prisma` CLI)
- **Workspace:** `database/` (`@twiggy/database`)

## 2. Layout

```text
database/
├── package.json
├── tsconfig.json
├── src/
│   └── index.ts                 # Shared PrismaClient singleton & type exports
├── prisma/
│   ├── schema.prisma            # Normalized Phase 2 schema (25 models, 9 enums)
│   └── migrations/
│       ├── migration_lock.toml
│       ├── 0001_init/
│       │   └── migration.sql    # Initial PostgreSQL DDL migration
│       ├── 0002_dish_metadata/
│       │   └── migration.sql    # Optional dish description/image_url + name search indexes
│       ├── 0003_order_status_enum/
│       │   └── migration.sql    # Adds PLACED & ACCEPTED values to OrderStatus enum
│       └── 0004_cart_orders_coupons/
│           └── migration.sql    # Single active cart index, paise snapshots, coupons, confirmations & payments
└── seed/
    ├── index.ts                 # Idempotent CLI seed runner
    ├── seed-dataset.ts          # Reusable idempotent seedDatabase(prisma)
    ├── dataset-loader.ts        # Typed dataset parser & normalizer
    └── twiggy_genie_v1/         # Official Twiggy Genie v1 seed dataset
        ├── restaurants.json     # 120 restaurants (R001–R120)
        ├── dishes.json          # 3,000 dishes (D0001–D3000)
        ├── restaurants.csv      # 120 restaurant rows (+ header)
        ├── dishes.csv           # 3,000 dish rows (+ header)
        └── README.md            # Dataset documentation
```

## 3. Seed Dataset Location

The official **Twiggy Genie v1** dataset is stored read-only inside:

- **Seed data:** `database/seed/twiggy_genie_v1/`
  - `restaurants.json` (120 records, IDs `R001`–`R120`)
  - `dishes.json` (3,000 records, IDs `D0001`–`D3000`)
  - `restaurants.csv` (120 rows)
  - `dishes.csv` (3,000 rows)
  - `README.md`
- **Evaluation fixtures:** `tests/evaluations/fixtures/intents.json` (40 intent records, IDs `1`–`40`)

Dataset files are preserved verbatim from the original distribution without modifying contents or IDs.

## 4. Phase 2 Schema Models

Normalized PostgreSQL models defined in `database/prisma/schema.prisma`:

- **Identity & Auth:** `User`, `RefreshToken`, `UserProfile`, `Address`, `DietaryPreference`, `UserDietaryPreference`, `Allergy`, `UserAllergy`
- **Catalog:** `FoodCategory`, `Restaurant` (original IDs `R001`–`R120`, indexed on `name`), `RestaurantHour` (7 normalized rows/restaurant including overnight `closesNextDay`), `Dish` (original IDs `D0001`–`D3000`, nullable `description` & `image_url`, indexed on `name`), `DishIngredient`, `DishAllergen`
- **Carts & Orders:** `Cart` _(partial unique index enforces 1 active cart per user)_, `CartItem`, `Order` _(integer paise snapshots, idempotency key, payment & cancellation metadata)_, `OrderItem`, `OrderStatusHistory`, `OrderConfirmation`, `CheckoutConfirmation` _(bound SHA-256 fingerprints, 10m expiry, single-use)_, `Coupon`, `CouponRedemption`, `Payment` _(no card/CVV data)_
- **Conversations, Group Orders & Audit:** `Conversation`, `Message`, `GroupOrder`, `GroupOrderMember`, `AuditLog`

## 5. Connection Configuration (Supabase PostgreSQL)

Set `DATABASE_URL` (pooled transaction connection) and `DIRECT_URL` (direct/session connection for migrations) in your local root `.env` file (see `.env.example`):

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST:6543/postgres?pgbouncer=true&sslmode=require
DIRECT_URL=postgresql://USER:PASSWORD@HOST:5432/postgres?sslmode=require
```

Never commit credentials or connection strings containing real passwords.

## 6. Commands

```bash
# Validate schema & generate Prisma Client
pnpm db:validate
pnpm db:generate

# Apply migrations to Supabase PostgreSQL
pnpm db:migrate:deploy

# Check migration status
pnpm db:migrate:status

# Seed Twiggy Genie v1 dataset idempotently
pnpm db:seed

# Inspect data with Prisma Studio
pnpm db:studio
```
