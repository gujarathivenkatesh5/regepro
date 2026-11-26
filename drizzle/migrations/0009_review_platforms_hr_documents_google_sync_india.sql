alter table public.review_inbox drop constraint if exists review_inbox_source_check;
alter table public.review_inbox add constraint review_inbox_source_format check (source ~ '^[a-z0-9-]{2,40}$');

create table public.review_platforms (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  platform_key text not null check (platform_key ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  profile_url text not null default '' check (char_length(profile_url) <= 500 and (profile_url = '' or profile_url ~* '^https://')),
  is_custom boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, platform_key)
);
grant select, insert, update, delete on public.review_platforms to authenticated;
grant all on public.review_platforms to service_role;
alter table public.review_platforms enable row level security;
create policy "Managers manage review platforms" on public.review_platforms for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create trigger review_platforms_touch before update on public.review_platforms for each row execute function public.touch_updated_at();

drop policy if exists "Anyone can view businesses" on public.businesses;
create policy "Visitors view public business details" on public.businesses for select to anon using (true);
create policy "Members view their businesses" on public.businesses for select to authenticated
  using (public.can_manage_business(id) or public.is_business_staff(id));

revoke select on public.businesses from anon;
revoke select on public.businesses from public;
grant select, insert, update, delete on public.businesses to authenticated;
grant all on public.businesses to service_role;
grant select (id, bid, name, location, business_type, custom_business_type_name, google_place_id, owner_name, owner_gender,
  is_gender_specific, logo_url, phone, phone2, phone3, facebook, instagram, youtube, twitter, whatsapp, linkedin,
  maps_direction_link, manual_review_url, qr_message, setup_completed, subscription_status, demo_end_date, account_status,
  description, address, city, state, postal_code, business_email, website) on public.businesses to anon;

drop policy if exists "Anyone can view team" on public.business_team;
create policy "Visitors view team" on public.business_team for select to anon using (true);
create policy "Staff view their team" on public.business_team for select to authenticated using (public.is_business_staff(business_id));

drop policy if exists "Anyone can view services" on public.business_services;
create policy "Visitors view services" on public.business_services for select to anon using (true);
create policy "Staff view their services" on public.business_services for select to authenticated using (public.is_business_staff(business_id));

create or replace function public.manages_any_business()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'admin') or exists (
    select 1 from public.businesses b
    where b.account_status not in ('suspended','archived')
      and (
        exists (
          select 1 from public.business_owners o
          join auth.users u on u.id = auth.uid()
          where o.business_id = b.id and lower(o.email) = lower(u.email) and u.email_confirmed_at is not null
        )
        or exists (
          select 1 from public.business_members m
          where m.business_id = b.id and m.user_id = auth.uid()
            and m.status = 'active' and m.role in ('owner','manager')
        )
      )
  )
$$;
revoke execute on function public.manages_any_business() from public, anon;
grant execute on function public.manages_any_business() to authenticated;

drop policy if exists "Signed-in users view plans" on public.plans;
create policy "Managers view plans" on public.plans for select to authenticated using (public.manages_any_business());

drop policy if exists "Signed-in users view permissions" on public.permission_catalog;
create policy "Managers view permissions" on public.permission_catalog for select to authenticated using (public.manages_any_business());

drop policy if exists "Signed-in users view templates" on public.checklist_templates;
create policy "Managers view templates" on public.checklist_templates for select to authenticated using (public.manages_any_business());

insert into public.permission_catalog (key, module, label, position) values
  ('documents.manage', 'People', 'Upload, view and delete staff HR documents', 16)
on conflict (key) do nothing;

