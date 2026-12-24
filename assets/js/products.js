window.PRODUCTS = [
  {
    "id": "poulet-entier",
    "name": "Poulet entier mariné",
    "category": "Poulet",
    "price": 18,
    "description": "Poulet entier assaisonné, prêt pour le four, l’airfryer ou le gril.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/poulet-entier-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/poulet-entier-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/poulet-entier-3.jpg"
  },
  {
    "id": "cuisses-poulet",
    "name": "Cuisses de poulet marinées",
    "category": "Poulet",
    "price": 12,
    "description": "Cuisses de poulet marinées, juteuses et prêtes à cuire.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/cuisses-poulet-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/cuisses-poulet-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/cuisses-poulet-3.jpg"
  },
  {
    "id": "ailes-poulet",
    "name": "Ailes de poulet épicées",
    "category": "Poulet",
    "price": 10,
    "description": "Ailes marinées aux épices relevées, prêtes à cuire.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/ailes-poulet-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/ailes-poulet-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/ailes-poulet-3.jpg"
  },
  {
    "id": "filets-poisson",
    "name": "Filets de poisson marinés",
    "category": "Poisson",
    "price": 16,
    "description": "Filets sans arêtes, assaisonnés et surgelés.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/filets-poisson-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/filets-poisson-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/filets-poisson-3.jpg"
  },
  {
    "id": "tilapia",
    "name": "Tilapia entier assaisonné",
    "category": "Poisson",
    "price": 11,
    "description": "Tilapia entier vidé, assaisonné et prêt à cuire.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/tilapia-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/tilapia-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/tilapia-3.jpg"
  },
  {
    "id": "cotisse",
    "name": "Cotisse marinée (brochettes)",
    "category": "Assortiments & grillades",
    "price": 13,
    "description": "Brochettes marinées et surgelées, prêtes pour le gril.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/cotisse-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/cotisse-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/cotisse-3.jpg"
  },
  {
    "id": "plateau-mixte",
    "name": "Plateau grillade mixte",
    "category": "Assortiments & grillades",
    "price": 32,
    "description": "Poulet mariné, cotisse et poisson, prêts à griller.",
    "image": "https://joekbg.github.io/SurvivalFood/assets/images/products/plateau-mixte-1.jpg",
    "image_2": "https://joekbg.github.io/SurvivalFood/assets/images/products/plateau-mixte-2.jpg",
    "image_bag": "https://joekbg.github.io/SurvivalFood/assets/images/products/plateau-mixte-3.jpg"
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
