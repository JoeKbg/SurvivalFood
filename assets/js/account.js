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
  const messageInbox = document.querySelector('#accountMessages');
  const messageInboxStatus = document.querySelector('#messageInboxStatus');
  let activeUserId = '';
  let currentOrders = [];
  let inboxChannel = null;
  let inboxRefreshTimer = 0;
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
    if (inboxChannel) {
      client?.removeChannel(inboxChannel);
      inboxChannel = null;
    }
    passwordRecoveryPanel.hidden = true;
    signedOutPanel.hidden = false;
    signedInPanel.hidden = true;
    if (!message) {
      const authReason = new URLSearchParams(location.search).get('auth');
      if (authReason === 'required') message = 'Connectez-vous pour accéder à Survival Food.';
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
      const provider = label.closest('[data-auth-provider]').dataset.authProvider;
      const providerName = provider === 'apple' ? 'Apple / iCloud' : 'Google';
      label.textContent = `${isSignup ? 'Créer un compte' : 'Continuer'} avec ${providerName}`;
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

  function renderOrders(orders, messages) {
    currentOrders = orders;
    const renderOrder = order => {
      const reference = orderReference(order);
      const items = (order.order_items || []).map(item =>
        `<li>${escape(item.product_name)} × ${Number(item.quantity)} — ${money(item.unit_price)}</li>`
      ).join('');
      const shippingAddress = [
        order.customer?.address,
        [order.customer?.city, order.customer?.province, order.customer?.postal].filter(Boolean).join(' '),
        order.customer?.country
      ].filter(Boolean).join(', ');
      return `<details class="account-order">
        <summary><span>Commande ${escape(reference)}</span><span>${money(order.total)}</span></summary>
        <p>${escape(date(order.created_at))} · ${escape(order.status)} · ${escape(order.payment_status)}</p>
        <p><a href="suivi.html?reference=${encodeURIComponent(reference)}">Suivre cette commande</a></p>
        <p>${escape(shippingAddress)}</p>
        <p>${escape(order.customer?.phone || '')} · ${escape(order.customer?.email || '')}</p>
        <ul>${items || '<li>Aucun article détaillé</li>'}</ul>
        ${renderConversation(order, messages)}
      </details>`;
    };
    if (!orders.length) {
      historyBox.innerHTML = '<p>Vous n’avez pas encore passé de commande. <a href="produits.html">Découvrir le catalogue</a></p>';
      return;
    }
    const completedOrders = orders.filter(order => ['Livrée', 'Annulée'].includes(order.status));
    const activeOrders = orders.filter(order => !['Livrée', 'Annulée'].includes(order.status));
    historyBox.innerHTML = [
      activeOrders.length
        ? `<section class="account-order-group"><h3>Commandes en cours ou en attente</h3>${activeOrders.map(renderOrder).join('')}</section>`
        : '',
      completedOrders.length
        ? `<section class="account-order-group"><h3>Historique des commandes</h3>${completedOrders.map(renderOrder).join('')}</section>`
        : ''
    ].filter(Boolean).join('');
  }

  function renderMessageInbox(messages, replies) {
    if (!messages.length) {
      messageInbox.innerHTML = '<p>Aucun message pour le moment. <a href="contact.html">Écrivez-nous</a> pour contacter notre équipe.</p>';
      return;
    }
    const repliesByMessage = new Map();
    replies.forEach(reply => {
      const thread = repliesByMessage.get(String(reply.message_id)) || [];
      thread.push(reply);
      repliesByMessage.set(String(reply.message_id), thread);
    });
    messageInbox.innerHTML = messages.map(message => {
      const threadReplies = repliesByMessage.get(String(message.id)) || [];
      const originalRole = message.direction === 'outbound' ? 'admin' : 'customer';
      const originalName = originalRole === 'admin' ? 'Survival Food' : 'Vous';
      const original = `<article class="conversation-message ${originalRole}">
        <header><strong>${originalName}</strong><time>${escape(date(message.created_at))}</time></header>
        <p>${escape(message.body).replace(/\n/g, '<br>')}</p>
      </article>`;
      const replyMarkup = threadReplies.map(reply => `<article class="conversation-message admin">
        <header><strong>Survival Food</strong><time>${escape(date(reply.created_at))}</time></header>
        <p>${escape(reply.body).replace(/\n/g, '<br>')}</p>
      </article>`).join('');
      const state = threadReplies.length ? 'Réponse reçue' : 'En attente de réponse';
      return `<article class="account-message-thread">
        <header class="account-message-heading"><div><h3>${escape(message.subject || 'Message au service client')}</h3>
          <time>${escape(date(message.created_at))}</time></div><span class="account-message-state">${state}</span></header>
        <div class="account-conversation-messages">${original}${replyMarkup || '<p class="conversation-empty">Notre équipe vous répondra ici.</p>'}</div>
      </article>`;
    }).join('');
  }

  async function loadMessageInbox(userId) {
    const { data: messages, error: messagesError } = await client.from('messages')
      .select('id,name,email,subject,body,direction,created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (messagesError) throw messagesError;
    const messageIds = (messages || []).map(message => message.id);
    let replies = [];
    if (messageIds.length) {
      const { data, error } = await client.from('admin_message_replies')
        .select('id,message_id,body,created_at')
        .in('message_id', messageIds)
        .order('created_at');
      if (error) throw error;
      replies = data || [];
    }
    renderMessageInbox(messages || [], replies);
  }

  function subscribeToMessageInbox(userId) {
    if (inboxChannel) client.removeChannel(inboxChannel);
    inboxChannel = client.channel(`customer-inbox:${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'messages',
        filter: `user_id=eq.${userId}`
      }, refreshMessageInbox)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'admin_message_replies'
      }, refreshMessageInbox)
      .subscribe(state => {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          setStatus(messageInboxStatus, 'La messagerie instantanée est indisponible. Rechargez la page pour actualiser.', true);
        }
      });
  }

  function refreshMessageInbox() {
    window.clearTimeout(inboxRefreshTimer);
    inboxRefreshTimer = window.setTimeout(() => {
      if (!activeUserId) return;
      loadMessageInbox(activeUserId).catch(error => {
        setStatus(messageInboxStatus, error.message || 'Impossible d’actualiser vos messages.', true);
      });
    }, 250);
  }

  function getReturnDestination() {
    const params = new URLSearchParams(location.search);
    let target = null;
    if (params.get('return') === 'panier') {
      target = new URL('panier.html', location.href);
    } else if (params.get('return') === 'suivi') {
      target = new URL('suivi.html', location.href);
      const reference = params.get('reference');
      if (reference) target.searchParams.set('reference', reference);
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
    if (!profileComplete && ['panier.html', 'suivi.html', 'commande.html'].includes(destinationPage)) return false;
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
    document.querySelector('#profileFullName').value = profile.full_name || '';
    document.querySelector('#profilePhone').value = profile.phone || '';
    document.querySelector('#profileAddress').value = profile.address || '';
    document.querySelector('#profileCity').value = profile.city || '';
    document.querySelector('#profileProvince').value = profile.province || '';
    document.querySelector('#profilePostalCode').value = profile.postal_code || '';
    document.querySelector('#whatsappOptIn').checked = Boolean(profile.whatsapp_opt_in);
    const profileComplete = Boolean(
      profile.full_name?.trim()
      && hasValidWhatsAppNumber(profile.phone)
      && profile.address?.trim()
      && profile.city?.trim()
      && profile.province?.trim()
      && hasValidCanadianPostalCode(profile.postal_code)
      && profile.country === 'Canada'
    );
    setStatus(document.querySelector('#phoneStatus'), profileComplete
      ? ''
      : 'Complétez votre nom, votre numéro WhatsApp et votre adresse canadienne pour continuer.');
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
    try {
      await loadMessageInbox(user.id);
      setStatus(messageInboxStatus, '');
      subscribeToMessageInbox(user.id);
    } catch (error) {
      setStatus(messageInboxStatus, error.message || 'Impossible de charger vos messages.', true);
    }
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
        showSignedOut('Votre session a expiré. Reconnectez-vous avec Google ou Apple.');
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
