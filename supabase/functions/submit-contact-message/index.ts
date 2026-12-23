import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);

function normalizePhone(value: string) {
  const phone = value.replace(/[^\d+]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : "";
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Méthode non autorisée." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "La fonction Supabase n’est pas complètement configurée." }, 500);
  }
  if (!authorization) return jsonResponse({ error: "Connectez-vous pour envoyer un message." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return jsonResponse({ error: "Votre session est invalide. Reconnectez-vous." }, 401);

  let input: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Requête invalide.");
    }
    input = parsed as Record<string, unknown>;
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Requête invalide." }, 400);
  }

  const name = typeof input.name === "string" && input.name.trim()
    ? input.name.trim()
    : String(userData.user.user_metadata?.full_name || userData.user.user_metadata?.name || "Client Survival Food").trim();
  const email = String(userData.user.email || "").trim().toLowerCase();
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  const phone = typeof input.phone === "string" ? normalizePhone(input.phone) : "";
  const whatsappOptIn = input.whatsapp_opt_in === true;
  if (
    !name || name.length > 120
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254
    || !subject || subject.length > 160 || /[\r\n]/.test(subject)
    || !body || body.length > 5000
    || (input.phone && !phone)
    || (whatsappOptIn && !phone)
  ) {
    return jsonResponse({ error: "Vérifiez votre nom, votre e-mail, votre sujet, votre message et votre numéro WhatsApp." }, 400);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const recentMessageThreshold = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count, error: rateLimitError } = await serviceClient.from("messages")
    .select("id", { count: "exact", head: true })
    .eq("email", email)
    .eq("direction", "inbound")
    .gte("created_at", recentMessageThreshold);
  if (rateLimitError) return jsonResponse({ error: `Impossible de vérifier le quota du formulaire : ${rateLimitError.message}` }, 503);
  if ((count || 0) >= 3) return jsonResponse({ error: "Limite atteinte : réessayez dans quelques minutes." }, 429);

  const { data: message, error: insertError } = await serviceClient.from("messages").insert({
    name,
    email,
    subject,
    phone,
    whatsapp_opt_in: whatsappOptIn,
    body,
    is_read: false,
    direction: "inbound",
    user_id: userData.user.id,
  }).select("id").single();
  if (insertError) return jsonResponse({ error: `Impossible d’enregistrer le message : ${insertError.message}` }, 500);

  const emailStatus = { value: "failed", error: "" };
  const whatsappStatus = { value: "skipped", error: "" };
  const { data: settings, error: settingsError } = await serviceClient
    .from("admin_message_settings")
    .select("recipient_email,whatsapp_recipient")
    .eq("id", 1)
    .maybeSingle();

  if (settingsError) {
    emailStatus.error = `Paramètres de réception indisponibles : ${settingsError.message}`;
    whatsappStatus.value = "failed";
    whatsappStatus.error = emailStatus.error;
  } else {
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("SURVIVAL_FOOD_EMAIL_FROM");
    if (!settings?.recipient_email) {
      emailStatus.error = "L’adresse e-mail de réception doit être définie dans l’administration.";
    } else if (!resendKey || !from) {
      emailStatus.error = "Configurez RESEND_API_KEY et SURVIVAL_FOOD_EMAIL_FROM dans les secrets Supabase.";
    } else {
      try {
        const emailResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from,
            to: [settings.recipient_email],
            reply_to: email,
            subject: `Message client : ${subject}`,
            html: `<p><strong>De :</strong> ${escapeHtml(name)} (${escapeHtml(email)})</p><p><strong>Sujet :</strong> ${escapeHtml(subject)}</p><p>${escapeHtml(body).replace(/\n/g, "<br>")}</p>`,
          }),
        });
        if (!emailResponse.ok) {
          const detail = await emailResponse.text();
          throw new Error(`Resend (${emailResponse.status}) : ${detail.slice(0, 400)}`);
        }
        emailStatus.value = "sent";
      } catch (error) {
        emailStatus.error = error instanceof Error ? error.message : "Échec de l’envoi de l’e-mail.";
      }
    }

    if (settings?.whatsapp_recipient) {
      const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
      const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
      const templateName = Deno.env.get("WHATSAPP_ADMIN_TEMPLATE_NAME");
      const language = Deno.env.get("WHATSAPP_ADMIN_TEMPLATE_LANGUAGE") || "fr";
      const apiVersion = Deno.env.get("WHATSAPP_GRAPH_API_VERSION") || "v22.0";
      if (!accessToken || !phoneNumberId || !templateName) {
        whatsappStatus.value = "failed";
        whatsappStatus.error = "Configurez les secrets WhatsApp et le modèle d’alerte administrateur dans Supabase.";
      } else {
        try {
          // Meta refuse les retours à la ligne et les espaces multiples dans un paramètre de modèle.
          const summary = `Nouveau message de ${name} (${email}) — ${subject} : ${body}`
            .replace(/\s+/g, " ").slice(0, 1024);
          const whatsappResponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: settings.whatsapp_recipient.replace(/^\+/, ""),
              type: "template",
              template: {
                name: templateName,
                language: { code: language },
                components: [{
                  type: "body",
                  parameters: [{ type: "text", text: summary }],
                }],
              },
            }),
          });
          if (!whatsappResponse.ok) {
            const detail = await whatsappResponse.text();
            throw new Error(`WhatsApp (${whatsappResponse.status}) : ${detail.slice(0, 400)}`);
          }
          whatsappStatus.value = "sent";
        } catch (error) {
          whatsappStatus.value = "failed";
          whatsappStatus.error = error instanceof Error ? error.message : "Échec de l’envoi WhatsApp.";
        }
      }
    }
  }

  const { error: notificationError } = await serviceClient.from("admin_message_notifications").insert({
    message_id: message.id,
    email_status: emailStatus.value,
    email_error: emailStatus.error,
    whatsapp_status: whatsappStatus.value,
    whatsapp_error: whatsappStatus.error,
  });

  if (notificationError) console.error("Archivage de la notification :", notificationError.message);

  // Le détail des notifications est réservé à l’administration (admin_message_notifications).
  return jsonResponse({ messageId: message.id });
});
