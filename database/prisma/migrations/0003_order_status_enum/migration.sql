-- Extend OrderStatus enum in its own committed migration (required by PostgreSQL before referencing new values in defaults)
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'PLACED';
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'ACCEPTED';
