-- Drop and recreate RLS policies with membership-based access for Merchant table

DROP POLICY IF EXISTS "merchant_tenant_isolation" ON "Merchant";
DROP POLICY IF EXISTS "merchant_member_tenant_isolation" ON "MerchantMember";

-- Merchant table: admins see all; members see merchants they belong to
CREATE POLICY "merchant_member_access" ON "Merchant"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "MerchantMember" mm
            WHERE mm."merchant_id" = "Merchant"."id"
            AND mm."user_id" = current_setting('app.current_user_id', true)::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
    );

-- MerchantMember table: admins see all; members see their own memberships
CREATE POLICY "merchant_member_row_access" ON "MerchantMember"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = current_setting('app.current_user_id', true)::uuid
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
        OR "user_id" = current_setting('app.current_user_id', true)::uuid
    );