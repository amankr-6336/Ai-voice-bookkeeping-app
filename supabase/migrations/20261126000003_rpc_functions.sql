-- Phase 1: Atomic, Validated, Idempotent PostgreSQL Financial RPCs

CREATE OR REPLACE FUNCTION public.assert_shop_access(p_shop_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'anon' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.is_shop_owner(p_shop_id) THEN
    RAISE EXCEPTION 'Unauthorized shop access';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id) THEN
    RAISE EXCEPTION 'Shop not found';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_shop_access(uuid) FROM PUBLIC;

-- 1. confirm_bill: Atomic sale recording, stock deduction, udhaar balance & ledger update
CREATE OR REPLACE FUNCTION public.confirm_bill(
  p_shop_id uuid,
  p_customer_id uuid,
  p_mode text,
  p_payment_method text,
  p_items jsonb,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing rpc_idempotency%ROWTYPE;
  v_bill_id uuid;
  v_total numeric(12, 2) := 0;
  v_warnings jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_item items%ROWTYPE;
  v_qty numeric(12, 3);
  v_unit_price numeric(12, 2);
  v_price_overridden boolean;
  v_new_stock numeric(12, 3);
  v_line_total numeric(12, 2);
  v_result jsonb;
BEGIN
  PERFORM public.assert_shop_access(p_shop_id);

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;

  -- Idempotency check
  SELECT * INTO v_existing
  FROM public.rpc_idempotency
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.shop_id <> p_shop_id OR v_existing.rpc_name <> 'confirm_bill' THEN
      RAISE EXCEPTION 'Idempotency key conflict';
    END IF;
    RETURN v_existing.result;
  END IF;

  IF p_mode NOT IN ('normal', 'bulk', 'rush') THEN
    RAISE EXCEPTION 'Invalid bill mode: %', p_mode;
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi', 'udhaar') THEN
    RAISE EXCEPTION 'Invalid payment method: %', p_payment_method;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Bill must contain at least one item';
  END IF;

  IF p_payment_method = 'udhaar' AND p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Customer is required for udhaar bills';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    PERFORM 1 FROM public.customers
    WHERE id = p_customer_id AND shop_id = p_shop_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Customer does not belong to this shop';
    END IF;
  END IF;

  -- Create bill placeholder first so sale_items can reference it
  INSERT INTO public.bills (shop_id, customer_id, mode, payment_method, total, idempotency_key)
  VALUES (p_shop_id, p_customer_id, p_mode, p_payment_method, 0, p_idempotency_key)
  RETURNING id INTO v_bill_id;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_elem->>'quantity')::numeric;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero';
    END IF;

    SELECT * INTO v_item
    FROM public.items
    WHERE id = (v_elem->>'item_id')::uuid
      AND shop_id = p_shop_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item % not found in shop', v_elem->>'item_id';
    END IF;

    IF v_elem ? 'unit_price' AND v_elem->>'unit_price' IS NOT NULL THEN
      v_unit_price := (v_elem->>'unit_price')::numeric;
    ELSE
      v_unit_price := v_item.selling_price;
    END IF;

    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative';
    END IF;

    v_price_overridden := COALESCE((v_elem->>'price_overridden')::boolean, false)
      OR (v_unit_price <> v_item.selling_price);

    v_new_stock := v_item.stock - v_qty;

    UPDATE public.items
    SET stock = v_new_stock
    WHERE id = v_item.id;

    INSERT INTO public.sale_items (
      bill_id,
      item_id,
      quantity,
      unit_price,
      cost_price_at_sale,
      price_overridden
    ) VALUES (
      v_bill_id,
      v_item.id,
      v_qty,
      v_unit_price,
      v_item.cost_price,
      v_price_overridden
    );

    v_line_total := round(v_qty * v_unit_price, 2);
    v_total := v_total + v_line_total;

    IF v_new_stock < 0 THEN
      v_warnings := v_warnings || jsonb_build_array(
        jsonb_build_object(
          'type', 'negative_stock',
          'item_id', v_item.id,
          'item_name', v_item.name,
          'stock', v_new_stock
        )
      );
    ELSIF v_new_stock <= v_item.low_stock_threshold THEN
      v_warnings := v_warnings || jsonb_build_array(
        jsonb_build_object(
          'type', 'low_stock',
          'item_id', v_item.id,
          'item_name', v_item.name,
          'stock', v_new_stock
        )
      );
    END IF;

    IF v_unit_price < v_item.cost_price THEN
      v_warnings := v_warnings || jsonb_build_array(
        jsonb_build_object(
          'type', 'price_below_cost',
          'item_id', v_item.id,
          'item_name', v_item.name,
          'unit_price', v_unit_price,
          'cost_price', v_item.cost_price
        )
      );
    END IF;
  END LOOP;

  UPDATE public.bills
  SET total = v_total
  WHERE id = v_bill_id;

  IF p_payment_method = 'udhaar' THEN
    UPDATE public.customers
    SET balance = balance + v_total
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
      v_total,
      'sale',
      v_bill_id,
      p_idempotency_key
    );
  END IF;

  v_result := jsonb_build_object(
    'bill_id', v_bill_id,
    'total', v_total,
    'payment_method', p_payment_method,
    'warnings', v_warnings
  );

  INSERT INTO public.rpc_idempotency (idempotency_key, shop_id, rpc_name, result)
  VALUES (p_idempotency_key, p_shop_id, 'confirm_bill', v_result);

  RETURN v_result;
