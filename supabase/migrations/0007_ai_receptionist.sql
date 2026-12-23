-- Clinic OS: AI receptionist settings, conversations, and messages
-- Run in the Supabase SQL editor, or with `supabase db push`.

alter table public.clinics
  add column if not exists ai_enabled boolean not null default false,
  add column if not exists ai_name text,
  add column if not exists ai_personality text;

-- ---------------------------------------------------------------------------
-- Conversations and messages (merchant-owned via clinic ownership)
-- ---------------------------------------------------------------------------

create table public.conversations (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  visitor_key text not null,
  status     text not null default 'open'
             check (status in ('open', 'handoff', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_conversations_clinic_id
  on public.conversations (clinic_id, updated_at desc);

create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role            text not null check (role in ('visitor', 'assistant')),
  content         text not null check (length(btrim(content)) > 0),
  is_handoff      boolean not null default false,
  created_at      timestamptz not null default now()
);

create index idx_messages_conversation_id
  on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

create policy "conversations_select_own_clinic" on public.conversations
  for select to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = conversations.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "conversations_update_own_clinic" on public.conversations
  for update to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = conversations.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "conversations_delete_own_clinic" on public.conversations
  for delete to authenticated
  using (
    exists (
      select 1 from public.clinics c
      where c.id = conversations.clinic_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "messages_select_own_clinic" on public.messages
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations co
      join public.clinics c on c.id = co.clinic_id
      where co.id = messages.conversation_id
        and c.owner_user_id = auth.uid()
    )
  );

create policy "messages_delete_own_clinic" on public.messages
  for delete to authenticated
  using (
    exists (
      select 1 from public.conversations co
      join public.clinics c on c.id = co.clinic_id
      where co.id = messages.conversation_id
        and c.owner_user_id = auth.uid()
    )
  );

revoke select on public.conversations from anon;
revoke select on public.messages from anon;

-- ---------------------------------------------------------------------------
-- Chat functions for the public widget. SECURITY DEFINER lets anonymous
-- visitors append to their own conversation without any table grants; the
-- context payload is built inside Postgres so clinic data stays isolated.
-- ---------------------------------------------------------------------------

create or replace function public.ai_log_visitor_message(
  p_slug text,
  p_conversation_id uuid,
  p_visitor_key text,
  p_message text,
  p_site_url text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic record;
  v_conversation_id uuid;
  v_recent jsonb;
  v_services jsonb;
begin
  select c.id, c.ai_enabled, c.ai_name, c.ai_personality, c.name,
         c.description, c.address, c.contact_number, c.email,
         c.operating_hours, c.timezone
    into v_clinic
  from public.clinics c
  where c.slug = p_slug;

  if v_clinic.id is null then
    return jsonb_build_object('ok', false, 'error', 'clinic_not_found');
  end if;

  if coalesce(v_clinic.ai_enabled, false) is not true then
    return jsonb_build_object('ok', false, 'error', 'ai_disabled');
  end if;

  if coalesce(btrim(p_message), '') = '' or length(p_message) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_message');
  end if;

  if coalesce(p_visitor_key, '') = '' or length(p_visitor_key) > 64 then
    return jsonb_build_object('ok', false, 'error', 'invalid_visitor');
  end if;

  if p_conversation_id is null then
    insert into public.conversations (clinic_id, visitor_key)
    values (v_clinic.id, p_visitor_key)
    returning id into v_conversation_id;
  else
    select co.id into v_conversation_id
    from public.conversations co
    where co.id = p_conversation_id
      and co.clinic_id = v_clinic.id;

    if v_conversation_id is null then
      return jsonb_build_object('ok', false, 'error', 'conversation_not_found');
    end if;
  end if;

  insert into public.messages (conversation_id, role, content)
  values (v_conversation_id, 'visitor', btrim(p_message));

  select coalesce(jsonb_agg(
           jsonb_build_object('role', m.role, 'content', m.content)
           order by m.created_at
         ), '[]'::jsonb)
    into v_recent
  from (
    select role, content, created_at
    from public.messages
    where conversation_id = v_conversation_id
    order by created_at desc
    limit 10
  ) m;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'name', s.name,
             'description', s.description,
             'duration_minutes', s.duration_minutes,
             'price', s.price
           ) order by s.name
         ), '[]'::jsonb)
    into v_services
  from public.services s
  where s.clinic_id = v_clinic.id
    and s.is_active;

  return jsonb_build_object(
    'ok', true,
    'conversation_id', v_conversation_id,
    'context', jsonb_build_object(
      'clinic', jsonb_build_object(
        'name', v_clinic.name,
        'description', v_clinic.description,
        'address', v_clinic.address,
        'contact_number', v_clinic.contact_number,
        'email', v_clinic.email,
        'operating_hours', v_clinic.operating_hours,
        'timezone', v_clinic.timezone
      ),
      'services', v_services,
      'booking_url', p_site_url || '/book/' || p_slug,
      'ai_name', coalesce(v_clinic.ai_name, 'Assistant'),
      'ai_personality', v_clinic.ai_personality
    ),
    'recent_messages', v_recent
  );
end;
$$;

create or replace function public.ai_save_reply(
  p_conversation_id uuid,
  p_reply text,
  p_handoff boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic_id uuid;
begin
  select co.clinic_id into v_clinic_id
  from public.conversations co
  where co.id = p_conversation_id;

  if v_clinic_id is null then
    return jsonb_build_object('ok', false, 'error', 'conversation_not_found');
  end if;

  if coalesce(btrim(p_reply), '') = '' or length(p_reply) > 4000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_reply');
  end if;

  insert into public.messages (conversation_id, role, content, is_handoff)
  values (p_conversation_id, 'assistant', btrim(p_reply), coalesce(p_handoff, false));

  update public.conversations
  set status = case when coalesce(p_handoff, false) then 'handoff' else status end,
      updated_at = now()
  where id = p_conversation_id;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.ai_log_visitor_message(
  text, uuid, text, text, text
) to anon;
grant execute on function public.ai_save_reply(uuid, text, boolean) to anon;
