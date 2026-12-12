CREATE OR REPLACE FUNCTION public.loyalty_bonus_stamps(_card_id uuid, _n integer, _note text)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; req int; total int; gained int; l jsonb;
begin
  if _n is null or _n < 1 then return 0; end if;
  select * into c from public.loyalty_cards where id = _card_id for update;
  if c.id is null or c.frozen_at is not null then return 0; end if;
  l := public.loyalty_limits_for(c.business_id);
  if not (l->>'stamp_cards_enabled')::boolean then return 0; end if;
  _n := least(_n, (l->>'max_stamps_per_action')::int);
  if _n < 1 then return 0; end if;
  select stamps_required into req from public.loyalty_programs where id = c.program_id;
  total := c.stamps + _n;
  gained := total / req;
  update public.loyalty_cards set stamps = total % req, total_stamps = total_stamps + _n, rewards_available = rewards_available + gained where id = c.id;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note) values (c.id, c.business_id, 'referral_bonus', _n, left(_note, 200));
  if gained > 0 then insert into public.loyalty_card_events (card_id, business_id, kind, amount) values (c.id, c.business_id, 'reward', gained); end if;
  return _n;
end $function$;