END;
$$;

-- 2. confirm_purchase: Atomic stock addition & optional cost_price update
CREATE OR REPLACE FUNCTION public.confirm_purchase(
  p_shop_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_cost_price numeric,
  p_idempotency_key uuid,
  p_update_cost_price boolean DEFAULT false,
  p_selling_price numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing rpc_idempotency%ROWTYPE;
  v_item items%ROWTYPE;
  v_purchase_id uuid;
  v_new_stock numeric(12, 3);
  v_cost_changed boolean;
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
    IF v_existing.shop_id <> p_shop_id OR v_existing.rpc_name <> 'confirm_purchase' THEN
      RAISE EXCEPTION 'Idempotency key conflict';
    END IF;
    RETURN v_existing.result;
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Purchase quantity must be greater than zero';
  END IF;

  IF p_cost_price IS NULL OR p_cost_price < 0 THEN
    RAISE EXCEPTION 'Purchase cost price cannot be negative';
  END IF;

  IF p_selling_price IS NOT NULL AND p_selling_price < 0 THEN
    RAISE EXCEPTION 'Selling price cannot be negative';
  END IF;

  SELECT * INTO v_item
  FROM public.items
  WHERE id = p_item_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item not found in shop';
  END IF;

  v_cost_changed := (p_cost_price <> v_item.cost_price);
  v_new_stock := v_item.stock + p_quantity;

  INSERT INTO public.purchases (shop_id, item_id, quantity, cost_price, idempotency_key)
  VALUES (p_shop_id, p_item_id, p_quantity, p_cost_price, p_idempotency_key)
  RETURNING id INTO v_purchase_id;

  UPDATE public.items
  SET
    stock = v_new_stock,
    cost_price = CASE WHEN p_update_cost_price THEN p_cost_price ELSE cost_price END,
    selling_price = COALESCE(p_selling_price, selling_price)
  WHERE id = p_item_id;

  v_result := jsonb_build_object(
    'purchase_id', v_purchase_id,
    'item_id', p_item_id,
    'new_stock', v_new_stock,
    'previous_cost_price', v_item.cost_price,
    'new_cost_price', CASE WHEN p_update_cost_price THEN p_cost_price ELSE v_item.cost_price END,
    'cost_price_changed', v_cost_changed,
    'cost_price_updated', (v_cost_changed AND p_update_cost_price)
  );

  INSERT INTO public.rpc_idempotency (idempotency_key, shop_id, rpc_name, result)
  VALUES (p_idempotency_key, p_shop_id, 'confirm_purchase', v_result);

  RETURN v_result;
END;
$$;

-- 3. record_udhaar_received: Atomic customer balance reduction & ledger insert
CREATE OR REPLACE FUNCTION public.record_udhaar_received(
  p_shop_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_idempotency_key uuid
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
    IF v_existing.shop_id <> p_shop_id OR v_existing.rpc_name <> 'record_udhaar_received' THEN
      RAISE EXCEPTION 'Idempotency key conflict';
    END IF;
    RETURN v_existing.result;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id AND shop_id = p_shop_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found in shop';
  END IF;

  v_new_balance := v_customer.balance - p_amount;

  UPDATE public.customers
  SET balance = v_new_balance
  WHERE id = p_customer_id;

  INSERT INTO public.ledger_entries (
    shop_id,
    customer_id,
    type,
    amount,
    category,
    idempotency_key
  ) VALUES (
    p_shop_id,
    p_customer_id,
    'udhaar_received',
    p_amount,
    'udhaar_payment',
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
  VALUES (p_idempotency_key, p_shop_id, 'record_udhaar_received', v_result);

  RETURN v_result;
END;
$$;

-- 4. record_expense: Atomic expense recording
CREATE OR REPLACE FUNCTION public.record_expense(
  p_shop_id uuid,
  p_amount numeric,
  p_category text,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing rpc_idempotency%ROWTYPE;
  v_ledger_id uuid;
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
    IF v_existing.shop_id <> p_shop_id OR v_existing.rpc_name <> 'record_expense' THEN
      RAISE EXCEPTION 'Idempotency key conflict';
    END IF;
    RETURN v_existing.result;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be greater than zero';
  END IF;

  INSERT INTO public.ledger_entries (
    shop_id,
    customer_id,
    type,
    amount,
    category,
    idempotency_key
  ) VALUES (
    p_shop_id,
    NULL,
    'expense',
    p_amount,
    COALESCE(NULLIF(trim(p_category), ''), 'general'),
    p_idempotency_key
  )
  RETURNING id INTO v_ledger_id;

  v_result := jsonb_build_object(
    'ledger_entry_id', v_ledger_id,
    'amount', p_amount,
    'category', COALESCE(NULLIF(trim(p_category), ''), 'general')
  );

  INSERT INTO public.rpc_idempotency (idempotency_key, shop_id, rpc_name, result)
  VALUES (p_idempotency_key, p_shop_id, 'record_expense', v_result);

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_bill(uuid, uuid, text, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_bill(uuid, uuid, text, text, jsonb, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.confirm_purchase(uuid, uuid, numeric, numeric, uuid, boolean, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_purchase(uuid, uuid, numeric, numeric, uuid, boolean, numeric) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_udhaar_received(uuid, uuid, numeric, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_udhaar_received(uuid, uuid, numeric, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_expense(uuid, numeric, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_expense(uuid, numeric, text, uuid) TO authenticated, service_role;
