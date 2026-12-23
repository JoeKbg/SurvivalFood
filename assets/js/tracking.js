document.addEventListener('DOMContentLoaded', () => {
  const client = window.supabaseClient;
  const searchForm = document.querySelector('#trackingSearchForm');
  const referenceInput = document.querySelector('#trackingReference');
  const status = document.querySelector('#trackingStatus');
  const authPanel = document.querySelector('#trackingAuthPanel');
  const details = document.querySelector('#trackingDetails');
  const signInButtons = [...document.querySelectorAll('[data-auth-provider]')];
  const query = new URLSearchParams(location.search);
  let currentUser = null;
  let currentReference = query.get('reference') || '';

  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const money = value => new Intl.NumberFormat('fr-CA', {
    style: 'currency',
    currency: 'CAD'
  }).format(Number(value) || 0);
  const date = value => new Intl.DateTimeFormat('fr-CA', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
  const hasValidWhatsAppNumber = value => /^\+[1-9]\d{7,14}$/.test(String(value || '').replace(/[\s()-]/g, ''));
  const hasValidCanadianPostalCode = value =>
    /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z] ?\d[ABCEGHJ-NPRSTV-Z]\d$/i.test(String(value || '').trim());

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function orderReference(order) {
    const number = Number(order.order_number);
    const prefix = order.reference_prefix || 'SF';
    return Number.isSafeInteger(number) && number > 0
      ? `${prefix}-${String(number).padStart(6, '0')}`
      : `${prefix}-${String(order.id || '').slice(0, 8).toUpperCase()}`;
  }

  function renderOrder(order) {
    const steps = ['En attente', 'En préparation', 'Expédiée', 'Livrée'];
    const stepIndex = steps.indexOf(order.status);
    const items = (order.order_items || []).map(item => `
      <li><span>${escape(item.product_name)} × ${Number(item.quantity)}</span><strong>${money(Number(item.unit_price) * Number(item.quantity))}</strong></li>
    `).join('');
    const customer = order.customer || {};
    const address = [
      customer.address,
      [customer.city, customer.province, customer.postal].filter(Boolean).join(' '),
      customer.country
    ].filter(Boolean).join(', ');

    details.innerHTML = `
      <header class="tracking-order-header">
        <div><p class="kicker">Numéro de commande</p><h2>${escape(orderReference(order))}</h2></div>
        <span class="tracking-status-badge">${escape(order.status)}</span>
      </header>
      <p class="tracking-created">Passée le ${escape(date(order.created_at))}</p>
      ${order.status === 'Annulée'
        ? '<p class="tracking-cancelled">Cette commande a été annulée. Contactez-nous si vous avez des questions.</p>'
        : `<ol class="tracking-timeline" aria-label="Étapes de la commande">
            ${steps.map((step, index) => `<li class="${stepIndex >= index ? 'is-complete' : ''} ${stepIndex === index ? 'is-current' : ''}" ${stepIndex === index ? 'aria-current="step"' : ''}>
              <span class="tracking-timeline-marker" aria-hidden="true"></span><span>${step}</span>
            </li>`).join('')}
          </ol>`}
      <section class="tracking-order-section">
        <h3>Articles commandés</h3>
        <ul class="tracking-item-list">${items || '<li>Aucun article détaillé</li>'}</ul>
        <p>Livraison : ${money(order.delivery_fee)}</p>
        <p class="tracking-total"><span>Total</span><strong>${money(order.total)}</strong></p>
        <p class="tracking-payment">Paiement : ${escape(order.payment_status || 'En attente')}</p>
      </section>
      <section class="tracking-order-section">
        <h3>Livraison</h3>
        <p>${escape([customer.firstName, customer.lastName].filter(Boolean).join(' '))}</p>
        <p>${escape(address || 'Adresse non renseignée')}</p>
        <p>${escape(customer.phone || '')}</p>
        <p>${escape(customer.email || '')}</p>
      </section>
    `;
    details.hidden = false;
  }

  async function findOrder() {
    details.hidden = true;
    authPanel.hidden = true;
    if (!currentReference.trim()) {
      setStatus('Saisissez le numéro de commande reçu après votre achat.');
      return;
    }
    if (!currentUser) {
      authPanel.hidden = false;
      setStatus('Connectez-vous avec le compte utilisé pour cette commande afin de consulter son suivi.');
      return;
    }

    try {
      const { data: profile, error } = await client.from('profiles')
        .select('full_name,phone,address,city,province,postal_code,country')
        .eq('id', currentUser.id)
        .maybeSingle();
      if (error) throw error;
      if (
        !profile?.full_name?.trim()
        || !hasValidWhatsAppNumber(profile.phone)
        || !profile.address?.trim()
        || !profile.city?.trim()
        || !profile.province?.trim()
        || !hasValidCanadianPostalCode(profile.postal_code)
        || profile.country !== 'Canada'
      ) {
        const accountUrl = new URL('compte.html', location.href);
        accountUrl.searchParams.set('return', 'suivi');
        if (currentReference) accountUrl.searchParams.set('reference', currentReference);
        location.replace(accountUrl.href);
        return;
      }
    } catch (error) {
      setStatus(`Impossible de vérifier votre profil : ${error.message}`, true);
      return;
    }

    const input = currentReference.trim();
    const match = /^SF(?:-CA)?-(\d+)$/i.exec(input);
    if (!match || !Number.isSafeInteger(Number(match[1]))) {
      setStatus('Le numéro doit être au format SF-CA-000001 ou SF-000001.', true);
      return;
    }

    let orderQuery = client
      .from('orders')
      .select('id,user_id,order_number,reference_prefix,status,payment_status,delivery_fee,total,created_at,customer,order_items(*)');
    orderQuery = orderQuery.eq('order_number', Number(match[1]));

    setStatus('Recherche de votre commande…');
    try {
      const { data: order, error } = await orderQuery.maybeSingle();
      if (error) throw error;
      if (!order || order.user_id !== currentUser.id) {
        setStatus('Commande introuvable pour ce compte. Vérifiez le numéro et le compte utilisé.', true);
        return;
      }
      renderOrder(order);
      setStatus('');
    } catch (error) {
      setStatus(`Impossible de charger le suivi : ${error.message}`, true);
    }
  }

  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    currentReference = String(new FormData(searchForm).get('reference') || '').trim();
    query.set('reference', currentReference);
    history.replaceState(null, '', `${location.pathname}?${query.toString()}`);
    findOrder();
  });

  signInButtons.forEach(button => {
    button.addEventListener('click', async () => {
      if (!client) {
        setStatus('La connexion est indisponible. Vérifiez la configuration Supabase.', true);
        return;
      }
      signInButtons.forEach(item => { item.disabled = true; });
      setStatus('');
      try {
        const { error } = await window.signInWithOAuth({
          client,
          provider: button.dataset.authProvider,
          redirectTo: location.href
        });
        if (error) throw error;
      } catch (error) {
        setStatus(error.message || 'La connexion a échoué.', true);
        signInButtons.forEach(item => { item.disabled = false; });
      }
    });
  });

  referenceInput.value = currentReference;
  if (!client) {
    authPanel.hidden = false;
    signInButtons.forEach(button => { button.disabled = true; });
    setStatus('La connexion Google et Apple sera disponible après la configuration de Supabase.', true);
  } else {
    client.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        currentUser = session?.user || null;
        if (!currentUser) details.hidden = true;
        findOrder();
      }, 0);
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) {
        setStatus(error.message, true);
        return;
      }
      currentUser = data.session?.user || null;
      findOrder();
    });
  }
});
