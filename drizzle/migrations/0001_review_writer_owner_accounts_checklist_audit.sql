alter table public.businesses add column if not exists manual_review_url text not null default '' check (char_length(manual_review_url) <= 500);
alter table public.feedback add column if not exists consent_contact boolean not null default false;

create table public.review_drafts (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  client_token uuid not null default gen_random_uuid(),
  rating int not null check (rating between 1 and 5),
  services text[] not null default '{}',
  sub_services text[] not null default '{}',
  staff_name text not null default '' check (char_length(staff_name) <= 100),
  language text not null default 'English' check (char_length(language) <= 40),
  tone text not null default 'natural' check (char_length(tone) <= 40),
  length text not null default 'medium' check (length in ('short', 'medium', 'long')),
  experience text not null default '' check (char_length(experience) <= 1000),
  draft text not null default '' check (char_length(draft) <= 4000),
  final_text text not null default '' check (char_length(final_text) <= 4000),
  approved boolean not null default false,
  google_opened boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.review_drafts (business_id, created_at desc);
grant insert on public.review_drafts to anon;
grant select, insert, delete on public.review_drafts to authenticated;
grant all on public.review_drafts to service_role;
alter table public.review_drafts enable row level security;
create policy "Customers create drafts" on public.review_drafts for insert to anon, authenticated
  with check (approved = false and google_opened = false and final_text = '' and exists (select 1 from public.businesses b where b.id = business_id));
create policy "Managers view drafts" on public.review_drafts for select to authenticated using (public.can_manage_business(business_id));
create policy "Managers delete drafts" on public.review_drafts for delete to authenticated using (public.can_manage_business(business_id));

-- Customer marks their own draft as approved / Google opened, proven by the private token
create or replace function public.mark_review_draft(_id uuid, _token uuid, _final_text text, _google_opened boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.review_drafts
     set approved = true,
         final_text = left(coalesce(_final_text, ''), 4000),
         google_opened = google_opened or coalesce(_google_opened, false),
         updated_at = now()
   where id = _id and client_token = _token;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.mark_review_draft(uuid, uuid, text, boolean) from public;
grant execute on function public.mark_review_draft(uuid, uuid, text, boolean) to anon, authenticated;

-- Private log used for rate limiting AI drafts
create table public.ai_requests (
  id bigserial primary key,
  business_id text not null,
  visitor_hash text not null,
  created_at timestamptz not null default now()
);
create index on public.ai_requests (visitor_hash, created_at desc);
grant all on public.ai_requests to service_role;
alter table public.ai_requests enable row level security;

create or replace function public.allow_ai_request(_business_id text, _visitor_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
declare recent int;
begin
  select count(*) into recent from public.ai_requests
   where visitor_hash = _visitor_hash and created_at > now() - interval '10 minutes';
  if recent >= 10 then return false; end if;
  insert into public.ai_requests (business_id, visitor_hash) values (_business_id, left(_visitor_hash, 128));
  delete from public.ai_requests where created_at < now() - interval '1 day' and visitor_hash = _visitor_hash;
  return true;
end $$;
revoke execute on function public.allow_ai_request(text, text) from public;
grant execute on function public.allow_ai_request(text, text) to anon, authenticated;

create extension if not exists pg_trgm with schema extensions;

alter table public.businesses
  add column if not exists account_status text not null default 'active' check (account_status in ('active','pending','suspended','inactive','archived')),
  add column if not exists description text not null default '' check (char_length(description) <= 1000),
  add column if not exists address text not null default '' check (char_length(address) <= 300),
  add column if not exists city text not null default '' check (char_length(city) <= 100),
  add column if not exists state text not null default '' check (char_length(state) <= 100),
  add column if not exists country text not null default 'India' check (char_length(country) <= 100),
  add column if not exists postal_code text not null default '' check (char_length(postal_code) <= 20),
  add column if not exists business_email text not null default '' check (char_length(business_email) <= 255),
  add column if not exists website text not null default '' check (char_length(website) <= 300);
create index if not exists businesses_account_status_idx on public.businesses (account_status);

create or replace function public.protect_business_admin_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') and coalesce(auth.role(), '') <> 'service_role' then
    new.subscription_status := old.subscription_status;
    new.demo_end_date := old.demo_end_date;
    new.account_status := old.account_status;
  end if;
  new.id := old.id;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.protect_business_admin_fields() from public, anon, authenticated;

create or replace function public.can_manage_business(_business_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(auth.uid(), 'admin') or exists (
    select 1 from public.business_owners o
    join auth.users u on u.id = auth.uid()
    join public.businesses b on b.id = o.business_id
    where o.business_id = _business_id
      and lower(o.email) = lower(u.email)
      and u.email_confirmed_at is not null
      and b.account_status not in ('suspended','archived')
  )
$$;
revoke execute on function public.can_manage_business(text) from public, anon;
grant execute on function public.can_manage_business(text) to authenticated;

-- Owner login accounts (one per business). Written only by server code with the service role.
create table public.owner_accounts (
  user_id uuid primary key,
  business_id text not null unique references public.businesses(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  login_email text not null check (char_length(login_email) <= 255),
  mobile text not null default '' check (char_length(mobile) <= 20),
  must_change_password boolean not null default true,
  temp_password_expires_at timestamptz,
  credentials_delivered boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index owner_accounts_mobile_key on public.owner_accounts (mobile) where mobile <> '';
create unique index owner_accounts_email_key on public.owner_accounts (lower(login_email));
grant select on public.owner_accounts to authenticated;
grant all on public.owner_accounts to service_role;
alter table public.owner_accounts enable row level security;
create policy "Owners view own account" on public.owner_accounts for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

-- Review checklist per business
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  section text not null default 'Experience' check (char_length(section) between 1 and 60),
  label text not null check (char_length(label) between 1 and 100),
  service_id uuid references public.business_services(id) on delete set null,
  enabled boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index checklist_items_business_idx on public.checklist_items (business_id, position);
grant select on public.checklist_items to anon, authenticated;
grant insert, update, delete on public.checklist_items to authenticated;
grant all on public.checklist_items to service_role;
alter table public.checklist_items enable row level security;
create policy "Anyone views enabled checklist" on public.checklist_items for select to anon, authenticated
  using (enabled or public.can_manage_business(business_id));
create policy "Managers manage checklist" on public.checklist_items for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

-- Global checklist templates (admin)
create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  business_type text not null check (char_length(business_type) between 1 and 60),
  section text not null default 'Experience' check (char_length(section) between 1 and 60),
  label text not null check (char_length(label) between 1 and 100),
  enabled boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index checklist_templates_type_idx on public.checklist_templates (business_type, position);
grant select on public.checklist_templates to authenticated;
grant insert, update, delete on public.checklist_templates to authenticated;
grant all on public.checklist_templates to service_role;
alter table public.checklist_templates enable row level security;
create policy "Signed-in users view templates" on public.checklist_templates for select to authenticated using (true);
create policy "Admins manage templates" on public.checklist_templates for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- AI review settings per business (private; read server-side for the public page)
create table public.business_review_settings (
  business_id text primary key references public.businesses(id) on delete cascade,
  default_language text not null default 'English' check (char_length(default_language) <= 40),
  allowed_languages text[] not null default '{}',
  allow_mixed boolean not null default true,
  default_tone text not null default 'natural' check (char_length(default_tone) <= 40),
  allow_tone_choice boolean not null default true,
  default_length text not null default 'medium' check (default_length in ('short','medium','long')),
  allow_length_choice boolean not null default true,
  angles text[] not null default '{}',
  custom_instructions text not null default '' check (char_length(custom_instructions) <= 500),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.business_review_settings to authenticated;
grant all on public.business_review_settings to service_role;
alter table public.business_review_settings enable row level security;
create policy "Managers manage review settings" on public.business_review_settings for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

-- Activity log (admin only)
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  business_id text,
  action text not null check (char_length(action) <= 80),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_business_idx on public.audit_logs (business_id);
grant select on public.audit_logs to authenticated;
grant all on public.audit_logs to service_role;
alter table public.audit_logs enable row level security;
create policy "Admins read audit logs" on public.audit_logs for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));

create or replace function public.log_business_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), old.id, 'business.deleted', jsonb_build_object('name', old.name));
    return old;
  elsif tg_op = 'INSERT' then
    insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), new.id, 'business.created', jsonb_build_object('type', new.business_type));
    return new;
  end if;
  if new.account_status is distinct from old.account_status then
    insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), new.id, 'business.status_changed', jsonb_build_object('from', old.account_status, 'to', new.account_status));
  end if;
  if new.subscription_status is distinct from old.subscription_status then
    insert into public.audit_logs (actor_id, business_id, action, details)
    values (auth.uid(), new.id, 'business.subscription_changed', jsonb_build_object('from', old.subscription_status, 'to', new.subscription_status));
  end if;
  return new;