create table public.staff_documents (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  category text not null default 'other' check (category in ('id_proof','contract','offer_letter','certificate','policy','other')),
  file_path text not null unique check (char_length(file_path) <= 400),
  file_name text not null default '' check (char_length(file_name) <= 200),
  mime_type text not null default '' check (char_length(mime_type) <= 120),
  size_bytes integer not null default 0 check (size_bytes >= 0 and size_bytes <= 10485760),
  visible_to_staff boolean not null default false,
  expires_on date,
  notes text not null default '' check (char_length(notes) <= 1000),
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index staff_documents_staff_idx on public.staff_documents (staff_id, created_at desc);
create index staff_documents_business_idx on public.staff_documents (business_id);

create or replace function public.can_manage_staff_documents(_staff_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_members s
    where s.id = _staff_id
      and public.has_business_permission(s.business_id, 'documents.manage', s.branch_id)
  )
$$;
revoke execute on function public.can_manage_staff_documents(uuid) from public, anon;
grant execute on function public.can_manage_staff_documents(uuid) to authenticated;

-- Keeps business_id and file path consistent with the staff member: <business_id>/<staff_id>/<file>
create or replace function public.staff_documents_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare biz text;
begin
  select business_id into biz from public.staff_members where id = new.staff_id;
  if biz is null then raise exception 'Staff member not found'; end if;
  new.business_id := biz;
  if tg_op = 'UPDATE' then
    new.file_path := old.file_path; new.staff_id := old.staff_id; new.uploaded_by := old.uploaded_by; new.created_at := old.created_at;
  else
    if split_part(new.file_path, '/', 1) <> biz or split_part(new.file_path, '/', 2) <> new.staff_id::text then
      raise exception 'File is not in this staff member''s folder';
    end if;
    new.uploaded_by := auth.uid();
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger staff_documents_guard before insert or update on public.staff_documents
  for each row execute function public.staff_documents_guard();

grant select, insert, update, delete on public.staff_documents to authenticated;
grant all on public.staff_documents to service_role;
alter table public.staff_documents enable row level security;
create policy "HR managers view documents" on public.staff_documents for select to authenticated
  using (public.can_manage_staff_documents(staff_id));
create policy "Staff view own shared documents" on public.staff_documents for select to authenticated
  using (visible_to_staff and public.is_my_staff(staff_id));
create policy "HR managers add documents" on public.staff_documents for insert to authenticated
  with check (public.can_manage_staff_documents(staff_id));
create policy "HR managers edit documents" on public.staff_documents for update to authenticated
  using (public.can_manage_staff_documents(staff_id)) with check (public.can_manage_staff_documents(staff_id));
create policy "HR managers delete documents" on public.staff_documents for delete to authenticated
  using (public.can_manage_staff_documents(staff_id));

-- File access rules for the private hr-documents folder
create or replace function public.hr_file_staff_id(_path text)
returns uuid language plpgsql immutable set search_path = public as $$
begin
  return split_part(_path, '/', 2)::uuid;
exception when others then return null;
end $$;

create or replace function public.can_read_hr_file(_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_staff_documents(public.hr_file_staff_id(_path))
    or exists (
      select 1 from public.staff_documents d
      where d.file_path = _path and d.visible_to_staff and public.is_my_staff(d.staff_id)
    )
$$;
revoke execute on function public.can_read_hr_file(text) from public, anon;
grant execute on function public.can_read_hr_file(text) to authenticated;

create policy "HR files read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-documents' and public.can_read_hr_file(name));
create policy "HR files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-documents'
    and public.can_manage_staff_documents(public.hr_file_staff_id(name))
    and exists (select 1 from public.staff_members s where s.id = public.hr_file_staff_id(name) and s.business_id = split_part(name, '/', 1)));
create policy "HR files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hr-documents' and public.can_manage_staff_documents(public.hr_file_staff_id(name)));

drop policy if exists "Staff view own row and permitted colleagues" on public.staff_members;
create policy "Staff view own row and permitted colleagues" on public.staff_members for select to authenticated
  using ((user_id = auth.uid()) or public.has_any_business_permission(business_id,
    array['staff.view','staff.manage','attendance.view','attendance.approve','leave.approve','documents.manage'], branch_id));

alter table public.review_inbox add column external_id text check (external_id is null or char_length(external_id) <= 300);
alter table public.review_inbox add column published_via text not null default '' check (published_via in ('', 'manual', 'google'));
alter table public.review_inbox add column publish_error text not null default '' check (char_length(publish_error) <= 500);
create unique index review_inbox_external_key on public.review_inbox (business_id, source, external_id);

alter table public.review_platforms add column external_ref text not null default '' check (external_ref = '' or external_ref ~ '^accounts/[0-9A-Za-z_-]+/locations/[0-9A-Za-z_-]+$');
alter table public.review_platforms add column external_title text not null default '' check (char_length(external_title) <= 200);
alter table public.review_platforms add column last_synced_at timestamptz;
alter table public.review_platforms add column sync_error text not null default '' check (char_length(sync_error) <= 500);

create or replace function public.review_platforms_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'INSERT' and new.external_ref <> '') or (tg_op = 'UPDATE' and new.external_ref is distinct from old.external_ref) then
    if not public.has_role(auth.uid(), 'admin') and auth.role() <> 'service_role' then
      raise exception 'Only the platform admin can link a Google profile';
    end if;
  end if;
  return new;
