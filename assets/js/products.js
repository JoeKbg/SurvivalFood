window.PRODUCTS = [
  {
    "id": "poulet-entier",
    "name": "Poulet entier mariné",
    "category": "Poulet",
    "price": 18,
    "description": "Poulet entier assaisonné, prêt pour le four, l’airfryer ou le gril.",
    "image": "https://images.unsplash.com/photo-1598103442097-8b74394b95c6?auto=format&fit=crop&w=800&q=85"
  },
  {
    "id": "cuisses-poulet",
    "name": "Cuisses de poulet marinées",
    "category": "Poulet",
    "price": 12,
    "description": "Cuisses de poulet marinées, juteuses et prêtes à cuire.",
    "image": "https://images.unsplash.com/photo-1598514982901-ae62764ae75e?auto=format&fit=crop&w=800&q=85"
  },
  {
    "id": "ailes-poulet",
    "name": "Ailes de poulet épicées",
    "category": "Kits d'urgence",
    "price": 10,
    "description": "Ailes marinées aux épices relevées, prêtes à cuire.",
    "image": "https://images.unsplash.com/photo-1527477396000-e271b5b2b4d9?auto=format&fit=crop&w=800&q=85"
  },
  {
    "id": "filets-poisson",
    "name": "Filets de poisson marinés",
    "category": "Poisson",
    "price": 16,
    "description": "Filets sans arêtes, assaisonnés et surgelés.",
    "image": "https://images.unsplash.com/photo-1519708227418-c8fd9a32b7a2?auto=format&fit=crop&w=800&q=85"
  },
  {
    "id": "tilapia",
    "name": "Tilapia entier assaisonné",
    "category": "Poisson",
    "price": 11,
    "description": "Tilapia entier vidé, assaisonné et prêt à cuire.",
    "image": "https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=800&q=85"
  },
  {
    "id": "cotisse",
    "name": "Cotisse marinée (brochettes)",
    "category": "Assortiments & grillades",
    "price": 13,
    "description": "Brochettes marinées et surgelées, prêtes pour le gril.",
    "image": "https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=800&q=85"
  },
  {
    "id": "plateau-mixte",
    "name": "Plateau grillade mixte",
    "category": "Assortiments & grillades",
    "price": 32,
    "description": "Poulet mariné, cotisse et poisson, prêts à griller.",
    "image": "https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=800&q=85"
  }
];

window.loadProducts = async (includeInactive = false) => {
  if (!window.supabaseClient) return window.PRODUCTS;

  let query = window.supabaseClient.from('products').select('*').order('name');
  if (!includeInactive) query = query.eq('active', true);
  const { data, error } = await query;
  if (error) {
    console.error('Chargement du catalogue :', error);
    throw new Error('Le catalogue est momentanément indisponible. Réessayez plus tard.');
  }

  window.PRODUCTS = data;
  return data;
};
