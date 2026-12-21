-- Fix Merchant_logo_file_fkey ON DELETE SET NULL issue
-- The composite FK was incorrectly trying to set the primary key (id) to NULL
-- when the referenced FileAsset is deleted. We need to change it to a simple
-- FK on logo_file_id only.

-- Drop the existing problematic constraint
ALTER TABLE "Merchant" DROP CONSTRAINT IF EXISTS "Merchant_logo_file_fkey";

-- Add the corrected constraint: simple FK on logo_file_id only
ALTER TABLE "Merchant"
  ADD CONSTRAINT "Merchant_logo_file_fkey"
  FOREIGN KEY ("logo_file_id")
  REFERENCES "FileAsset" ("id")
  ON DELETE SET NULL;