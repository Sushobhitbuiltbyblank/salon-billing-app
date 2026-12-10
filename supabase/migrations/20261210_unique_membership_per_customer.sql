-- ==============================================================================
-- ENFORCE ONE SALON MEMBERSHIP PER CUSTOMER & PER PHONE NUMBER
-- ==============================================================================

-- 1. Clean up any existing duplicates per customer_id (keep oldest card / latest expiry)
DELETE FROM public.memberships m
WHERE m.id NOT IN (
    SELECT DISTINCT ON (customer_id) id
    FROM public.memberships
    ORDER BY customer_id, expiry_date DESC, created_at ASC
);

-- 2. Enforce unique customer_id (one membership record per customer row)
CREATE UNIQUE INDEX IF NOT EXISTS idx_memberships_unique_customer_id
    ON public.memberships (customer_id);

-- 3. Also prevent duplicate memberships across different customer rows sharing the same 10-digit phone
CREATE OR REPLACE FUNCTION public.enforce_unique_membership_per_phone()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    target_phone TEXT;
    conflict_card TEXT;
BEGIN
    SELECT right(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), 10)
      INTO target_phone
      FROM public.customers
     WHERE id = NEW.customer_id;

    IF target_phone IS NOT NULL AND length(target_phone) >= 7 THEN
        SELECT m.member_card_id
          INTO conflict_card
          FROM public.memberships m
          JOIN public.customers c ON c.id = m.customer_id
         WHERE m.id <> NEW.id
           AND right(regexp_replace(COALESCE(c.phone, ''), '\D', '', 'g'), 10) = target_phone
         LIMIT 1;

        IF conflict_card IS NOT NULL THEN
            RAISE EXCEPTION 'Only one Salon Membership is allowed per phone number (Existing Card: %)', conflict_card
                USING ERRCODE = '23505';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_unique_membership_per_phone ON public.memberships;
CREATE TRIGGER trg_enforce_unique_membership_per_phone
    BEFORE INSERT OR UPDATE ON public.memberships
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_unique_membership_per_phone();