end $$;
create trigger review_platforms_guard before insert or update on public.review_platforms
  for each row execute function public.review_platforms_guard();

CREATE TABLE public.india_localities (
  id bigserial PRIMARY KEY,
  state_slug text NOT NULL,
  district_slug text NOT NULL,
  district text NOT NULL,
  taluk text NOT NULL DEFAULT '',
  name text NOT NULL,
  slug text NOT NULL,
  pincode text NOT NULL,
  office_type text,
  delivery boolean NOT NULL DEFAULT true,
  UNIQUE (state_slug, district_slug, slug)
);
CREATE INDEX india_localities_district_idx ON public.india_localities (state_slug, district_slug, taluk, name);
CREATE INDEX india_localities_pincode_idx ON public.india_localities (pincode);

GRANT SELECT ON public.india_localities TO anon, authenticated;
GRANT ALL ON public.india_localities TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.india_localities_id_seq TO service_role;

ALTER TABLE public.india_localities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Visitors read india localities" ON public.india_localities FOR SELECT TO anon USING (true);
CREATE POLICY "Signed-in users read india localities" ON public.india_localities FOR SELECT TO authenticated USING (true);

CREATE TABLE public.india_mandals (
  id bigserial PRIMARY KEY,
  state_slug text NOT NULL,
  district_slug text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  villages integer NOT NULL DEFAULT 0,
  UNIQUE (state_slug, district_slug, slug)
);
CREATE TABLE public.india_places (
  id bigserial PRIMARY KEY,
  state_slug text NOT NULL,
  district_slug text NOT NULL,
  mandal_slug text NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  pincode text,
  source text NOT NULL DEFAULT 'f' CHECK (source IN ('f', 'p')),
  UNIQUE (state_slug, district_slug, mandal_slug, slug)
);
CREATE INDEX india_places_state_id_idx ON public.india_places (state_slug, id);
CREATE INDEX india_places_mandal_name_idx ON public.india_places (state_slug, district_slug, mandal_slug, name);

GRANT SELECT ON public.india_mandals, public.india_places TO anon, authenticated;
GRANT ALL ON public.india_mandals, public.india_places TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.india_mandals_id_seq, public.india_places_id_seq TO service_role;

ALTER TABLE public.india_mandals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.india_places ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Visitors read india mandals" ON public.india_mandals FOR SELECT TO anon USING (true);
CREATE POLICY "Signed-in users read india mandals" ON public.india_mandals FOR SELECT TO authenticated USING (true);
CREATE POLICY "Visitors read india places" ON public.india_places FOR SELECT TO anon USING (true);
CREATE POLICY "Signed-in users read india places" ON public.india_places FOR SELECT TO authenticated USING (true);

-- One sitemap page of village paths ("district/mandal/slug", newline separated) for a state, in id order.
CREATE OR REPLACE FUNCTION public.india_place_paths(p_state text, p_offset integer, p_limit integer)
RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT coalesce(string_agg(district_slug || '/' || mandal_slug || '/' || slug, E'\n' ORDER BY id), '')
  FROM (SELECT id, district_slug, mandal_slug, slug FROM public.india_places
        WHERE state_slug = p_state ORDER BY id OFFSET greatest(p_offset, 0) LIMIT least(greatest(p_limit, 0), 50000)) t
$$;
GRANT EXECUTE ON FUNCTION public.india_place_paths(text, integer, integer) TO anon, authenticated, service_role;