const CART_KEY = 'survivalFoodCart';

function getCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(CART_KEY));
    return Array.isArray(cart) ? cart : [];
  } catch {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartCount();
  window.dispatchEvent(new CustomEvent('cart:updated', { detail: cart }));
}

async function addToCart(id) {
  try {
    const products = await window.loadProducts();
    const product = products.find(item => item.id === id);
    if (!product) {
      showToast('Ce produit n’est plus disponible.');
      return;
    }

    const cart = getCart();
    const line = cart.find(item => item.id === id);
    if (window.supabaseClient && (!product.active || product.stock < (line?.quantity || 0) + 1)) {
      showToast(product.stock > 0 ? `Stock disponible : ${product.stock}.` : 'Ce produit est épuisé.');
      return;
    }
    if (line) line.quantity += 1;
    else cart.push({ id, quantity: 1 });

    saveCart(cart);
    showToast(`${product.name} ajouté au panier`, true);
    document.querySelectorAll('[data-cart-count]').forEach(element => {
      element.classList.remove('bump');
      void element.offsetWidth; // relance l’animation à chaque ajout
      element.classList.add('bump');
    });
  } catch (error) {
    showToast(error.message || 'Impossible de vérifier le stock.');
  }
}

function updateCartCount() {
  const count = getCart().reduce((total, item) => total + (item.quantity || 0), 0);
  document.querySelectorAll('[data-cart-count]').forEach(element => {
    element.textContent = count;
  });
  document.querySelectorAll('[data-add]:not(:disabled)').forEach(button => {
    const quantity = getCart().find(item => item.id === button.dataset.add)?.quantity || 0;
    button.innerHTML = quantity ? `Ajouter encore <b class="buy-count">${quantity}</b>` : 'Ajouter au panier';
    button.closest('.catalogue-card, .kit-product, .product-detail')?.classList.toggle('in-cart', quantity > 0);
  });
}

function money(amount) {
  return new Intl.NumberFormat('fr-CA', {
    style: 'currency',
    currency: 'CAD'
  }).format(amount);
}

// « 18,00 $ » avec les dollars en grand et les cents en petit
function priceMarkup(amount) {
  const [dollars, cents] = money(amount).split(',');
  return cents ? `${dollars}<small>,${cents}</small>` : dollars;
}

// Paiement d’une commande impayée : choix du mode, puis marche à suivre
function paymentPanel({ reference, total, method = '', interacEmail = '' }, error = '') {
  const choices = [
    interacEmail && ['Virement Interac', 'fa-money-bill-transfer', 'Depuis l’application de votre banque'],
    ['Comptant à la livraison', 'fa-money-bill-wave', 'En argent, à la réception']
  ].filter(Boolean);
  const copyRow = (label, value) => `<div><dt>${label}</dt><dd>${escapeHtml(value)} <button type="button" data-copy="${escapeHtml(value)}">Copier</button></dd></div>`;
  const steps = method === 'Virement Interac' && interacEmail
    ? `<p>Envoyez votre virement avec ces informations :</p>
      <dl>${copyRow('Courriel', interacEmail)}<div><dt>Montant</dt><dd>${money(total)}</dd></div>${copyRow('Message', reference)}</dl>
      <p>Votre commande sera marquée payée dès que nous aurons reçu le virement.</p>`
    : method === 'Comptant à la livraison'
      ? `<p>Préparez <strong>${money(total)}</strong> en argent comptant. Vous paierez en recevant votre commande.</p>`
      : '';
  return `<section class="payment" data-payment="${escapeHtml(reference)}" data-total="${Number(total)}" data-interac-email="${escapeHtml(interacEmail)}">
    <h3>Comment voulez-vous payer ?</h3>
    <div class="payment-choices">${choices.map(([name, icon, help]) => `
      <button type="button" data-payment-method="${name}" aria-pressed="${name === method}"><i class="fa-solid ${icon}" aria-hidden="true"></i><span><strong>${name}</strong>${help}</span></button>`).join('')}</div>
    <div class="payment-steps" aria-live="polite">${steps}</div>
    <p class="form-status is-error" role="alert">${escapeHtml(error)}</p>
  </section>`;
}

