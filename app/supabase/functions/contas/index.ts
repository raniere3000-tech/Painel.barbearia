// Função "contas": cria e remove logins do painel.
// - Administrador da plataforma: cria o login do dono de uma barbearia.
// - Dono: cria, troca a senha e remove o login dos barbeiros da própria barbearia.
// A chave service_role fica só aqui, no servidor (variável de ambiente do Supabase). Nunca vai para o site.
// Sem bibliotecas externas: só fetch para as APIs do próprio Supabase.

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Sites que podem chamar a função. Separe por vírgula no segredo ORIGENS (ex.: https://seusite.github.io).
const ORIGENS = (Deno.env.get("ORIGENS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const PERMISSOES = ["agenda_todos", "clientes", "financeiro", "configurar"];

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") ?? "";
  const ok = ORIGENS.length === 0 || ORIGENS.includes(o);
  return {
    "Access-Control-Allow-Origin": ok ? (o || "*") : "null",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function resposta(req: Request, corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

const emailOk = (e: unknown) => typeof e === "string" && /^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$/i.test(e);
const senhaOk = (s: unknown) => typeof s === "string" && s.length >= 10 && s.length <= 72;
const nomeOk = (n: unknown) => typeof n === "string" && n.trim().length >= 1 && n.trim().length <= 60;
const uuidOk = (u: unknown) => typeof u === "string" && /^[0-9a-f-]{36}$/i.test(u);

const adm = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };

async function api(caminho: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_BASE}${caminho}`, init);
  const texto = await r.text();
  let dados: unknown = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
  return { ok: r.ok, status: r.status, dados: dados as any };
}
const tabela = (t: string, q = "", init: RequestInit = {}) =>
  api(`/rest/v1/${t}${q}`, { ...init, headers: { ...adm, Prefer: "return=representation", ...(init.headers ?? {}) } });
const criaLogin = (email: string, senha: string) =>
  api("/auth/v1/admin/users", { method: "POST", headers: adm, body: JSON.stringify({ email, password: senha, email_confirm: true }) });
const apagaLogin = (id: string) => api(`/auth/v1/admin/users/${id}`, { method: "DELETE", headers: adm });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return resposta(req, { erro: "metodo" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return resposta(req, { erro: "sem_login" }, 401);

  // Quem está chamando: o Auth confirma o login e o banco diz o papel da pessoa.
  const doUsuario = { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const eu = await api("/auth/v1/user", { headers: doUsuario });
  if (!eu.ok || !eu.dados?.id) return resposta(req, { erro: "sem_login" }, 401);
  const acesso = await api("/rest/v1/rpc/meu_acesso", { method: "POST", headers: doUsuario, body: "{}" });
  if (!acesso.ok) return resposta(req, { erro: "sem_permissao" }, 403);

  let corpo: Record<string, unknown>;
  try { corpo = await req.json(); } catch { return resposta(req, { erro: "corpo_invalido" }, 400); }
  const acao = corpo.acao;
  const ehAdmin = acesso.dados?.admin === true;
  const membro = acesso.dados?.membro as { barbearia_id: string; papel: string } | null;
  const ehDono = membro?.papel === "dono";

  const registra = (barbearia: string, oque: string, detalhe: unknown) =>
    tabela("auditoria", "", { method: "POST", body: JSON.stringify({ barbearia_id: barbearia, user_id: eu.dados.id, acao: oque, detalhe }) });

  try {
    if (acao === "criar_dono") {
      if (!ehAdmin) return resposta(req, { erro: "sem_permissao" }, 403);
      const { barbearia_id, email, senha, nome } = corpo;
      if (!uuidOk(barbearia_id) || !emailOk(email) || !senhaOk(senha) || !nomeOk(nome)) return resposta(req, { erro: "dados_invalidos" }, 400);
      const b = await tabela("barbearias", `?id=eq.${barbearia_id}&select=id`, { method: "GET" });
      if (!b.ok || !b.dados?.length) return resposta(req, { erro: "barbearia_nao_encontrada" }, 404);
      const u = await criaLogin(email as string, senha as string);
      if (!u.ok || !u.dados?.id) return resposta(req, { erro: "email_em_uso_ou_invalido" }, 400);
      const m = await tabela("membros", "", { method: "POST", body: JSON.stringify({
        user_id: u.dados.id, barbearia_id, papel: "dono", nome: (nome as string).trim(), email: (email as string).toLowerCase() }) });
      if (!m.ok) { await apagaLogin(u.dados.id); return resposta(req, { erro: "falha_ao_ligar" }, 500); }
      await registra(barbearia_id as string, "criar_dono", { email });
      return resposta(req, { ok: true });
    }

    if (!ehDono || !membro) return resposta(req, { erro: "sem_permissao" }, 403);
    const minha = membro.barbearia_id;

    // Confere que o login é de um barbeiro da mesma barbearia (nunca mexe no dono nem em outra barbearia).
    async function barbeiroDaCasa(userId: unknown) {
      if (!uuidOk(userId)) return null;
      const r = await tabela("membros", `?user_id=eq.${userId}&barbearia_id=eq.${minha}&papel=eq.barbeiro&select=user_id,email`, { method: "GET" });
      return r.ok && r.dados?.length ? r.dados[0] : null;
    }

    if (acao === "criar_barbeiro") {
      const { email, senha, nome, barbeiro_id, permissoes } = corpo;
      const perms = Array.isArray(permissoes) ? permissoes.filter((p) => PERMISSOES.includes(p as string)) : [];
      if (!emailOk(email) || !senhaOk(senha) || !nomeOk(nome)) return resposta(req, { erro: "dados_invalidos" }, 400);
      if (barbeiro_id != null) {
        if (!uuidOk(barbeiro_id)) return resposta(req, { erro: "barbeiro_invalido" }, 400);
        const r = await tabela("barbeiros", `?id=eq.${barbeiro_id}&barbearia_id=eq.${minha}&select=id`, { method: "GET" });
        if (!r.ok || !r.dados?.length) return resposta(req, { erro: "barbeiro_invalido" }, 400);
      }
      const c = await tabela("membros", `?barbearia_id=eq.${minha}&select=user_id`, { method: "GET" });
      if ((c.dados?.length ?? 0) >= 30) return resposta(req, { erro: "limite_de_logins" }, 400);
      const u = await criaLogin(email as string, senha as string);
      if (!u.ok || !u.dados?.id) return resposta(req, { erro: "email_em_uso_ou_invalido" }, 400);
      const m = await tabela("membros", "", { method: "POST", body: JSON.stringify({
        user_id: u.dados.id, barbearia_id: minha, papel: "barbeiro", barbeiro_id: barbeiro_id ?? null,
        nome: (nome as string).trim(), email: (email as string).toLowerCase(), permissoes: perms }) });
      if (!m.ok) { await apagaLogin(u.dados.id); return resposta(req, { erro: "falha_ao_ligar" }, 500); }
      await registra(minha, "criar_barbeiro", { email, permissoes: perms });
      return resposta(req, { ok: true });
    }

    if (acao === "trocar_senha") {
      const alvo = await barbeiroDaCasa(corpo.user_id);
      if (!alvo) return resposta(req, { erro: "sem_permissao" }, 403);
      if (!senhaOk(corpo.senha)) return resposta(req, { erro: "senha_fraca" }, 400);
      const r = await api(`/auth/v1/admin/users/${alvo.user_id}`, { method: "PUT", headers: adm, body: JSON.stringify({ password: corpo.senha }) });
      if (!r.ok) return resposta(req, { erro: "falha" }, 500);
      await registra(minha, "trocar_senha_barbeiro", { email: alvo.email });
      return resposta(req, { ok: true });
    }

    if (acao === "remover_barbeiro") {
      const alvo = await barbeiroDaCasa(corpo.user_id);
      if (!alvo) return resposta(req, { erro: "sem_permissao" }, 403);
      // Desliga primeiro (o banco para de liberar na hora), depois apaga o login.
      await tabela("membros", `?user_id=eq.${alvo.user_id}`, { method: "PATCH", body: JSON.stringify({ ativo: false }) });
      const r = await apagaLogin(alvo.user_id);
      if (!r.ok) return resposta(req, { erro: "falha" }, 500);
      await registra(minha, "remover_barbeiro", { email: alvo.email });
      return resposta(req, { ok: true });
    }

    return resposta(req, { erro: "acao_desconhecida" }, 400);
  } catch (_e) {
    return resposta(req, { erro: "falha" }, 500);
  }
});
