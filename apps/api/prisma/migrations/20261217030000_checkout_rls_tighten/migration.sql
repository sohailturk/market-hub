-- M7 follow-up: tighten the Merchant read policy added by the checkout
-- migration. APPROVED merchants are not generally readable by other
-- tenants (the M3 cross-tenant test proved that too broad). Instead, a
-- customer may read a merchant row only while their cart holds a stocked
-- variant of that merchant -- exactly what checkout needs to recheck
-- merchant status and commission inside its transaction. Writes remain
-- admin-only; members keep reading their own merchant.

DROP POLICY IF EXISTS "merchant_member_access" ON "Merchant";
CREATE POLICY "merchant_member_access" ON "Merchant"
    USING (
        current_setting('app.is_admin', true)::boolean = true
        OR EXISTS (
            SELECT 1 FROM "MerchantMember" mm
            WHERE mm."merchant_id" = "Merchant"."id"
            AND mm."user_id" = current_setting('app.current_user_id', true)::uuid
        )
        OR EXISTS (
            SELECT 1 FROM "CartItem" ci
            JOIN "InventoryItem" ii ON ii."variant_id" = ci."variant_id"
            JOIN "Cart" c ON c."id" = ci."cart_id"
            WHERE ii."merchant_id" = "Merchant"."id"
            AND c."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        )
    )
    WITH CHECK (
        current_setting('app.is_admin', true)::boolean = true
    );
