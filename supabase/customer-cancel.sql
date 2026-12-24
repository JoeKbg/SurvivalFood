-- Le client annule sa commande impayée avant la préparation, puis peut la retirer de sa liste.
-- Réexécutable.
alter table public.orders
  add column if not exists hidden_by_customer boolean not null default false;

create or replace function public.cancel_my_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- sync_order_stock remet les articles en stock.
  update public.orders
  set status = 'Annulée'
  where id = p_order_id
    and user_id = (select auth.uid())
    and status = 'En attente'
    and payment_status = 'À payer';
  if not found then
    raise exception 'Cette commande ne peut plus être annulée ici. Écrivez-nous depuis ses messages.';
  end if;
  insert into public.order_activity (order_id, actor_id, event_type)
  values (p_order_id, (select auth.uid()), 'Annulée par le client');
end;
$$;

-- La commande reste dans l’administration : seule la liste du client change.
create or replace function public.hide_my_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.orders
  set hidden_by_customer = true
  where id = p_order_id
    and user_id = (select auth.uid())
    and status = 'Annulée';
  if not found then
    raise exception 'Seule une commande annulée peut être supprimée de votre liste.';
  end if;
end;
$$;

revoke all on function public.cancel_my_order(uuid), public.hide_my_order(uuid) from public, anon;
grant execute on function public.cancel_my_order(uuid), public.hide_my_order(uuid) to authenticated;

notify pgrst, 'reload schema';
