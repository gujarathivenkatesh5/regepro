create or replace function public.mark_review_draft(_id uuid, _token uuid, _final_text text, _google_opened boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if char_length(coalesce(_final_text, '')) > 4000 then
    raise exception 'Review text must not exceed 4,000 characters';
  end if;
  update public.review_drafts
     set approved = true,
         final_text = coalesce(_final_text, ''),
         google_opened = google_opened or coalesce(_google_opened, false),
         updated_at = now()
   where id = _id and client_token = _token;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.mark_review_draft(uuid, uuid, text, boolean) from public;
grant execute on function public.mark_review_draft(uuid, uuid, text, boolean) to anon, authenticated;