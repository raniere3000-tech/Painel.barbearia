// Entrar com o Google no app do cliente (opcional: agendar sem entrar continua funcionando).
// O Google entrega só nome e e-mail verificados. O WhatsApp o cliente informa uma vez, aqui.
// Ligado só quando CONFIG.loginGoogle = true (depois de configurar o Google no Supabase; veja o README).
'use strict';
(() => {
  const caixa = document.getElementById('conta');
  if (!caixa || !CONFIG.loginGoogle) return;
  caixa.hidden = false;
  const slug = CONFIG.slugFixo;
  const LOGO_G = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.7l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
  const corpo = (html) => { caixa.querySelector('[data-corpo]').innerHTML = html; };

  function telaEntrar() {
    corpo(`<p>Entre para ver seus horários e o cartão fidelidade em qualquer celular. É opcional: dá para agendar sem entrar.</p>
      <button class="botao-google espaco" type="button" id="g-entrar">${LOGO_G}<span>Continuar com o Google</span></button>
      <p class="pequeno suave espaco-p">O Google passa para a barbearia só seu nome e seu e-mail. Ninguém aqui vê sua senha.
      <a href="agendar.html#privacidade">Política de privacidade</a>.</p>`);
    $('#g-entrar').addEventListener('click', async () => {
      const volta = location.origin + location.pathname;
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: volta } });
      if (error) avisa('Não deu para abrir o login do Google agora. Tente de novo.');
    });
  }

  function telaCompletar(user, erro) {
    const nome = user.user_metadata?.full_name || user.user_metadata?.name || LOCAL.ler('dados', {})?.nome || '';
    const whats = LOCAL.ler('dados', {})?.whats || '';
    corpo(`<p>Falta só o seu WhatsApp, para a barbearia confirmar e lembrar o seu horário. Você entrou como <b>${esc(user.email)}</b>.</p>
      <form id="g-form" novalidate>
        <label for="g-nome">Nome</label>
        <input id="g-nome" autocomplete="name" maxlength="80" value="${esc(nome)}" required>
        <label for="g-whats">WhatsApp com DDD</label>
        <input id="g-whats" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(22) 99999-9999" maxlength="16" value="${esc(whats)}" required>
        <label class="marca"><input type="checkbox" id="g-novidades"> <span>${esc(TEXTO_NOVIDADES('TH Artes Barber Shop'))}</span></label>
        <p class="ajuda">Ao continuar, você concorda com os <a href="agendar.html#termos">termos</a> e com a <a href="agendar.html#privacidade">política de privacidade</a>.</p>
        <p class="aviso erro" id="g-erro" role="alert" ${erro ? '' : 'hidden'}>${esc(erro || '')}</p>
        <div class="linha"><button class="botao" type="submit">Continuar</button><button class="botao sec" type="button" id="g-sair">Sair</button></div>
      </form>`);
    $('#g-sair').addEventListener('click', sair);
    $('#g-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const novidades = $('#g-novidades').checked;
      try {
        const c = await rpc('vincular_conta', { p_slug: slug, p_nome: $('#g-nome').value, p_whatsapp: $('#g-whats').value,
          p_novidades: novidades, p_texto_novidades: novidades ? TEXTO_NOVIDADES('TH Artes Barber Shop') : null });
        mostraConta(user, c);
        avisa('Pronto. Sua conta está ligada à TH Artes.');
      } catch (e) {
        const t = String(e?.message || '');
        telaCompletar(user, /whatsapp_em_outra_conta/.test(t)
          ? 'Esse WhatsApp já está em outro cadastro. Se ele é seu, fale com a barbearia pelo WhatsApp para juntar os cadastros.'
          : msgErro(e));
      }
    });
  }

  function mostraConta(user, c) {
    LOCAL.gravar('dados', { nome: c.cliente.nome, whats: c.cliente.whatsapp?.slice(2) || '' });
    for (const h of (c.horarios || []).slice().reverse()) guardaHorario({ codigo: h.codigo, servico: h.servico, inicio: h.inicio });
    $('#ola').textContent = `Fala, ${c.cliente.nome.split(' ')[0]}!`;
    window.dispatchEvent(new Event('horarios-mudaram'));
    corpo(`<p>Conectado como <b>${esc(c.email || user.email)}</b>. Seus horários aparecem em qualquer celular em que você entrar.</p>
      ${c.fidelidade ? `<p class="pequeno">Cartão fidelidade: <b>${c.fidelidade.carimbos} de ${c.fidelidade.meta}</b> carimbos.</p>` : ''}
      <div class="linha espaco-p"><button class="botao mini sec" type="button" id="g-sair">Sair</button>
        <button class="botao mini sec" type="button" id="g-desligar">Desligar desta barbearia</button></div>
      <p class="pequeno suave espaco-p"><button type="button" class="link-botao" id="g-apagar">Apagar minha conta de login</button>
      (o histórico de atendimentos fica com a barbearia; para apagar seus dados lá, peça pelo WhatsApp).</p>`);
    $('#g-sair').addEventListener('click', sair);
    $('#g-desligar').addEventListener('click', confirma2('Toque de novo para desligar', async () => {
      await rpc('desvincular_conta', { p_slug: slug }); await sb.auth.signOut(); avisa('Conta desligada desta barbearia.'); inicia();
    }));
    $('#g-apagar').addEventListener('click', confirma2('Toque de novo para apagar a conta', async () => {
      await rpc('apagar_minha_conta'); await sb.auth.signOut(); avisa('Sua conta de login foi apagada.'); inicia();
    }));
  }

  function confirma2(texto, acao) {
    return async (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.confirma !== '1') { b.dataset.confirma = '1'; b.textContent = texto; return; }
      try { await acao(); } catch (e) { avisa(msgErro(e)); }
    };
  }
  async function sair() { await sb.auth.signOut(); avisa('Você saiu. Os horários deste aparelho continuam aqui.'); inicia(); }

  async function inicia() {
    const { data } = await sb.auth.getSession();
    const user = data?.session?.user;
    if (!user) return telaEntrar();
    try {
      const c = await rpc('minha_conta', { p_slug: slug });
      if (c.vinculado) mostraConta(user, c); else telaCompletar(user);
    } catch (e) { corpo(`<p class="aviso atencao">${esc(msgErro(e))}</p>`); }
  }
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN') inicia(); });
  inicia();
})();
