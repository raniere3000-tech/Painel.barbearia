// DEMONSTRAÇÃO: troca o Supabase por um Postgres que roda dentro do navegador (PGlite).
// Usa o MESMO banco de verdade (a migração do sistema), com dados fictícios.
// Tudo fica só neste navegador. Não há servidor, não há dados reais e não há senha.
'use strict';
(() => {
  const BASE = new URL('.', document.currentScript.src).href.replace(/js\/$/, '');
  const CHAVE_SESSAO = 'agenda-demo-usuario';
  const PASTA = 'idb://agenda-demo-v1';
  const ROTULO = { 'admin@demo.com': 'Administrador da plataforma', 'dono@demo.com': 'Dono da barbearia', 'lucas@demo.com': 'Barbeiro (acesso limitado)' };

  // ---------------------------------------------------------------- banco
  let promessa = null;
  function banco() {
    if (!promessa) promessa = abrir();
    return promessa;
  }
  async function abrir() {
    aviso('Preparando a demonstração…');
    const { PGlite } = await import(BASE + 'vendor/pglite/index.js');
    const { btree_gist } = await import(BASE + 'vendor/pglite/contrib/btree_gist.js');
    const { pgcrypto } = await import(BASE + 'vendor/pglite/contrib/pgcrypto.js');
    let db;
    try { db = await PGlite.create(PASTA, { extensions: { btree_gist, pgcrypto } }); }
    catch (e) { db = await PGlite.create({ extensions: { btree_gist, pgcrypto } }); } // sem IndexedDB: só na memória
    const pronto = await db.query(`select to_regclass('public.agendamentos') is not null as ok`);
    if (!pronto.rows[0].ok) {
      aviso('Criando a barbearia de exemplo…');
      for (const f of ['demo/base.sql', 'demo/migracao.sql', 'demo/semente.sql']) {
        const r = await fetch(BASE + f);
        await db.exec(await r.text());
      }
    }
    aviso('');
    return db;
  }

  function quem() {
    try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO) || 'null'); } catch { return null; }
  }

  // Roda como o visitante (anon) ou como a pessoa logada (authenticated), igual ao Supabase.
  async function comoUsuario(fn) {
    const db = await banco();
    const u = quem();
    const r = await db.transaction(async (tx) => {
      await tx.query(`select set_config('role', $1, true), set_config('request.jwt.claim.sub', $2, true),
        set_config('request.headers', $3, true)`, [u ? 'authenticated' : 'anon', u ? u.id : '', JSON.stringify({ 'x-forwarded-for': IP })]);
      return fn(tx);
    });
    await db.syncToFs(); // grava no navegador na hora (a transação sozinha não grava)
    return r;
  }
  // Cada visita ganha um IP fictício, para o limite por IP não travar quem testa várias vezes.
  const IP = `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;
  const erro = (e) => ({ message: e.message || String(e), code: e.code || '', details: e.detail || null, hint: e.hint || null });

  // ---------------------------------------------------------------- rpc
  let funcoes = null;
  async function infoFuncoes() {
    if (!funcoes) {
      const db = await banco();
      const r = await db.query(`select proname, proretset, prorettype = 'void'::regtype as vazio from pg_proc where pronamespace = 'public'::regnamespace`);
      funcoes = Object.fromEntries(r.rows.map((x) => [x.proname, x]));
    }
    return funcoes;
  }
  async function rpc(nome, args = {}) {
    try {
      const f = (await infoFuncoes())[nome];
      if (!f || !/^[a-z_]+$/.test(nome)) throw new Error('Função não encontrada');
      const chaves = Object.keys(args || {}).filter((k) => /^[a-z_0-9]+$/.test(k));
      const lista = chaves.map((k, i) => `${k} => $${i + 1}`).join(', ');
      const valores = chaves.map((k) => valor(args[k]));
      const sql = f.proretset ? `select to_jsonb(t) as r from public.${nome}(${lista}) t`
        : f.vazio ? `select public.${nome}(${lista}) is null as r` : `select to_jsonb(public.${nome}(${lista})) as r`;
      const res = await comoUsuario((tx) => tx.query(sql, valores));
      const data = f.proretset ? res.rows.map((x) => x.r) : f.vazio ? null : res.rows[0]?.r ?? null;
      return { data, error: null };
    } catch (e) { return { data: null, error: erro(e) }; }
  }
  const valor = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v);

  // ---------------------------------------------------------------- tabelas (só o que o painel usa)
  class Consulta {
    constructor(tabela) { this.t = tabela; this.op = 'select'; this.filtros = []; this.ordem = []; this.lim = null; this.um = false; this.dados = null; }
    select() { return this; }
    insert(d) { this.op = 'insert'; this.dados = Array.isArray(d) ? d : [d]; return this; }
    update(d) { this.op = 'update'; this.dados = d; return this; }
    delete() { this.op = 'delete'; return this; }
    eq(c, v) { this.filtros.push([c, 'eq', v]); return this; }
    or(txt) { this.filtros.push([null, 'or', txt]); return this; }
    order(c, o = {}) { this.ordem.push(`x.${nomeOk(c)} ${o.ascending === false ? 'desc' : 'asc'}`); return this; }
    limit(n) { this.lim = Number(n) | 0; return this; }
    single() { this.um = true; return this; }
    then(ok, falha) { return this.rodar().then(ok, falha); }
    async rodar() {
      try {
        const t = `public.${nomeOk(this.t)}`;
        const p = [];
        const where = this.filtros.map(([c, tipo, v]) => {
          if (tipo === 'eq') { p.push(v); return `x.${nomeOk(c)} = $${p.length}`; }
          return '(' + v.split(',').map((parte) => {
            const [col, oper, ...resto] = parte.split('.');
            if (oper === 'is' && resto[0] === 'null') return `x.${nomeOk(col)} is null`;
            p.push(resto.join('.')); return `x.${nomeOk(col)} = $${p.length}`;
          }).join(' or ') + ')';
        });
        const w = where.length ? ` where ${where.join(' and ')}` : '';
        let sql;
        if (this.op === 'select') {
          sql = `select to_jsonb(x) as r from ${t} x${w}${this.ordem.length ? ' order by ' + this.ordem.join(', ') : ''}${this.lim ? ' limit ' + this.lim : ''}`;
        } else if (this.op === 'insert') {
          const cols = [...new Set(this.dados.flatMap((d) => Object.keys(d)))].map(nomeOk);
          p.push(JSON.stringify(this.dados));
          sql = `insert into ${t} (${cols.join(', ')}) select ${cols.join(', ')} from jsonb_populate_recordset(null::${t}, $${p.length})`;
        } else if (this.op === 'update') {
          const cols = Object.keys(this.dados).map(nomeOk);
          p.push(JSON.stringify(this.dados));
          sql = `update ${t} x set ${cols.map((c) => `${c} = n.${c}`).join(', ')} from jsonb_populate_record(null::${t}, $${p.length}) n${w}`;
        } else {
          if (!w) throw new Error('delete sem filtro');
          sql = `delete from ${t} x${w}`;
        }
        const res = await comoUsuario((tx) => tx.query(sql, p));
        if (this.op !== 'select') return { data: null, error: null };
        const linhas = res.rows.map((x) => x.r);
        if (this.um) return linhas.length === 1 ? { data: linhas[0], error: null } : { data: null, error: { message: 'Nenhuma linha' } };
        return { data: linhas, error: null };
      } catch (e) { return { data: null, error: erro(e) }; }
    }
  }
  function nomeOk(n) { if (!/^[a-z_][a-z_0-9]*$/.test(n)) throw new Error('nome inválido'); return n; }

  // ---------------------------------------------------------------- login (demonstração: sem senha)
  const ouvintes = [];
  const auth = {
    async getSession() { const u = quem(); return { data: { session: u ? { user: u } : null }, error: null }; },
    async getUser() { return { data: { user: quem() }, error: null }; },
    async signInWithPassword({ email }) {
      const db = await banco();
      const r = await db.query('select id, email from auth.users where email = lower($1)', [String(email || '').trim()]);
      if (!r.rows.length) return { data: null, error: { message: 'Invalid login credentials' } };
      localStorage.setItem(CHAVE_SESSAO, JSON.stringify(r.rows[0]));
      return { data: { user: r.rows[0] }, error: null };
    },
    async signOut() { localStorage.removeItem(CHAVE_SESSAO); ouvintes.forEach((f) => f('SIGNED_OUT', null)); return { error: null }; },
    async updateUser() { return { data: {}, error: null }; }, // na demonstração não há senha para trocar
    onAuthStateChange(f) { ouvintes.push(f); return { data: { subscription: { unsubscribe() {} } } }; },
  };

  // ---------------------------------------------------------------- função "contas" (cria logins), com as mesmas regras
  const PERMS = ['agenda_todos', 'clientes', 'financeiro', 'configurar'];
  async function contas(corpo) {
    const falha = (erroCod) => ({ data: null, error: { message: erroCod, context: { json: async () => ({ erro: erroCod }) } } });
    const eu = quem();
    if (!eu) return falha('sem_login');
    const { data: acesso, error } = await rpc('meu_acesso');
    if (error) return falha('sem_permissao');
    const db = await banco();
    const emailOk = (e) => typeof e === 'string' && /^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$/i.test(e);
    const nomeBom = (n) => typeof n === 'string' && n.trim().length >= 1 && n.trim().length <= 60;
    const senhaOk = (s) => typeof s === 'string' && s.length >= 10 && s.length <= 72;
    const registra = (b, acao, detalhe) => db.query('insert into public.auditoria(barbearia_id, user_id, acao, detalhe) values ($1, $2, $3, $4)', [b, eu.id, acao, JSON.stringify(detalhe)]);
    const novoLogin = async (email) => {
      const r = await db.query('insert into auth.users(id, email) values (gen_random_uuid(), lower($1)) on conflict do nothing returning id', [email]);
      return r.rows[0]?.id;
    };
    try {
      if (corpo.acao === 'criar_dono') {
        if (!acesso.admin) return falha('sem_permissao');
        if (!emailOk(corpo.email) || !nomeBom(corpo.nome) || !senhaOk(corpo.senha)) return falha('dados_invalidos');
        if (await emailUsado(db, corpo.email)) return falha('email_em_uso_ou_invalido');
        const id = await novoLogin(corpo.email);
        await db.query(`insert into public.membros(user_id, barbearia_id, papel, nome, email) values ($1, $2, 'dono', $3, lower($4))`, [id, corpo.barbearia_id, corpo.nome.trim(), corpo.email]);
        await registra(corpo.barbearia_id, 'criar_dono', { email: corpo.email });
        return { data: { ok: true }, error: null };
      }
      const m = acesso.membro;
      if (!m || m.papel !== 'dono') return falha('sem_permissao');
      const minha = m.barbearia_id;
      const daCasa = async (uid) => (await db.query(`select user_id, email from public.membros where user_id = $1 and barbearia_id = $2 and papel = 'barbeiro'`, [uid, minha])).rows[0];
      if (corpo.acao === 'criar_barbeiro') {
        if (!emailOk(corpo.email) || !nomeBom(corpo.nome) || !senhaOk(corpo.senha)) return falha('dados_invalidos');
        if (await emailUsado(db, corpo.email)) return falha('email_em_uso_ou_invalido');
        const perms = (corpo.permissoes || []).filter((p) => PERMS.includes(p));
        const id = await novoLogin(corpo.email);
        await db.query(`insert into public.membros(user_id, barbearia_id, papel, barbeiro_id, nome, email, permissoes) values ($1, $2, 'barbeiro', $3, $4, lower($5), $6)`,
          [id, minha, corpo.barbeiro_id || null, corpo.nome.trim(), corpo.email, perms]);
        await registra(minha, 'criar_barbeiro', { email: corpo.email, permissoes: perms });
        return { data: { ok: true }, error: null };
      }
      if (corpo.acao === 'trocar_senha') {
        const alvo = await daCasa(corpo.user_id);
        if (!alvo) return falha('sem_permissao');
        await registra(minha, 'trocar_senha_barbeiro', { email: alvo.email });
        return { data: { ok: true }, error: null };
      }
      if (corpo.acao === 'remover_barbeiro') {
        const alvo = await daCasa(corpo.user_id);
        if (!alvo) return falha('sem_permissao');
        await db.query('delete from auth.users where id = $1', [alvo.user_id]);
        await registra(minha, 'remover_barbeiro', { email: alvo.email });
        return { data: { ok: true }, error: null };
      }
      return falha('acao_desconhecida');
    } catch (e) { return falha('falha'); }
  }
  async function emailUsado(db, email) {
    return (await db.query('select 1 from auth.users where email = lower($1)', [email])).rows.length > 0;
  }

  window.supabase = {
    createClient() {
      return { rpc, from: (t) => new Consulta(t), auth, functions: { invoke: (nome, { body } = {}) => contas(body || {}) } };
    },
  };

  // ---------------------------------------------------------------- faixa da demonstração e atalhos de entrada
  function aviso(txt) {
    const el = document.getElementById('demo-carregando');
    if (el) { el.textContent = txt; el.hidden = !txt; }
  }
  document.addEventListener('DOMContentLoaded', () => {
    const faixa = document.createElement('div');
    faixa.className = 'demo-faixa';
    faixa.innerHTML = `<p><strong>Demonstração.</strong> Dados fictícios, guardados só neste navegador.
      <a href="${BASE}painel.html">Painel</a> · <a href="${BASE}index.html?b=exemplo">Página de agendamento</a></p>
      <button type="button" class="botao mini sec" id="demo-zerar">Recomeçar do zero</button>
      <p id="demo-carregando" class="demo-carregando" role="status" hidden></p>`;
    document.body.prepend(faixa);
    banco().catch(() => aviso('Este navegador não conseguiu abrir a demonstração. Tente o Chrome ou o Edge atualizados.'));
    document.getElementById('demo-zerar').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.certeza !== 'sim') { b.dataset.certeza = 'sim'; b.textContent = 'Toque de novo para apagar tudo'; return; }
      localStorage.removeItem(CHAVE_SESSAO);
      try { (await banco()).close(); } catch {}
      try {
        const lista = indexedDB.databases ? await indexedDB.databases() : [{ name: '/pglite/agenda-demo-v1' }];
        lista.filter((x) => (x.name || '').includes('agenda-demo-v1')).forEach((x) => indexedDB.deleteDatabase(x.name));
      } catch {}
      location.href = BASE + 'painel.html';
    });
    // Na demonstração tudo abre na mesma aba (o banco do navegador só pode estar aberto em uma aba).
    document.addEventListener('click', (ev) => {
      const a = ev.target.closest('a[target="_blank"]');
      if (a && a.origin === location.origin) { ev.preventDefault(); location.href = a.href; }
    });
    const form = document.getElementById('form-entrar');
    if (form) {
      const caixa = document.createElement('div');
      caixa.className = 'demo-entrar';
      caixa.innerHTML = `<p><strong>Entrar sem senha (demonstração)</strong></p>` +
        Object.entries(ROTULO).map(([email, nome]) => `<button type="button" class="botao sec" data-demo="${email}">${nome}</button>`).join('');
      form.prepend(caixa);
      caixa.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-demo]');
        if (!b) return;
        document.getElementById('e-email').value = b.dataset.demo;
        document.getElementById('e-senha').value = 'demonstracao';
        form.requestSubmit();
      });
    }
  });
})();
