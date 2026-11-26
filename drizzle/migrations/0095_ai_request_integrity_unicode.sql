create or replace function public.ai_key_reserve(_key uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  current_month text := to_char(now() at time zone 'UTC', 'YYYY-MM');
  current_day text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
  saved_key public.ai_provider_keys;
begin
  update public.ai_provider_keys as k
  set used_month = current_month,
      used_count = case when k.used_month = current_month then k.used_count + 1 else 1 end,
      used_day = current_day,
      used_today = case when k.used_day = current_day then k.used_today + 1 else 1 end,
      last_used_at = now()
  where k.id = _key
    and k.active = true
    and k.last_test_ok is true
    and (k.monthly_limit is null or (case when k.used_month = current_month then k.used_count else 0 end) < k.monthly_limit)
    and (k.daily_limit is null or (case when k.used_day = current_day then k.used_today else 0 end) < k.daily_limit)
  returning k.* into saved_key;

  if found then
    return 'reserved';
  end if;

  select * into saved_key from public.ai_provider_keys where id = _key;
  if not found or not saved_key.active or saved_key.last_test_ok is distinct from true then
    return 'unavailable';
  end if;
  return 'quota';
end;
$$;
revoke all on function public.ai_key_reserve(uuid) from public, anon, authenticated;
grant execute on function public.ai_key_reserve(uuid) to service_role;

create or replace function public.claim_ai_idempotency(_request_key text, _business_id text, _feature text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_rows integer;
  existing_row public.ai_idempotency;
begin
  if _request_key is null or char_length(_request_key) < 16 or char_length(_request_key) > 128
     or _feature is null or char_length(_feature) > 40 then
    raise exception 'Invalid AI request claim';
  end if;

  insert into public.ai_idempotency(request_key, business_id, feature, status, result, created_at)
  values (_request_key, _business_id, _feature, 'running', null, now())
  on conflict (request_key) do nothing;
  get diagnostics inserted_rows = row_count;

  if inserted_rows = 1 then
    return jsonb_build_object('claimed', true, 'status', 'running');
  end if;

  select * into existing_row from public.ai_idempotency where request_key = _request_key;
  if not found then
    return jsonb_build_object('claimed', false, 'status', 'unknown');
  end if;
  return jsonb_build_object('claimed', false, 'status', existing_row.status, 'result', existing_row.result);
end;
$$;
revoke all on function public.claim_ai_idempotency(text, text, text) from public, anon, authenticated;
grant execute on function public.claim_ai_idempotency(text, text, text) to service_role;

create or replace function public.draft_similarity(_business_id text, _text text)
returns table (text_sim real, opening_sim real)
language sql stable security definer set search_path = public, extensions as $$
  with recent as (
    select coalesce(nullif(final_text, ''), draft) as t from public.review_drafts
    where business_id = _business_id and created_at > now() - interval '90 days' and draft <> ''
    order by created_at desc limit 200
  )
  select coalesce(max(extensions.similarity(normalize(lower(t), NFC), normalize(lower(_text), NFC))), 0)::real,
         coalesce(max(extensions.similarity(normalize(lower(left(t, 80)), NFC), normalize(lower(left(_text, 80)), NFC))), 0)::real
  from recent
$$;
revoke execute on function public.draft_similarity(text, text) from public;
grant execute on function public.draft_similarity(text, text) to anon, authenticated;