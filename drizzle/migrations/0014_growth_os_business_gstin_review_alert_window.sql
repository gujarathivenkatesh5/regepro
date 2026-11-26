
alter table public.businesses add column if not exists gstin text not null default '' check (gstin = '' or gstin ~ '^[0-9A-Z]{15}$');
grant select (gstin) on public.businesses to anon;

create or replace function public.notify_on_review() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.review_date, current_date) >= current_date - 7 then
    perform public.notify_users(new.business_id, null, 'review', 'New ' || coalesce(new.rating::text || '★ ', '') || 'review from ' || coalesce(nullif(new.reviewer_name, ''), 'a customer'), left(coalesce(new.review_text, ''), 200), '/manage/' || new.business_id || '?tab=responses');
  end if;
  return new;
end $$;

drop trigger if exists review_inbox_automation on public.review_inbox;
create trigger review_inbox_automation after insert on public.review_inbox for each row
  when (coalesce(new.review_date, current_date) >= current_date - 7)
  execute function public.automation_trigger('review_received');
