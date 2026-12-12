create or replace function public.loyalty_enroll(_program_id uuid, _name text, _phone text)
returns text language plpgsql security definer set search_path = public as $$
declare p public.loyalty_programs; digits text; pkey text; existing text; cust uuid; new_code text; card uuid; tries int := 0;
begin
  select * into p from public.loyalty_programs where id = _program_id and active;
  if p.id is null or not public.business_publicly_listed(p.business_id) then raise exception 'program_unavailable'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 1 and 80 then raise exception 'invalid_name'; end if;
  digits := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
  if char_length(digits) < 10 or char_length(digits) > 15 then raise exception 'invalid_phone'; end if;
  pkey := right(digits, 10);
  select code into existing from public.loyalty_cards where program_id = p.id and phone_key = pkey;
  if existing is not null then return existing; end if;
  select id into cust from public.customers where business_id = p.business_id and (phone_key = pkey or right(regexp_replace(phone, '\D', '', 'g'), 10) = pkey) order by created_at limit 1;
  if cust is null then
    insert into public.customers (business_id, name, phone, phone_key, source)
    values (p.business_id, btrim(_name), btrim(_phone), pkey, 'loyalty') returning id into cust;
  end if;
  loop
    new_code := upper(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 8));
    exit when char_length(new_code) = 8 and not exists (select 1 from public.loyalty_cards where code = new_code);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  insert into public.loyalty_cards (program_id, business_id, customer_id, name, phone, phone_key, code)
  values (p.id, p.business_id, cust, btrim(_name), btrim(_phone), pkey, new_code) returning id into card;
  insert into public.loyalty_card_events (card_id, business_id, kind) values (card, p.business_id, 'enroll');
  return new_code;
end $$;
revoke all on function public.loyalty_enroll(uuid, text, text) from public, anon, authenticated;
grant execute on function public.loyalty_enroll(uuid, text, text) to service_role;
