window.getAuthRedirectUrl = targetPath => {
  if (window.Capacitor?.isNativePlatform()) {
    if (!window.SURVIVAL_FOOD_NATIVE_AUTH_REDIRECT) {
      throw new Error("L’adresse de retour de l’application n’est pas configurée.");
    }
    return window.SURVIVAL_FOOD_NATIVE_AUTH_REDIRECT;
  }
  return new URL(targetPath, location.href).href;
};

window.signInWithOAuth = async ({ client, provider, redirectTo }) => {
  if (window.Capacitor?.isNativePlatform()) {
    if (!window.nativeAuth?.signIn) {
      throw new Error("La connexion native n’est pas prête. Fermez puis rouvrez l’application.");
    }
    return window.nativeAuth.signIn(client, provider);
  }

  // Sans choix explicite, Google reprend le dernier compte utilisé.
  return client.auth.signInWithOAuth({
    provider,
    options: { redirectTo, queryParams: { prompt: "select_account" } }
  });
};

window.addEventListener("native-auth:error", event => {
  const status = document.querySelector("#accountStatus, #checkoutAuthStatus, #trackingStatus");
  if (!status) return;
  status.textContent = String(event.detail || "La connexion a échoué. Réessayez.");
  status.classList.add("is-error");
});