document.addEventListener('click', async event => {
  const copyButton = event.target.closest('[data-copy]');
  if (copyButton) {
    try {
      await navigator.clipboard.writeText(copyButton.dataset.copy);
      copyButton.textContent = 'Copié';
    } catch {
      copyButton.textContent = 'Copie impossible';
    }
    return;
  }
  const choice = event.target.closest('[data-payment-method]');
  if (!choice) return;
  const panel = choice.closest('[data-payment]');
  const order = {
    reference: panel.dataset.payment, total: panel.dataset.total, interacEmail: panel.dataset.interacEmail,
    method: panel.querySelector('[aria-pressed="true"]')?.dataset.paymentMethod
  };
  const method = choice.dataset.paymentMethod;
  panel.querySelectorAll('[data-payment-method]').forEach(button => { button.disabled = true; });
  let message = '';
  try {
    const { data, error } = await window.supabaseClient.rpc('choose_payment_method', { p_reference: order.reference, p_method: method });
    if (error) throw error;
    order.method = method;
    order.total = data.total;
    if (data.interac_email) order.interacEmail = data.interac_email;
  } catch (error) {
    message = error.message || 'Impossible d’enregistrer votre choix. Réessayez.';
  }
  panel.outerHTML = paymentPanel(order, message);
  document.querySelector(`[data-payment="${order.reference}"] [data-payment-method="${method}"]`)?.focus();
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

// Les trois photos d’un article : deux de l’article, puis l’article dans son sachet
function photoGallery(product, link = '') {
  const name = escapeHtml(product.name);
  const photos = [
    [product.image, name],
    [product.image_2, `${name}, photo 2`],
    [product.image_bag, `${name}, dans son sachet refermable`]
  ].filter(([url]) => /^https?:\/\//i.test(url || ''));
  if (!photos.length) return '<div class="photo-gallery"><span class="product-image-empty">Image à venir</span></div>';
  const main = `<img src="${escapeHtml(photos[0][0])}" alt="${name}" data-main-photo loading="lazy">`;
  return `<div class="photo-gallery">${link ? `<a href="${link}" tabindex="-1" aria-hidden="true">${main}</a>` : main}${photos.length > 1 ? `<div class="photo-thumbs" role="group" aria-label="Photos : ${name}">${photos.map(([url, label], index) => `<button type="button" data-photo aria-label="${label}" aria-pressed="${index === 0}"><img src="${escapeHtml(url)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}</div>`;
}

function showToast(message, linkToCart = false) {
  let toast = document.querySelector('[data-toast]');
  if (!toast) {
    toast = document.createElement('div');
    toast.dataset.toast = '';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  if (linkToCart) {
    const link = document.createElement('a');
    link.href = 'panier.html';
    link.textContent = 'Voir le panier';
    toast.append(link);
  }
  toast.classList.add('visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('visible'), 4000);
}

document.addEventListener('DOMContentLoaded', () => {
  updateCartCount();

  const pageName = location.pathname.split('/').pop() || 'index.html';
  const currentPage = {
    '': 'index.html',
    'produit.html': 'produits.html'
  }[pageName] || pageName;
  const requiresAuth = document.body.classList.contains('requires-auth');
  let authGateResolved = false;
  let redirectingToAccount = false;
  const returnTo = `${location.pathname}${location.search}${location.hash}`;
  const redirectToAccount = reason => {
    if (redirectingToAccount || !requiresAuth) return;
    redirectingToAccount = true;
    const accountUrl = new URL('compte.html', location.href);
    accountUrl.searchParams.set('return_to', returnTo);
    accountUrl.searchParams.set('auth', reason);
    location.replace(accountUrl.href);
  };
  const primaryNav = document.querySelector('.nav-links');
  primaryNav?.querySelector('a[href="compte.html"]')?.remove();

  const nav = document.querySelector('.nav');
  let accountButton = nav?.querySelector('.account-button');
  if (nav && !accountButton) {
    accountButton = document.createElement('a');
    accountButton.className = 'account-button';
    accountButton.href = 'compte.html';
    accountButton.setAttribute('aria-label', 'Se connecter ou créer un compte');

    const accountIcon = document.createElement('i');
    accountIcon.className = 'fa-solid fa-user';
    accountIcon.setAttribute('aria-hidden', 'true');
    const accountAvatar = document.createElement('img');
    accountAvatar.alt = '';
    accountAvatar.hidden = true;
    accountAvatar.referrerPolicy = 'no-referrer';
    accountAvatar.addEventListener('error', () => {
      accountAvatar.hidden = true;
    });
    accountButton.append(accountIcon, accountAvatar);
    nav.insertBefore(accountButton, nav.querySelector('.cart-button'));
  }

  let accountUser = null;
  function renderAccountButton(user, profileAvatar = '') {
    if (!accountButton) return;
    accountUser = user;
    const metadata = user?.user_metadata || {};
    const avatarUrl = profileAvatar || metadata.avatar_url || metadata.picture || '';
    let safeAvatarUrl = '';
    try {
      const parsedUrl = new URL(avatarUrl);
      if (parsedUrl.protocol === 'https:') safeAvatarUrl = parsedUrl.href;
    } catch {}

    const name = metadata.full_name || metadata.name || user?.email;
    accountButton.setAttribute('aria-label', name ? `Compte de ${name}` : 'Se connecter ou créer un compte');
    accountButton.title = name ? `Compte de ${name}` : 'Mon compte';
    const avatar = accountButton.querySelector('img');
    const icon = accountButton.querySelector('i, svg');
    if (!avatar || !icon) return;
    avatar.hidden = !safeAvatarUrl;
    if (safeAvatarUrl) {
      if (avatar.src !== safeAvatarUrl) avatar.src = safeAvatarUrl;
    } else if (icon.tagName.toLowerCase() === 'i') {
      avatar.removeAttribute('src');
      icon.className = user?.app_metadata?.provider === 'apple'
        ? 'fa-brands fa-apple'
        : 'fa-solid fa-user';
    } else {
      avatar.removeAttribute('src');
    }
  }

  renderAccountButton(null);
  window.addEventListener('account:profile-loaded', event => {
    if (event.detail?.userId === accountUser?.id) {
      renderAccountButton(accountUser, event.detail.avatarUrl || '');
    }
  });
  if (window.supabaseClient) {
    window.supabaseClient.auth.onAuthStateChange((_event, session) => {
      renderAccountButton(session?.user || null);
      if (!requiresAuth) return;
      if (session) {
        authGateResolved = true;
        document.documentElement.classList.add('auth-ready');
      } else if (authGateResolved) {
        document.documentElement.classList.remove('auth-ready');
        redirectToAccount('required');
      }
    });
    window.supabaseClient.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error('Impossible de charger la session du compte :', error);
        redirectToAccount('error');
        return;
      }
      const session = data.session;
      renderAccountButton(session?.user || null);
      if (!requiresAuth) {
        document.documentElement.classList.add('auth-ready');
      } else if (session) {
        authGateResolved = true;
        document.documentElement.classList.add('auth-ready');
      } else {
        redirectToAccount('required');
      }
    }).catch(error => {
      console.error('Impossible de vérifier la session du compte :', error);
      redirectToAccount('error');
    });
  } else if (requiresAuth) {
    redirectToAccount('unavailable');
  } else {
    document.documentElement.classList.add('auth-ready');
  }

  if (typeof window.loadProducts === 'function') {
    window.loadProducts().then(products => {
      document.querySelectorAll('[data-add]').forEach(button => {
        const product = products.find(item => item.id === button.dataset.add);
        if (window.supabaseClient && (!product || !product.active || product.stock <= 0)) {
          button.disabled = true;
          button.textContent = 'Épuisé, bientôt disponible';
          button.closest('.kit-product')?.classList.remove('in-cart');
          button.setAttribute('aria-label', `${product?.name || 'Produit'} : épuisé`);
        }
      });
    }).catch(error => showToast(error.message));
  }

  if (pageName === 'contact.html') {
    const form = document.querySelector('#contactMessageForm');
    if (form) {
      const status = document.querySelector('#contactMessageStatus');
      const identity = document.querySelector('#contactIdentity');
      const inbox = document.querySelector('#contactMessageInbox');
      const inboxStatus = document.querySelector('#contactInboxStatus');
      const client = window.supabaseClient;
      let inboxChannel = null;
      let inboxRefreshTimer = 0;

      function escapeContactText(value) {
        return String(value ?? '').replace(/[&<>"']/g, character => ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#039;'
        })[character]);
      }

      function renderContactInbox(messages, replies) {
        if (!messages.length) {
          inbox.innerHTML = '<p>Aucun message pour le moment.</p>';
          return;
        }
        const repliesByMessage = new Map();
        replies.forEach(reply => {
          const thread = repliesByMessage.get(String(reply.message_id)) || [];
          thread.push(reply);
          repliesByMessage.set(String(reply.message_id), thread);
        });
        inbox.innerHTML = messages.map(message => {
          const threadReplies = repliesByMessage.get(String(message.id)) || [];
          const dateValue = value => value ? new Date(value).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '';
          const original = `<article class="conversation-message customer"><header><strong>Vous</strong><time>${escapeContactText(dateValue(message.created_at))}</time></header><p>${escapeContactText(message.body).replace(/\n/g, '<br>')}</p></article>`;
          const answerMarkup = threadReplies.map(reply => `<article class="conversation-message admin"><header><strong>Survival Food</strong><time>${escapeContactText(dateValue(reply.created_at))}</time></header><p>${escapeContactText(reply.body).replace(/\n/g, '<br>')}</p></article>`).join('');
          return `<article class="account-message-thread"><header class="account-message-heading"><div><h3>${escapeContactText(message.subject || 'Message au service client')}</h3><time>${escapeContactText(dateValue(message.created_at))}</time></div><span class="account-message-state">${threadReplies.length ? 'Réponse reçue' : 'En attente de réponse'}</span></header><div class="account-conversation-messages">${original}${answerMarkup}</div></article>`;
        }).join('');
      }

      async function loadContactInbox(userId) {
        const { data: messages, error: messagesError } = await client
          .from('messages')
          .select('id,subject,body,direction,created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (messagesError) throw messagesError;
        const ids = (messages || []).map(message => message.id);
        let replies = [];
        if (ids.length) {
          const { data, error } = await client
            .from('admin_message_replies')
            .select('id,message_id,body,created_at')
            .in('message_id', ids)
            .order('created_at');
          if (error) throw error;
          replies = data || [];
        }
        renderContactInbox(messages || [], replies);
      }

      function subscribeToContactInbox(userId) {
        if (inboxChannel) client.removeChannel(inboxChannel);
        inboxChannel = client.channel(`contact-inbox:${userId}`)
          .on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: 'messages',
            filter: `user_id=eq.${userId}`
          }, refreshContactInbox)
          .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: 'admin_message_replies'
          }, refreshContactInbox)
          .subscribe();
      }

      function refreshContactInbox() {
        window.clearTimeout(inboxRefreshTimer);
        inboxRefreshTimer = window.setTimeout(async () => {
          const { data: userData, error } = await client.auth.getUser();
          if (!error && userData.user) {
            try {
              await loadContactInbox(userData.user.id);
              inboxStatus.textContent = '';
            } catch (loadError) {
              inboxStatus.textContent = loadError.message || 'Impossible d’actualiser vos messages.';
              inboxStatus.classList.add('is-error');
            }
          }
        }, 250);
      }

      async function loadContactIdentity() {
        if (!client) throw new Error('La connexion à Supabase est indisponible.');
        const { data: userData, error: userError } = await client.auth.getUser();
        if (userError) throw userError;
        if (!userData.user) {
          redirectToAccount('required');
          return;
        }
        const { data: profile, error: profileError } = await client.from('profiles')
          .select('email,full_name,phone')
          .eq('id', userData.user.id)
          .maybeSingle();
        if (profileError) throw profileError;
        const name = profile?.full_name || userData.user.user_metadata?.full_name
          || userData.user.user_metadata?.name || 'Client Survival Food';
        const email = userData.user.email || profile?.email || '';
        form.elements.name.value = name;
        form.elements.email.value = email;
        form.elements.phone.value = profile?.phone || '';
        identity.textContent = `Message envoyé depuis le compte ${email}.`;
        await loadContactInbox(userData.user.id);
        subscribeToContactInbox(userData.user.id);
        inboxStatus.textContent = '';
      }

      loadContactIdentity().catch(error => {
        status.textContent = error.message || 'Impossible de charger les coordonnées de votre compte.';
        status.classList.add('is-error');
      });

      form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        status.textContent = '';
        status.classList.remove('is-error');
        try {
          const client = window.requireSupabaseClient();
          const { data: userData, error: userError } = await client.auth.getUser();
          if (userError) throw userError;
          if (!userData.user) throw new Error('Connectez-vous pour envoyer un message.');
          const message = Object.fromEntries(new FormData(form));
          message.whatsapp_opt_in = form.querySelector('[name="whatsapp_opt_in"]').checked;
          message.email = userData.user.email || message.email;
          message.phone = String(message.phone || '').replace(/[\s()-]/g, '');
          if (message.whatsapp_opt_in && !/^\+[1-9]\d{7,14}$/.test(message.phone)) {
            throw new Error('Pour autoriser WhatsApp, saisissez un numéro international valide avec le code du pays.');
          }
          const { data, error } = await client.functions.invoke('submit-contact-message', { body: message });
          if (error) throw new Error(await window.getFunctionErrorMessage(error));
          if (!data?.messageId) throw new Error('Le service n’a pas confirmé l’enregistrement du message.');
          form.reset();
          status.textContent = 'Votre message est envoyé. Notre réponse apparaîtra ci-dessous.';
          await loadContactIdentity();
        } catch (error) {
          status.textContent = error.message || 'Impossible d’envoyer votre message.';
          status.classList.add('is-error');
        } finally {
          button.disabled = false;
        }
      });
    }
  }

  document.querySelectorAll('.nav-links a').forEach(link => {
    const isCurrent = link.getAttribute('href') === currentPage;
    link.classList.toggle('active', isCurrent);
    if (isCurrent) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  const cartButton = document.querySelector('.cart-button');
  if (cartButton) {
    cartButton.href = 'panier.html';
    cartButton.setAttribute('aria-label', 'Voir le panier');
  }
  if (accountButton && pageName === 'compte.html') {
    accountButton.classList.add('active');
    accountButton.setAttribute('aria-current', 'page');
  }

  // Vidéo d’accueil : les quatre étapes suivent la lecture et permettent d’y aller directement
  const heroVideo = document.querySelector('#heroVideo');
  if (heroVideo) {
    const steps = [...document.querySelectorAll('[data-hero-step]')];
    const pauseButton = document.querySelector('#heroPause');
    const stepLength = () => heroVideo.duration / steps.length;
    const showProgress = () => {
      if (!heroVideo.duration) return;
      const current = Math.min(steps.length - 1, Math.floor(heroVideo.currentTime / stepLength()));
      steps.forEach((step, index) => {
        const progress = heroVideo.currentTime / stepLength() - index;
        step.style.setProperty('--progress', Math.max(0, Math.min(1, progress)));
        if (index === current) step.setAttribute('aria-current', 'step');
        else step.removeAttribute('aria-current');
      });
    };
    const showPlayback = () => {
      pauseButton.classList.toggle('is-paused', heroVideo.paused);
      pauseButton.setAttribute('aria-label', heroVideo.paused ? 'Lire la vidéo' : 'Mettre la vidéo en pause');
    };
    steps.forEach((step, index) => step.addEventListener('click', () => {
      heroVideo.currentTime = index * stepLength() + .05;
      showProgress();
    }));
    pauseButton.addEventListener('click', () => {
      if (heroVideo.paused) heroVideo.play().catch(() => {});
      else heroVideo.pause();
    });
    ['play', 'pause'].forEach(name => heroVideo.addEventListener(name, showPlayback));
    heroVideo.addEventListener('timeupdate', showProgress);
    document.querySelector('#heroSteps').hidden = false;
    showPlayback();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) heroVideo.play().catch(() => {});
  }

  const menuButton = document.querySelector('#menuButton');
  const navLinks = document.querySelector('.nav-links');
  if (menuButton && navLinks) {
    const toggleMenu = open => {
      navLinks.classList.toggle('open', open);
      menuButton.setAttribute('aria-expanded', String(open));
      menuButton.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
    };
    menuButton.addEventListener('click', () => toggleMenu(!navLinks.classList.contains('open')));
    document.addEventListener('click', event => {
      if (!event.target.closest('.nav')) toggleMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !navLinks.classList.contains('open')) return;
      toggleMenu(false);
      menuButton.focus();
    });
  }
});

document.addEventListener('click', event => {
  const button = event.target.closest('[data-add]');
  if (button) addToCart(button.dataset.add);

  const thumb = event.target.closest('[data-photo]');
  if (!thumb) return;
  const main = thumb.closest('.photo-gallery').querySelector('[data-main-photo]');
  main.src = thumb.querySelector('img').src;
  main.alt = thumb.getAttribute('aria-label');
  thumb.parentElement.querySelectorAll('[data-photo]').forEach(item => {
    item.setAttribute('aria-pressed', String(item === thumb));
  });
});