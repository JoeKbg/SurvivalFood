document.addEventListener('DOMContentLoaded', () => {
  const client = window.supabaseClient;
  const cartLines = document.querySelector('#cartLines');
  const cartStatus = document.querySelector('#cartStatus');
  const subtotal = document.querySelector('#cartSubtotal');
  const delivery = document.querySelector('#cartDelivery');
  const total = document.querySelector('#cartTotal');
  const authPanel = document.querySelector('#orderAuthPanel');
  const authStatus = document.querySelector('#checkoutAuthStatus');
  const orderForm = document.querySelector('#orderForm');
  const orderStatus = document.querySelector('#orderStatus');
  const submitButton = document.querySelector('#submitOrder');
  const successDialog = document.querySelector('#orderSuccessDialog');
  const orderPayment = document.querySelector('#orderPayment');
  const signInButtons = [...document.querySelectorAll('[data-auth-provider]')];
  let products = [];
  let productLoadError = '';
  let deliveryFee = null;
  let deliveryLoadError = '';
  let currentUser = null;

  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const formatMoney = value => new Intl.NumberFormat('fr-CA', {
    style: 'currency',
    currency: 'CAD'
  }).format(Number(value) || 0);
  const hasValidWhatsAppNumber = value => /^\+[1-9]\d{7,14}$/.test(String(value || '').replace(/[\s()-]/g, ''));
  const normalizeWhatsAppNumber = value => {
    const phone = String(value || '').replace(/[\s()-]/g, '');
    if (/^\d{10}$/.test(phone)) return `+1${phone}`;
    if (/^1\d{10}$/.test(phone)) return `+${phone}`;
    return phone;
  };
  const normalizePostalCode = value => {
    const postal = String(value || '').replace(/\s/g, '').toUpperCase();
    return postal.length === 6 ? `${postal.slice(0, 3)} ${postal.slice(3)}` : postal;
  };
  const hasValidCanadianPostalCode = value =>
    /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d$/i.test(String(value || '').trim());

  function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('is-error', isError);
  }

  function isAvailable(product, quantity) {
    if (!product || !Number.isSafeInteger(quantity) || quantity < 1) return false;
    return !client || (product.active && Number(product.stock) >= quantity);
  }

  function renderCart() {
    const cart = getCart();
    const cartTotal = cart.reduce((sum, line) => {
      const product = products.find(item => item.id === line.id);
      const quantity = Number(line.quantity);
      return product && Number.isSafeInteger(quantity) && quantity > 0
        ? sum + Number(product.price) * quantity
        : sum;
    }, 0);
    const allAvailable = cart.length > 0 && cart.every(line =>
      isAvailable(products.find(item => item.id === line.id), Number(line.quantity))
    );

    subtotal.textContent = formatMoney(cartTotal);
    delivery.textContent = cart.length && deliveryFee !== null ? formatMoney(deliveryFee) : '—';
    total.textContent = formatMoney(cart.length ? cartTotal + (deliveryFee ?? 0) : 0);
    submitButton.disabled = !currentUser || !allAvailable || deliveryFee === null;

    if (!cart.length) {
      cartLines.innerHTML = '<div class="cart-empty-state"><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i><p>Votre panier est vide.</p><a class="btn primary" href="produits.html">Découvrir les produits</a></div>';
      setStatus(cartStatus, productLoadError ? `Impossible de charger les produits : ${productLoadError}` : '', Boolean(productLoadError));
      return;
    }

    cartLines.innerHTML = cart.map(line => {
      const product = products.find(item => item.id === line.id);
      const quantity = Number(line.quantity);
      const available = isAvailable(product, quantity);
      const name = product?.name || 'Article indisponible';
      const image = product?.image
        ? `<img src="${escape(product.image)}" alt="" loading="lazy">`
        : '<span class="cart-item-placeholder"><i class="fa-solid fa-box" aria-hidden="true"></i></span>';
      return `<article class="cart-item ${available ? '' : 'cart-item-unavailable'}">
        <div class="cart-item-image">${image}</div>
        <div class="cart-item-details">
          <h3>${escape(name)}</h3>
          <p>${product ? `${formatMoney(product.price)} / unité` : 'Ce produit n’est plus disponible.'}</p>
          ${product && !available ? '<small class="cart-item-warning">Stock insuffisant ou article indisponible</small>' : ''}
          <div class="cart-item-controls">
            <div class="quantity" aria-label="Quantité">
              <button type="button" data-cart-action="decrease" data-product-id="${escape(line.id)}" aria-label="Diminuer la quantité de ${escape(name)}">−</button>
              <span>${Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0}</span>
              <button type="button" data-cart-action="increase" data-product-id="${escape(line.id)}" aria-label="Augmenter la quantité de ${escape(name)}" ${client && (!product?.active || Number(product?.stock) <= quantity) ? 'disabled' : ''}>+</button>
            </div>
            <button type="button" class="cart-item-remove" data-cart-action="remove" data-product-id="${escape(line.id)}">Retirer</button>
          </div>
        </div>
        <strong class="cart-item-price">${product ? formatMoney(Number(product.price) * (Number.isSafeInteger(quantity) ? quantity : 0)) : '—'}</strong>
      </article>`;
    }).join('');

    const unavailableCount = cart.filter(line =>
      !isAvailable(products.find(item => item.id === line.id), Number(line.quantity))
    ).length;
    const message = productLoadError
      ? `Impossible de charger les produits : ${productLoadError}`
      : unavailableCount
      ? 'Un ou plusieurs articles ne sont pas disponibles en quantité suffisante. Modifiez le panier avant de confirmer.'
      : deliveryLoadError;
    setStatus(cartStatus, message, Boolean(productLoadError || deliveryLoadError));
  }

  function fillProfile(user, profile) {
    const fullName = String(profile?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || '').trim();
    const [firstName = '', ...lastName] = fullName.split(/\s+/);
    if (!orderForm.elements.firstName.value) orderForm.elements.firstName.value = firstName;
    if (!orderForm.elements.lastName.value) orderForm.elements.lastName.value = lastName.join(' ');
    if (!orderForm.elements.email.value) orderForm.elements.email.value = profile?.email || user.email || '';
    if (!orderForm.elements.phone.value) orderForm.elements.phone.value = profile?.phone || '';
    if (!orderForm.elements.address.value) orderForm.elements.address.value = profile?.address || '';
    if (!orderForm.elements.city.value) orderForm.elements.city.value = profile?.city || '';
    if (!orderForm.elements.province.value) orderForm.elements.province.value = profile?.province || '';
    if (!orderForm.elements.postal.value) orderForm.elements.postal.value = profile?.postal_code || '';
  }

  async function updateSession(session) {
    const user = session?.user || null;
    if (!user) {
      currentUser = null;
      authPanel.hidden = false;
      orderForm.hidden = true;
      renderCart();
      return;
    }
    if (currentUser?.id === user.id) return;

    currentUser = user;
    authPanel.hidden = true;
    orderForm.hidden = false;
    setStatus(authStatus, '');
    setStatus(orderStatus, '');

    if (!client) return;
    const { data: profile, error } = await client
      .from('profiles')
      .select('email,full_name,phone,address,city,province,postal_code,country')
      .eq('id', user.id)
      .maybeSingle();
    if (error) {
      setStatus(orderStatus, `Impossible de charger votre profil : ${error.message}`, true);
    } else if (
      !profile?.full_name?.trim()
      || !hasValidWhatsAppNumber(profile.phone)
      || !profile.address?.trim()
      || !profile.city?.trim()
      || !profile.province?.trim()
      || !hasValidCanadianPostalCode(profile.postal_code)
      || profile.country !== 'Canada'
    ) {
      const accountUrl = new URL('compte.html', location.href);
      accountUrl.searchParams.set('return', 'panier');
      location.replace(accountUrl.href);
      return;
    } else {
      fillProfile(user, profile);
    }
    renderCart();
  }

  cartLines.addEventListener('click', event => {
    const button = event.target.closest('[data-cart-action]');
    if (!button) return;

    const cart = getCart();
    const line = cart.find(item => item.id === button.dataset.productId);
    if (!line) return;

    if (button.dataset.cartAction === 'remove') {
      saveCart(cart.filter(item => item.id !== line.id));
      return;
    }
    if (button.dataset.cartAction === 'decrease') {
      if (Number(line.quantity) <= 1) {
        saveCart(cart.filter(item => item.id !== line.id));
      } else {
        line.quantity = Number(line.quantity) - 1;
        saveCart(cart);
      }
      return;
    }
    if (button.dataset.cartAction === 'increase') {
      const product = products.find(item => item.id === line.id);
      const quantity = Number(line.quantity);
      if (client && (!product?.active || Number(product.stock) <= quantity)) {
        setStatus(cartStatus, `Stock disponible : ${Number(product?.stock) || 0}.`, true);
        return;
      }
      line.quantity = quantity + 1;
      saveCart(cart);
    }
  });

  window.addEventListener('cart:updated', renderCart);

  signInButtons.forEach(button => {
    button.addEventListener('click', async () => {
      if (!client) {
        setStatus(authStatus, 'La connexion est indisponible. Vérifiez la configuration Supabase.', true);
        return;
      }
      signInButtons.forEach(item => { item.disabled = true; });
      setStatus(authStatus, '');
      try {
        const redirectTo = new URL('panier.html', location.href).href;
        const { error } = await window.signInWithOAuth({
          client,
          provider: button.dataset.authProvider,
          redirectTo
        });
        if (error) throw error;
      } catch (error) {
        setStatus(authStatus, error.message || 'La connexion a échoué.', true);
        signInButtons.forEach(item => { item.disabled = false; });
      }
    });
  });

  orderForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!client) {
      setStatus(orderStatus, 'La connexion à Supabase est indisponible. Rechargez la page.', true);
      return;
    }

    const buttonText = submitButton.textContent;
    submitButton.disabled = true;
    submitButton.textContent = 'Enregistrement…';
    setStatus(orderStatus, '');
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!userData.user || userData.user.id !== currentUser?.id) {
        throw new Error('Votre session a expiré. Reconnectez-vous pour commander.');
      }

      const items = getCart().map(line => ({
        id: line.id,
        quantity: Number(line.quantity)
      }));
      if (!items.length) throw new Error('Votre panier est vide.');

      const customer = Object.fromEntries(new FormData(orderForm));
      customer.phone = normalizeWhatsAppNumber(customer.phone);
      customer.postal = normalizePostalCode(customer.postal);
      customer.country = 'Canada';
      if (!hasValidWhatsAppNumber(customer.phone)) {
        throw new Error('Saisissez un numéro de téléphone valide au format international.');
      }
      if (!hasValidCanadianPostalCode(customer.postal)) {
        throw new Error('Saisissez un code postal canadien valide, par exemple J4K 2T5.');
      }
      const { data: reference, error } = await client.rpc('place_order', {
        p_customer: customer,
        p_items: items
      });
      if (error) throw error;
      if (typeof reference !== 'string' || !reference.trim()) {
        throw new Error('La commande a été enregistrée, mais aucun numéro de commande n’a été retourné.');
      }

      const orderTotal = getCart().reduce((sum, line) =>
        sum + Number(products.find(item => item.id === line.id)?.price || 0) * Number(line.quantity), deliveryFee);
      saveCart([]);
      document.querySelector('#confirmedOrderNumber').textContent = reference;
      const trackingLink = document.querySelector('#trackConfirmedOrder');
      trackingLink.href = `compte.html?reference=${encodeURIComponent(reference)}`;
      setStatus(orderStatus, '');
      orderPayment.innerHTML = '';
      successDialog.showModal();
      client.from('shop_settings').select('interac_email').eq('id', 1).single().then(({ data, error: settingsError }) => {
        if (settingsError) console.error('Chargement des modes de paiement :', settingsError);
        orderPayment.innerHTML = settingsError
          ? '<p>Choisissez votre mode de paiement dans « Suivre ma commande ».</p>'
          : paymentPanel({ reference, total: orderTotal, interacEmail: data.interac_email });
      });
      renderCart();
    } catch (error) {
      setStatus(orderStatus, error.message || 'Impossible d’enregistrer la commande.', true);
      renderCart();
    } finally {
      submitButton.textContent = buttonText;
    }
  });

  document.querySelector('#closeOrderSuccess').addEventListener('click', () => successDialog.close());
  successDialog.addEventListener('click', event => {
    if (event.target === successDialog) successDialog.close();
  });

  signInButtons.forEach(button => {
    if (!client) button.disabled = true;
  });

  if (!client) {
    setStatus(authStatus, 'La connexion Google sera disponible après la configuration de Supabase.', true);
    authPanel.hidden = false;
  } else {
    client.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => updateSession(session), 0);
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) {
        setStatus(authStatus, error.message, true);
        return;
      }
      updateSession(data.session);
    });
  }

  client?.from('shop_settings').select('delivery_fee').eq('id', 1).single().then(({ data, error }) => {
    if (error) {
      console.error('Chargement des frais de livraison :', error);
      deliveryLoadError = 'Les frais de livraison sont momentanément indisponibles. Rechargez la page pour commander.';
    } else {
      deliveryFee = Number(data.delivery_fee);
    }
    renderCart();
  });

  window.loadProducts().then(data => {
    products = data;
    productLoadError = '';
    renderCart();
  }).catch(error => {
    productLoadError = error.message || 'Erreur inconnue.';
    renderCart();
  });
});
