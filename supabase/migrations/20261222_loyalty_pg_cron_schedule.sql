-- ==============================================================================
-- PG_CRON SCHEDULE FOR DAILY LOYALTY EXPIRY WHATSAPP REMINDERS
-- Runs daily at 10:00 AM IST (04:30 UTC -> '30 4 * * *')
--
-- INSTRUCTIONS:
-- 1. Enable pg_cron & pg_net in Supabase Dashboard -> Database -> Extensions
--    (or run the CREATE EXTENSION statements below).
-- 2. Replace <project-ref> with your Supabase project ref (e.g. uxyljbjebtsdwpesjwzy)
--    and <SERVICE_ROLE_KEY> with your Supabase Service Role key.
-- 3. Execute this script in the Supabase SQL Editor.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Remove any previous schedule with the same name to make re-running idempotent
SELECT cron.unschedule('belezia-loyalty-expiry-whatsapp-daily')
WHERE EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'belezia-loyalty-expiry-whatsapp-daily'
);

SELECT cron.schedule(
    'belezia-loyalty-expiry-whatsapp-daily',
    '30 4 * * *',
    $$
    SELECT net.http_post(
        url := 'https://<project-ref>.supabase.co/functions/v1/loyalty-whatsapp',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer <SERVICE_ROLE_KEY>'
        ),
        body := jsonb_build_object('mode', 'expiry_sweep')
    ) AS request_id;
    $$
);
