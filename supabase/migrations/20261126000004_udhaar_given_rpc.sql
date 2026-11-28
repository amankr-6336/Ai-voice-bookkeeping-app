-- Phase 6: Atomic, Idempotent RPC for direct udhaar_given (without bill items)

CREATE OR REPLACE FUNCTION public.record_udhaar_given(
  p_shop_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_category text DEFAULT 'udhaar_given',
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing rpc_idempotency%ROWTYPE;
  v_customer customers%ROWTYPE;
  v_ledger_id uuid;
  v_new_balance numeric(12, 2);
  v_result jsonb;
BEGIN
  PERFORM public.assert_shop_access(p_shop_id);

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;

  SELECT * INTO v_existing
  FROM public.rpc_idempotency
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.shop_id <> p_shop_id OR v_existing.rpc_name <> 'record_udhaar_given' THEN
      RAISE EXCEPTION 'Idempotency key conflict';
    END IF;
    RETURN v_existing.result;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Udhaar amount must be greater than zero';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found in shop';
  END IF;

  v_new_balance := v_customer.balance + p_amount;

  UPDATE public.customers
  SET balance = v_new_balance
  WHERE id = p_customer_id;

  INSERT INTO public.ledger_entries (
    shop_id,
    customer_id,
    type,
    amount,
    category,
    bill_id,
    idempotency_key
  ) VALUES (
    p_shop_id,
    p_customer_id,
    'udhaar_given',
    p_amount,
    COALESCE(NULLIF(trim(p_category), ''), 'udhaar_given'),
    NULL,
    p_idempotency_key
  )
  RETURNING id INTO v_ledger_id;

  v_result := jsonb_build_object(
    'ledger_entry_id', v_ledger_id,
    'customer_id', p_customer_id,
    'previous_balance', v_customer.balance,
    'new_balance', v_new_balance
  );

  INSERT INTO public.rpc_idempotency (idempotency_key, shop_id, rpc_name, result)
  VALUES (p_idempotency_key, p_shop_id, 'record_udhaar_given', v_result);

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.record_udhaar_given(uuid, uuid, numeric, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_udhaar_given(uuid, uuid, numeric, text, uuid) TO authenticated, service_role;
