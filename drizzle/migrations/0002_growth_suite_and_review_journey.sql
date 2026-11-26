-- Review settings: reply writer preferences
alter table public.business_review_settings
  add column if not exists response_instructions text not null default '' check (char_length(response_instructions) <= 2000),
  add column if not exists brand_voice text not null default '' check (char_length(brand_voice) <= 300),
  add column if not exists response_signature text not null default '' check (char_length(response_signature) <= 120);

-- Attribution for existing customer records
alter table public.review_drafts add column if not exists source text not null default '' check (char_length(source) <= 60);
alter table public.feedback add column if not exists source text not null default '' check (char_length(source) <= 60);

-- Reviews inbox (entered by the business; no automatic import)
create table public.review_inbox (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  source text not null default 'google' check (source in ('google','facebook','justdial','website','other')),
  reviewer_name text not null default '' check (char_length(reviewer_name) <= 120),
  rating int not null check (rating between 1 and 5),
  review_text text not null default '' check (char_length(review_text) <= 5000),
  review_language text not null default '' check (char_length(review_language) <= 60),
  staff_mentioned text not null default '' check (char_length(staff_mentioned) <= 120),
  service_mentioned text not null default '' check (char_length(service_mentioned) <= 200),
  review_date date not null default current_date,
  notes text not null default '' check (char_length(notes) <= 2000),
  escalated boolean not null default false,
  reply_text text not null default '' check (char_length(reply_text) <= 4000),
  reply_status text not null default 'unanswered' check (reply_status in ('unanswered','draft','approved','posted')),
  approved_by uuid,
  approved_at timestamptz,
  posted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index review_inbox_business_idx on public.review_inbox (business_id, review_date desc);
grant select, insert, update, delete on public.review_inbox to authenticated;
grant all on public.review_inbox to service_role;
alter table public.review_inbox enable row level security;
create policy "Managers manage review inbox" on public.review_inbox for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.review_response_history (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.review_inbox(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('generated','edited','approved','posted')),
  response_text text not null default '' check (char_length(response_text) <= 4000),
  tone text not null default '' check (char_length(tone) <= 40),
  length text not null default '' check (char_length(length) <= 40),
  language text not null default '' check (char_length(language) <= 60),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index review_response_history_review_idx on public.review_response_history (review_id, created_at desc);
grant select, insert, delete on public.review_response_history to authenticated;
grant all on public.review_response_history to service_role;
alter table public.review_response_history enable row level security;
create policy "Managers view reply history" on public.review_response_history for select to authenticated
  using (public.can_manage_business(business_id));
create policy "Managers add reply history" on public.review_response_history for insert to authenticated
  with check (public.can_manage_business(business_id) and created_by = auth.uid());
create policy "Managers delete reply history" on public.review_response_history for delete to authenticated
  using (public.can_manage_business(business_id));

-- QR codes for business / department / staff / service / campaign
create table public.review_qr_codes (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('business','branch','department','staff','service','campaign')),
  label text not null check (char_length(label) between 1 and 80),
  code text not null check (code ~ '^[a-z0-9-]{2,40}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, code)
);
grant select, insert, update, delete on public.review_qr_codes to authenticated;
grant all on public.review_qr_codes to service_role;
alter table public.review_qr_codes enable row level security;
create policy "Managers manage QR codes" on public.review_qr_codes for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

-- Review invitations (sent by the owner from their own phone/email) and opt-outs
create table public.review_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  channel text not null check (channel in ('whatsapp','sms','email','link')),
  recipient text not null default '' check (char_length(recipient) <= 255),
  language text not null default '' check (char_length(language) <= 60),
  message text not null check (char_length(message) <= 1500),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index review_invitations_business_idx on public.review_invitations (business_id, created_at desc);
grant select, insert, delete on public.review_invitations to authenticated;
grant all on public.review_invitations to service_role;
alter table public.review_invitations enable row level security;
create policy "Managers manage invitations" on public.review_invitations for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

create table public.contact_opt_outs (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  contact text not null check (char_length(contact) between 3 and 255),
  created_at timestamptz not null default now(),
  unique (business_id, contact)
);
grant select, insert, delete on public.contact_opt_outs to authenticated;
grant all on public.contact_opt_outs to service_role;
alter table public.contact_opt_outs enable row level security;
create policy "Managers manage opt-outs" on public.contact_opt_outs for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

-- Landing pages
create table public.landing_pages (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  title text not null check (char_length(title) between 1 and 120),
  template text not null default 'universal' check (char_length(template) <= 60),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  language text not null default 'English' check (char_length(language) <= 60),
  sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array' and pg_column_size(sections) < 200000),
  primary_cta jsonb not null default '{}'::jsonb,
  secondary_cta jsonb not null default '{}'::jsonb,
  seo_title text not null default '' check (char_length(seo_title) <= 70),
  seo_description text not null default '' check (char_length(seo_description) <= 170),
  og_image text not null default '' check (og_image = '' or og_image ~ '^https://'),
  noindex boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, slug)
);
grant select on public.landing_pages to anon;
grant select, insert, update, delete on public.landing_pages to authenticated;
grant all on public.landing_pages to service_role;
alter table public.landing_pages enable row level security;
create policy "Visitors view published pages" on public.landing_pages for select to anon
  using (status = 'published' and exists (
    select 1 from public.businesses b where b.id = business_id and b.account_status not in ('suspended','archived')));
create policy "Users view published or managed pages" on public.landing_pages for select to authenticated
  using ((status = 'published' and exists (
    select 1 from public.businesses b where b.id = business_id and b.account_status not in ('suspended','archived')))
    or public.can_manage_business(business_id));
create policy "Managers insert pages" on public.landing_pages for insert to authenticated
  with check (public.can_manage_business(business_id));
create policy "Managers update pages" on public.landing_pages for update to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create policy "Managers delete pages" on public.landing_pages for delete to authenticated
  using (public.can_manage_business(business_id));

-- Leads (the simple CRM). Visitors never insert directly; they go through submit_lead.
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  landing_page_id uuid references public.landing_pages(id) on delete set null,
  source text not null default 'landing_page' check (char_length(source) <= 60),
  campaign text not null default '' check (char_length(campaign) <= 60),
  name text not null check (char_length(name) between 1 and 120),
  phone text not null default '' check (char_length(phone) <= 30),
  email text not null default '' check (char_length(email) <= 255),
  interest text not null default '' check (char_length(interest) <= 200),
  message text not null default '' check (char_length(message) <= 2000),
  preferred_contact text not null default '' check (preferred_contact in ('','call','whatsapp','email')),
  preferred_time text not null default '' check (char_length(preferred_time) <= 80),
  answers jsonb not null default '{}'::jsonb check (pg_column_size(answers) < 8000),
  consent boolean not null default false,
  status text not null default 'new' check (status in ('new','contacted','qualified','won','lost')),
  notes text not null default '' check (char_length(notes) <= 2000),
  visitor_hash text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index leads_business_idx on public.leads (business_id, created_at desc);
create index leads_visitor_idx on public.leads (visitor_hash, created_at desc);
grant select, update, delete on public.leads to authenticated;
grant all on public.leads to service_role;
alter table public.leads enable row level security;
create policy "Managers view leads" on public.leads for select to authenticated using (public.can_manage_business(business_id));
create policy "Managers update leads" on public.leads for update to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));
create policy "Managers delete leads" on public.leads for delete to authenticated using (public.can_manage_business(business_id));

