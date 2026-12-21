-- Add RLS to Notification table (Issue 10 fix)
-- Additive migration on top of 20261217080000_m9_async_backbone

ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;

-- Users can read their own notifications
CREATE POLICY "notification_owner_read" ON "Notification"
    FOR SELECT
    TO markethub_app
    USING (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- Users can update their own notifications (e.g., mark as read)
CREATE POLICY "notification_owner_update" ON "Notification"
    FOR UPDATE
    TO markethub_app
    USING (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    )
    WITH CHECK (
        "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR NULLIF(current_setting('app.is_admin', true), '')::boolean = true
    );

-- System can insert notifications (for worker-generated notifications)
CREATE POLICY "notification_system_insert" ON "Notification"
    FOR INSERT
    TO markethub_app
    WITH CHECK (
        NULLIF(current_setting('app.is_admin', true), '')::boolean = true
        OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    );

-- Grant DELETE on Notification to markethub_app
GRANT DELETE ON "Notification" TO markethub_app;
