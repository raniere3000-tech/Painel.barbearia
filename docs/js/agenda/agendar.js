// Página do cliente: escolher serviço, profissional, dia e horário, informar nome e WhatsApp e confirmar.
// Endereços: ?b=<barbearia> para agendar, ?a=<código> para ver ou cancelar um agendamento.
'use strict';
(() => {
  const params = new URLSearchParams(location.search);
  const slug = (params.get('b') || CONFIG.slugFixo || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  const codigo = (params.get('a') || '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 36);
  // ?remarcar=<código>: o cliente escolhe o novo horário e o antigo é cancelado depois que o novo for confirmado.
  const remarcar = (params.get('remarcar') || '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 36);
  const tela = $('#tela');
  const est = { b: null, servico: null, barbeiro: null, dia: null, hora: null, livres: [], pedido: 0 };

  function pronto() { $('#carregando').hidden = true; }

  function rodape(b) {
    const partes = [];
    if (b) {
      if (b.razao_social) partes.push(esc(b.razao_social));
      if (b.documento) partes.push(esc(b.documento));
      if (b.endereco) partes.push(esc(b.endereco));
    }
    $('#rodape').innerHTML = `${partes.length ? `<p>${partes.join(' · ')}</p>` : ''}
      <p><a href="#privacidade">Política de privacidade</a> · <a href="#termos">Termos de uso</a></p>
      <p>Esta página não usa cookies de rastreamento.</p>`;
  }

  function cabecalho(b) {
    document.title = `Agendar horário · ${b.nome}`;
    if (!CONFIG.slugFixo) $('#nome-barbearia').textContent = b.nome;
    const info = [];
    if (b.endereco) info.push(esc(b.endereco));
    if (b.whatsapp) info.push(`<a href="${esc(linkWhats(b.whatsapp, 'Olá!'))}" rel="noopener" target="_blank">WhatsApp ${esc(formataWhats(b.whatsapp))}</a>`);
    if (b.instagram) info.push(`<a href="https://instagram.com/${esc(b.instagram)}" rel="noopener" target="_blank">@${esc(b.instagram)}</a>`);
    $('#info-barbearia').innerHTML = info.join(' · ');
  }

  // ---------- páginas legais (#privacidade e #termos)
  let telaAntes = null;
  function rotaLegal() {
    const h = location.hash.slice(1);
    if (!est.b && !est.agendamento) return;
    const b = est.b || est.agendamento?.barbearia;
    if (h === 'privacidade' || h === 'termos') {
      if (telaAntes === null) telaAntes = tela.innerHTML;
      tela.innerHTML = `<article class="cartao">${h === 'privacidade' ? legalPrivacidade(b) : legalTermos(b)}
        <p><a class="botao sec" href="#voltar">Voltar</a></p></article>`;
      $('#conteudo').focus();
      window.scrollTo(0, 0);
    } else if (telaAntes !== null) {
      tela.innerHTML = telaAntes;
      telaAntes = null;
      religa();
    }
  }
  window.addEventListener('hashchange', rotaLegal);

  // ---------- agendar
  function desenhaAgendar() {
    const b = est.b;
    if (!b.aberta) {
      tela.innerHTML = `<div class="cartao"><h2>Agendamento pausado</h2>
        <p>O agendamento pela internet está pausado agora.${b.whatsapp ? ' Fale com a barbearia pelo WhatsApp.' : ''}</p>
        ${b.whatsapp ? `<a class="botao whats" href="${esc(linkWhats(b.whatsapp, 'Olá! Quero marcar um horário.'))}" target="_blank" rel="noopener">Chamar no WhatsApp</a>` : ''}</div>`;
      return;
    }
    if (!b.servicos.length || !b.barbeiros.length) {
      tela.innerHTML = `<div class="cartao"><h2>Ainda sem horários</h2><p>Esta barbearia ainda não abriu horários para agendamento pela internet.</p></div>`;
      return;
    }
    const mostraBarbeiro = b.barbeiros.length > 1;
    const dados = LOCAL.ler('dados', null);
    tela.innerHTML = `
      ${remarcar.length === 36 ? '<p class="aviso info">Escolha o novo horário. O horário antigo só é cancelado quando você confirmar o novo.</p>' : ''}
      <section class="cartao" aria-labelledby="t-servico">
        <div class="passo"><span class="num" aria-hidden="true">1</span><h2 id="t-servico">Serviço</h2></div>
        <div class="opcoes" id="servicos">${b.servicos.map((s) => `
          <button type="button" class="opcao" data-servico="${esc(s.id)}" aria-pressed="false">
            <span><strong>${esc(s.nome)}</strong><br><span class="suave pequeno">${esc(s.duracao_min)} min${s.descricao ? ` · ${esc(s.descricao)}` : ''}</span></span>
            <span class="preco">${esc(valorServico(s.preco))}</span>
          </button>`).join('')}</div>
      </section>
      ${mostraBarbeiro ? `<section class="cartao" aria-labelledby="t-barbeiro">
        <div class="passo"><span class="num" aria-hidden="true">2</span><h2 id="t-barbeiro">Profissional</h2></div>
        <div class="opcoes" id="barbeiros">
          <button type="button" class="opcao" data-barbeiro="" aria-pressed="true"><span>Qualquer profissional</span><span class="suave pequeno">mais horários</span></button>
          ${b.barbeiros.map((r) => `<button type="button" class="opcao" data-barbeiro="${esc(r.id)}" aria-pressed="false"><span>${esc(r.nome)}</span></button>`).join('')}
        </div></section>` : ''}
      <section class="cartao" aria-labelledby="t-dia">
        <div class="passo"><span class="num" aria-hidden="true">${mostraBarbeiro ? 3 : 2}</span><h2 id="t-dia">Dia e horário</h2></div>
        <p class="suave pequeno" id="dica-dia">Escolha o serviço primeiro.</p>
        <div class="dias" id="dias" role="group" aria-label="Dias"></div>
        <div id="horas-area" aria-live="polite"></div>
      </section>
      <section class="cartao" aria-labelledby="t-dados" id="dados" hidden>
        <div class="passo"><span class="num" aria-hidden="true">${mostraBarbeiro ? 4 : 3}</span><h2 id="t-dados">Seus dados</h2></div>
        <form id="form" novalidate>
          <label for="f-nome">Nome</label>
          <input id="f-nome" name="nome" autocomplete="name" maxlength="80" required value="${esc(dados?.nome || '')}">
          <label for="f-whats">WhatsApp com DDD</label>
          <input id="f-whats" name="whatsapp" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(22) 99999-9999" maxlength="16" required value="${esc(dados?.whatsapp || '')}">
          <label for="f-email">E-mail <span class="suave">(opcional)</span></label>
          <input id="f-email" name="email" type="email" autocomplete="email" maxlength="200">
          <label class="marca"><input type="checkbox" id="f-lembrar" ${dados ? 'checked' : ''}> <span>Lembrar meu nome e WhatsApp neste aparelho</span></label>
          <label class="marca"><input type="checkbox" id="f-novidades"> <span>${esc(TEXTO_NOVIDADES(b.nome))}</span></label>
          <p class="ajuda">Usamos seu nome e WhatsApp para marcar e lembrar o horário. Saiba mais na <a href="#privacidade">política de privacidade</a>. Ao confirmar, você concorda com os <a href="#termos">termos de uso</a>.</p>
          <div id="resumo-final" class="aviso info"></div>
          <div id="erro" class="aviso erro" role="alert" hidden></div>
          <button class="botao bloco" type="submit" id="confirmar">Confirmar agendamento</button>
        </form>
      </section>`;
    religa();
  }

  function religa() {
    if (!est.b) { ligaGerenciar(); return; }
    $$('[data-servico]').forEach((el) => el.addEventListener('click', () => {
      est.servico = est.b.servicos.find((s) => s.id === el.dataset.servico);
      $$('[data-servico]').forEach((x) => x.setAttribute('aria-pressed', String(x === el)));
      est.hora = null;
      desenhaDias();
    }));
    $$('[data-barbeiro]').forEach((el) => el.addEventListener('click', () => {
      est.barbeiro = el.dataset.barbeiro || null;
      $$('[data-barbeiro]').forEach((x) => x.setAttribute('aria-pressed', String(x === el)));
      est.hora = null;
      if (est.servico) carregaHoras();
    }));
    const f = $('#form');
    if (f) {
      mascaraWhatsInput($('#f-whats'));
      f.addEventListener('submit', confirmar);
    }
    $$('[data-dia]').forEach(ligaDia);
    $$('[data-hora]').forEach(ligaHora);
    ligaGerenciar();
  }

  function desenhaDias() {
    const b = est.b;
    $('#dica-dia').textContent = 'Escolha o dia.';
    const hoje = hojeNoFuso(b.fuso);
    const n = Math.min(b.dias_a_frente + 1, 31);
    const dias = Array.from({ length: n }, (_, i) => somaDias(hoje, i));
    if (!est.dia || !dias.includes(est.dia)) est.dia = dias[0];
    $('#dias').innerHTML = dias.map((d) => {
      const dt = new Date(`${d}T12:00:00Z`);
      const sem = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(dt).replace('.', '');
      const rot = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(dt);
      return `<button type="button" class="dia" data-dia="${d}" aria-pressed="${d === est.dia}" aria-label="${esc(rot)}">
        <small>${d === hoje ? 'hoje' : esc(sem)}</small><b>${Number(d.slice(8))}</b></button>`;
    }).join('');
    $$('[data-dia]').forEach(ligaDia);
    carregaHoras();
  }
  function ligaDia(el) {
    el.addEventListener('click', () => {
      est.dia = el.dataset.dia;
      est.hora = null;
      $$('[data-dia]').forEach((x) => x.setAttribute('aria-pressed', String(x === el)));
      carregaHoras();
    });
  }

  async function carregaHoras() {
    const area = $('#horas-area');
    $('#dados').hidden = true;
    area.innerHTML = '<p class="carregando">Buscando horários livres…</p>';
    const pedido = ++est.pedido;
    try {
      const livres = await rpc('horarios_livres', { p_slug: slug, p_servico: est.servico.id, p_barbeiro: est.barbeiro, p_dia: est.dia });
      if (pedido !== est.pedido) return;
      // Um botão por horário (com "qualquer profissional", o banco escolhe quem estiver livre).
      const vistos = new Map();
      for (const l of livres) if (!vistos.has(l.inicio)) vistos.set(l.inicio, l.barbeiro_id);
      est.livres = [...vistos.keys()];
      if (!est.livres.length) {
        area.innerHTML = '<p class="aviso atencao">Nenhum horário livre neste dia. Tente outro dia.</p>';
        return;
      }
      const grupos = { manhã: [], tarde: [], noite: [] };
      for (const iso of est.livres) {
        const h = Number(fmt(iso, { hour: '2-digit', hourCycle: 'h23' }, est.b.fuso));
        grupos[h < 12 ? 'manhã' : h < 18 ? 'tarde' : 'noite'].push(iso);
      }
      area.innerHTML = Object.entries(grupos).filter(([, v]) => v.length).map(([g, v]) => `
        <h3 class="pequeno suave">${g[0].toUpperCase() + g.slice(1)}</h3>
        <div class="horas" role="group" aria-label="Horários da ${g}">${v.map((iso) =>
          `<button type="button" class="hora" data-hora="${esc(iso)}" aria-pressed="false">${esc(fmtHora(iso, est.b.fuso))}</button>`).join('')}</div>`).join('');
      $$('[data-hora]').forEach(ligaHora);
    } catch (e) {
      if (pedido === est.pedido) area.innerHTML = `<p class="aviso erro">${esc(msgErro(e))}</p>`;
    }
  }
  function ligaHora(el) {
    el.addEventListener('click', () => {
      est.hora = el.dataset.hora;
      $$('[data-hora]').forEach((x) => x.setAttribute('aria-pressed', String(x === el)));
      const d = $('#dados');
      d.hidden = false;
      const nomeBarb = est.barbeiro ? est.b.barbeiros.find((r) => r.id === est.barbeiro)?.nome : null;
      $('#resumo-final').innerHTML = `<strong>${esc(est.servico.nome)}</strong> · ${esc(fmtDia(est.hora, est.b.fuso))} às ${esc(fmtHora(est.hora, est.b.fuso))}${nomeBarb ? ` com ${esc(nomeBarb)}` : ''} · ${esc(valorServico(est.servico.preco))}`;
      d.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => $('#f-nome').focus({ preventScroll: true }), 300);
    });
  }

  async function confirmar(ev) {
    ev.preventDefault();
    const erro = $('#erro');
    erro.hidden = true;
    const nome = $('#f-nome').value.trim();
    const whats = $('#f-whats').value;
    const email = $('#f-email').value.trim();
    const novidades = $('#f-novidades').checked;
    const digitos = whats.replace(/\D/g, '');
    let problema = '';
    if (nome.length < 2) { problema = ERROS.nome_invalido; $('#f-nome').focus(); }
    else if (digitos.length < 10 || digitos.length > 13) { problema = ERROS.whatsapp_invalido; $('#f-whats').focus(); }
    else if (email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) { problema = ERROS.email_invalido; $('#f-email').focus(); }
    if (problema) { erro.textContent = problema; erro.hidden = false; return; }
    const btn = $('#confirmar');
    btn.disabled = true;
    btn.textContent = 'Confirmando…';
    try {
      const r = await rpc('agendar', {
        p_slug: slug, p_servico: est.servico.id, p_barbeiro: est.barbeiro, p_inicio: est.hora,
        p_nome: nome, p_whatsapp: whats, p_email: email || null,
        p_novidades: novidades, p_texto_novidades: novidades ? TEXTO_NOVIDADES(est.b.nome) : null,
      });
      if ($('#f-lembrar').checked) LOCAL.gravar('dados', { nome, whatsapp: whats }); else LOCAL.apagar('dados');
      guardaHorario({ codigo: r.codigo, servico: r.servico, inicio: r.inicio });
      if (remarcar.length === 36) {
        try { r.remarcado = await rpc('cancelar_agendamento', { p_codigo: remarcar }); } catch { r.remarcado = false; }
        if (r.remarcado) esqueceHorario(remarcar);
      }
      mostraConfirmado(r, nome);
    } catch (e) {
      erro.textContent = msgErro(e);
      erro.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Confirmar agendamento';
      if (/horario_ocupado/.test(e.message || '')) carregaHoras();
    }
  }

  function mostraConfirmado(r, nome) {
    const b = est.b;
    const link = `${enderecoBase()}${CONFIG.paginaAgendar || ''}?a=${r.codigo}`;
    const quando = `${fmtDia(r.inicio, b.fuso)} às ${fmtHora(r.inicio, b.fuso)}`;
    const texto = `Olá! Sou ${nome} e acabei de agendar ${r.servico} para ${quando} com ${r.barbeiro}. Meu agendamento: ${link}`;
    const ics = arquivoIcs({ titulo: `${r.servico} · ${b.nome}`, inicio: r.inicio, fim: r.fim, local: b.endereco || b.nome,
      descricao: `Ver ou cancelar: ${link}` });
    tela.innerHTML = `
      <section class="cartao" aria-labelledby="t-ok">
        <h2 id="t-ok">Horário marcado</h2>
        ${r.remarcado === true ? '<p class="aviso ok">O horário antigo foi cancelado.</p>' : ''}
        ${r.remarcado === false ? '<p class="aviso atencao">Não deu para cancelar o horário antigo pelo link (o prazo pode ter passado). Avise a barbearia pelo WhatsApp.</p>' : ''}
        <dl class="resumo">
          <dt>Quando</dt><dd>${esc(quando)}</dd>
          <dt>Serviço</dt><dd>${esc(r.servico)} · ${esc(valorServico(r.valor))}</dd>
          <dt>Profissional</dt><dd>${esc(r.barbeiro)}</dd>
          ${b.endereco ? `<dt>Endereço</dt><dd>${esc(b.endereco)}</dd>` : ''}
        </dl>
        ${b.whatsapp ? `<p>Para a barbearia ver na hora, envie a confirmação pelo WhatsApp:</p>
        <p><a class="botao whats bloco" href="${esc(linkWhats(b.whatsapp, texto))}" target="_blank" rel="noopener">Enviar confirmação no WhatsApp</a></p>` : ''}
        <p><a class="botao sec bloco" href="${ics}" download="agendamento.ics">Salvar na agenda do celular</a></p>
        <div class="aviso info">
          <p><strong>Guarde este link</strong> para ver ou cancelar seu horário:</p>
          <p><a href="${esc(link)}">${esc(link)}</a></p>
          <button type="button" class="botao mini sec" id="copiar">Copiar link</button>
        </div>
        <p class="suave pequeno">Cancelamento pelo link até ${Math.round(b.cancelar_ate_min / 60 * 10) / 10} h antes. Depois disso, fale com a barbearia.</p>
        ${CONFIG.paginaApp ? `<p><a class="botao sec bloco" href="${esc(CONFIG.paginaApp)}">Ver meus horários</a></p>` : ''}
      </section>`;
    $('#copiar').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); avisa('Link copiado.'); } catch { avisa('Não foi possível copiar. Segure o link para copiar.'); }
    });
    $('#t-ok').setAttribute('tabindex', '-1');
    $('#t-ok').focus();
    window.scrollTo(0, 0);
  }

  // ---------- ver ou cancelar (?a=código)
  async function abreAgendamento() {
    try {
      const a = await rpc('ver_agendamento', { p_codigo: codigo });
      pronto();
      if (!a) {
        tela.innerHTML = '<div class="cartao"><h2>Agendamento não encontrado</h2><p>O link pode estar incompleto ou o horário já passou há mais de 30 dias.</p></div>';
        return;
      }
      est.agendamento = a;
      guardaHorario({ codigo, servico: a.servico, inicio: a.inicio });
      const b = a.barbearia;
      cabecalho({ ...b });
      rodape(b);
      desenhaAgendamento();
      if (location.hash) rotaLegal();
    } catch (e) {
      pronto();
      tela.innerHTML = `<div class="aviso erro">${esc(msgErro(e))}</div>`;
    }
  }
  const NOME_STATUS = { marcado: 'Marcado', confirmado: 'Confirmado', atendido: 'Atendido', faltou: 'Falta registrada', cancelado: 'Cancelado' };
  function desenhaAgendamento() {
    const a = est.agendamento;
    const b = a.barbearia;
    const quando = `${fmtDia(a.inicio, b.fuso)} às ${fmtHora(a.inicio, b.fuso)}`;
    tela.innerHTML = `
      <section class="cartao" aria-labelledby="t-ag">
        <h2 id="t-ag">Seu agendamento</h2>
        <p><span class="etiqueta st-${esc(a.status)}">${esc(NOME_STATUS[a.status] || a.status)}</span></p>
        <dl class="resumo">
          <dt>Cliente</dt><dd>${esc(a.cliente || '')}</dd>
          <dt>Quando</dt><dd>${esc(quando)}</dd>
          <dt>Serviço</dt><dd>${esc(a.servico)} · ${esc(valorServico(a.valor))}</dd>
          <dt>Profissional</dt><dd>${esc(a.barbeiro)}</dd>
        </dl>
        <div id="msg" role="status"></div>
        <div class="linha">
          ${a.pode_cancelar ? `<a class="botao sec" href="?b=${esc(b.slug)}&amp;servico=${encodeURIComponent(a.servico)}&amp;remarcar=${esc(codigo)}">Remarcar</a>` : ''}
          ${a.pode_cancelar ? '<button type="button" class="botao perigo" id="cancelar">Cancelar horário</button>' : ''}
          ${b.whatsapp ? `<a class="botao whats" target="_blank" rel="noopener" href="${esc(linkWhats(b.whatsapp, `Olá! Sobre meu horário de ${quando} (${a.servico}).`))}">Falar com a barbearia</a>` : ''}
          ${b.slug ? `<a class="botao sec" href="?b=${esc(b.slug)}">Marcar outro horário</a>` : ''}
        </div>
        ${!a.pode_cancelar && ['marcado', 'confirmado'].includes(a.status) ? '<p class="suave pequeno">O prazo para cancelar pelo link já passou. Fale com a barbearia pelo WhatsApp.</p>' : ''}
      </section>
      ${a.novidades ? `<section class="cartao"><h2>Novidades pelo WhatsApp</h2>
        <p>Você aceitou receber novidades e promoções desta barbearia.</p>
        <button type="button" class="botao sec" id="parar">Não quero mais receber</button></section>` : ''}`;
    ligaGerenciar();
  }
  function ligaGerenciar() {
    const c = $('#cancelar');
    if (c) c.addEventListener('click', async () => {
      if (c.dataset.confirma !== '1') {
        c.dataset.confirma = '1';
        c.textContent = 'Toque de novo para confirmar o cancelamento';
        return;
      }
      c.disabled = true;
      try {
        const ok = await rpc('cancelar_agendamento', { p_codigo: codigo });
        if (!ok) throw new Error('prazo');
        est.agendamento.status = 'cancelado';
        est.agendamento.pode_cancelar = false;
        desenhaAgendamento();
        $('#msg').innerHTML = '<p class="aviso ok">Horário cancelado. Obrigado por avisar.</p>';
      } catch (e) {
        c.disabled = false;
        $('#msg').innerHTML = `<p class="aviso erro">${e.message === 'prazo' ? 'Não foi possível cancelar: o prazo passou ou o horário já foi alterado.' : esc(msgErro(e))}</p>`;
      }
    });
    const p = $('#parar');
    if (p) p.addEventListener('click', async () => {
      p.disabled = true;
      try {
        await rpc('parar_novidades', { p_codigo: codigo });
        est.agendamento.novidades = false;
        desenhaAgendamento();
        $('#msg').innerHTML = '<p class="aviso ok">Pronto. Você não vai mais receber novidades.</p>';
      } catch (e) { p.disabled = false; avisa(msgErro(e)); }
    });
  }

  // ---------- início
  async function inicio() {
    if (codigo.length === 36) return abreAgendamento();
    if (!slug) {
      pronto();
      tela.innerHTML = '<div class="cartao"><h2>Link incompleto</h2><p>Peça à barbearia o link de agendamento.</p></div>';
      return;
    }
    try {
      const b = await rpc('pagina_barbearia', { p_slug: slug });
      pronto();
      if (!b) {
        tela.innerHTML = '<div class="cartao"><h2>Barbearia não encontrada</h2><p>Confira o link com a barbearia.</p></div>';
        return;
      }
      est.b = b;
      cabecalho(b);
      rodape(b);
      desenhaAgendar();
      // ?servico=Nome vem dos botões "Quero esse" do site: já deixa o serviço escolhido.
      const pedido = (params.get('servico') || '').trim().toLowerCase();
      const alvo = b.servicos.length === 1 ? b.servicos[0] : b.servicos.find((s) => s.nome.toLowerCase() === pedido);
      if (alvo) $(`[data-servico="${alvo.id}"]`)?.click();
      if (location.hash) rotaLegal();
    } catch (e) {
      pronto();
      tela.innerHTML = `<div class="aviso erro">${esc(msgErro(e))}</div>`;
    }
  }
  inicio();
})();
