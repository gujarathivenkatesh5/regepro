drop policy if exists "Visitors view public active custom links" on public.business_custom_links;
create policy "Visitors view public active custom links" on public.business_custom_links for select to anon
  using (is_public = true and is_active = true and public.business_publicly_listed(business_id));
drop policy if exists "Visitors view enabled checklist" on public.checklist_items;
create policy "Visitors view enabled checklist" on public.checklist_items for select to anon
  using (enabled and public.business_publicly_listed(business_id));