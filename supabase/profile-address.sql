alter table public.profiles
  add column if not exists address text not null default '',
  add column if not exists city text not null default '',
  add column if not exists province text not null default '',
  add column if not exists postal_code text not null default '',
  add column if not exists country text not null default 'Canada',
  add column if not exists whatsapp_opt_in boolean not null default false;

alter table public.profiles
  drop constraint if exists profiles_whatsapp_opt_in_check;

alter table public.profiles
  add constraint profiles_whatsapp_opt_in_check
  check (not whatsapp_opt_in or phone ~ '^\+[1-9][0-9]{7,14}$');

grant update (address, city, province, postal_code, country, whatsapp_opt_in)
  on public.profiles to authenticated;

notify pgrst, 'reload schema';
