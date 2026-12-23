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

function emailHtml(body: string) {
  return `<div style="font:15px/1.6 Arial,sans-serif;color:#203841">${escapeHtml(body)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/__(.+?)__/g, "<u>$1</u>")
    .replace(/(^|\n)- (.+)/g, "$1• $2")
    .replace(/\n/g, "<br>")}</div>`;
}

function normalizePhone(value: string) {
  const phone = value.replace(/[^\d+]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone.slice(1) : "";
}

function validateAttachments(value: unknown) {
  if (!Array.isArray(value) || value.length > 5) {
    throw new Error("Choisissez au maximum cinq pièces jointes.");
  }
  const attachments = value.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Pièce jointe invalide.");
    const file = item as Record<string, unknown>;
    const name = typeof file.name === "string" ? file.name.replace(/[\\/]/g, "_").slice(0, 180) : "";
    const contentType = typeof file.contentType === "string" ? file.contentType.slice(0, 120) : "";
    const content = typeof file.content === "string" ? file.content : "";
    const size = Number(file.size);
    if (!name || !content || !/^[A-Za-z0-9+/]*={0,2}$/.test(content) || !Number.isSafeInteger(size) || size < 1) {
      throw new Error("Une pièce jointe est invalide.");
    }
    return { name, contentType, content, size };
  });
  if (attachments.reduce((sum, file) => sum + file.size, 0) > 4 * 1024 * 1024) {
    throw new Error("La taille totale des pièces jointes ne peut pas dépasser 4 Mo.");
  }
  return attachments;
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
  if (!authorization) return jsonResponse({ error: "Connexion administrateur requise." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return jsonResponse({ error: "Session administrateur invalide." }, 401);
  const { data: isAdmin, error: adminError } = await userClient.rpc("is_admin");
  if (adminError || !isAdmin) return jsonResponse({ error: "Accès réservé à l’administration." }, 403);

  let input: Record<string, unknown>;
  let attachments: ReturnType<typeof validateAttachments>;
  try {
    input = await request.json();
    attachments = validateAttachments(input.attachments ?? []);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Requête invalide." }, 400);
  }

  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body || body.length > 1000) return jsonResponse({ error: "Le message doit contenir entre 1 et 1000 caractères." }, 400);

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: repliesTableError } = await serviceClient.from("admin_message_replies").select("id").limit(1);
  if (repliesTableError) {
    return jsonResponse({ error: `Exécutez supabase/admin-messages.sql : ${repliesTableError.message}` }, 503);
  }
  const isNewMessage = input.messageId === null || input.messageId === undefined;
  let messageId = isNewMessage ? 0 : Number(input.messageId);
  let message: Record<string, unknown>;
  let profile: Record<string, unknown> | null = null;

  if (!isNewMessage) {
    if (!Number.isSafeInteger(messageId) || messageId < 1) return jsonResponse({ error: "Référence de message invalide." }, 400);
    const { data, error } = await serviceClient.from("messages").select("*").eq("id", messageId).maybeSingle();
    if (error) return jsonResponse({ error: `Impossible de charger le message : ${error.message}` }, 500);
    if (!data) return jsonResponse({ error: "Message introuvable." }, 404);
    message = data;
  } else {
    const name = typeof input.recipientName === "string" ? input.recipientName.trim() : "";
    const email = typeof input.recipientEmail === "string" ? input.recipientEmail.trim().toLowerCase() : "";
    const subject = typeof input.subject === "string" ? input.subject.trim() : "";
    if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !subject || subject.length > 160) {
      return jsonResponse({ error: "Nom, adresse e-mail et sujet valides obligatoires." }, 400);
    }
    const { data: matchingProfile, error: profileError } = await serviceClient
      .from("profiles")
      .select("id,phone,whatsapp_opt_in")
      .eq("email", email)
      .maybeSingle();
    if (profileError) return jsonResponse({ error: `Impossible de vérifier le profil du client : ${profileError.message}` }, 500);
    profile = matchingProfile;
    const { data, error } = await serviceClient.from("messages").insert({
      name,
      email,
      subject,
      phone: String(profile?.phone || ""),
      whatsapp_opt_in: Boolean(profile?.whatsapp_opt_in),
      body,
      is_read: true,
      direction: "outbound",
      user_id: profile?.id || null,
    }).select("*").single();
    if (error) return jsonResponse({ error: `Impossible de créer le message : ${error.message}` }, 500);
    message = data;
    messageId = Number(data.id);
  }

  if (!profile) {
    const email = String(message.email || "").toLowerCase();
    const { data, error } = await serviceClient.from("profiles")
      .select("phone,whatsapp_opt_in")
      .eq("email", email)
      .maybeSingle();
    if (error) return jsonResponse({ error: `Impossible de vérifier le profil du client : ${error.message}` }, 500);
    profile = data;
  }

  const metadata = attachments.map(({ name, contentType, size }) => ({ name, contentType, size }));
  const { data: reply, error: replyError } = await serviceClient.from("admin_message_replies")
    .insert({
      message_id: messageId,
      sender_id: userData.user.id,
      body,
      attachments: metadata,
      email_status: "pending",
      whatsapp_status: "pending",
    })
    .select("id")
    .single();
  if (replyError) return jsonResponse({ error: `Impossible d’enregistrer la réponse. Exécutez supabase/admin-messages.sql : ${replyError.message}` }, 500);

  const emailStatus = { value: "failed", error: "" };
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("SURVIVAL_FOOD_EMAIL_FROM");
  const emailSubject = String(message.subject || "").replace(/^re:\s*/i, "");
  if (!resendKey || !from) {
    emailStatus.error = "Configurez RESEND_API_KEY et SURVIVAL_FOOD_EMAIL_FROM dans les secrets Supabase.";
  } else {
    try {
      const emailResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [String(message.email)],
          subject: isNewMessage
            ? emailSubject || `Message ${messageId}`
            : `Re: ${emailSubject || `Message ${messageId}`}`,
          html: emailHtml(body),
          attachments: attachments.map(({ name, content }) => ({ filename: name, content })),
        }),
      });
      if (!emailResponse.ok) {
        const detail = await emailResponse.text();
        throw new Error(`Resend (${emailResponse.status}) : ${detail.slice(0, 500)}`);
      }
      emailStatus.value = "sent";
    } catch (error) {
      emailStatus.error = error instanceof Error ? error.message : "Échec de l’envoi de l’e-mail.";
    }
  }

  const whatsappStatus = { value: "skipped", error: "" };
  const phone = normalizePhone(String(profile?.phone || message.phone || ""));
  const whatsappOptIn = message.direction === "inbound"
    ? Boolean(message.whatsapp_opt_in)
    : Boolean(profile?.whatsapp_opt_in || message.whatsapp_opt_in);
  if (!whatsappOptIn) {
    whatsappStatus.error = "Le client n’a pas autorisé les messages WhatsApp.";
  } else if (!phone) {
    whatsappStatus.value = "failed";
    whatsappStatus.error = "Aucun numéro WhatsApp international valide n’est enregistré.";
  } else {
    const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
    const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME");
    const language = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE") || "fr";
    const apiVersion = Deno.env.get("WHATSAPP_GRAPH_API_VERSION") || "v22.0";
    if (!accessToken || !phoneNumberId || !templateName) {
      whatsappStatus.value = "failed";
      whatsappStatus.error = "Configurez les secrets de l’API WhatsApp Business dans Supabase.";
    } else {
      try {
        const whatsappResponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: phone,
            type: "template",
            template: {
              name: templateName,
              language: { code: language },
              components: [{
                type: "body",
                // Meta refuse les retours à la ligne et les espaces multiples dans un paramètre de modèle.
                parameters: [{ type: "text", text: body.replace(/\s+/g, " ").slice(0, 1024) }],
              }],
            },
          }),
        });
        if (!whatsappResponse.ok) {
          const detail = await whatsappResponse.text();
          throw new Error(`WhatsApp (${whatsappResponse.status}) : ${detail.slice(0, 500)}`);
        }
        whatsappStatus.value = "sent";
      } catch (error) {
        whatsappStatus.value = "failed";
        whatsappStatus.error = error instanceof Error ? error.message : "Échec de l’envoi WhatsApp.";
      }
    }
  }

  const { error: updateError } = await serviceClient.from("admin_message_replies")
    .update({
      email_status: emailStatus.value,
      email_error: emailStatus.error,
      whatsapp_status: whatsappStatus.value,
      whatsapp_error: whatsappStatus.error,
    })
    .eq("id", reply.id);
  if (updateError) {
    return jsonResponse({
      error: `L’envoi a été tenté, mais son état n’a pas pu être enregistré : ${updateError.message}`,
      messageId,
      emailStatus: emailStatus.value,
      whatsappStatus: whatsappStatus.value,
    }, 500);
  }

  return jsonResponse({
    messageId,
    emailStatus: emailStatus.value,
    emailError: emailStatus.error,
    whatsappStatus: whatsappStatus.value,
    whatsappError: whatsappStatus.error,
  });
});
