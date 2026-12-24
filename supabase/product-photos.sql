-- Trois photos par article (deux de l’article, une dans le sachet) et retrait de la catégorie « Kits d’urgence ».
-- Réexécutable : les photos déjà choisies dans l’administration ne sont jamais remplacées.
alter table public.products add column if not exists image_2 text not null default '';
alter table public.products add column if not exists image_bag text not null default '';

update public.products set category = 'Poulet' where category = 'Kits d''urgence';

update public.products as p set
  image = case when p.image in ('', d.old_image) then d.base || '-1.jpg' else p.image end,
  image_2 = case when p.image_2 = '' then d.base || '-2.jpg' else p.image_2 end,
  image_bag = case when p.image_bag = '' then d.base || '-3.jpg' else p.image_bag end
from (
  select id, old_image, 'https://joekbg.github.io/SurvivalFood/assets/images/products/' || id as base
  from (values
    ('poulet-entier', 'https://images.unsplash.com/photo-1598103442097-8b74394b95c6?auto=format&fit=crop&w=800&q=85'),
    ('cuisses-poulet', 'https://images.unsplash.com/photo-1598514982901-ae62764ae75e?auto=format&fit=crop&w=800&q=85'),
    ('ailes-poulet', 'https://files.cdn-files-a.com/uploads/12613047/800_gi-6af162daaccd0.jpg'),
    ('filets-poisson', 'https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=800&q=85'),
    ('tilapia', 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=800&q=85'),
    ('cotisse', 'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=85'),
    ('plateau-mixte', 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=800&q=85')
  ) as v (id, old_image)
) as d
where p.id = d.id;

notify pgrst, 'reload schema';
