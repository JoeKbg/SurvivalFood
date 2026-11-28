window.signInWithOAuth = async ({ client, provider, redirectTo }) => {
  if (window.Capacitor?.isNativePlatform()) {
    if (!window.nativeAuth?.signIn) {
      throw new Error("La connexion native n’est pas prête. Fermez puis rouvrez l’application.");
    }
    return window.nativeAuth.signIn(client, provider);
  }

  return client.auth.signInWithOAuth({
    provider,
    options: { redirectTo }
  });
};

window.addEventListener("native-auth:error", event => {
  const status = document.querySelector("#accountStatus, #checkoutAuthStatus, #trackingStatus");
  if (!status) return;
  status.textContent = String(event.detail || "La connexion a échoué. Réessayez.");
  status.classList.add("is-error");
});