-- Growth events (anonymous counts). Written only through track_event / submit_lead.
create table public.growth_events (
  id bigint generated always as identity primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  event text not null,
  source text not null default '',
  landing_page_id uuid,
  created_at timestamptz not null default now()
);
create index growth_events_business_idx on public.growth_events (business_id, created_at desc);
grant select on public.growth_events to authenticated;
grant all on public.growth_events to service_role;
alter table public.growth_events enable row level security;
create policy "Managers view growth events" on public.growth_events for select to authenticated
  using (public.can_manage_business(business_id));

-- Saved AI content (content studio, landing copy, insights)
create table public.content_generations (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  tool text not null check (char_length(tool) <= 60),
  language text not null default '' check (char_length(language) <= 60),
  tone text not null default '' check (char_length(tone) <= 40),
  input jsonb not null default '{}'::jsonb check (pg_column_size(input) < 20000),
  output text not null check (char_length(output) <= 20000),
  saved boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index content_generations_business_idx on public.content_generations (business_id, created_at desc);
grant select, insert, update, delete on public.content_generations to authenticated;
grant all on public.content_generations to service_role;
alter table public.content_generations enable row level security;
create policy "Managers manage saved content" on public.content_generations for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

-- updated_at helpers
create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
create trigger review_inbox_touch before update on public.review_inbox for each row execute function public.touch_updated_at();
create trigger landing_pages_touch before update on public.landing_pages for each row execute function public.touch_updated_at();
create trigger leads_touch before update on public.leads for each row execute function public.touch_updated_at();
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

-- Public: record a visit/click for an active business
create or replace function public.track_event(_business_id text, _event text, _source text default '', _page_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if _event not in ('review_page_view','qr_scan','google_open','card_view','landing_view','whatsapp_click','phone_click','directions_click','cta_click','catalogue_view')
  then return false; end if;
  if not exists (select 1 from businesses where id = _business_id and account_status not in ('suspended','archived')) then
    return false;
  end if;
  if _page_id is not null and not exists (select 1 from landing_pages where id = _page_id and business_id = _business_id) then
    _page_id := null;
  end if;
  insert into growth_events (business_id, event, source, landing_page_id)
  values (_business_id, _event, left(coalesce(_source, ''), 60), _page_id);
  return true;
end $$;
revoke execute on function public.track_event(text, text, text, uuid) from public;
grant execute on function public.track_event(text, text, text, uuid) to anon, authenticated;

-- Public: send an enquiry from a published landing page
create or replace function public.submit_lead(
  _business_id text, _page_id uuid, _source text, _campaign text, _name text, _phone text, _email text,
  _interest text, _message text, _preferred_contact text, _preferred_time text, _answers jsonb, _consent boolean,
  _visitor_hash text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not _consent then return 'invalid'; end if;
  if char_length(trim(coalesce(_name, ''))) = 0 or (trim(coalesce(_phone, '')) = '' and trim(coalesce(_email, '')) = '') then
    return 'invalid';
  end if;
  if not exists (select 1 from businesses where id = _business_id and account_status not in ('suspended','archived')) then
    return 'unavailable';
  end if;
  if _page_id is not null and not exists (
    select 1 from landing_pages where id = _page_id and business_id = _business_id and status = 'published') then
    return 'unavailable';
  end if;
  if (select count(*) from leads where visitor_hash = _visitor_hash and created_at > now() - interval '10 minutes') >= 5 then
    return 'limited';
  end if;
  if exists (
    select 1 from leads
    where business_id = _business_id
      and landing_page_id is not distinct from _page_id
      and created_at > now() - interval '15 minutes'
      and ((_phone <> '' and phone = trim(_phone)) or (_email <> '' and lower(email) = lower(trim(_email))))
      and message = trim(coalesce(_message, ''))
  ) then
    return 'duplicate';
  end if;
  insert into leads (business_id, landing_page_id, source, campaign, name, phone, email, interest, message,
                     preferred_contact, preferred_time, answers, consent, visitor_hash)
  values (_business_id, _page_id, left(coalesce(_source, 'landing_page'), 60), left(coalesce(_campaign, ''), 60),
          left(trim(_name), 120), left(trim(coalesce(_phone, '')), 30), left(trim(coalesce(_email, '')), 255),
          left(coalesce(_interest, ''), 200), left(trim(coalesce(_message, '')), 2000),
          case when _preferred_contact in ('call','whatsapp','email') then _preferred_contact else '' end,
          left(coalesce(_preferred_time, ''), 80), coalesce(_answers, '{}'::jsonb), true, left(coalesce(_visitor_hash, ''), 64));
  return 'ok';
end $$;
revoke execute on function public.submit_lead(text, uuid, text, text, text, text, text, text, text, text, text, jsonb, boolean, text) from public;
grant execute on function public.submit_lead(text, uuid, text, text, text, text, text, text, text, text, text, jsonb, boolean, text) to anon, authenticated;

create table public.review_journeys (
  business_id text primary key references public.businesses(id) on delete cascade,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 65536),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.review_journeys to authenticated;
grant all on public.review_journeys to service_role;
alter table public.review_journeys enable row level security;
create policy "Managers manage review journey" on public.review_journeys for all to authenticated
  using (public.can_manage_business(business_id)) with check (public.can_manage_business(business_id));

alter table public.feedback add column if not exists answers jsonb not null default '[]'::jsonb
  check (jsonb_typeof(answers) = 'array' and pg_column_size(answers) <= 16384);
alter table public.review_drafts add column if not exists answers jsonb not null default '[]'::jsonb
  check (jsonb_typeof(answers) = 'array' and pg_column_size(answers) <= 16384);