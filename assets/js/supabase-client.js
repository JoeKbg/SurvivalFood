(() => {
  const config = window.SUPABASE_CONFIG || {};
  const configured = Boolean(config.url && config.anonKey);

  if (configured && window.supabase?.createClient) {
    window.supabaseClient = window.supabase.createClient(config.url, config.anonKey);
  } else {
    window.supabaseClient = null;
  }

  window.requireSupabaseClient = () => {
    if (!window.supabaseClient) {
      throw new Error('Supabase n’est pas configuré. Consultez le guide de configuration dans README.md.');
    }
    return window.supabaseClient;
  };

  // Le message utile d’une fonction Edge est dans le corps de la réponse, pas dans error.message.
  window.getFunctionErrorMessage = async error => {
    const body = await error.context?.json?.().catch(() => null);
    return body?.error || error.message;
  };

  if (
    "serviceWorker" in navigator
    && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")
    && !window.Capacitor?.isNativePlatform()
  ) {
    const scriptUrl = document.currentScript?.src;
    const serviceWorkerUrl = scriptUrl
      ? new URL("../../service-worker.js", scriptUrl)
      : new URL("service-worker.js", document.baseURI);
    const serviceWorkerScope = new URL("./", serviceWorkerUrl).pathname;
    navigator.serviceWorker.register(serviceWorkerUrl, { scope: serviceWorkerScope })
      .catch(error => console.error("Échec de l’activation du mode hors ligne :", error));
  }
})();
