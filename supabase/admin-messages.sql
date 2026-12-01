alter table public.profiles
  add column if not exists whatsapp_opt_in boolean not null default false;

alter table public.profiles
  drop constraint if exists profiles_whatsapp_opt_in_check;

alter table public.profiles
  add constraint profiles_whatsapp_opt_in_check
  check (not whatsapp_opt_in or phone ~ '^\+[1-9][0-9]{7,14}$');

alter table public.messages
  add column if not exists subject text not null default '';

alter table public.messages
  add column if not exists user_id uuid references auth.users(id) on delete set null;

alter table public.messages
  add column if not exists phone text not null default '';

alter table public.messages
  add column if not exists whatsapp_opt_in boolean not null default false;

alter table public.messages
  drop constraint if exists messages_whatsapp_opt_in_check;

alter table public.messages
  add constraint messages_whatsapp_opt_in_check
  check (not whatsapp_opt_in or phone ~ '^\+[1-9][0-9]{7,14}$');

alter table public.messages
  add column if not exists direction text not null default 'inbound';

alter table public.messages
  drop constraint if exists messages_direction_check;

alter table public.messages
  add constraint messages_direction_check
  check (direction in ('inbound', 'outbound'));

alter table public.messages
  drop constraint if exists messages_subject_check;

alter table public.messages
  add constraint messages_subject_check
  check (char_length(subject) <= 160);

alter table public.messages
  drop constraint if exists messages_phone_check;

alter table public.messages
  add constraint messages_phone_check
  check (char_length(phone) <= 40);

create table if not exists public.admin_message_replies (
  id bigint generated always as identity primary key,
  message_id bigint not null references public.messages(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (char_length(body) between 1 and 1000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  email_status text not null default 'pending'
    check (email_status in ('pending', 'sent', 'failed')),
  email_error text not null default '',
  whatsapp_status text not null default 'pending'
    check (whatsapp_status in ('pending', 'sent', 'skipped', 'failed')),
  whatsapp_error text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.admin_message_settings (
  id smallint primary key default 1 check (id = 1),
  recipient_email text not null default ''
    check (recipient_email = '' or (char_length(recipient_email) <= 254 and recipient_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  whatsapp_recipient text not null default ''
    check (whatsapp_recipient = '' or whatsapp_recipient ~ '^\+[1-9][0-9]{7,14}$'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_message_notifications (
  message_id bigint primary key references public.messages(id) on delete cascade,
  email_status text not null check (email_status in ('sent', 'failed')),
  email_error text not null default '',
  whatsapp_status text not null check (whatsapp_status in ('sent', 'skipped', 'failed')),
  whatsapp_error text not null default '',
  created_at timestamptz not null default now()
);

insert into public.admin_message_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.messages enable row level security;
alter table public.admin_message_replies enable row level security;
alter table public.admin_message_settings enable row level security;
alter table public.admin_message_notifications enable row level security;

drop policy if exists "Visitors can send messages" on public.messages;
drop policy if exists "Customers can send their messages" on public.messages;

drop policy if exists "Customers can view their messages" on public.messages;
create policy "Customers can view their messages"
  on public.messages for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Admins can view messages" on public.messages;
create policy "Admins can view messages"
  on public.messages for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can update messages" on public.messages;
create policy "Admins can update messages"
  on public.messages for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can delete messages" on public.messages;
create policy "Admins can delete messages"
  on public.messages for delete to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can view message replies" on public.admin_message_replies;
create policy "Admins can view message replies"
  on public.admin_message_replies for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Customers can view replies to their messages" on public.admin_message_replies;
create policy "Customers can view replies to their messages"
  on public.admin_message_replies for select to authenticated
  using (
    exists (
      select 1
      from public.messages
      where public.messages.id = admin_message_replies.message_id
        and public.messages.user_id = (select auth.uid())
    )
  );

drop policy if exists "Admins can manage message settings" on public.admin_message_settings;
create policy "Admins can manage message settings"
  on public.admin_message_settings for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can view message notifications" on public.admin_message_notifications;
create policy "Admins can view message notifications"
  on public.admin_message_notifications for select to authenticated
  using ((select public.is_admin()));

revoke all on public.admin_message_replies from anon, authenticated;
revoke all on public.admin_message_settings, public.admin_message_notifications from anon, authenticated;
grant select on public.admin_message_replies to authenticated;
grant all on public.admin_message_replies to service_role;
grant usage, select on sequence public.admin_message_replies_id_seq to service_role;
grant select, insert, update on public.admin_message_settings to authenticated;
grant select on public.admin_message_notifications to authenticated;
grant select on public.admin_message_settings to service_role;
grant all on public.admin_message_notifications to service_role;
grant delete on public.messages to authenticated;
grant update on public.messages to authenticated;
revoke insert on public.messages from anon, authenticated;
revoke all on sequence public.messages_id_seq from anon, authenticated;
grant update (full_name, phone, whatsapp_opt_in) on public.profiles to authenticated;

create or replace function public.require_profile_whatsapp_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if new.user_id is null then
    return new;
  end if;

  select profile.phone
  into v_phone
  from public.profiles as profile
  where profile.id = new.user_id;

  if v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enregistrez un numéro WhatsApp international dans votre compte avant de commander';
  end if;

  return new;
end;
$$;

revoke all on function public.require_profile_whatsapp_phone() from public, anon, authenticated;

drop trigger if exists require_profile_whatsapp_phone on public.orders;
create trigger require_profile_whatsapp_phone
  before insert on public.orders
  for each row execute function public.require_profile_whatsapp_phone();
