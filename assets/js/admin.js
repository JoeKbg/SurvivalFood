document.addEventListener('DOMContentLoaded', () => {
  const loginPanel = document.querySelector('#loginPanel');
  const adminPanel = document.querySelector('#adminPanel');
  const loginForm = document.querySelector('#loginForm');
  const loginStatus = document.querySelector('#loginStatus');
  const setupNotice = document.querySelector('#setupNotice');
  const adminStatus = document.querySelector('#adminStatus');
  const productForm = document.querySelector('#productForm');
  const deliveryForm = document.querySelector('#deliveryForm');
  const productImageBucket = 'product-images';
  const productPhotoFields = ['image', 'image_2', 'image_bag'];
  const productImageMaxSize = 10 * 1024 * 1024;
  const productImageExtensions = new Map([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp']
  ]);
  let client = window.supabaseClient;
  let products = [];
  let orders = [];
  let messages = [];
  let messageReplies = [];
  let messageNotifications = [];
  let profiles = [];
  let messageSettings = null;
  let adminUserIds = new Set();
  let orderTagsError = null;
  let messageRepliesError = null;
  let messageSettingsError = null;
  let messageNotificationsError = null;
  let currentPage = 'dashboard';
  let openingSession = false;
  let adminMessageChannel = null;
  let messageRefreshTimer = 0;
  let selectedOrderId = '';
  let selectedInfoOrderId = '';
  let selectedMessageId = '';
  let currentOrderPage = 1;
  let orderPageSize = 20;
  let currentMessagePage = 1;
  let messagePageSize = 20;
  const selectedOrderIds = new Set();
  const selectedMessageIds = new Set();

  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const money = value => new Intl.NumberFormat('fr-CA', {
    style: 'currency', currency: 'CAD'
  }).format(Number(value) || 0);
  const date = value => value ? new Intl.DateTimeFormat('fr-CA', {
    dateStyle: 'medium', timeStyle: 'short'
  }).format(new Date(value)) : '—';
  const customerName = customer => customer?.full_name
    || [customer?.firstName, customer?.lastName].filter(Boolean).join(' ')
    || 'Client';
  const orderReference = order => {
    const number = Number(order.order_number);
    const prefix = order.reference_prefix || 'SF';
    return Number.isSafeInteger(number) && number > 0
      ? `${prefix}-${String(number).padStart(6, '0')}`
      : `${prefix}-${String(order.id || '').slice(0, 8).toUpperCase()}`;
  };

  const deliveryLabel = status => ({
    sent: 'envoyé', failed: 'échec', skipped: 'non envoyé', pending: 'en attente'
  }[status] || status);
  const orderBadge = status => ({
    'En attente': 'info', 'En préparation': 'warning', 'Annulée': 'danger'
  }[status] || 'success');

  // Sur téléphone, chaque ligne devient une fiche : la cellule affiche le titre de sa colonne.
  document.querySelectorAll('.admin-main table').forEach(table => {
    const titles = [...table.querySelectorAll('th')].map(cell => cell.textContent.trim());
    const label = () => [...table.tBodies[0].rows].forEach(row => {
      if (row.cells.length === titles.length) [...row.cells].forEach((cell, index) => { cell.dataset.label = titles[index]; });
    });
    new MutationObserver(label).observe(table.tBodies[0], { childList: true });
  });

  function setNavCount(id, count) {
    const badge = document.querySelector(id);
    badge.textContent = count;
    badge.hidden = !count;
  }

  function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.classList.toggle('is-error', isError);
  }

  function showLogin(message = '') {
    if (adminMessageChannel) {
      client?.removeChannel(adminMessageChannel);
      adminMessageChannel = null;
    }
    loginPanel.hidden = false;
    adminPanel.hidden = true;
    if (message) setStatus(loginStatus, message, true);
  }

  function navigate(page) {
    currentPage = page;
    document.querySelector('#adminSearch').hidden = page === 'orders' || page === 'messages';
    document.querySelector('#ordersSearch').hidden = page !== 'orders';
    document.querySelector('#messagesSearch').hidden = page !== 'messages';
    document.querySelectorAll('.admin-page').forEach(section => {
      section.hidden = section.id !== `page-${page}`;
    });
    document.querySelectorAll('.admin-nav').forEach(button => {
      button.classList.toggle('active', button.dataset.page === page);
    });
    if (page === 'orders') renderOrders();
    if (page === 'messages') renderMessages();
    document.querySelector('#pageTitle').textContent = {
      dashboard: 'Tableau de bord',
      products: 'Produits',
      orders: 'Commandes',
      messages: 'Messages',
      clients: 'Clients'
    }[page];
    window.scrollTo(0, 0);
  }

  async function loadData() {
    setStatus(adminStatus, 'Chargement des données…');
    const results = await Promise.all([
      client.from('products').select('*').order('name'),
      client.from('orders').select('*, order_items(*)').order('created_at', { ascending: false }),
      client.from('messages').select('*').order('created_at', { ascending: false }),
      client.from('profiles').select('*').order('created_at', { ascending: false }),
      client.from('admin_users').select('user_id'),
      client.from('order_tags').select('order_id,tag'),
      client.from('admin_message_replies').select('*').order('created_at'),
      client.from('admin_message_settings').select('*').eq('id', 1).maybeSingle(),
      client.from('admin_message_notifications').select('*'),
      client.from('shop_settings').select('delivery_fee,interac_email').eq('id', 1).single()
    ]);
    const failed = results.slice(0, 5).find(result => result.error);
    if (failed) throw failed.error;
    [products, orders, messages, profiles] = results.slice(0, 4).map(result => result.data || []);
    const orderIds = new Set(orders.map(order => order.id));
    const messageIds = new Set(messages.map(message => String(message.id)));
    selectedOrderIds.forEach(orderId => {
      if (!orderIds.has(orderId)) selectedOrderIds.delete(orderId);
    });
    selectedMessageIds.forEach(messageId => {
      if (!messageIds.has(messageId)) selectedMessageIds.delete(messageId);
    });
    adminUserIds = new Set((results[4].data || []).map(admin => admin.user_id));
    orderTagsError = results[5].error;
    messageRepliesError = results[6].error;
    messageReplies = results[6].data || [];
    messageSettingsError = results[7].error;
    messageSettings = results[7].data;
    messageNotificationsError = results[8].error;
    messageNotifications = results[8].data || [];
    renderAdminMessageSettings();
    const deliveryError = results[9].error;
    // Une actualisation automatique ne doit pas effacer une saisie en cours.
    if (!deliveryError && !deliveryForm.contains(document.activeElement)) {
      deliveryForm.elements.delivery_fee.value = results[9].data.delivery_fee;
      deliveryForm.elements.interac_email.value = results[9].data.interac_email;
    }
    const tagsByOrder = new Map();
    if (!orderTagsError) {
      (results[5].data || []).forEach(({ order_id: orderId, tag }) => {
        const tags = tagsByOrder.get(orderId) || [];
        tags.push(tag);
        tagsByOrder.set(orderId, tags);
      });
    }
    orders.forEach(order => {
      order.tags = (tagsByOrder.get(order.id) || []).sort((a, b) => a.localeCompare(b, 'fr'));
    });
    renderAll();
    const migrationErrors = [
      deliveryError && `Frais de livraison : ${deliveryError.message}`,
      orderTagsError && `Balises : ${orderTagsError.message}`,
      messageRepliesError && `Réponses aux messages : ${messageRepliesError.message}`,
      messageSettingsError && `Paramètres des messages : ${messageSettingsError.message}`,
      messageNotificationsError && `Notifications des messages : ${messageNotificationsError.message}`
    ].filter(Boolean);
    setStatus(adminStatus, migrationErrors.length
      ? `Exécutez les migrations SQL requises. ${migrationErrors.join(' — ')}`
      : '', Boolean(migrationErrors.length));
  }

  function refreshAdminMessages() {
    window.clearTimeout(messageRefreshTimer);
    messageRefreshTimer = window.setTimeout(() => {
      if (!adminPanel.hidden) {
        loadData().catch(error => setStatus(adminStatus, error.message || 'Impossible d’actualiser les messages.', true));
      }
    }, 250);
  }

  function subscribeToAdminMessages() {
    if (adminMessageChannel) client.removeChannel(adminMessageChannel);
    adminMessageChannel = client.channel('admin-message-inbox')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'messages'
      }, refreshAdminMessages)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'admin_message_replies'
      }, refreshAdminMessages)
      .subscribe(state => {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          setStatus(adminStatus, 'La mise à jour instantanée des messages est indisponible. Actualisez la page pour voir les nouveaux messages.', true);
        }
      });
  }

  function renderDashboard() {
    const clientEmails = new Set(profiles
      .filter(profile => !adminUserIds.has(profile.id))
      .map(profile => String(profile.email || '').trim().toLowerCase())
      .filter(Boolean));
    const profileById = new Map(profiles.map(profile => [profile.id, profile]));
    orders.forEach(order => {
      const email = String(
        profileById.get(order.user_id)?.email
        || order.customer?.accountEmail
        || order.customer?.email
        || ''
      ).trim().toLowerCase();
      if (email && !adminUserIds.has(order.user_id)) clientEmails.add(email);
    });
    const revenue = orders
      .filter(order => order.status !== 'Annulée')
      .reduce((sum, order) => sum + Number(order.total || 0), 0);

    setNavCount('#navOrders', orders.filter(order => order.status === 'En attente').length);
    setNavCount('#navMessages', messages.filter(message => !message.is_read).length);
    document.querySelector('#metricOrders').textContent = orders.length;
    document.querySelector('#metricRevenue').textContent = money(revenue);
    document.querySelector('#metricMessages').textContent = messages.filter(message => !message.is_read).length;
    document.querySelector('#metricClients').textContent = clientEmails.size;
    document.querySelector('#recentOrders').innerHTML = orders.slice(0, 5).map(order => `
      <tr><td>${escape(orderReference(order))}</td><td>${escape(customerName(order.customer))}</td>
      <td>${escape(date(order.created_at))}</td><td>${money(order.total)}</td><td><span class="admin-badge ${orderBadge(order.status)}">${escape(order.status)}</span></td></tr>
    `).join('') || '<tr><td colspan="5">Aucune commande enregistrée.</td></tr>';
  }

  function renderProducts() {
    document.querySelector('#productsTable').innerHTML = products.map(product => {
      const state = !product.active ? 'Suspendu' : Number(product.stock) === 0 ? 'Épuisé' : 'En ligne';
      const photoCount = productPhotoFields.filter(field => product[field]).length;
      return `<tr>
        <td><strong>${escape(product.name)}</strong><small class="admin-table-sub">${photoCount === 3 ? '3 photos' : `${photoCount} photo${photoCount > 1 ? 's' : ''} sur 3 : à compléter`}</small></td>
        <td>${escape(product.category)}</td><td>${money(product.price)}</td><td>${Number(product.stock)}</td>
        <td><span class="admin-badge ${!product.active ? 'muted' : Number(product.stock) === 0 ? 'warning' : 'success'}">${state}</span></td>
        <td class="admin-actions"><button class="admin-text-button" type="button" data-edit-product="${escape(product.id)}">Modifier</button>
        <button class="admin-text-button" type="button" data-toggle-product="${escape(product.id)}">${product.active ? 'Suspendre' : 'Réactiver'}</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="6">Aucun article.</td></tr>';
  }

  function orderClientKey(order) {
    const profile = profiles.find(item => item.id === order.user_id);
    const email = profile?.email || order.customer?.accountEmail || order.customer?.email || '';
    return order.user_id || (email ? `email:${email.trim().toLowerCase()}` : `order:${order.id}`);
  }

  function orderClientName(order) {
    const profile = profiles.find(item => item.id === order.user_id);
    return profile?.full_name || customerName(order.customer || {});
  }

  function renderOrderFilterOptions() {
    const tagFilter = document.querySelector('#orderTagFilter');
    const selectedTag = tagFilter.value;
    const tags = [...new Set(orders.flatMap(order =>
      Array.isArray(order.tags) ? order.tags.filter(tag => typeof tag === 'string' && tag.trim()) : []
    ))].sort((a, b) => a.localeCompare(b, 'fr'));
    tagFilter.innerHTML = `<option value="">Sélectionnez les balises</option>${tags.map(tag =>
      `<option value="${escape(tag)}">${escape(tag)}</option>`
    ).join('')}`;
    if (tags.includes(selectedTag)) tagFilter.value = selectedTag;

    const clientFilter = document.querySelector('#orderClientFilter');
    const selectedClient = clientFilter.value;
    const clients = new Map();
    orders.forEach(order => {
      const key = orderClientKey(order);
      clients.set(key, orderClientName(order));
    });
    const sortedClients = [...clients.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    clientFilter.innerHTML = `<option value="">Tous les clients</option>${sortedClients.map(([key, name]) =>
      `<option value="${escape(key)}">${escape(name)}</option>`
    ).join('')}`;
    if (clients.has(selectedClient)) clientFilter.value = selectedClient;
  }

  function getVisibleOrders() {
    const paymentFilter = document.querySelector('#orderPaymentFilter').value;
    const tagFilter = document.querySelector('#orderTagFilter').value;
    const dateFilter = document.querySelector('#orderDateFilter').value;
    const typeFilter = document.querySelector('#orderTypeFilter').value;
    const clientFilter = document.querySelector('#orderClientFilter').value;
    const statusFilter = document.querySelector('#orderStatusFilter').value;
    const searchTerm = document.querySelector('#ordersSearch').value.trim().toLocaleLowerCase('fr');
    const now = new Date();

    return orders.filter(order => {
      const customer = order.customer || {};
      const items = order.order_items || [];
      const createdAt = new Date(order.created_at);
      let matchesDate = true;
      if (dateFilter === 'today') {
        matchesDate = createdAt.toDateString() === now.toDateString();
      } else if (dateFilter !== 'all') {
        matchesDate = Number.isFinite(createdAt.getTime())
          && createdAt.getTime() >= now.getTime() - Number(dateFilter) * 24 * 60 * 60 * 1000;
      }

      const searchText = [
        orderReference(order), order.id, orderClientName(order), customer.email, customer.accountEmail,
        customer.phone, customer.address, customer.city, order.status, order.payment_status, order.payment_method,
        ...(Array.isArray(order.tags) ? order.tags : []),
        ...items.map(item => item.product_name)
      ].join(' ').toLocaleLowerCase('fr');
      const hasItems = items.length > 0;
      const hasTag = !tagFilter || (Array.isArray(order.tags)
        && order.tags.some(tag => tag.toLocaleLowerCase('fr') === tagFilter.toLocaleLowerCase('fr')));
      return (!paymentFilter || order.payment_status === paymentFilter)
        && hasTag
        && matchesDate
        && (typeFilter === 'all' || (typeFilter === 'with-items' ? hasItems : !hasItems))
        && (!clientFilter || orderClientKey(order) === clientFilter)
        && (!statusFilter || order.status === statusFilter)
        && (!searchTerm || searchText.includes(searchTerm));
    });
  }

  function updateOrderSelectionControls() {
    const selectedCount = document.querySelector('#selectedOrdersCount');
    const selectVisible = document.querySelector('#selectVisibleOrders');
    const rowCheckboxes = [...document.querySelectorAll('[data-order-select]')];
    const selectedOnPage = rowCheckboxes.filter(checkbox => checkbox.checked).length;
    selectedCount.textContent = String(selectedOrderIds.size);
    selectVisible.checked = rowCheckboxes.length > 0 && selectedOnPage === rowCheckboxes.length;
    selectVisible.indeterminate = selectedOnPage > 0 && selectedOnPage < rowCheckboxes.length;
  }

  function renderOrders() {
    renderOrderFilterOptions();
    const visible = getVisibleOrders();
    const pageCount = Math.max(1, Math.ceil(visible.length / orderPageSize));
    currentOrderPage = Math.min(currentOrderPage, pageCount);
    const start = (currentOrderPage - 1) * orderPageSize;
    const pageOrders = visible.slice(start, start + orderPageSize);
    const statuses = [
      ['En attente', 'Nouvelle'],
      ['En préparation', 'En préparation'],
      ['Expédiée', 'Expédiée'],
      ['Livrée', 'Livrée'],
      ['Annulée', 'Annulée']
    ];
    const payments = [
      ['À payer', 'Impayée'],
      ['Payée', 'Payée'],
      ['Remboursée', 'Remboursée']
    ];

    document.querySelector('#ordersTable').innerHTML = pageOrders.map(order => {
      const items = order.order_items || [];
      const quantity = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
      const statusOptions = statuses.map(([value, label]) =>
        `<option value="${escape(value)}" ${value === order.status ? 'selected' : ''}>${escape(label)}</option>`
      ).join('');
      const paymentOptions = payments.map(([value, label]) =>
        `<option value="${escape(value)}" ${value === order.payment_status ? 'selected' : ''}>${escape(label)}</option>`
      ).join('');
      const itemNames = items.map(item => item.product_name).filter(Boolean).join(', ');
      const statusClass = order.status === 'En attente'
        ? 'is-new'
        : order.status === 'En préparation'
          ? 'is-progress'
          : order.status === 'Annulée'
            ? 'is-cancelled'
            : 'is-complete';
      const paymentClass = order.payment_status === 'Payée' ? 'is-paid' : order.payment_status === 'Remboursée' ? 'is-refunded' : 'is-unpaid';
      return `<tr>
        <td class="admin-order-check-cell"><input type="checkbox" data-order-select="${escape(order.id)}" aria-label="Sélectionner la commande ${escape(orderReference(order))}" ${selectedOrderIds.has(order.id) ? 'checked' : ''}></td>
        <td><strong class="admin-order-reference">${escape(orderReference(order))}</strong></td>
        <td><strong class="admin-order-client">${escape(orderClientName(order))}</strong><small class="admin-table-sub">${escape(order.customer?.email || profiles.find(profile => profile.id === order.user_id)?.email || '')}</small></td>
        <td class="admin-order-date">${escape(date(order.created_at))}</td>
        <td class="admin-order-price">${money(order.total)}</td>
        <td><select class="admin-order-chip admin-payment-chip ${paymentClass}" data-order-payment="${escape(order.id)}" aria-label="Statut du paiement">${paymentOptions}</select><small class="admin-table-sub">${escape(order.payment_method)}</small></td>
        <td><select class="admin-order-chip admin-status-chip ${statusClass}" data-order-status="${escape(order.id)}" aria-label="Statut de la commande">${statusOptions}</select></td>
        <td><span>${quantity} article${quantity === 1 ? '' : 's'}</span><small class="admin-table-sub">${escape(itemNames)}</small></td>
        <td><div class="admin-order-actions">
          <button class="admin-order-invoice-action" type="button" data-order-invoice="${escape(order.id)}" aria-label="Facture ${escape(orderReference(order))}" title="Facture"><i class="fa-solid fa-file-invoice" aria-hidden="true"></i><span>Facture</span></button>
          <button class="admin-order-info-action" type="button" data-order-info="${escape(order.id)}">Infos</button>
          <details class="admin-order-menu"><summary aria-label="Autres actions"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary><div><button type="button" data-order-conversation="${escape(order.id)}">Conversation</button></div></details>
          <button class="admin-order-tag-action" type="button" data-order-tag-info="${escape(order.id)}" aria-label="Gérer les balises de la commande ${escape(orderReference(order))}"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
        </div></td>
      </tr>`;
    }).join('') || `<tr><td colspan="9" class="admin-orders-empty">${orders.length ? 'Aucune commande ne correspond aux filtres.' : 'Aucune commande enregistrée.'}</td></tr>`;

    document.querySelector('#orderPaginationInfo').textContent = `Page ${currentOrderPage} sur ${pageCount}`;
    document.querySelector('#orderCurrentPage').textContent = String(currentOrderPage);
    document.querySelectorAll('[data-order-page]').forEach(button => {
      const action = button.dataset.orderPage;
      button.disabled = action === 'first' || action === 'previous'
        ? currentOrderPage === 1
        : currentOrderPage === pageCount;
    });
    updateOrderSelectionControls();
  }

  function renderOrderInfo(order, activity) {
    const customer = order.customer || {};
    const items = order.order_items || [];
    const fullName = customerName(customer);
    const activityItems = activity.map(entry => {
      const details = entry.details || {};
      const description = details.before && details.after
        ? `${details.before} → ${details.after}`
        : details.status || details.payment_status || '';
      return `<li><strong>${escape(entry.event_type)}</strong><span>${escape(description)}</span><time>${escape(date(entry.created_at))}</time></li>`;
    }).join('') || '<li>Aucune activité enregistrée.</li>';
    const itemRows = items.map(item => `<tr><td>${escape(item.product_name)}</td><td>${Number(item.quantity)}</td><td>${money(item.unit_price)}</td><td>${money(Number(item.unit_price) * Number(item.quantity))}</td></tr>`).join('');
    const fields = [
      ['Nom du destinataire', fullName],
      ['Courriel', customer.email],
      ['Compte client', profiles.find(profile => profile.id === order.user_id)?.email || customer.accountEmail],
      ['Téléphone', customer.phone],
      ['Adresse', customer.address],
      ['Ville', customer.city],
      ['Province', customer.province],
      ['Code postal', customer.postal],
      ['Pays', customer.country]
    ];
    document.querySelector('#orderInfoContent').innerHTML = `
      <div class="admin-order-info-heading">
        <div><h3>${escape(fullName)}</h3><p>${escape(date(order.created_at))}</p></div>
        <div><span class="admin-badge ${order.payment_status === 'Payée' ? 'success' : 'warning'}">${escape([order.payment_status, order.payment_method].filter(Boolean).join(', '))}</span><span class="admin-badge ${orderBadge(order.status)}">${escape(order.status)}</span></div>
      </div>
      <section class="admin-order-info-section admin-order-tags-section"><h3>Balises</h3><div id="orderTagsList" class="admin-order-tags-list"></div>
        <form id="orderTagsForm" class="admin-order-tags-form">
          <label for="orderTagInput">Ajouter une balise</label>
          <div><input class="input" id="orderTagInput" name="tag" maxlength="40" placeholder="Ex. À traiter" autocomplete="off" required><button class="btn primary" type="submit">Ajouter</button></div>
          <p class="form-status" id="orderTagsStatus" role="status" aria-live="polite"></p>
        </form>
      </section>
      <section class="admin-order-info-section"><h3>Informations de livraison</h3><dl class="admin-order-customer">${fields.map(([label, value]) => `<div><dt>${escape(label)}</dt><dd>${escape(value || '—')}</dd></div>`).join('')}</dl></section>
      <section class="admin-order-info-section"><h3>Articles commandés</h3><div class="table-wrap"><table><thead><tr><th>Article</th><th>Qté</th><th>Prix unitaire</th><th>Total</th></tr></thead><tbody>${itemRows || '<tr><td colspan="4">Aucun article détaillé.</td></tr>'}</tbody></table></div><p>Livraison : ${money(order.delivery_fee)}</p><p class="admin-order-total">Total de la commande <strong>${money(order.total)}</strong></p></section>`;
    renderOrderTags(order);
    document.querySelector('#orderActivity').innerHTML = `<ol class="admin-activity-list">${activityItems}</ol>`;
  }

  function renderOrderTags(order) {
    const tagList = document.querySelector('#orderTagsList');
    if (!tagList) return;
    const tags = Array.isArray(order.tags) ? order.tags : [];
    tagList.innerHTML = tags.length ? tags.map((tag, index) => `
      <span class="admin-order-tag">${escape(tag)}<button type="button" data-remove-order-tag="${index}" aria-label="Retirer la balise ${escape(tag)}">×</button></span>
    `).join('') : '<span class="admin-order-tags-empty">Aucune balise</span>';
    tagList.querySelectorAll('button').forEach(button => {
      button.disabled = Boolean(orderTagsError);
    });
    const form = document.querySelector('#orderTagsForm');
    form.querySelectorAll('input,button').forEach(control => {
      control.disabled = Boolean(orderTagsError);
    });
    setStatus(document.querySelector('#orderTagsStatus'), orderTagsError
      ? 'Exécutez supabase/schema.sql pour activer les balises.'
      : '', Boolean(orderTagsError));
  }

  async function saveOrderTags(order, tags) {
    const form = document.querySelector('#orderTagsForm');
    const status = document.querySelector('#orderTagsStatus');
    const buttons = [...form.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    setStatus(status, 'Enregistrement…');
    try {
      const { data, error } = await client.rpc('set_order_tags', {
        p_order_id: order.id,
        p_tags: tags
      });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Le serveur n’a pas confirmé les balises enregistrées.');
      order.tags = data;
      renderOrderTags(order);
      renderOrderFilterOptions();
      renderOrders();
      setStatus(status, 'Balises enregistrées.');
      return true;
    } catch (error) {
      setStatus(status, error.message || 'Impossible d’enregistrer les balises.', true);
      return false;
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  function renderOrderConversation(order, conversation) {
    const conversationBox = document.querySelector('#adminConversation');
    const accountName = profiles.find(profile => profile.id === order.user_id)?.full_name || 'Client';
    conversationBox.innerHTML = conversation.length ? conversation.map(message => `
      <article class="conversation-message ${message.sender_role === 'admin' ? 'admin' : 'customer'}">
        <header><strong>${message.sender_role === 'admin' ? 'Survival Food' : escape(accountName)}</strong><time>${escape(date(message.created_at))}</time></header>
        <p>${escape(message.body).replace(/\n/g, '<br>')}</p>
      </article>
    `).join('') : '<p class="conversation-empty">Aucun message dans cette conversation.</p>';
    conversationBox.scrollTop = conversationBox.scrollHeight;
  }

  function whatsappLink(order) {
    const customer = order.customer || {};
    let phone = String(customer.phone || '').replace(/\D/g, '');
    const country = String(customer.country || '');
    if (phone.startsWith('00')) phone = phone.slice(2);
    if (/république démocratique du congo|congo/i.test(country)) {
      if (phone.startsWith('0')) phone = `243${phone.slice(1)}`;
      else if (phone.length === 9) phone = `243${phone}`;
    }
    if (phone.length < 8 || phone.length > 15) return '';
    const greetingName = customer.firstName || customerName(customer);
    const message = `Bonjour ${greetingName}, je vous contacte au sujet de votre commande ${orderReference(order)}.`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  }

  function openOrderInvoice(orderId) {
    const order = orders.find(item => item.id === orderId);
    if (!order) return;
    const invoiceWindow = window.open('', '_blank');
    if (!invoiceWindow) {
      setStatus(adminStatus, 'Autorisez les fenêtres contextuelles pour imprimer la facture.', true);
      return;
    }

    const customer = order.customer || {};
    const items = (order.order_items || []).map(item => `
      <tr>
        <td>${escape(item.product_name)}</td>
        <td>${Number(item.quantity)}</td>
        <td>${money(item.unit_price)}</td>
        <td>${money(Number(item.unit_price) * Number(item.quantity))}</td>
      </tr>
    `).join('');
    const address = [
      customer.address,
      [customer.city, customer.province, customer.postal].filter(Boolean).join(' '),
      customer.country
    ].filter(Boolean).map(escape).join('<br>');
    const recipientName = escape(customerName(customer));
    const reference = escape(orderReference(order));
    const invoiceHtml = `<!doctype html>
      <html lang="fr-CA">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Facture ${reference} — Survival Food</title>
        <style>
          * { box-sizing: border-box; }
          body { max-width: 800px; margin: 40px auto; padding: 0 28px; color: #203841; font: 14px Arial, sans-serif; }
          header, .invoice-meta, .invoice-total { display: flex; justify-content: space-between; gap: 24px; }
          header { align-items: flex-start; border-bottom: 2px solid #ed5a3b; padding-bottom: 22px; }
          h1 { margin: 0 0 8px; font-size: 30px; }
          h2 { margin: 0; font-size: 17px; }
          p { margin: 5px 0; color: #536871; line-height: 1.5; }
          .invoice-meta { margin: 24px 0; }
          table { width: 100%; border-collapse: collapse; }
          th, td { padding: 12px 10px; border-bottom: 1px solid #dfe6e9; text-align: left; }
          th { background: #f2f5f6; }
          th:not(:first-child), td:not(:first-child) { text-align: right; white-space: nowrap; }
          .invoice-total { justify-content: flex-end; margin-top: 20px; font-size: 18px; font-weight: 700; }
          .invoice-status { margin-top: 22px; padding: 12px; background: #f4f7f8; }
          @media print { body { margin: 0 auto; padding: 0; } }
        </style>
      </head>
      <body>
        <header>
          <div><h1>Survival Food</h1><p>Facture de commande</p></div>
          <div><h2>${reference}</h2><p>${escape(date(order.created_at))}</p></div>
        </header>
        <section class="invoice-meta">
          <div><h2>Facturé à</h2><p><strong>${recipientName}</strong></p><p>${escape(customer.email || '')}</p><p>${escape(customer.phone || '')}</p></div>
          <div><h2>Adresse de livraison</h2><p>${address || '—'}</p></div>
        </section>
        <table>
          <thead><tr><th>Article</th><th>Quantité</th><th>Prix unitaire</th><th>Total</th></tr></thead>
          <tbody>${items || '<tr><td colspan="4">Aucun détail d’article enregistré.</td></tr>'}</tbody>
        </table>
        <div class="invoice-total"><span>Livraison&nbsp;&nbsp;</span><span>${money(order.delivery_fee)}</span></div>
        <div class="invoice-total"><span>Total&nbsp;&nbsp;</span><span>${money(order.total)}</span></div>
        <p class="invoice-status">Paiement : ${escape([order.payment_status, order.payment_method].filter(Boolean).join(', '))} · Commande : ${escape(order.status)}</p>
        <script>window.addEventListener('load', () => window.print());</script>
      </body>
      </html>`;
    invoiceWindow.opener = null;
    invoiceWindow.document.write(invoiceHtml);
    invoiceWindow.document.close();
  }

  async function openOrderInfo(orderId, focusTags = false) {
    const order = orders.find(item => item.id === orderId);
    if (!order) return;
    selectedInfoOrderId = order.id;
    document.querySelector('#orderInfoDialogTitle').textContent = orderReference(order);
    document.querySelector('#orderInfoContent').innerHTML = '<p>Chargement des informations…</p>';
    setStatus(adminStatus, '');
    renderOrderInfo(order, []);
    document.querySelector('#orderActivity').textContent = 'Chargement…';
    document.querySelector('#orderInfoDialog').showModal();
    if (focusTags) window.setTimeout(() => document.querySelector('#orderTagInput')?.focus(), 0);
    try {
      const { data, error } = await client
        .from('order_activity').select('*').eq('order_id', order.id).order('created_at');
      if (error) throw error;
      renderOrderInfo(order, data || []);
    } catch (error) {
      setStatus(adminStatus, error.message || 'Impossible de charger l’activité de la commande.', true);
      document.querySelector('#orderActivity').textContent = 'Impossible de charger l’activité.';
    }
  }

  async function openOrderConversation(orderId) {
    const order = orders.find(item => item.id === orderId);
    if (!order) return;
    selectedOrderId = order.id;
    document.querySelector('#orderConversationDialogTitle').textContent = orderReference(order);
    document.querySelector('#adminConversation').innerHTML = '<p>Chargement de la conversation…</p>';
    document.querySelector('#adminReplyForm').reset();
    setStatus(document.querySelector('#adminReplyStatus'), '');
    setStatus(adminStatus, '');
    const account = profiles.find(profile => profile.id === order.user_id);
    document.querySelector('#orderConversationCustomer').textContent = account?.full_name || 'Compte client';
    document.querySelector('#orderConversationEmail').textContent = account?.email || order.customer?.accountEmail || 'Aucun courriel de compte renseigné';
    const whatsapp = document.querySelector('#orderWhatsApp');
    const whatsappUrl = whatsappLink(order);
    if (whatsappUrl) {
      whatsapp.href = whatsappUrl;
      whatsapp.removeAttribute('aria-disabled');
      whatsapp.classList.remove('is-disabled');
    } else {
      whatsapp.removeAttribute('href');
      whatsapp.setAttribute('aria-disabled', 'true');
      whatsapp.classList.add('is-disabled');
    }
    document.querySelector('#orderConversationDialog').showModal();
    try {
      const { data, error } = await client
        .from('order_messages').select('*').eq('order_id', order.id).order('created_at');
      if (error) throw error;
      renderOrderConversation(order, data || []);
    } catch (error) {
      setStatus(adminStatus, error.message || 'Impossible de charger le détail de la commande.', true);
      document.querySelector('#adminConversation').textContent = 'Impossible de charger la conversation.';
    }
  }

  function getVisibleMessages() {
    const statusFilter = document.querySelector('#messageStatusFilter').value;
    const dateFilter = document.querySelector('#messageDateFilter').value;
    const searchTerm = document.querySelector('#messagesSearch').value.trim().toLocaleLowerCase('fr');
    const now = new Date();
    const visible = messages.filter(message => {
      const isSent = message.direction === 'outbound';
      const dateValue = new Date(message.created_at);
      let matchesDate = true;
      if (dateFilter === 'today') {
        matchesDate = dateValue.toDateString() === now.toDateString();
      } else if (dateFilter !== 'all') {
        matchesDate = Number.isFinite(dateValue.getTime())
          && dateValue.getTime() >= now.getTime() - Number(dateFilter) * 24 * 60 * 60 * 1000;
      }

      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'sent' && isSent)
        || (statusFilter === 'unread' && !isSent && !message.is_read)
        || (statusFilter === 'read' && !isSent && message.is_read);
      const searchText = [
        message.id, message.email, message.name, message.subject, message.body, message.phone
      ].join(' ').toLocaleLowerCase('fr');
      return matchesDate && matchesStatus && (!searchTerm || searchText.includes(searchTerm));
    });
    return visible;
  }

  function renderAdminMessageSettings() {
    const form = document.querySelector('#adminMessageSettingsForm');
    if (!form) return;
    form.elements.recipient_email.value = messageSettings?.recipient_email || '';
    form.elements.whatsapp_recipient.value = messageSettings?.whatsapp_recipient || '+15149517978';
    const status = document.querySelector('#adminMessageSettingsStatus');
    if (messageSettingsError) {
      setStatus(status, 'Exécutez supabase/admin-messages.sql pour activer ces paramètres.', true);
    } else {
      setStatus(status, '');
    }
  }

  function getMessageProfile(message) {
    const email = String(message.email || '').trim().toLowerCase();
    return profiles.find(profile => String(profile.email || '').trim().toLowerCase() === email);
  }

  function renderMessages() {
    const visible = getVisibleMessages();
    const pageCount = Math.max(1, Math.ceil(visible.length / messagePageSize));
    currentMessagePage = Math.min(currentMessagePage, pageCount);
    const pageMessages = visible.slice((currentMessagePage - 1) * messagePageSize, currentMessagePage * messagePageSize);

    document.querySelector('#messagesTable').innerHTML = pageMessages.map(message => {
      const isSent = message.direction === 'outbound';
      const profile = getMessageProfile(message);
      const whatsappOptIn = profile ? Boolean(profile.whatsapp_opt_in) : Boolean(message.whatsapp_opt_in);
      const latestReply = messageReplies
        .filter(reply => String(reply.message_id) === String(message.id))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
      const stateLabel = !isSent
        ? message.is_read ? 'Lu' : 'Nouveau'
        : !latestReply ? 'En attente'
          : latestReply.email_status === 'sent' && (!whatsappOptIn || latestReply.whatsapp_status === 'sent')
            ? 'Message envoyé'
            : latestReply.email_status === 'sent' || latestReply.whatsapp_status === 'sent'
              ? 'Envoi partiel'
              : 'Échec d’envoi';
      const stateClass = !isSent || stateLabel === 'Message envoyé' ? 'success' : 'warning';
      const subject = message.subject || (isSent ? 'Message envoyé par Survival Food' : 'Message sans sujet');
      const filterLabel = whatsappOptIn
        ? 'WhatsApp autorisé'
        : 'E-mail';
      return `<tr class="${!isSent && !message.is_read ? 'admin-unread' : ''}">
        <td><input type="checkbox" data-message-select="${escape(message.id)}" aria-label="Sélectionner le message ${escape(message.id)}" ${selectedMessageIds.has(String(message.id)) ? 'checked' : ''}></td>
        <td class="admin-message-email"><a href="mailto:${encodeURIComponent(message.email)}">${escape(message.email)}</a></td>
        <td class="admin-message-subject"><strong>${escape(subject)}</strong><small>${escape(message.name)}</small></td>
        <td title="${escape(filterLabel)}"><i class="${filterLabel === 'WhatsApp autorisé' ? 'fa-brands fa-whatsapp' : 'fa-solid fa-envelope'} admin-message-filter-icon" aria-hidden="true"></i><span class="sr-only">${escape(filterLabel)}</span></td>
        <td>${escape(date(message.created_at))}</td>
        <td><span class="admin-badge ${stateClass}">${stateLabel}</span></td>
        <td>${isSent ? 'Survival Food' : 'Service client'}</td>
        <td>${isSent ? 'E-mail' : 'Contact'}</td>
        <td>${escape(message.id)}</td>
        <td><div class="admin-message-manage">
          <button class="admin-message-info" type="button" data-message-info="${escape(message.id)}">Infos</button>
          <button class="admin-message-delete" type="button" data-message-delete="${escape(message.id)}">Supprimer</button>
        </div></td>
      </tr>`;
    }).join('') || '<tr><td colspan="10" class="admin-messages-empty">Aucun message ne correspond aux filtres.</td></tr>';

    document.querySelector('#messagePaginationInfo').textContent = `Page ${currentMessagePage} sur ${pageCount}`;
    document.querySelector('#messageCurrentPage').textContent = String(currentMessagePage);
    document.querySelectorAll('[data-message-page]').forEach(button => {
      const action = button.dataset.messagePage;
      button.disabled = action === 'first' || action === 'previous'
        ? currentMessagePage === 1
        : currentMessagePage === pageCount;
    });
    const boxes = [...document.querySelectorAll('[data-message-select]')];
    const selectedOnPage = boxes.filter(box => box.checked).length;
    const selectAll = document.querySelector('#selectVisibleMessages');
    selectAll.checked = boxes.length > 0 && selectedOnPage === boxes.length;
    selectAll.indeterminate = selectedOnPage > 0 && selectedOnPage < boxes.length;
    document.querySelector('#selectedMessagesCount').textContent = String(selectedMessageIds.size);
  }

  function renderAdminMessageThread(message) {
    const isSent = message.direction === 'outbound';
    const profile = getMessageProfile(message);
    const customerPhone = profile?.phone || message.phone || '';
    const whatsappOptIn = profile ? Boolean(profile.whatsapp_opt_in) : Boolean(message.whatsapp_opt_in);
    const notification = messageNotifications.find(item => String(item.message_id) === String(message.id));
    const replies = messageReplies
      .filter(reply => String(reply.message_id) === String(message.id))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const initialSend = isSent ? replies.find(reply => reply.body === message.body) : null;
    const history = replies.filter(reply => reply !== initialSend);
    const original = `
      <article class="admin-message-original">
        <strong>${escape(message.name)} · ${escape(message.email)}</strong>
        <p><strong>${escape(message.subject || (isSent ? 'Message envoyé' : 'Message reçu'))}</strong></p>
        <p>${escape(message.body).replace(/\n/g, '<br>')}</p>
        <small>${escape(date(message.created_at))}</small>
        ${initialSend ? `<p class="admin-message-delivery">E-mail : ${escape(deliveryLabel(initialSend.email_status))} · WhatsApp : ${escape(deliveryLabel(initialSend.whatsapp_status))}</p>` : ''}
      </article>`;
    const replyCards = history.map(reply => {
      const files = Array.isArray(reply.attachments) ? reply.attachments : [];
      const attachmentList = files.map(file => `<p><i class="fa-solid fa-paperclip" aria-hidden="true"></i> ${escape(file.name || 'Fichier')}</p>`).join('');
      return `<article class="admin-message-reply">
        <header><strong>Survival Food</strong><time>${escape(date(reply.created_at))}</time></header>
        <p>${escape(reply.body).replace(/\n/g, '<br>')}</p>
        ${attachmentList}
        <p class="admin-message-delivery">E-mail : ${escape(deliveryLabel(reply.email_status))} · WhatsApp : ${escape(deliveryLabel(reply.whatsapp_status))}
          ${reply.email_error ? `<br>${escape(reply.email_error)}` : ''}
          ${reply.whatsapp_error ? `<br>${escape(reply.whatsapp_error)}` : ''}
        </p>
      </article>`;
    }).join('');
    const migrationNote = messageRepliesError
      ? `<p class="form-status is-error">Exécutez supabase/admin-messages.sql pour activer l’historique des réponses.</p>`
      : '';
    document.querySelector('#adminMessageThread').innerHTML = `
      ${migrationNote}
      <article class="admin-message-meta">
        <p><strong>Nom :</strong> ${escape(message.name)}</p>
        <p><strong>E-mail :</strong> ${escape(message.email)}</p>
        <p><strong>Sujet :</strong> ${escape(message.subject || '—')}</p>
        <p><strong>WhatsApp :</strong> ${escape(customerPhone || 'Non renseigné')} · ${whatsappOptIn ? 'Consentement donné' : 'Pas de consentement'}</p>
        <p><strong>Reçu le :</strong> ${escape(date(message.created_at))}</p>
        ${notification ? `<p><strong>Notification e-mail :</strong> ${escape(deliveryLabel(notification.email_status))}${notification.email_error ? ` · ${escape(notification.email_error)}` : ''}</p>
        <p><strong>Notification WhatsApp :</strong> ${escape(deliveryLabel(notification.whatsapp_status))}${notification.whatsapp_error ? ` · ${escape(notification.whatsapp_error)}` : ''}</p>` : ''}
      </article>
      ${original}${replyCards || '<p class="admin-message-empty-thread">Aucune réponse enregistrée.</p>'}`;
  }

  async function openAdminMessage(messageId = '') {
    const dialog = document.querySelector('#adminMessageDialog');
    const form = document.querySelector('#adminMessageForm');
    const recipientFields = document.querySelector('#adminMessageRecipient');
    const nameInput = document.querySelector('#adminMessageName');
    const emailInput = document.querySelector('#adminMessageEmail');
    const subjectInput = document.querySelector('#adminMessageSubject');
    const isNewMessage = !messageId;
    selectedMessageId = String(messageId || '');
    form.reset();
    setStatus(document.querySelector('#adminMessageStatus'), '');
    document.querySelector('#adminMessageCharacterCount').textContent = '0';
    recipientFields.hidden = !isNewMessage;
    nameInput.required = isNewMessage;
    emailInput.required = isNewMessage;
    subjectInput.required = isNewMessage;
    document.querySelector('#adminMessageBodyLabel').textContent = isNewMessage ? 'Message' : 'Réponse au message';
    document.querySelector('#adminMessageDialogTitle').textContent = isNewMessage ? 'Nouveau message' : `Message ${messageId}`;

    if (isNewMessage) {
      document.querySelector('#adminMessageThread').innerHTML = '<p class="admin-message-compose-note">Le message sera envoyé par e-mail. WhatsApp ne sera utilisé que si le client a donné son accord.</p>';
      dialog.showModal();
      emailInput.focus();
      return;
    }

    const message = messages.find(item => String(item.id) === String(messageId));
    if (!message) return;
    renderAdminMessageThread(message);
    dialog.showModal();
    if (message.direction !== 'outbound' && !message.is_read) {
      try {
        const { error } = await client.from('messages').update({ is_read: true }).eq('id', message.id);
        if (error) throw error;
        message.is_read = true;
        renderMessages();
      } catch (error) {
        setStatus(adminStatus, error.message || 'Impossible de marquer le message comme lu.', true);
      }
    }
    document.querySelector('#adminMessageBody').focus();
  }

  function applyMessageFormat(format) {
    const textarea = document.querySelector('#adminMessageBody');
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = textarea.value.slice(start, end);
    const markers = {
      bold: ['**', '**'],
      italic: ['*', '*'],
      underline: ['__', '__']
    };
    if (format === 'list') {
      const lineStart = textarea.value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      textarea.setRangeText('- ', lineStart, lineStart, 'end');
    } else {
      const [before, after] = markers[format];
      textarea.setRangeText(`${before}${selected || 'texte'}${after}`, start, end, 'select');
    }
    textarea.focus();
    document.querySelector('#adminMessageCharacterCount').textContent = String(textarea.value.length);
  }

  async function getMessageAttachments() {
    const files = [...document.querySelector('#adminMessageAttachments').files];
    if (files.length > 5) {
      throw new Error('Choisissez au maximum cinq pièces jointes.');
    }
    const totalSize = files.reduce((sum, file) => sum + file.size, 0);
    if (totalSize > 4 * 1024 * 1024) {
      throw new Error('La taille totale des pièces jointes ne peut pas dépasser 4 Mo.');
    }
    return Promise.all(files.map(async file => {
      if (!file.size) throw new Error(`Le fichier ${file.name} est vide.`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = '';
      for (let index = 0; index < bytes.length; index += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
      }
      return {
        name: file.name,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
        content: btoa(binary)
      };
    }));
  }

  function renderClients() {
    const customers = new Map();
    profiles.forEach(profile => {
      if (adminUserIds.has(profile.id)) return;
      const email = String(profile.email || '').trim().toLowerCase();
      if (!email) return;
      customers.set(email, {
        customer: profile,
        orders: 0,
        createdAt: profile.created_at,
        latest: null
      });
    });
    orders.forEach(order => {
      if (adminUserIds.has(order.user_id)) return;
      const customer = order.customer || {};
      const profile = profiles.find(item => item.id === order.user_id);
      const email = String(profile?.email || customer.accountEmail || customer.email || '').trim().toLowerCase();
      if (!email) return;
      const existing = customers.get(email) || {
        customer: profile || { ...customer, email: customer.accountEmail || customer.email },
        orders: 0,
        createdAt: profile?.created_at || null,
        latest: null
      };
      if (!existing.customer.full_name && !existing.customer.firstName && profile) existing.customer = profile;
      existing.orders++;
      if (!existing.latest || new Date(order.created_at) > new Date(existing.latest)) existing.latest = order.created_at;
      customers.set(email, existing);
    });
    document.querySelector('#clientsTable').innerHTML = [...customers.entries()]
      .sort((a, b) => customerName(a[1].customer).localeCompare(customerName(b[1].customer), 'fr'))
      .map(([email, record]) => `<tr><td>${escape(customerName(record.customer))}</td>
        <td><a href="mailto:${encodeURIComponent(email)}">${escape(email)}</a></td>
        <td>${escape(record.customer.phone || '—')}</td><td>${record.orders}</td>
        <td>${escape(date(record.latest))}</td><td>${escape(date(record.createdAt))}</td></tr>`)
      .join('') || '<tr><td colspan="6">Aucun client enregistré.</td></tr>';
  }

  function renderAll() {
    renderDashboard();
    renderProducts();
    renderOrders();
    renderMessages();
    renderClients();
  }

  async function openAdmin(session) {
    if (openingSession || !session) return;
    openingSession = true;
    client = window.requireSupabaseClient();
    try {
      const { data: isAdmin, error } = await client.rpc('is_admin');
      if (error) throw error;
      if (!isAdmin) {
        await client.auth.signOut();
        showLogin('Ce compte ne possède pas les droits administrateur.');
        return;
      }
      loginPanel.hidden = true;
      adminPanel.hidden = false;
      document.querySelector('#adminEmail').textContent = session.user.email || '';
      await loadData();
      subscribeToAdminMessages();
    } catch (error) {
      showLogin(error.message || 'Impossible de vérifier les droits administrateur.');
    } finally {
      openingSession = false;
    }
  }

  if (!client) {
    setupNotice.hidden = false;
    setupNotice.textContent = 'Supabase n’est pas configuré. Suivez les étapes du README pour activer l’accès sécurisé.';
    loginForm.querySelector('button[type="submit"]').disabled = true;
  }

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!client) return;
    setStatus(loginStatus, '');
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const credentials = Object.fromEntries(new FormData(loginForm));
      const { data, error } = await client.auth.signInWithPassword(credentials);
      if (error) throw error;
      await openAdmin(data.session);
    } catch (error) {
      setStatus(loginStatus, error.message || 'Connexion impossible.', true);
    } finally {
      button.disabled = false;
    }
  });

  client?.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => {
      if (session) openAdmin(session);
      else if (!adminPanel.hidden) showLogin();
    }, 0);
  });

  client?.auth.getSession().then(({ data, error }) => {
    if (error) setStatus(loginStatus, error.message, true);
    else if (data.session) openAdmin(data.session);
  });

  document.querySelectorAll('.admin-nav').forEach(button => {
    button.addEventListener('click', () => navigate(button.dataset.page));
  });

  document.querySelector('#logoutButton').addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    if (error) setStatus(adminStatus, error.message, true);
  });

  document.querySelector('#ordersTable').addEventListener('click', event => {
    const invoiceButton = event.target.closest('[data-order-invoice]');
    const infoButton = event.target.closest('[data-order-info]');
    const conversationButton = event.target.closest('[data-order-conversation]');
    const tagButton = event.target.closest('[data-order-tag-info]');
    if (invoiceButton) {
      openOrderInvoice(invoiceButton.dataset.orderInvoice);
    } else if (infoButton) {
      infoButton.closest('details')?.removeAttribute('open');
      openOrderInfo(infoButton.dataset.orderInfo);
    } else if (conversationButton) {
      conversationButton.closest('details')?.removeAttribute('open');
      openOrderConversation(conversationButton.dataset.orderConversation);
    } else if (tagButton) {
      tagButton.closest('details')?.removeAttribute('open');
      openOrderInfo(tagButton.dataset.orderTagInfo, true);
    }
  });

  document.querySelector('#closeOrderInfoDialog').addEventListener('click', () => {
    document.querySelector('#orderInfoDialog').close();
  });
  document.querySelector('#orderInfoDialog').addEventListener('click', event => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector('#orderInfoContent').addEventListener('submit', async event => {
    const form = event.target.closest('#orderTagsForm');
    if (!form) return;
    event.preventDefault();
    const order = orders.find(item => item.id === selectedInfoOrderId);
    const tag = String(new FormData(form).get('tag') || '').trim();
    const tags = Array.isArray(order?.tags) ? order.tags : [];
    if (!order || !tag) return;
    if (tag.length > 40) {
      setStatus(document.querySelector('#orderTagsStatus'), 'Une balise ne peut pas dépasser 40 caractères.', true);
      return;
    }
    if (tags.length >= 10) {
      setStatus(document.querySelector('#orderTagsStatus'), 'Une commande peut avoir jusqu’à 10 balises.', true);
      return;
    }
    if (tags.some(existing => existing.toLocaleLowerCase('fr') === tag.toLocaleLowerCase('fr'))) {
      setStatus(document.querySelector('#orderTagsStatus'), 'Cette balise existe déjà sur la commande.', true);
      return;
    }
    if (await saveOrderTags(order, [...tags, tag])) form.reset();
  });
  document.querySelector('#orderInfoContent').addEventListener('click', async event => {
    const button = event.target.closest('[data-remove-order-tag]');
    if (!button) return;
    const order = orders.find(item => item.id === selectedInfoOrderId);
    const index = Number(button.dataset.removeOrderTag);
    const tags = Array.isArray(order?.tags) ? order.tags : [];
    if (!order || !Number.isSafeInteger(index) || index < 0 || index >= tags.length) return;
    await saveOrderTags(order, tags.filter((_tag, tagIndex) => tagIndex !== index));
  });
  document.querySelector('#closeOrderConversationDialog').addEventListener('click', () => {
    document.querySelector('#orderConversationDialog').close();
  });
  document.querySelector('#orderConversationDialog').addEventListener('click', event => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector('#adminReplyForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body') || '').trim();
    const button = form.querySelector('button[type="submit"]');
    if (!selectedOrderId || !body) return;
    button.disabled = true;
    setStatus(document.querySelector('#adminReplyStatus'), '');
    let messageSaved = false;
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error('La session administrateur a expiré. Reconnectez-vous.');
      const { error } = await client.from('order_messages').insert({
        order_id: selectedOrderId,
        sender_id: userData.user.id,
        sender_role: 'admin',
        body
      });
      if (error) throw error;
      messageSaved = true;
      form.reset();
      const { data: conversation, error: conversationError } = await client
        .from('order_messages').select('*').eq('order_id', selectedOrderId).order('created_at');
      if (conversationError) {
        setStatus(document.querySelector('#adminReplyStatus'), `Message envoyé, mais l’actualisation a échoué : ${conversationError.message}`, true);
        return;
      }
      const order = orders.find(item => item.id === selectedOrderId);
      if (order) renderOrderConversation(order, conversation || []);
      setStatus(document.querySelector('#adminReplyStatus'), 'Message envoyé dans la conversation.');
    } catch (error) {
      const message = error.message || 'erreur inconnue';
      setStatus(
        document.querySelector('#adminReplyStatus'),
        messageSaved ? `Message envoyé, mais l’actualisation a échoué : ${message}` : `Impossible d’envoyer le message : ${message}`,
        true
      );
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector('#ordersTable').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-order-select]');
    if (!checkbox) return;
    if (checkbox.checked) selectedOrderIds.add(checkbox.dataset.orderSelect);
    else selectedOrderIds.delete(checkbox.dataset.orderSelect);
    updateOrderSelectionControls();
  });
  document.querySelector('#selectVisibleOrders').addEventListener('change', event => {
    document.querySelectorAll('#ordersTable [data-order-select]').forEach(checkbox => {
      if (event.currentTarget.checked) selectedOrderIds.add(checkbox.dataset.orderSelect);
      else selectedOrderIds.delete(checkbox.dataset.orderSelect);
    });
    renderOrders();
  });
  document.querySelectorAll('[data-order-page]').forEach(button => {
    button.addEventListener('click', () => {
      const pageCount = Math.max(1, Math.ceil(getVisibleOrders().length / orderPageSize));
      switch (button.dataset.orderPage) {
        case 'first': currentOrderPage = 1; break;
        case 'previous': currentOrderPage = Math.max(1, currentOrderPage - 1); break;
        case 'next': currentOrderPage = Math.min(pageCount, currentOrderPage + 1); break;
        case 'last': currentOrderPage = pageCount; break;
      }
      renderOrders();
    });
  });
  document.querySelector('#orderPageSize').addEventListener('change', event => {
    orderPageSize = Number(event.currentTarget.value);
    currentOrderPage = 1;
    renderOrders();
  });
  [
    '#orderPaymentFilter', '#orderTagFilter', '#orderDateFilter',
    '#orderTypeFilter', '#orderClientFilter', '#orderStatusFilter'
  ].forEach(selector => {
    document.querySelector(selector).addEventListener('change', () => {
      currentOrderPage = 1;
      renderOrders();
    });
  });
  document.querySelector('#ordersSearch').addEventListener('input', () => {
    currentOrderPage = 1;
    renderOrders();
  });
  document.querySelector('#exportOrders').addEventListener('click', () => {
    const exportOrders = selectedOrderIds.size
      ? orders.filter(order => selectedOrderIds.has(order.id))
      : getVisibleOrders();
    const columns = ['Référence', 'Destinataire', 'Courriel destinataire', 'Compte client', 'Téléphone', 'Adresse', 'Ville', 'Province', 'Code postal', 'Pays', 'Date', 'Livraison', 'Total', 'Paiement', 'Mode de paiement', 'État', 'Balises', 'Articles'];
    const csvCell = value => {
      let text = String(value ?? '');
      if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows = exportOrders.map(order => {
      const customer = order.customer || {};
      const items = (order.order_items || []).map(item => `${item.product_name} x ${item.quantity}`).join('; ');
      return [
        orderReference(order), orderClientName(order), customer.email,
        profiles.find(profile => profile.id === order.user_id)?.email || customer.accountEmail,
        customer.phone,
        customer.address, customer.city, customer.province, customer.postal, customer.country, order.created_at,
        order.delivery_fee, order.total, order.payment_status, order.payment_method, order.status, (order.tags || []).join('; '), items
      ].map(csvCell);
    });
    const csv = `\uFEFF${[columns.map(csvCell), ...rows].map(row => row.join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `commandes-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  deliveryForm.addEventListener('submit', async event => {
    event.preventDefault();
    const status = document.querySelector('#deliveryStatus');
    const button = deliveryForm.querySelector('button');
    button.disabled = true;
    setStatus(status, '');
    try {
      const { data, error } = await client.from('shop_settings')
        .update({
          delivery_fee: Number(deliveryForm.elements.delivery_fee.value),
          interac_email: deliveryForm.elements.interac_email.value.trim()
        })
        .eq('id', 1).select('delivery_fee,interac_email').single();
      if (error) throw error;
      setStatus(status, `Enregistré. Livraison : ${money(data.delivery_fee)}. Interac : ${data.interac_email || 'non proposé'}.`);
    } catch (error) {
      setStatus(status, error.message || 'Impossible d’enregistrer la livraison et le paiement.', true);
    } finally {
      button.disabled = false;
    }
  });

  function showPhotoPreviews() {
    productPhotoFields.forEach(field => {
      const preview = productForm.querySelector(`[data-photo-preview="${field}"]`);
      const file = productForm.elements[`${field}File`].files[0];
      const url = productForm.elements[field].value.trim();
      URL.revokeObjectURL(preview.src);
      preview.hidden = !file && !/^https?:\/\//i.test(url);
      if (preview.hidden) preview.removeAttribute('src');
      else preview.src = file ? URL.createObjectURL(file) : url;
    });
  }
  productForm.querySelector('.admin-photos').addEventListener('change', showPhotoPreviews);

  document.querySelector('#newProductButton').addEventListener('click', () => {
    productForm.reset();
    showPhotoPreviews();
    productForm.elements.existingId.value = '';
    productForm.elements.active.checked = true;
    document.querySelector('#productFormTitle').textContent = 'Nouvel article';
    document.querySelector('#productStatus').textContent = '';
    productForm.hidden = false;
    productForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  document.querySelector('#cancelProductButton').addEventListener('click', () => {
    productForm.hidden = true;
    productForm.reset();
  });

  productForm.addEventListener('submit', async event => {
    event.preventDefault();
    const formData = new FormData(productForm);
    const existingId = String(formData.get('existingId') || '');
    const name = String(formData.get('name') || '').trim();
    const imageFiles = productPhotoFields
      .map(field => [field, formData.get(`${field}File`)])
      .filter(([, file]) => file instanceof File && file.size > 0);
    const imageUrls = Object.fromEntries(productPhotoFields.map(field => [field, String(formData.get(field) || '').trim()]));
    if (imageFiles.some(([, file]) => !productImageExtensions.has(file.type))) {
      setStatus(document.querySelector('#productStatus'), 'Choisissez des images JPG, PNG ou WebP.', true);
      return;
    }
    if (imageFiles.some(([, file]) => file.size > productImageMaxSize)) {
      setStatus(document.querySelector('#productStatus'), 'Chaque image ne doit pas dépasser 10 Mo.', true);
      return;
    }
    if (Object.values(imageUrls).some(url => url && !/^https?:\/\//i.test(url))) {
      setStatus(document.querySelector('#productStatus'), 'L’adresse d’une image doit commencer par http:// ou https://.', true);
      return;
    }
    const id = existingId || name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!id) {
      setStatus(document.querySelector('#productStatus'), 'Le nom doit contenir au moins une lettre ou un chiffre.', true);
      return;
    }
    if (!existingId && products.some(item => item.id === id)) {
      setStatus(document.querySelector('#productStatus'), 'Un article utilise déjà ce nom. Choisissez un nom différent.', true);
      return;
    }
    const product = {
      id,
      name,
      category: String(formData.get('category') || '').trim(),
      price: Number(formData.get('price')),
      stock: Number(formData.get('stock')),
      ...imageUrls,
      description: String(formData.get('description') || '').trim(),
      active: productForm.elements.active.checked
    };
    const button = productForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(document.querySelector('#productStatus'), '');
    const uploadedImagePaths = [];
    let productSaved = false;
    try {
      for (const [field, imageFile] of imageFiles) {
        const extension = productImageExtensions.get(imageFile.type);
        const imagePath = `${id}/${crypto.randomUUID()}.${extension}`;
        const imageStorage = client.storage.from(productImageBucket);
        const { error: uploadError } = await imageStorage.upload(imagePath, imageFile, {
          cacheControl: '3600',
          contentType: imageFile.type,
          upsert: false
        });
        if (uploadError) throw uploadError;
        uploadedImagePaths.push(imagePath);
        product[field] = imageStorage.getPublicUrl(imagePath).data.publicUrl;
      }
      const request = existingId
        ? client.from('products').update(product).eq('id', existingId)
        : client.from('products').insert(product);
      const { error } = await request;
      if (error) throw error;
      productSaved = true;
      productForm.hidden = true;
      await loadData();
      setStatus(adminStatus, 'Article enregistré.');
    } catch (error) {
      let message = error.message || 'Impossible d’enregistrer l’article.';
      if (uploadedImagePaths.length && !productSaved) {
        try {
          const { error: cleanupError } = await client.storage.from(productImageBucket).remove(uploadedImagePaths);
          if (cleanupError) message += ` L’image importée n’a pas pu être supprimée : ${cleanupError.message}`;
        } catch (cleanupError) {
          message += ` L’image importée n’a pas pu être supprimée : ${cleanupError.message || 'erreur réseau'}`;
        }
      }
      if (productSaved) {
        setStatus(adminStatus, `Article enregistré, mais l’actualisation a échoué : ${message}`, true);
      } else {
        setStatus(document.querySelector('#productStatus'), message, true);
      }
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector('#productsTable').addEventListener('click', async event => {
    const editButton = event.target.closest('[data-edit-product]');
    const toggleButton = event.target.closest('[data-toggle-product]');
    if (editButton) {
      const product = products.find(item => item.id === editButton.dataset.editProduct);
      if (!product) return;
      productForm.reset();
      productForm.elements.existingId.value = product.id;
      productForm.elements.name.value = product.name;
      productForm.elements.category.value = product.category;
      productForm.elements.price.value = product.price;
      productForm.elements.stock.value = product.stock;
      productPhotoFields.forEach(field => { productForm.elements[field].value = product[field] || ''; });
      showPhotoPreviews();
      productForm.elements.description.value = product.description || '';
      productForm.elements.active.checked = product.active;
      document.querySelector('#productFormTitle').textContent = `Modifier : ${product.name}`;
      document.querySelector('#productStatus').textContent = '';
      productForm.hidden = false;
      productForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (toggleButton) {
      const product = products.find(item => item.id === toggleButton.dataset.toggleProduct);
      if (!product) return;
      toggleButton.disabled = true;
      try {
        const { error } = await client.from('products').update({ active: !product.active }).eq('id', product.id);
        if (error) throw error;
        await loadData();
      } catch (error) {
        renderProducts();
        setStatus(adminStatus, error.message || 'Impossible de modifier la visibilité.', true);
      }
    }
  });

  document.querySelector('#ordersTable').addEventListener('change', async event => {
    const select = event.target.closest('[data-order-status]');
    if (!select) return;
    select.disabled = true;
    try {
      const { error } = await client.from('orders').update({ status: select.value }).eq('id', select.dataset.orderStatus);
      if (error) throw error;
      await loadData();
    } catch (error) {
      renderOrders();
      setStatus(adminStatus, error.message || 'Impossible de modifier la commande.', true);
    }
  });

  document.querySelector('#ordersTable').addEventListener('change', async event => {
    const select = event.target.closest('[data-order-payment]');
    if (!select) return;
    select.disabled = true;
    try {
      const { error } = await client.from('orders')
        .update({ payment_status: select.value })
        .eq('id', select.dataset.orderPayment);
      if (error) throw error;
      await loadData();
    } catch (error) {
      renderOrders();
      setStatus(adminStatus, error.message || 'Impossible de modifier le paiement.', true);
    }
  });

  document.querySelector('#messagesTable').addEventListener('click', async event => {
    const infoButton = event.target.closest('[data-message-info]');
    const deleteButton = event.target.closest('[data-message-delete]');
    if (infoButton) {
      await openAdminMessage(infoButton.dataset.messageInfo);
      return;
    }
    if (!deleteButton || !window.confirm('Supprimer définitivement ce message et son historique ?')) return;
    deleteButton.disabled = true;
    try {
      const { error } = await client.from('messages').delete().eq('id', deleteButton.dataset.messageDelete);
      if (error) throw error;
      selectedMessageIds.delete(String(deleteButton.dataset.messageDelete));
      await loadData();
      setStatus(adminStatus, 'Message supprimé.');
    } catch (error) {
      setStatus(adminStatus, error.message || 'Impossible de supprimer le message.', true);
    } finally {
      deleteButton.disabled = false;
    }
  });
  document.querySelector('#adminMessageSettingsForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.querySelector('#adminMessageSettingsStatus');
    const button = form.querySelector('button[type="submit"]');
    const recipientEmail = String(form.elements.recipient_email.value || '').trim().toLowerCase();
    const whatsappRecipient = String(form.elements.whatsapp_recipient.value || '').replace(/[\s()-]/g, '');
    if (whatsappRecipient && !/^\+[1-9]\d{7,14}$/.test(whatsappRecipient)) {
      setStatus(status, 'Saisissez un numéro WhatsApp valide au format international (+...).', true);
      return;
    }

    button.disabled = true;
    setStatus(status, '');
    try {
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error('Votre session administrateur a expiré. Reconnectez-vous.');
      const { error } = await client.from('admin_message_settings').upsert({
        id: 1,
        recipient_email: recipientEmail,
        whatsapp_recipient: whatsappRecipient,
        updated_by: userData.user.id,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      await loadData();
      setStatus(status, 'Coordonnées de réception enregistrées.');
    } catch (error) {
      setStatus(status, error.message || 'Impossible d’enregistrer les coordonnées.', true);
    } finally {
      button.disabled = false;
    }
  });
  document.querySelector('#newAdminMessage').addEventListener('click', () => openAdminMessage());
  document.querySelector('#closeAdminMessageDialog').addEventListener('click', () => {
    document.querySelector('#adminMessageDialog').close();
  });
  document.querySelector('#adminMessageDialog').addEventListener('click', event => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.querySelector('#adminMessageDialog').addEventListener('click', event => {
    const button = event.target.closest('[data-message-format]');
    if (button) applyMessageFormat(button.dataset.messageFormat);
  });
  document.querySelector('#adminMessageBody').addEventListener('input', event => {
    document.querySelector('#adminMessageCharacterCount').textContent = String(event.currentTarget.value.length);
  });
  document.querySelector('#adminMessageForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body') || '').trim();
    const submitButton = document.querySelector('#sendAdminMessage');
    const status = document.querySelector('#adminMessageStatus');
    if (!body) {
      setStatus(status, 'Écrivez un message avant de l’envoyer.', true);
      return;
    }
    submitButton.disabled = true;
    setStatus(status, 'Envoi par e-mail et vérification WhatsApp…');
    try {
      const attachments = await getMessageAttachments();
      const payload = {
        messageId: selectedMessageId || null,
        recipientName: String(form.elements.recipientName.value || '').trim(),
        recipientEmail: String(form.elements.recipientEmail.value || '').trim(),
        subject: String(form.elements.subject.value || '').trim(),
        body,
        attachments
      };
      const { data, error } = await client.functions.invoke('send-admin-message', { body: payload });
      if (error) throw new Error(await window.getFunctionErrorMessage(error));
      if (!data?.messageId) throw new Error('Le service n’a pas confirmé le message envoyé.');
      await loadData();
      await openAdminMessage(String(data.messageId));
      const summary = `E-mail : ${data.emailStatus}. WhatsApp : ${data.whatsappStatus}.`;
      setStatus(document.querySelector('#adminMessageStatus'), summary, data.emailStatus !== 'sent' || data.whatsappStatus === 'failed');
      if (data.emailError || data.whatsappError) {
        setStatus(document.querySelector('#adminMessageStatus'), [
          summary, data.emailError, data.whatsappError
        ].filter(Boolean).join(' '), true);
      }
    } catch (error) {
      setStatus(status, error.message || 'Impossible d’envoyer le message.', true);
    } finally {
      submitButton.disabled = false;
    }
  });
  document.querySelector('#messagesSearch').addEventListener('input', () => {
    currentMessagePage = 1;
    renderMessages();
  });
  ['#messageStatusFilter', '#messageDateFilter'].forEach(selector => {
    document.querySelector(selector).addEventListener('change', () => {
      currentMessagePage = 1;
      renderMessages();
    });
  });
  document.querySelector('#messagePageSize').addEventListener('change', event => {
    messagePageSize = Number(event.currentTarget.value);
    currentMessagePage = 1;
    renderMessages();
  });
  document.querySelectorAll('[data-message-page]').forEach(button => {
    button.addEventListener('click', () => {
      const pageCount = Math.max(1, Math.ceil(getVisibleMessages().length / messagePageSize));
      switch (button.dataset.messagePage) {
        case 'first': currentMessagePage = 1; break;
        case 'previous': currentMessagePage = Math.max(1, currentMessagePage - 1); break;
        case 'next': currentMessagePage = Math.min(pageCount, currentMessagePage + 1); break;
        case 'last': currentMessagePage = pageCount; break;
      }
      renderMessages();
    });
  });
  document.querySelector('#messagesTable').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-message-select]');
    if (!checkbox) return;
    if (checkbox.checked) selectedMessageIds.add(checkbox.dataset.messageSelect);
    else selectedMessageIds.delete(checkbox.dataset.messageSelect);
    renderMessages();
  });
  document.querySelector('#selectVisibleMessages').addEventListener('change', event => {
    document.querySelectorAll('#messagesTable [data-message-select]').forEach(checkbox => {
      if (event.currentTarget.checked) selectedMessageIds.add(checkbox.dataset.messageSelect);
      else selectedMessageIds.delete(checkbox.dataset.messageSelect);
    });
    renderMessages();
  });
  document.querySelector('#exportMessages').addEventListener('click', () => {
    const exportMessages = selectedMessageIds.size
      ? messages.filter(message => selectedMessageIds.has(String(message.id)))
      : getVisibleMessages();
    const csvCell = value => {
      let text = String(value ?? '');
      if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const columns = ['#', 'Nom', 'E-mail', 'Sujet', 'Message', 'Date', 'État', 'WhatsApp'];
    const rows = exportMessages.map(message => [
      message.id, message.name, message.email, message.subject, message.body, message.created_at,
      message.direction === 'outbound' ? 'Envoyé' : message.is_read ? 'Lu' : 'Nouveau',
      message.whatsapp_opt_in ? message.phone : ''
    ].map(csvCell));
    const csv = `\uFEFF${[columns.map(csvCell), ...rows].map(row => row.join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `messages-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.querySelector('#adminSearch')?.addEventListener('input', event => {
    if (currentPage === 'orders') renderOrders();
    else {
      const term = event.target.value.trim().toLocaleLowerCase('fr');
      document.querySelectorAll(`#page-${currentPage} tbody tr`).forEach(row => {
        row.hidden = !row.textContent.toLocaleLowerCase('fr').includes(term);
      });
    }
  });

  document.querySelector('#adminRefresh')?.addEventListener('click', () => {
    loadData().catch(error => setStatus(adminStatus, error.message, true));
  });

  showLogin();
});
