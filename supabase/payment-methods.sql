-- Mode de paiement choisi par le client après sa commande : virement Interac ou comptant à la livraison.
-- Réexécutable.
alter table public.orders
  add column if not exists payment_method text not null default ''
    check (payment_method in ('', 'Virement Interac', 'Comptant à la livraison'));

-- Vide : Interac n’est pas proposé aux clients.
alter table public.shop_settings
  add column if not exists interac_email text not null default ''
    check (interac_email = '' or (char_length(interac_email) <= 254 and interac_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));

-- L’adresse Interac n’est lisible qu’une fois connecté.
revoke select on public.shop_settings from anon;
grant select (id, delivery_fee) on public.shop_settings to anon;
grant update (delivery_fee, interac_email) on public.shop_settings to authenticated;

create or replace function public.choose_payment_method(p_reference text, p_method text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total numeric(10, 2);
  v_interac_email text;
begin
  if p_method is null or p_method not in ('Virement Interac', 'Comptant à la livraison') then
    raise exception 'Mode de paiement invalide';
  end if;

  select settings.interac_email into strict v_interac_email
  from public.shop_settings as settings
  where settings.id = 1;
  if p_method = 'Virement Interac' and v_interac_email = '' then
    raise exception 'Le virement Interac n’est pas disponible pour le moment';
  end if;

  update public.orders as order_record
  set payment_method = p_method
  where order_record.user_id = (select auth.uid())
    and order_record.reference_prefix || '-' || case
      when char_length(order_record.order_number::text) < 6 then lpad(order_record.order_number::text, 6, '0')
      else order_record.order_number::text
    end = p_reference
    and order_record.payment_status = 'À payer'
    and order_record.status <> 'Annulée'
  returning order_record.total into v_total;
  if not found then
    raise exception 'Cette commande est introuvable, déjà payée ou annulée';
  end if;

  return jsonb_build_object(
    'total', v_total,
    'interac_email', case when p_method = 'Virement Interac' then v_interac_email else '' end
  );
end;
$$;

revoke all on function public.choose_payment_method(text, text) from public, anon;
grant execute on function public.choose_payment_method(text, text) to authenticated;

notify pgrst, 'reload schema';
