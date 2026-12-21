import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    if (req.method !== "POST") return respond({ error: "Método não permitido." }, 405);
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return respond({ error: "Sessão não informada." }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = authHeader.slice(7);
    const authClient = createClient(url, anonKey);
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return respond({ error: "Sessão inválida ou expirada." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: actor, error: actorError } = await admin
      .from("profiles").select("role, blocked").eq("id", authData.user.id).single();
    if (actorError || actor?.role !== "Administrador" || actor?.blocked) {
      return respond({ error: "Somente um administrador ativo pode cadastrar usuários." }, 403);
    }

    const body = await req.json();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!name || !email || password.length < 8) {
      return respond({ error: "Informe nome, e-mail válido e senha com pelo menos 8 caracteres." }, 400);
    }

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: name },
    });
    if (createError || !created.user) return respond({ error: createError?.message || "Não foi possível criar o usuário." }, 400);

    const { error: profileError } = await admin.from("profiles").upsert({
      id: created.user.id, full_name: name, email, role: "Suporte", blocked: false,
    }, { onConflict: "id" });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      return respond({ error: "Usuário não foi concluído no cadastro de perfil: " + profileError.message }, 500);
    }
    return respond({ user: { id: created.user.id, name, email, role: "Suporte" } }, 201);
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : "Erro interno ao cadastrar usuário." }, 500);
  }
});