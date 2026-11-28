-- Demo Seed Script for Voice-First Bookkeeping Assistant
-- Seeds:
--   1 demo auth user + 1 shop ("Sharma Kirana Store")
--   10 kirana items (chawal, atta, tel, cheeni, namak, daal, chai patti, doodh, biscuit, sabun)
--   5 customers (including two named Ramesh to demo ambiguity)
--   Sample past bills and udhaar/expense entries executed via the secure financial RPCs

DO $$
DECLARE
  v_user_id uuid := '11111111-1111-4111-8111-111111111111';
  v_shop_id uuid := '22222222-2222-4222-8222-222222222222';

  v_item_chawal uuid := '30000000-0000-4000-8000-000000000001';
  v_item_atta uuid := '30000000-0000-4000-8000-000000000002';
  v_item_tel uuid := '30000000-0000-4000-8000-000000000003';
  v_item_cheeni uuid := '30000000-0000-4000-8000-000000000004';
  v_item_namak uuid := '30000000-0000-4000-8000-000000000005';
  v_item_daal uuid := '30000000-0000-4000-8000-000000000006';
  v_item_chai uuid := '30000000-0000-4000-8000-000000000007';
  v_item_doodh uuid := '30000000-0000-4000-8000-000000000008';
  v_item_biscuit uuid := '30000000-0000-4000-8000-000000000009';
  v_item_sabun uuid := '30000000-0000-4000-8000-000000000010';

  v_cust_ramesh_kumar uuid := '40000000-0000-4000-8000-000000000001';
  v_cust_ramesh_gupta uuid := '40000000-0000-4000-8000-000000000002';
  v_cust_sharma uuid := '40000000-0000-4000-8000-000000000003';
  v_cust_meena uuid := '40000000-0000-4000-8000-000000000004';
  v_cust_vikram uuid := '40000000-0000-4000-8000-000000000005';
