document.addEventListener('DOMContentLoaded', () => {
  const client = window.supabaseClient;
  const signedOutPanel = document.querySelector('#signedOutPanel');
  const signedInPanel = document.querySelector('#signedInPanel');
  const signInButtons = [...document.querySelectorAll('[data-auth-provider]')];
  const status = document.querySelector('#accountStatus');
  const setupNotice = document.querySelector('#accountSetup');
  const historyStatus = document.querySelector('#historyStatus');
  const historyBox = document.querySelector('#orderHistory');
  let activeUserId = '';
  let currentOrders = [];

  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const orderReference = order => {
    const number = Number(order.order_number);
    return Number.isSafeInteger(number) && number > 0
      ? `SF-${String(number).padStart(6, '0')}`
      : `SF-${String(order.id || '').slice(0, 8).toUpperCase()}`;
  };
  const money = value => new Intl.NumberFormat('fr-CA', {
    style: 'currency', currency: 'CAD'
  }).format(Number(value) || 0);
  const date = value => new Intl.DateTimeFormat('fr-CA', {
    dateStyle: 'medium', timeStyle: 'short'
  }).format(new Date(value));
  const hasValidWhatsAppNumber = value => /^\+[1-9]\d{7,14}$/.test(String(value || '').replace(/[\s()-]/g, ''));

  function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('is-error', isError);
  }

  function showSignedOut(message = '') {
    activeUserId = '';
    signedOutPanel.hidden = false;
    signedInPanel.hidden = true;
    setStatus(status, message, Boolean(message));
  }

  function renderConversationMessages(order, messages) {
    const conversation = messages.filter(message => message.order_id === order.id);
    return conversation.length ? conversation.map(message => `
      <article class="conversation-message ${message.sender_role === 'admin' ? 'admin' : 'customer'}">
        <header><strong>${message.sender_role === 'admin' ? 'Survival Food' : 'Vous'}</strong><time>${escape(date(message.created_at))}</time></header>
        <p>${escape(message.body).replace(/\n/g, '<br>')}</p>
      </article>
    `).join('') : '<p class="conversation-empty">Aucun message pour le moment.</p>';
  }

  function renderConversation(order, messages) {
    return `<section class="account-conversation">
      <h3>Conversation avec Survival Food</h3>
      <div class="account-conversation-messages">${renderConversationMessages(order, messages)}</div>
      <form class="account-order-reply" data-order-message-form data-order-id="${escape(order.id)}">
        <label>Votre message<textarea class="input" name="body" rows="3" maxlength="5000" required placeholder="Écrivez votre message…"></textarea></label>
        <button class="btn primary" type="submit">Envoyer</button>
        <p class="form-status" data-conversation-status role="status" aria-live="polite"></p>
      </form>
    </section>`;
  }

  function renderOrders(orders, messages) {
    currentOrders = orders;
    historyBox.innerHTML = orders.length ? orders.map(order => {
      const reference = orderReference(order);
      const items = (order.order_items || []).map(item =>
        `<li>${escape(item.product_name)} × ${Number(item.quantity)} — ${money(item.unit_price)}</li>`
      ).join('');
      return `<details class="account-order">
        <summary><span>Commande ${escape(reference)}</span><span>${money(order.total)}</span></summary>
        <p>${escape(date(order.created_at))} · ${escape(order.status)} · ${escape(order.payment_status)}</p>
        <p><a href="suivi.html?reference=${encodeURIComponent(reference)}">Suivre cette commande</a></p>
        <p>${escape(order.customer?.address || '')} · ${escape(order.customer?.city || '')} ${escape(order.customer?.postal || '')} · ${escape(order.customer?.country || '')}</p>
        <p>${escape(order.customer?.phone || '')} · ${escape(order.customer?.email || '')}</p>
        <ul>${items || '<li>Aucun article détaillé</li>'}</ul>
        ${renderConversation(order, messages)}
      </details>`;
    }).join('') : '<p>Vous n’avez pas encore passé de commande. <a href="produits.html">Découvrir le catalogue</a></p>';
  }

  async function showAccount(session) {
    const user = session?.user;
    if (!user) {
      showSignedOut();
      return;
    }
    if (activeUserId === user.id) return;
    activeUserId = user.id;
    signedOutPanel.hidden = true;
    signedInPanel.hidden = false;
    setStatus(historyStatus, 'Chargement de votre compte…');

    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('id,email,full_name,avatar_url,phone,whatsapp_opt_in,created_at')
      .eq('id', user.id)
      .single();
    if (profileError) {
      setStatus(historyStatus, profileError.message, true);
      return;
    }

    document.querySelector('#profileName').textContent = profile.full_name || user.user_metadata?.name || 'Client Survival Food';
    document.querySelector('#profileEmail').textContent = profile.email || user.email || '';
    document.querySelector('#profileFullName').value = profile.full_name || '';
    document.querySelector('#profilePhone').value = profile.phone || '';
    document.querySelector('#whatsappOptIn').checked = Boolean(profile.whatsapp_opt_in);
    const hasWhatsAppNumber = hasValidWhatsAppNumber(profile.phone);
    document.querySelector('.account-orders').hidden = !hasWhatsAppNumber;
    setStatus(document.querySelector('#phoneStatus'), hasWhatsAppNumber
      ? ''
      : 'Pour continuer, enregistrez votre numéro WhatsApp au format international (ex. +243…).');
    window.dispatchEvent(new CustomEvent('account:profile-loaded', {
      detail: { userId: user.id, avatarUrl: profile.avatar_url }
    }));
    const avatar = document.querySelector('#profileAvatar');
    if (profile.avatar_url && /^https:\/\//i.test(profile.avatar_url)) {
      avatar.src = profile.avatar_url;
      avatar.hidden = false;
    } else {
      avatar.hidden = true;
      avatar.removeAttribute('src');
    }

    if (!hasWhatsAppNumber) {
      setStatus(historyStatus, '');
      return;
    }

    const { data: orders, error: ordersError } = await client
      .from('orders')
      .select('*, order_items(*)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (ordersError) {
      setStatus(historyStatus, ordersError.message, true);
      return;
    }
    const ownedOrders = orders || [];
    let orderMessages = [];
    if (ownedOrders.length) {
      const { data: conversation, error: conversationError } = await client
        .from('order_messages')
        .select('*')
        .in('order_id', ownedOrders.map(order => order.id))
        .order('created_at');
      if (conversationError) {
        setStatus(historyStatus, conversationError.message, true);
        return;
      }
      orderMessages = conversation || [];
    }
    renderOrders(ownedOrders, orderMessages);
    setStatus(historyStatus, '');
  }

  if (!client) {
    signInButtons.forEach(button => { button.disabled = true; });
    setupNotice.hidden = false;
    setupNotice.textContent = 'La connexion Google et Apple sera disponible après la configuration de Supabase et des fournisseurs OAuth. Consultez le README.';
  }

  signInButtons.forEach(button => {
    button.addEventListener('click', async () => {
      if (!client) return;
      signInButtons.forEach(item => { item.disabled = true; });
      setStatus(status, '');
      try {
        const redirectTo = new URL('compte.html', location.href).href;
        const { error } = await window.signInWithOAuth({
          client,
          provider: button.dataset.authProvider,
          redirectTo
        });
        if (error) throw error;
      } catch (error) {
        setStatus(status, error.message || 'La connexion a échoué.', true);
        signInButtons.forEach(item => { item.disabled = false; });
      }
    });
  });

  document.querySelector('#signOut').addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    if (error) setStatus(historyStatus, error.message, true);
  });

  document.querySelector('#phoneForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const phoneStatus = document.querySelector('#phoneStatus');
    const button = form.querySelector('button[type="submit"]');
    const originalButtonText = button.textContent;
    button.disabled = true;
    button.textContent = 'Enregistrement…';
    setStatus(phoneStatus, '');

    try {
      if (!client) throw new Error('La connexion à Supabase est indisponible. Rechargez la page.');
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) {
        showSignedOut('Votre session a expiré. Reconnectez-vous avec Google ou Apple.');
        return;
      }

      const formData = new FormData(form);
      const phone = String(formData.get('phone') || '').replace(/[\s()-]/g, '');
      const fullName = String(formData.get('full_name') || '').trim();
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
        throw new Error('Saisissez un numéro WhatsApp international valide, avec le code du pays (ex. +243…).');
      }
      const { data: profile, error } = await client.from('profiles')
        .update({
          full_name: fullName,
          phone,
          whatsapp_opt_in: document.querySelector('#whatsappOptIn').checked
        })
        .eq('id', userData.user.id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!profile) throw new Error('Profil introuvable. Déconnectez-vous puis reconnectez-vous.');

      document.querySelector('#profileName').textContent = fullName || 'Client Survival Food';
      const params = new URLSearchParams(location.search);
      if (params.get('return') === 'panier') {
        location.replace(new URL('panier.html', location.href));
      } else if (params.get('return') === 'suivi') {
        const trackingUrl = new URL('suivi.html', location.href);
        const reference = params.get('reference');
        if (reference) trackingUrl.searchParams.set('reference', reference);
        location.replace(trackingUrl.href);
      } else {
        location.reload();
      }
    } catch (error) {
      setStatus(phoneStatus, error.message || 'Impossible d’enregistrer vos informations.', true);
    } finally {
      button.disabled = false;
      button.textContent = originalButtonText;
    }
  });

  historyBox.addEventListener('submit', async event => {
    const form = event.target.closest('[data-order-message-form]');
    if (!form) return;
    event.preventDefault();
    const orderId = form.dataset.orderId;
    const order = currentOrders.find(item => item.id === orderId);
    const body = String(new FormData(form).get('body') || '').trim();
    const button = form.querySelector('button[type="submit"]');
    const messageStatus = form.querySelector('[data-conversation-status]');
    if (!order || !activeUserId || !body) return;
    button.disabled = true;
    setStatus(messageStatus, '');
    let messageSaved = false;
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!userData.user || userData.user.id !== activeUserId) {
        throw new Error('Votre session a expiré. Reconnectez-vous pour envoyer un message.');
      }
      const { error } = await client.from('order_messages').insert({
        order_id: orderId,
        sender_id: userData.user.id,
        sender_role: 'customer',
        body
      });
      if (error) throw error;
      messageSaved = true;
      form.reset();
      const { data: conversation, error: conversationError } = await client
        .from('order_messages').select('*').eq('order_id', orderId).order('created_at');
      if (conversationError) {
        setStatus(messageStatus, `Message envoyé, mais l’actualisation a échoué : ${conversationError.message}`, true);
        return;
      }
      const messageContainer = form.closest('.account-conversation').querySelector('.account-conversation-messages');
      messageContainer.innerHTML = renderConversationMessages(order, conversation || []);
      messageContainer.scrollTop = messageContainer.scrollHeight;
      setStatus(messageStatus, 'Message envoyé.');
    } catch (error) {
      const message = error.message || 'erreur inconnue';
      setStatus(messageStatus, messageSaved
        ? `Message envoyé, mais l’actualisation a échoué : ${message}`
        : `Impossible d’envoyer le message : ${message}`, true);
    } finally {
      button.disabled = false;
    }
  });

  if (client) {
    client.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        if (session) showAccount(session);
        else showSignedOut();
      }, 0);
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) showSignedOut(error.message);
      else if (data.session) showAccount(data.session);
    });
  }
});