end $$;
revoke execute on function public.log_business_changes() from public, anon, authenticated;
create trigger businesses_audit after insert or update or delete on public.businesses
  for each row execute function public.log_business_changes();

-- Similarity of new drafts against the same business's recent drafts (returns numbers only)
alter table public.review_drafts add column if not exists similarity real;
create index if not exists review_drafts_business_created_idx on public.review_drafts (business_id, created_at desc);

create or replace function public.draft_similarity(_business_id text, _text text)
returns table (text_sim real, opening_sim real)
language sql stable security definer set search_path = public, extensions as $$
  with recent as (
    select coalesce(nullif(final_text, ''), draft) as t from public.review_drafts
    where business_id = _business_id and created_at > now() - interval '90 days' and draft <> ''
    order by created_at desc limit 200
  )
  select coalesce(max(extensions.similarity(lower(t), lower(_text))), 0)::real,
         coalesce(max(extensions.similarity(lower(left(t, 80)), lower(left(_text, 80)))), 0)::real
  from recent
$$;
revoke execute on function public.draft_similarity(text, text) from public;
grant execute on function public.draft_similarity(text, text) to anon, authenticated;

-- Login rate limit
create table public.login_attempts (
  id bigint generated always as identity primary key,
  key_hash text not null,
  created_at timestamptz not null default now()
);
create index login_attempts_key_idx on public.login_attempts (key_hash, created_at);
grant all on public.login_attempts to service_role;
alter table public.login_attempts enable row level security;

create or replace function public.allow_login_attempt(_key_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
declare recent int;
begin
  select count(*) into recent from public.login_attempts
   where key_hash = _key_hash and created_at > now() - interval '15 minutes';
  if recent >= 10 then return false; end if;
  insert into public.login_attempts (key_hash) values (left(_key_hash, 128));
  delete from public.login_attempts where created_at < now() - interval '1 day';
  return true;
end $$;
revoke execute on function public.allow_login_attempt(text) from public, anon, authenticated;
grant execute on function public.allow_login_attempt(text) to service_role;

alter table public.review_drafts add column if not exists checklist text[] not null default '{}';

drop policy if exists "Anyone views enabled checklist" on public.checklist_items;
create policy "Visitors view enabled checklist" on public.checklist_items for select to anon using (enabled);
create policy "Users view enabled or managed checklist" on public.checklist_items for select to authenticated
  using (enabled or public.can_manage_business(business_id));