BEGIN
  -- 1. Demo user in auth.users (password: DemoUser123!)
  INSERT INTO auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    phone,
    phone_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    email_change,
    email_change_token_new,
    recovery_token
  )
  VALUES (
    v_user_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'demo@bolokhata.in',
    crypt('DemoUser123!', gen_salt('bf')),
    now(),
    '+919876543210',
    now(),
    '{"provider": "email", "providers": ["email", "phone"]}'::jsonb,
    '{"full_name": "Rajesh Sharma"}'::jsonb,
    now(),
    now(),
    '',
    '',
    '',
    ''
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
  )
  VALUES (
    v_user_id,
    v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', 'demo@bolokhata.in'),
    'email',
    v_user_id::text,
    now(),
    now(),
    now()
  )
  ON CONFLICT DO NOTHING;

  -- 2. Demo shop
  INSERT INTO public.shops (id, owner_id, name, language, upi_id)
  VALUES (v_shop_id, v_user_id, 'शर्मा किराना स्टोर (Sharma Kirana)', 'hi', 'sharmakirana@upi')
  ON CONFLICT (id) DO NOTHING;

  -- 3. 10 Kirana Items
  INSERT INTO public.items (id, shop_id, name, aliases, unit, cost_price, selling_price, stock, low_stock_threshold)
  VALUES
    (v_item_chawal, v_shop_id, 'Chawal', ARRAY['चावल', 'rice', 'basmati', 'chaval'], 'kg', 40.00, 48.00, 50.000, 10.000),
    (v_item_atta, v_shop_id, 'Atta', ARRAY['आटा', 'aata', 'wheat flour', 'gehun atta'], 'kg', 32.00, 38.00, 40.000, 10.000),
    (v_item_tel, v_shop_id, 'Tel', ARRAY['तेल', 'oil', 'sarso tel', 'mustard oil', 'refined'], 'litre', 125.00, 145.00, 20.000, 5.000),
    (v_item_cheeni, v_shop_id, 'Cheeni', ARRAY['चीनी', 'chini', 'sugar', 'shakkar'], 'kg', 40.00, 45.00, 35.000, 8.000),
    (v_item_namak, v_shop_id, 'Namak', ARRAY['नमक', 'salt', 'tata namak'], 'packet', 22.00, 28.00, 30.000, 6.000),
    (v_item_daal, v_shop_id, 'Daal', ARRAY['दाल', 'dal', 'toor daal', 'arhar daal'], 'kg', 110.00, 130.00, 18.000, 5.000),
    (v_item_chai, v_shop_id, 'Chai Patti', ARRAY['चाय पत्ती', 'chai', 'tea', 'patti'], 'packet', 95.00, 115.00, 12.000, 4.000),
    (v_item_doodh, v_shop_id, 'Doodh', ARRAY['दूध', 'milk', 'amul doodh'], 'litre', 52.00, 60.00, 4.000, 5.000),
    (v_item_biscuit, v_shop_id, 'Biscuit', ARRAY['बिस्कुट', 'parle g', 'biskut'], 'packet', 8.00, 10.00, 60.000, 12.000),
    (v_item_sabun, v_shop_id, 'Sabun', ARRAY['साबुन', 'soap', 'lux', 'lifebuoy'], 'piece', 28.00, 35.00, 25.000, 5.000)
  ON CONFLICT (id) DO NOTHING;

  -- 4. 5 Customers (including two named Ramesh to demo ambiguity)
  INSERT INTO public.customers (id, shop_id, name, phone, balance)
  VALUES
    (v_cust_ramesh_kumar, v_shop_id, 'Ramesh Kumar', '+919811112201', 0.00),
    (v_cust_ramesh_gupta, v_shop_id, 'Ramesh Gupta', '+919811112202', 0.00),
    (v_cust_sharma, v_shop_id, 'Sharma Ji', '+919811112203', 0.00),
    (v_cust_meena, v_shop_id, 'Meena Devi', '+919811112204', 0.00),
    (v_cust_vikram, v_shop_id, 'Vikram Patel', '+919811112205', 0.00)
  ON CONFLICT (id) DO NOTHING;

  -- 5. Past bills & udhaar entries via atomic idempotent RPCs
  PERFORM public.confirm_bill(
    v_shop_id,
    NULL,
    'normal',
    'cash',
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_chawal, 'quantity', 2),
      jsonb_build_object('item_id', v_item_namak, 'quantity', 1)
    ),
    '50000000-0000-4000-8000-000000000001'::uuid
  );

  PERFORM public.confirm_bill(
    v_shop_id,
    v_cust_ramesh_kumar,
    'normal',
    'udhaar',
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_atta, 'quantity', 5),
      jsonb_build_object('item_id', v_item_tel, 'quantity', 1)
    ),
    '50000000-0000-4000-8000-000000000002'::uuid
  );

  PERFORM public.confirm_bill(
    v_shop_id,
    v_cust_sharma,
    'normal',
    'udhaar',
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_daal, 'quantity', 2),
      jsonb_build_object('item_id', v_item_chai, 'quantity', 2)
    ),
    '50000000-0000-4000-8000-000000000003'::uuid
  );

  PERFORM public.confirm_bill(
    v_shop_id,
    v_cust_ramesh_gupta,
    'normal',
    'udhaar',
    jsonb_build_array(
      jsonb_build_object('item_id', v_item_cheeni, 'quantity', 3),
      jsonb_build_object('item_id', v_item_biscuit, 'quantity', 5)
    ),
    '50000000-0000-4000-8000-000000000004'::uuid
  );

  PERFORM public.record_udhaar_received(
    v_shop_id,
    v_cust_sharma,
    200.00,
    '50000000-0000-4000-8000-000000000005'::uuid
  );

  PERFORM public.record_expense(
    v_shop_id,
    150.00,
    'bijli_bill',
    '50000000-0000-4000-8000-000000000006'::uuid
  );
END $$;
