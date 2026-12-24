document.addEventListener('DOMContentLoaded', () => {
  const client = window.supabaseClient;
  const signedOutPanel = document.querySelector('#signedOutPanel');
  const signedInPanel = document.querySelector('#signedInPanel');
  const signInButtons = [...document.querySelectorAll('[data-auth-provider]')];
  const authModeButtons = [...document.querySelectorAll('[data-auth-mode]')];
  const emailAuthForm = document.querySelector('#emailAuthForm');
  const signupFields = emailAuthForm.querySelector('[data-signup-fields]');
  const emailAuthSubmit = document.querySelector('#emailAuthSubmit');
  const forgotPasswordButton = document.querySelector('#forgotPassword');
  const passwordRecoveryPanel = document.querySelector('#passwordRecoveryPanel');
  const passwordRecoveryForm = document.querySelector('#passwordRecoveryForm');
  const passwordRecoveryStatus = document.querySelector('#passwordRecoveryStatus');
  const profileForm = document.querySelector('#profileForm');
  const status = document.querySelector('#accountStatus');
  const setupNotice = document.querySelector('#accountSetup');
  const historyStatus = document.querySelector('#historyStatus');
  const historyBox = document.querySelector('#orderHistory');
  let activeUserId = '';
  let currentOrders = [];
  let currentMessages = [];
  let interacEmail = '';
  let savedProfile = null;
  let passwordRecovery = new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery'
    || new URLSearchParams(location.search).get('recovery') === '1'
    || window.nativeAuthRecoveryRequested === true;

  window.addEventListener('native-auth:password-recovery', () => {
    passwordRecovery = true;
    showPasswordRecovery();
  });

  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const orderReference = order => {
    const number = Number(order.order_number);
    const prefix = order.reference_prefix || 'SF';
    return Number.isSafeInteger(number) && number > 0
      ? `${prefix}-${String(number).padStart(6, '0')}`
      : `${prefix}-${String(order.id || '').slice(0, 8).toUpperCase()}`;
  };
  const money = value => new Intl.NumberFormat('fr-CA', {
    style: 'currency', currency: 'CAD'
  }).format(Number(value) || 0);
  const date = value => new Intl.DateTimeFormat('fr-CA', {
    dateStyle: 'medium', timeStyle: 'short'
  }).format(new Date(value));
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

  function getAccountRedirectUrl() {
    if (window.Capacitor?.isNativePlatform()) return window.getAuthRedirectUrl('compte.html');
    const redirectUrl = new URL('compte.html', location.href);
    const currentParams = new URLSearchParams(location.search);
    ['return', 'return_to', 'reference'].forEach(key => {
      if (currentParams.has(key)) redirectUrl.searchParams.set(key, currentParams.get(key));
    });
    return redirectUrl.href;
  }

  function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('is-error', isError);
  }

  function showSignedOut(message = '') {
    activeUserId = '';
    passwordRecoveryPanel.hidden = true;
    signedOutPanel.hidden = false;
    signedInPanel.hidden = true;
    if (!message) {
      const authReason = new URLSearchParams(location.search).get('auth');
      if (authReason === 'required') message = 'Connectez-vous ou créez un compte pour continuer.';
      else if (authReason === 'error') message = 'Impossible de vérifier votre session. Réessayez de vous connecter.';
    }
    setStatus(status, message, Boolean(message));
  }

  function showPasswordRecovery() {
    activeUserId = '';
    signedOutPanel.hidden = true;
    signedInPanel.hidden = true;
    passwordRecoveryPanel.hidden = false;
  }

  function setAuthMode(mode) {
    const isSignup = mode === 'signup';
    authModeButtons.forEach(button => {
      const active = button.dataset.authMode === mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    signupFields.hidden = !isSignup;
    signupFields.querySelectorAll('[data-required-signup]').forEach(field => {
      field.required = isSignup;
    });
    emailAuthSubmit.textContent = isSignup ? 'Créer mon compte' : 'Se connecter';
    emailAuthForm.querySelector('[name="password"]').autocomplete = isSignup ? 'new-password' : 'current-password';
    document.querySelectorAll('[data-provider-label]').forEach(label => {
      label.textContent = `${isSignup ? 'Créer un compte' : 'Continuer'} avec Google`;
    });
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

  function renderOrder(order, messages) {
    const steps = ['En attente', 'En préparation', 'Expédiée', 'Livrée'];
    const stepIndex = steps.indexOf(order.status);
    const reference = orderReference(order);
    const customer = order.customer || {};
    const items = (order.order_items || []).map(item => `
      <li><span>${escape(item.product_name)} × ${Number(item.quantity)}</span><strong>${money(Number(item.unit_price) * Number(item.quantity))}</strong></li>
    `).join('');
    const address = [
      customer.address,
      [customer.city, customer.province, customer.postal].filter(Boolean).join(' '),
      customer.country
    ].filter(Boolean).join(', ');
    return `<article class="account-order" id="${escape(reference)}">
      <header class="tracking-order-header">
        <div><h3>Commande ${escape(reference)}</h3><p>Passée le ${escape(date(order.created_at))}</p></div>
        <span class="tracking-status-badge">${escape(order.status)}</span>
      </header>
      ${order.status === 'Annulée'
        ? '<p class="tracking-cancelled">Cette commande a été annulée. Contactez-nous si vous avez des questions.</p>'
        : `<ol class="tracking-timeline" aria-label="Étapes de la commande">${steps.map((step, index) => `
            <li class="${stepIndex >= index ? 'is-complete' : ''} ${stepIndex === index ? 'is-current' : ''}" ${stepIndex === index ? 'aria-current="step"' : ''}><span class="tracking-timeline-marker" aria-hidden="true"></span><span>${step}</span></li>`).join('')}
          </ol>`}
      ${order.payment_status === 'À payer' && order.status !== 'Annulée'
        ? paymentPanel({ reference, total: order.total, method: order.payment_method, interacEmail }) : ''}
      <details>
        <summary><span>Articles, livraison et messages</span><strong>${money(order.total)}</strong></summary>
        <ul class="tracking-item-list">${items || '<li>Aucun article détaillé</li>'}</ul>
        <p>Livraison : ${money(order.delivery_fee)} (${escape(address || 'adresse non renseignée')})</p>
        <p>Paiement : ${escape([order.payment_status || 'En attente', order.payment_method].filter(Boolean).join(', '))}</p>
        ${renderConversation(order, messages)}
      </details>
      ${order.status === 'En attente' && order.payment_status === 'À payer'
        ? `<button class="btn outline" type="button" data-order-action="cancel" data-order-id="${escape(order.id)}">Annuler la commande</button>`
        : order.status === 'Annulée'
          ? `<button class="btn outline" type="button" data-order-action="hide" data-order-id="${escape(order.id)}">Supprimer de ma liste</button>`
          : ['En attente', 'En préparation'].includes(order.status)
            ? '<p class="account-order-note">Pour annuler cette commande, écrivez-nous dans ses messages.</p>' : ''}
    </article>`;
  }

  function renderOrders(orders, messages) {
    currentOrders = orders;
    currentMessages = messages;
    if (!orders.length) {
      historyBox.innerHTML = '<p>Vous n’avez pas encore passé de commande. <a href="produits.html">Découvrir le catalogue</a></p>';
      return;
    }
    const isClosed = order => ['Livrée', 'Annulée'].includes(order.status);
    const closedOrders = orders.filter(isClosed);
    const activeOrders = orders.filter(order => !isClosed(order));
    const render = list => list.map(order => renderOrder(order, messages)).join('');
    historyBox.innerHTML = `${render(activeOrders) || '<p>Aucune commande en cours.</p>'}${closedOrders.length ? `
      <button class="btn outline" id="toggleClosedOrders" type="button" aria-expanded="false" aria-controls="closedOrders" data-count="${closedOrders.length}"></button>
      <div id="closedOrders" hidden>${render(closedOrders)}</div>` : ''}`;
    showClosedOrders(false);

    // Arrivée depuis un lien de suivi : montrer la commande demandée
    const reference = new URLSearchParams(location.search).get('reference');
    const target = (reference && document.getElementById(reference.trim().toUpperCase()))
      || (location.hash === '#commandes' && document.querySelector('#commandes'));
    if (!target) return;
    if (target.closest('#closedOrders')) showClosedOrders(true);
    target.scrollIntoView({ block: 'start' });
  }

  function showClosedOrders(open) {
    const button = document.querySelector('#toggleClosedOrders');
    if (!button) return;
    document.querySelector('#closedOrders').hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open
      ? 'Masquer les commandes terminées'
      : `Afficher les commandes livrées ou annulées (${button.dataset.count})`;
  }

  function renderProfile(profile) {
    const form = profileForm.elements;
    ['full_name', 'phone', 'address', 'city', 'province', 'postal_code'].forEach(field => {
      form[field].value = profile[field] || '';
    });
    form.whatsapp_opt_in.checked = Boolean(profile.whatsapp_opt_in);
    document.querySelector('#profileDetails').innerHTML = [
      ['Numéro WhatsApp', profile.phone],
      ['Adresse', profile.address],
      ['Ville', profile.city],
      ['Province ou territoire', profile.province && form.province.selectedOptions[0]?.textContent],
      ['Code postal', profile.postal_code],
      ['Mises à jour sur WhatsApp', profile.whatsapp_opt_in ? 'Acceptées' : 'Non acceptées']
    ].map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value || 'À compléter')}</dd></div>`).join('');
  }

  function setProfileEditing(editing) {
    document.querySelector('#profileView').hidden = editing;
    profileForm.hidden = !editing;
    if (editing) profileForm.elements.full_name.focus();
  }

  function getReturnDestination() {
    const params = new URLSearchParams(location.search);
    let target = null;
    if (params.get('return') === 'panier') {
      target = new URL('panier.html', location.href);
    } else if (params.has('return_to')) {
      try {
        target = new URL(params.get('return_to'), location.href);
      } catch {
        return null;
      }
    }
    if (!target || target.origin !== location.origin
      || target.pathname.endsWith('/compte.html')
      || target.pathname.includes('/admin/')) return null;
    return target;
  }

  function returnAfterSignIn(profileComplete) {
    const destination = getReturnDestination();
    if (!destination) return false;
    const destinationPage = destination.pathname.split('/').pop();
    if (!profileComplete && ['panier.html', 'commande.html'].includes(destinationPage)) return false;
    location.replace(destination.href);
    return true;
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
      .select('id,email,full_name,avatar_url,phone,whatsapp_opt_in,address,city,province,postal_code,country,created_at')
      .eq('id', user.id)
      .single();
    if (profileError) {
      setStatus(historyStatus, profileError.message, true);
      return;
    }

    document.querySelector('#profileName').textContent = profile.full_name || user.user_metadata?.name || 'Client Survival Food';
    document.querySelector('#profileEmail').textContent = profile.email || user.email || '';
    savedProfile = profile;
    renderProfile(profile);
    setProfileEditing(false);
    document.querySelector('#editProfile').disabled = false;
    const profileComplete = Boolean(
      profile.full_name?.trim()
      && hasValidWhatsAppNumber(profile.phone)
      && profile.address?.trim()
      && profile.city?.trim()
      && profile.province?.trim()
      && hasValidCanadianPostalCode(profile.postal_code)
      && profile.country === 'Canada'
    );
    document.querySelector('#profileIncomplete').hidden = profileComplete;
    window.dispatchEvent(new CustomEvent('account:profile-loaded', {
      detail: { userId: user.id, avatarUrl: profile.avatar_url }
    }));
    const avatar = document.querySelector('#profileAvatar');
    const avatarUrl = profile.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture || '';
    if (/^https:\/\//i.test(avatarUrl)) {
      avatar.src = avatarUrl;
      avatar.hidden = false;
    } else {
      avatar.hidden = true;
      avatar.removeAttribute('src');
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
    const ownedOrders = (orders || []).filter(order => !(order.hidden_by_customer && order.status === 'Annulée'));
    const { data: settings, error: settingsError } = await client.from('shop_settings').select('interac_email').eq('id', 1).single();
    if (settingsError) console.error('Chargement des modes de paiement :', settingsError);
    interacEmail = settings?.interac_email || '';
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
    returnAfterSignIn(profileComplete);
  }

  if (!client) {
    signInButtons.forEach(button => { button.disabled = true; });
    authModeButtons.forEach(button => { button.disabled = true; });
    emailAuthSubmit.disabled = true;
    forgotPasswordButton.disabled = true;
    setupNotice.hidden = false;
    setupNotice.textContent = 'La création de compte et la connexion seront disponibles après la configuration de Supabase. Consultez le README.';
  }

  let authMode = 'signin';
  authModeButtons.forEach(button => {
    button.addEventListener('click', () => {
      authMode = button.dataset.authMode;
      setAuthMode(authMode);
      setStatus(status, '');
    });
  });
  setAuthMode(authMode);

  signInButtons.forEach(button => {
    button.addEventListener('click', async () => {
      if (!client) return;
      signInButtons.forEach(item => { item.disabled = true; });
      setStatus(status, '');
      try {
        const redirectTo = getAccountRedirectUrl();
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

  emailAuthForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!client) {
      setStatus(status, 'La connexion à Supabase est indisponible. Rechargez la page.', true);
      return;
    }

    const formData = new FormData(emailAuthForm);
    const email = String(formData.get('email') || '').trim();
    const password = String(formData.get('password') || '');
    const buttonText = emailAuthSubmit.textContent;
    emailAuthSubmit.disabled = true;
    emailAuthSubmit.textContent = authMode === 'signup' ? 'Création…' : 'Connexion…';
    setStatus(status, '');

    try {
      if (authMode === 'signup') {
        const fullName = String(formData.get('full_name') || '').trim();
        const phone = normalizeWhatsAppNumber(formData.get('phone'));
        const postalCode = normalizePostalCode(formData.get('postal_code'));
        const address = String(formData.get('address') || '').trim();
        const city = String(formData.get('city') || '').trim();
        const province = String(formData.get('province') || '');
        if (!fullName) throw new Error('Saisissez votre nom complet.');
        if (!address || !city || !province) {
          throw new Error('Remplissez votre adresse, votre ville et votre province.');
        }
        if (!hasValidWhatsAppNumber(phone)) {
          throw new Error('Saisissez un numéro WhatsApp au format international, par exemple +1 450 555 0123.');
        }
        if (!hasValidCanadianPostalCode(postalCode)) {
          throw new Error('Saisissez un code postal canadien valide, par exemple J4K 2T5.');
        }

        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.getAuthRedirectUrl('compte.html'),
            data: {
              full_name: fullName,
              phone,
              address,
              city,
              province,
              postal_code: postalCode,
              country: 'Canada'
            }
          }
        });
        if (error) throw error;
        if (data.session) {
          setStatus(status, 'Votre compte est créé.');
        } else {
          setStatus(status, 'Si cette adresse peut être inscrite, un courriel de confirmation vous sera envoyé. Si vous avez déjà un compte, choisissez Se connecter.');
        }
      } else {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (error) {
      setStatus(status, error.message || 'Impossible de traiter votre demande.', true);
    } finally {
      emailAuthSubmit.disabled = false;
      emailAuthSubmit.textContent = buttonText;
    }
  });

  forgotPasswordButton.addEventListener('click', async () => {
    const email = String(emailAuthForm.elements.email.value || '').trim();
    if (!client) {
      setStatus(status, 'La connexion à Supabase est indisponible. Rechargez la page.', true);
      return;
    }
    if (!email) {
      setStatus(status, 'Saisissez votre courriel pour recevoir un lien de réinitialisation.', true);
      emailAuthForm.elements.email.focus();
      return;
    }

    forgotPasswordButton.disabled = true;
    setStatus(status, '');
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: getAccountRedirectUrl()
      });
      if (error) throw error;
      setStatus(status, 'Si un compte correspond à ce courriel, un lien de réinitialisation sera envoyé.');
    } catch (error) {
      setStatus(status, error.message || 'Impossible d’envoyer le lien de réinitialisation.', true);
    } finally {
      forgotPasswordButton.disabled = false;
    }
  });

  passwordRecoveryForm.addEventListener('submit', async event => {
    event.preventDefault();
    const password = String(new FormData(passwordRecoveryForm).get('password') || '');
    const button = passwordRecoveryForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(passwordRecoveryStatus, '');
    try {
      const { data, error } = await client.auth.updateUser({ password });
      if (error) throw error;
      if (!data.user) throw new Error('Supabase n’a pas confirmé le changement de mot de passe.');
      passwordRecovery = false;
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete('recovery');
      history.replaceState(null, '', `${cleanUrl.pathname}${cleanUrl.search}`);
      passwordRecoveryPanel.hidden = true;
      await showAccount({ user: data.user });
      setStatus(historyStatus, 'Mot de passe mis à jour.');
    } catch (error) {
      setStatus(passwordRecoveryStatus, error.message || 'Impossible de modifier le mot de passe.', true);
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector('#signOut').addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    if (error) setStatus(historyStatus, error.message, true);
  });

  document.querySelector('#editProfile').addEventListener('click', () => setProfileEditing(true));
  document.querySelector('#cancelProfile').addEventListener('click', () => {
    renderProfile(savedProfile);
    setStatus(document.querySelector('#phoneStatus'), '');
    setProfileEditing(false);
    document.querySelector('#editProfile').focus();
  });

  historyBox.addEventListener('click', event => {
    const button = event.target.closest('#toggleClosedOrders');
    if (button) showClosedOrders(button.getAttribute('aria-expanded') !== 'true');
  });

  historyBox.addEventListener('click', async event => {
    const button = event.target.closest('[data-order-action]');
    if (!button) return;
    const order = currentOrders.find(item => item.id === button.dataset.orderId);
    const cancelling = button.dataset.orderAction === 'cancel';
    if (!window.confirm(cancelling
      ? `Annuler la commande ${orderReference(order)} ? Si vous avez déjà envoyé un virement, écrivez-nous plutôt dans ses messages.`
      : `Supprimer la commande ${orderReference(order)} de votre liste ? Vous ne la verrez plus.`)) return;
    button.disabled = true;
    setStatus(historyStatus, '');
    try {
      const { error } = await client.rpc(cancelling ? 'cancel_my_order' : 'hide_my_order', { p_order_id: order.id });
      if (error) throw error;
      if (cancelling) order.status = 'Annulée';
      renderOrders(cancelling ? currentOrders : currentOrders.filter(item => item !== order), currentMessages);
      showClosedOrders(true);
      setStatus(historyStatus, `Commande ${orderReference(order)} ${cancelling ? 'annulée' : 'supprimée de votre liste'}.`);
      document.querySelector('#toggleClosedOrders')?.focus();
    } catch (error) {
      button.disabled = false;
      setStatus(historyStatus, error.message || 'Impossible de modifier la commande. Réessayez.', true);
    }
    historyStatus.scrollIntoView({ block: 'center' });
  });

  profileForm.addEventListener('submit', async event => {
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
        showSignedOut('Votre session a expiré. Reconnectez-vous.');
        return;
      }

      const formData = new FormData(form);
      const phone = normalizeWhatsAppNumber(formData.get('phone'));
      const fullName = String(formData.get('full_name') || '').trim();
      const address = String(formData.get('address') || '').trim();
      const city = String(formData.get('city') || '').trim();
      const province = String(formData.get('province') || '');
      const postalCode = normalizePostalCode(formData.get('postal_code'));
      if (!fullName || !address || !city || !province) {
        throw new Error('Remplissez votre nom complet et tous les champs de votre adresse.');
      }
      if (!hasValidWhatsAppNumber(phone)) {
        throw new Error('Saisissez un numéro WhatsApp au format international, par exemple +1 450 555 0123.');
      }
      if (!hasValidCanadianPostalCode(postalCode)) {
        throw new Error('Saisissez un code postal canadien valide, par exemple J4K 2T5.');
      }
      const { data: profile, error } = await client.from('profiles')
        .update({
          full_name: fullName,
          phone,
          address,
          city,
          province,
          postal_code: postalCode,
          country: 'Canada',
          whatsapp_opt_in: document.querySelector('#whatsappOptIn').checked
        })
        .eq('id', userData.user.id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!profile) throw new Error('Profil introuvable. Déconnectez-vous puis reconnectez-vous.');

      document.querySelector('#profileName').textContent = fullName || 'Client Survival Food';
      if (!returnAfterSignIn(true)) location.reload();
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
      currentMessages = [...currentMessages.filter(message => message.order_id !== orderId), ...(conversation || [])];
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
    client.auth.onAuthStateChange((event, session) => {
      window.setTimeout(() => {
        if (event === 'PASSWORD_RECOVERY') passwordRecovery = true;
        if (passwordRecovery) showPasswordRecovery();
        else if (session) showAccount(session);
        else showSignedOut();
      }, 0);
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) showSignedOut(error.message);
      else if (passwordRecovery) showPasswordRecovery();
      else if (data.session) showAccount(data.session);
    });
  }
});
