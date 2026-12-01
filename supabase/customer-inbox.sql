alter table public.messages
  add column if not exists user_id uuid references auth.users(id) on delete set null;

drop policy if exists "Visitors can send messages" on public.messages;
drop policy if exists "Customers can send their messages" on public.messages;

drop policy if exists "Customers can view their messages" on public.messages;
create policy "Customers can view their messages"
  on public.messages for select to authenticated
  using (user_id = (select auth.uid()));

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

revoke insert on public.messages from anon, authenticated;
revoke all on sequence public.messages_id_seq from anon, authenticated;
grant select on public.messages, public.admin_message_replies to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'messages'
    ) then
      execute 'alter publication supabase_realtime add table public.messages';
    end if;
    if to_regclass('public.admin_message_replies') is not null and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'admin_message_replies'
    ) then
      execute 'alter publication supabase_realtime add table public.admin_message_replies';
    end if;
  end if;
end
$$;
