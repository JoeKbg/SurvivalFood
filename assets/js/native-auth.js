import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";

const redirectUrl = window.SURVIVAL_FOOD_NATIVE_AUTH_REDIRECT;
let supabaseClient = window.supabaseClient;

async function handleCallback(url) {
  if (!supabaseClient || !redirectUrl || !url.startsWith(redirectUrl)) return;

  const callback = new URL(url);
  const hash = new URLSearchParams(callback.hash.slice(1));
  const isRecovery = callback.searchParams.get("type") === "recovery"
    || hash.get("type") === "recovery";
  const providerError = callback.searchParams.get("error_description")
    || hash.get("error_description");
  if (providerError) throw new Error(providerError);

  const code = callback.searchParams.get("code");
  if (code) {
    const { error } = await supabaseClient.auth.exchangeCodeForSession(code);
    if (error) throw error;
  } else {
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    if (!accessToken || !refreshToken) {
      throw new Error("Le fournisseur de connexion n’a pas retourné de session.");
    }

    const { error } = await supabaseClient.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken
    });
    if (error) throw error;
  }

  if (isRecovery) {
    window.nativeAuthRecoveryRequested = true;
    window.dispatchEvent(new Event("native-auth:password-recovery"));
  }
}

if (window.Capacitor?.isNativePlatform()) {
  App.addListener("appUrlOpen", ({ url }) => {
    handleCallback(url).catch(error => {
      console.error("Échec du retour de connexion natif :", error);
      window.dispatchEvent(new CustomEvent("native-auth:error", { detail: error.message }));
    });
  });

  App.getLaunchUrl().then(result => {
    if (result?.url) {
      handleCallback(result.url).catch(error => {
        console.error("Échec du retour de connexion natif :", error);
        window.dispatchEvent(new CustomEvent("native-auth:error", { detail: error.message }));
      });
    }
  }).catch(error => {
    console.error("Impossible de lire le lien de lancement :", error);
  });

  window.nativeAuth = {
    async signIn(client, provider) {
      supabaseClient = client;
      const { data, error } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: redirectUrl, skipBrowserRedirect: true }
      });
      if (error) throw error;
      if (!data.url) throw new Error("Supabase n’a pas fourni l’adresse de connexion.");
      await Browser.open({ url: data.url });
    }
  };
}
