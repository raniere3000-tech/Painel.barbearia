// Painel da barbearia: agenda, clientes, relatórios, serviços, horários, equipe e configurações.
// Quem barra o acesso é o banco (RLS e funções). O painel só esconde o que a pessoa não pode usar.
'use strict';
(() => {
  const S = { acesso: null, b: null, m: null, barbeiros: [], servicos: [], aba: null, dia: null, filtroBarbeiro: '' };
  const main = $('#conteudo');
  const INATIVO_MS = 4 * 60 * 60 * 1000; // sai sozinho depois de 4 horas parado (aparelho compartilhado)

  const pode = (p) => S.m && (S.m.papel === 'dono' || (S.m.permissoes || []).includes(p));
  const ehDono = () => S.m?.papel === 'dono';
  const fuso = () => S.b?.fuso || CONFIG.fuso;
  const NOME_STATUS = { marcado: 'Marcado', confirmado: 'Confirmado', atendido: 'Atendido', faltou: 'Faltou', cancelado: 'Cancelado' };
  const NOME_PERM = { agenda_todos: 'Ver a agenda de todos', clientes: 'Clientes e contatos', financeiro: 'Relatórios e valores', configurar: 'Serviços, horários e dados da barbearia' };
  const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

  // ---------------------------------------------------------------- diálogo
  const dlg = $('#dialogo');
  function dialogo(html, liga) {
    $('#dialogo-corpo').innerHTML = html;
    dlg.showModal();
    $$('[data-fechar]', dlg).forEach((b) => b.addEventListener('click', () => dlg.close()));
    if (liga) liga($('#dialogo-corpo'));
    const primeiro = $('input,select,textarea,button', dlg);
    if (primeiro) primeiro.focus();
  }
  function erroEm(el, e) { el.textContent = typeof e === 'string' ? e : msgErro(e); el.hidden = false; }

  // ---------------------------------------------------------------- login
  async function iniciar() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return telaEntrar();
    await carregarAcesso();
  }
  function telaEntrar() {
    $('#app-painel').hidden = true;
    $('#app-entrar').hidden = false;
    const f = $('#form-entrar');
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const err = $('#e-erro');
      err.hidden = true;
      const btn = $('button', f);
      btn.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: $('#e-email').value.trim(), password: $('#e-senha').value });
      btn.disabled = false;
      if (error) return erroEm(err, error);
      $('#e-senha').value = '';
      await carregarAcesso();
    };
    $('#e-email').focus();
  }
  async function carregarAcesso() {
    try {
      S.acesso = await rpc('meu_acesso');
    } catch (e) { await sb.auth.signOut(); return telaEntrar(); }
    S.m = S.acesso.membro;
    S.b = S.acesso.barbearia;
    if (!S.m && !S.acesso.admin) {
      await sb.auth.signOut();
      telaEntrar();
      erroEm($('#e-erro'), 'Este login não está ligado a nenhuma barbearia ativa. Fale com o dono ou com o suporte.');
      return;
    }
    $('#app-entrar').hidden = true;
    $('#app-painel').hidden = false;
    $('#p-nome').textContent = S.b ? S.b.nome : 'Plataforma';
    $('#p-usuario').textContent = S.m ? `${S.m.nome}${S.m.papel === 'dono' ? ' (dono)' : ''}` : 'Administrador';
    document.title = `Painel · ${S.b ? S.b.nome : 'Plataforma'}`;
    if (S.b) await carregarBase();
    montaAbas();
  }
  $('#sair').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { $('#app-painel').hidden = true; telaEntrar(); } });

  let ultimoUso = Date.now();
  ['click', 'keydown', 'touchstart'].forEach((t) => document.addEventListener(t, () => { ultimoUso = Date.now(); }, { passive: true }));
  setInterval(async () => {
    if (Date.now() - ultimoUso > INATIVO_MS && !$('#app-painel').hidden) { await sb.auth.signOut(); location.reload(); }
  }, 60000);

  async function carregarBase() {
    const [r1, r2] = await Promise.all([
      sb.from('barbeiros').select('*').order('ordem').order('nome'),
      sb.from('servicos').select('*').order('ordem').order('nome'),
    ]);
    S.barbeiros = r1.data || [];
    S.servicos = r2.data || [];
  }

  // ---------------------------------------------------------------- abas
  function montaAbas() {
    const abas = [];
    if (S.b) {
      abas.push(['agenda', 'Agenda']);
      if (pode('clientes')) abas.push(['clientes', 'Clientes']);
      if (pode('financeiro')) abas.push(['relatorios', 'Relatórios']);
      abas.push(['horarios', pode('configurar') ? 'Horários' : 'Minhas folgas']);
      if (pode('configurar')) abas.push(['servicos', 'Serviços'], ['barbearia', 'Minha barbearia']);
      if (ehDono()) abas.push(['equipe', 'Equipe']);
    }
    if (S.acesso.admin) abas.push(['plataforma', 'Plataforma']);
    abas.push(['conta', 'Minha conta']);
    $('#abas').innerHTML = abas.map(([id, t]) => `<button type="button" role="tab" id="aba-${id}" data-aba="${id}" aria-selected="false" aria-controls="conteudo">${esc(t)}</button>`).join('');
    $$('[data-aba]').forEach((b) => b.addEventListener('click', () => abrir(b.dataset.aba)));
    const pedida = location.hash.slice(1);
    abrir(abas.some(([id]) => id === pedida) ? pedida : abas[0][0]);
  }
  const TELAS = {};
  function abrir(aba) {
    S.aba = aba;
    history.replaceState(null, '', `#${aba}`);
    $$('[data-aba]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === aba)));
    main.innerHTML = '<p class="carregando">Carregando…</p>';
    TELAS[aba]().catch((e) => { main.innerHTML = `<p class="aviso erro">${esc(msgErro(e))}</p>`; });
  }

  // ---------------------------------------------------------------- AGENDA
  TELAS.agenda = async () => {
    if (!S.dia) S.dia = hojeNoFuso(fuso());
    const todos = pode('agenda_todos');
    const ativos = S.barbeiros.filter((r) => r.ativo);
    main.innerHTML = `
      <div class="cartao">
        <div class="linha entre">
          <div class="linha">
            <button class="botao sec mini" id="ant" type="button" aria-label="Dia anterior">‹</button>
            <label class="so-leitor" for="ag-dia">Dia</label>
            <input type="date" id="ag-dia" value="${S.dia}" class="campo-data">
            <button class="botao sec mini" id="prox" type="button" aria-label="Próximo dia">›</button>
            <button class="botao sec mini" id="hoje" type="button">Hoje</button>
          </div>
          <div class="linha">
            ${todos && ativos.length > 1 ? `<label class="so-leitor" for="ag-barb">Profissional</label>
              <select id="ag-barb" class="campo-curto"><option value="">Todos</option>${ativos.map((r) => `<option value="${esc(r.id)}" ${S.filtroBarbeiro === r.id ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>` : ''}
            <button class="botao" id="novo" type="button">Novo horário</button>
          </div>
        </div>
      </div>
      <div class="cartao"><h2 id="ag-titulo"></h2><p class="suave pequeno" id="ag-resumo"></p><div id="ag-lista" aria-live="polite"></div></div>`;
    $('#ag-dia').addEventListener('change', (e) => { if (e.target.value) { S.dia = e.target.value; carregaDia(); } });
    $('#ant').addEventListener('click', () => { S.dia = somaDias(S.dia, -1); $('#ag-dia').value = S.dia; carregaDia(); });
    $('#prox').addEventListener('click', () => { S.dia = somaDias(S.dia, 1); $('#ag-dia').value = S.dia; carregaDia(); });
    $('#hoje').addEventListener('click', () => { S.dia = hojeNoFuso(fuso()); $('#ag-dia').value = S.dia; carregaDia(); });
    $('#ag-barb')?.addEventListener('change', (e) => { S.filtroBarbeiro = e.target.value; carregaDia(); });
    $('#novo').addEventListener('click', () => novoHorario());
    await carregaDia();
  };
  // Atualiza a agenda sozinha a cada minuto enquanto a aba estiver aberta.
  setInterval(() => { if (S.aba === 'agenda' && !dlg.open && document.visibilityState === 'visible') carregaDia(true); }, 60000);

  async function carregaDia(silencioso) {
    const de = instanteNoFuso(S.dia, '00:00', fuso());
    const ate = instanteNoFuso(somaDias(S.dia, 1), '00:00', fuso());
    let lista = await rpc('agenda', { p_de: de, p_ate: ate });
    if (S.filtroBarbeiro) lista = lista.filter((a) => a.barbeiro_id === S.filtroBarbeiro);
    S.agendaDia = lista;
    const ativos = lista.filter((a) => a.status !== 'cancelado');
    $('#ag-titulo').textContent = fmtDia(`${S.dia}T12:00:00Z`, 'UTC').replace(/^./, (c) => c.toUpperCase());
    const previsto = ativos.filter((a) => a.status !== 'faltou').reduce((s, a) => s + Number(a.valor), 0);
    $('#ag-resumo').textContent = `${ativos.length} horário${ativos.length === 1 ? '' : 's'}${pode('financeiro') ? ` · previsto ${moeda(previsto)}` : ''}${silencioso ? '' : ''}`;
    const nomeBarb = (id) => S.barbeiros.find((r) => r.id === id)?.nome || '';
    const mostraBarb = S.barbeiros.filter((r) => r.ativo).length > 1;
    $('#ag-lista').innerHTML = lista.length ? lista.map((a) => {
      const mascarado = !a.whatsapp || a.whatsapp.includes('•');
      const acoes = [];
      if (['marcado'].includes(a.status)) acoes.push(['confirmado', 'Confirmar']);
      if (['marcado', 'confirmado'].includes(a.status)) acoes.push(['atendido', 'Atendido'], ['faltou', 'Faltou'], ['cancelado', 'Cancelar']);
      if (a.status === 'atendido') acoes.push(['confirmado', 'Desfazer atendido']);
      if (['faltou', 'cancelado'].includes(a.status)) acoes.push(['marcado', 'Reabrir']);
      return `<div class="item-agenda">
        <div><div class="h">${esc(fmtHora(a.inicio, fuso()))}</div><div class="suave pequeno">${esc(fmtHora(a.fim, fuso()))}</div></div>
        <div>
          <div class="linha entre"><strong>${esc(a.cliente || 'Sem nome')}</strong><span class="etiqueta st-${esc(a.status)}">${esc(NOME_STATUS[a.status])}</span></div>
          <div class="pequeno">${esc(a.servico)}${pode('financeiro') || !mascarado ? ` · ${esc(moeda(a.valor))}` : ''}${mostraBarb ? ` · ${esc(nomeBarb(a.barbeiro_id))}` : ''}${a.origem === 'site' ? ' · pelo site' : ''}${a.novo ? ' · <strong>cliente novo</strong>' : ''}</div>
          ${a.whatsapp ? `<div class="pequeno suave">${esc(mascarado ? a.whatsapp : formataWhats(a.whatsapp))}</div>` : ''}
          ${a.observacao ? `<div class="pequeno">Obs.: ${esc(a.observacao)}</div>` : ''}
          <div class="linha espaco-p">
            ${acoes.map(([st, t]) => `<button type="button" class="botao mini ${st === 'cancelado' ? 'perigo' : 'sec'}" data-st="${st}" data-id="${esc(a.id)}">${t}</button>`).join('')}
            ${!mascarado && ['marcado', 'confirmado'].includes(a.status) ? `<a class="botao mini whats" target="_blank" rel="noopener" href="${esc(linkWhats(a.whatsapp, textoLembrete(a)))}">Lembrar no WhatsApp</a>` : ''}
          </div>
        </div></div>`;
    }).join('') : '<p class="suave">Nenhum horário marcado neste dia.</p>';
    $$('[data-st]').forEach((b) => b.addEventListener('click', () => mudaStatus(b.dataset.id, b.dataset.st)));
  }
  function textoLembrete(a) {
    return `Olá, ${(a.cliente || '').split(' ')[0]}! Lembrete do seu horário na ${S.b.nome}: ${a.servico}, ${fmtDia(a.inicio, fuso())} às ${fmtHora(a.inicio, fuso())}. Se precisar remarcar ou cancelar, é só responder esta mensagem.`;
  }
  async function mudaStatus(id, st) {
    const a = S.agendaDia.find((x) => x.id === id);
    if (st === 'atendido') {
      return dialogo(`<h2>Marcar como atendido</h2>
        <p>${esc(a.cliente || '')} · ${esc(a.servico)}</p>
        <form id="f-at"><label for="at-valor">Valor cobrado (R$)</label>
        <input id="at-valor" inputmode="decimal" value="${esc(String(a.valor).replace('.', ','))}">
        <div class="aviso erro" id="at-erro" hidden></div>
        <div class="linha espaco"><button class="botao" type="submit">Salvar</button><button class="botao sec" type="button" data-fechar>Voltar</button></div></form>`, (c) => {
        $('#f-at', c).addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const v = Number($('#at-valor', c).value.replace(/\./g, '').replace(',', '.'));
          if (!(v >= 0)) return erroEm($('#at-erro', c), ERROS.valor_invalido);
          try { await rpc('mudar_agendamento', { p_id: id, p_status: 'atendido', p_valor: v }); dlg.close(); carregaDia(); avisa('Atendimento registrado.'); }
          catch (e) { erroEm($('#at-erro', c), e); }
        });
      });
    }
    if (st === 'cancelado' || st === 'faltou') {
      return dialogo(`<h2>${st === 'cancelado' ? 'Cancelar este horário?' : 'Registrar falta?'}</h2>
        <p>${esc(a.cliente || '')} · ${esc(a.servico)} · ${esc(fmtHora(a.inicio, fuso()))}</p>
        ${st === 'cancelado' && a.whatsapp && !a.whatsapp.includes('•') ? '<p class="pequeno suave">Depois, avise o cliente pelo WhatsApp.</p>' : ''}
        <div class="aviso erro" id="cx-erro" hidden></div>
        <div class="linha espaco"><button class="botao perigo" id="cx-ok" type="button">${st === 'cancelado' ? 'Cancelar horário' : 'Registrar falta'}</button><button class="botao sec" type="button" data-fechar>Voltar</button></div>`, (c) => {
        $('#cx-ok', c).addEventListener('click', async () => {
          try { await rpc('mudar_agendamento', { p_id: id, p_status: st }); dlg.close(); carregaDia(); }
          catch (e) { erroEm($('#cx-erro', c), e); }
        });
      });
    }
    try { await rpc('mudar_agendamento', { p_id: id, p_status: st }); carregaDia(); }
    catch (e) { avisa(msgErro(e)); }
  }
  function novoHorario() {
    const meus = pode('agenda_todos') ? S.barbeiros.filter((r) => r.ativo) : S.barbeiros.filter((r) => r.id === S.m.barbeiro_id);
    if (!meus.length) return avisa('Seu login não está ligado a um profissional. Peça ao dono para ligar em Equipe.');
    dialogo(`<h2>Novo horário</h2>
      <form id="f-novo" novalidate>
        <div class="grade2">
          <div><label for="n-barb">Profissional</label><select id="n-barb">${meus.map((r) => `<option value="${esc(r.id)}">${esc(r.nome)}</option>`).join('')}</select></div>
          <div><label for="n-serv">Serviço</label><select id="n-serv">${S.servicos.filter((s) => s.ativo).map((s) => `<option value="${esc(s.id)}">${esc(s.nome)} (${s.duracao_min} min)</option>`).join('')}</select></div>
          <div><label for="n-dia">Dia</label><input type="date" id="n-dia" value="${S.dia}"></div>
          <div><label for="n-hora">Hora</label><input type="time" id="n-hora" step="300" value="09:00"></div>
        </div>
        <label for="n-nome">Nome do cliente</label><input id="n-nome" maxlength="80">
        <label for="n-whats">WhatsApp <span class="suave">(opcional)</span></label><input id="n-whats" type="tel" maxlength="16" placeholder="(22) 99999-9999">
        <label for="n-obs">Observação <span class="suave">(opcional)</span></label><input id="n-obs" maxlength="300">
        <div class="aviso erro" id="n-erro" hidden></div>
        <div class="linha espaco"><button class="botao" type="submit">Marcar</button><button class="botao sec" type="button" data-fechar>Voltar</button></div>
      </form>`, (c) => {
      mascaraWhatsInput($('#n-whats', c));
      $('#f-novo', c).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nome = $('#n-nome', c).value.trim();
        if (!nome) return erroEm($('#n-erro', c), ERROS.nome_invalido);
        try {
          await rpc('agendar_pelo_painel', {
            p_barbeiro: $('#n-barb', c).value, p_servico: $('#n-serv', c).value,
            p_inicio: instanteNoFuso($('#n-dia', c).value, $('#n-hora', c).value, fuso()),
            p_nome: nome, p_whatsapp: $('#n-whats', c).value || null, p_observacao: $('#n-obs', c).value || null,
          });
          dlg.close();
          S.dia = $('#n-dia', c).value;
          abrir('agenda');
          avisa('Horário marcado.');
        } catch (e) { erroEm($('#n-erro', c), e); }
      });
    });
  }

  // ---------------------------------------------------------------- CLIENTES
  TELAS.clientes = async () => {
    main.innerHTML = `
      <div class="cartao">
        <div class="linha entre">
          <div class="linha">
            <label class="so-leitor" for="c-busca">Buscar cliente</label>
            <input id="c-busca" placeholder="Buscar por nome ou WhatsApp" class="campo-busca">
            <label class="marca sem-margem"><input type="checkbox" id="c-nov"> <span>Só quem aceitou novidades</span></label>
          </div>
          <button class="botao sec" id="c-export" type="button">Exportar quem aceitou novidades (CSV)</button>
        </div>
        <p class="ajuda">Só exporte e envie promoções para quem aceitou. A exportação fica registrada.</p>
      </div>
      <div class="cartao rolar"><div id="c-lista"></div></div>`;
    let t;
    $('#c-busca').addEventListener('input', () => { clearTimeout(t); t = setTimeout(listaClientes, 300); });
    $('#c-nov').addEventListener('change', listaClientes);
    $('#c-export').addEventListener('click', async () => {
      try {
        const l = await rpc('exportar_leads');
        const linhas = [['nome', 'whatsapp', 'email', 'aceite_em'], ...l.map((x) => [x.nome, x.whatsapp, x.email || '', x.aceite || ''])];
        const csv = linhas.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`).join(';')).join('\r\n');
        baixar(`novidades-${hojeNoFuso(fuso())}.csv`, '\ufeff' + csv, 'text/csv');
        avisa(`${l.length} contato${l.length === 1 ? '' : 's'} exportado${l.length === 1 ? '' : 's'}.`);
      } catch (e) { avisa(msgErro(e)); }
    });
    await listaClientes();
  };
  async function listaClientes() {
    const busca = $('#c-busca').value.trim();
    const l = await rpc('lista_clientes', { p_busca: busca || null, p_so_novidades: $('#c-nov').checked });
    S.clientes = l;
    $('#c-lista').innerHTML = l.length ? `<table class="tabela"><thead><tr><th>Cliente</th><th>WhatsApp</th><th class="num-dir">Visitas</th><th class="num-dir">Faltas</th>${pode('financeiro') ? '<th class="num-dir">Gasto</th>' : ''}<th>Última visita</th><th>Novidades</th><th><span class="so-leitor">Ações</span></th></tr></thead><tbody>
      ${l.map((c) => `<tr><td><strong>${esc(c.nome)}</strong>${c.anotacao ? `<br><span class="pequeno suave">${esc(c.anotacao)}</span>` : ''}</td>
        <td>${c.whatsapp ? `<a href="${esc(linkWhats(c.whatsapp, `Olá, ${c.nome.split(' ')[0]}!`))}" target="_blank" rel="noopener">${esc(formataWhats(c.whatsapp))}</a>` : '<span class="suave">sem</span>'}</td>
        <td class="num-dir">${c.visitas}</td><td class="num-dir">${c.faltas}</td>${pode('financeiro') ? `<td class="num-dir">${esc(moeda(c.gasto))}</td>` : ''}
        <td>${c.ultima ? esc(fmtDataCurta(c.ultima, fuso())) : '<span class="suave">nunca</span>'}</td>
        <td>${c.novidades ? 'Aceitou' : '<span class="suave">Não</span>'}</td>
        <td><button type="button" class="botao mini sec" data-cli="${esc(c.id)}">Abrir</button></td></tr>`).join('')}
      </tbody></table><p class="suave pequeno">${l.length} cliente${l.length === 1 ? '' : 's'}${l.length >= 2000 ? ' (mostrando os 2000 mais recentes; use a busca)' : ''}</p>`
      : '<p class="suave">Nenhum cliente encontrado.</p>';
    $$('[data-cli]').forEach((b) => b.addEventListener('click', () => abreCliente(b.dataset.cli)));
  }
  function abreCliente(id) {
    const c = S.clientes.find((x) => x.id === id);
    dialogo(`<h2>${esc(c.nome)}</h2>
      <form id="f-cli">
        <label for="cl-nome">Nome</label><input id="cl-nome" value="${esc(c.nome)}" maxlength="80">
        <label for="cl-anot">Anotação <span class="suave">(preferências do cliente; não anote saúde nem dados sensíveis)</span></label>
        <textarea id="cl-anot" maxlength="300">${esc(c.anotacao || '')}</textarea>
        <label class="marca"><input type="checkbox" id="cl-nov" ${c.novidades ? 'checked' : ''}> <span>Aceita receber novidades pelo WhatsApp</span></label>
        <p class="ajuda" id="cl-ajuda">Só marque se o cliente pediu ou autorizou. Fica registrado com data.</p>
        <div class="aviso erro" id="cl-erro" hidden></div>
        <div class="linha espaco"><button class="botao" type="submit">Salvar</button><button class="botao sec" type="button" data-fechar>Fechar</button></div>
      </form>
      <hr class="divisor">
      <h3>Pedidos do cliente sobre os dados (LGPD)</h3>
      <div class="linha"><button class="botao sec mini" id="cl-dados" type="button">Baixar os dados deste cliente</button>
      <button class="botao perigo mini" id="cl-excluir" type="button">Excluir dados pessoais</button></div>
      <p class="ajuda">Excluir apaga nome, WhatsApp, e-mail e anotação. Os atendimentos e valores continuam, sem identificar a pessoa.</p>`, (d) => {
      $('#f-cli', d).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nov = $('#cl-nov', d).checked;
        try {
          await rpc('atualizar_cliente', { p_cliente: id, p_nome: $('#cl-nome', d).value, p_anotacao: $('#cl-anot', d).value, p_novidades: nov,
            p_texto: nov && !c.novidades ? `Cliente autorizou pessoalmente receber novidades e promoções da ${S.b.nome} pelo WhatsApp (registrado no painel por ${S.m.nome}).` : null });
          dlg.close(); listaClientes(); avisa('Cliente salvo.');
        } catch (e) { erroEm($('#cl-erro', d), e); }
      });
      $('#cl-dados', d).addEventListener('click', async () => {
        try { const r = await rpc('dados_do_cliente', { p_cliente: id }); baixar(`dados-cliente-${hojeNoFuso(fuso())}.json`, JSON.stringify(r, null, 2), 'application/json'); }
        catch (e) { erroEm($('#cl-erro', d), e); }
      });
      const x = $('#cl-excluir', d);
      x.addEventListener('click', async () => {
        if (x.dataset.ok !== '1') { x.dataset.ok = '1'; x.textContent = 'Confirmar exclusão (não dá para desfazer)'; return; }
        try { await rpc('excluir_cliente', { p_cliente: id }); dlg.close(); listaClientes(); avisa('Dados pessoais excluídos.'); }
        catch (e) { erroEm($('#cl-erro', d), e); }
      });
    });
  }

  // ---------------------------------------------------------------- RELATÓRIOS
  TELAS.relatorios = async () => {
    main.innerHTML = `
      <div class="cartao"><div class="linha">
        <label for="r-per" class="sem-margem">Período</label>
        <select id="r-per" class="campo-curto">
          <option value="hoje">Hoje</option><option value="7">Últimos 7 dias</option><option value="mes" selected>Este mês</option>
          <option value="mes_ant">Mês passado</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="ano">Este ano</option>
        </select></div></div>
      <div id="r-corpo"></div>`;
    $('#r-per').addEventListener('change', relatorio);
    await relatorio();
  };
  async function relatorio() {
    const hoje = hojeNoFuso(fuso());
    const v = $('#r-per').value;
    let de, ate = somaDias(hoje, 1);
    if (v === 'hoje') de = hoje;
    else if (v === 'mes') de = `${hoje.slice(0, 8)}01`;
    else if (v === 'mes_ant') { ate = `${hoje.slice(0, 8)}01`; const [a, m] = ate.split('-').map(Number); de = m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`; }
    else if (v === 'ano') de = `${hoje.slice(0, 4)}-01-01`;
    else de = somaDias(hoje, -Number(v) + 1);
    const r = await rpc('relatorio', { p_de: instanteNoFuso(de, '00:00', fuso()), p_ate: instanteNoFuso(ate, '00:00', fuso()) });
    const taxaFalta = (r.atendimentos + r.faltas) ? Math.round(r.faltas / (r.atendimentos + r.faltas) * 100) : 0;
    const barras = (lista, rot, val, fmtV) => {
      const max = Math.max(1, ...lista.map((x) => Number(x[val])));
      return `<div class="barras">${lista.map((x) => `<div class="b"><span>${esc(rot(x))}</span><div class="trilho"><div class="cheio" data-larg="${Math.round(Number(x[val]) / max * 100)}"></div></div><span class="num-dir">${esc(fmtV(x[val]))}</span></div>`).join('')}</div>`;
    };
    $('#r-corpo').innerHTML = `
      <div class="numeros">
        <div class="numero"><span>Faturamento</span><b>${esc(moeda(r.faturamento))}</b></div>
        <div class="numero"><span>Atendimentos</span><b>${r.atendimentos}</b></div>
        <div class="numero"><span>Ticket médio</span><b>${esc(moeda(r.ticket_medio))}</b></div>
        <div class="numero"><span>Ainda marcados</span><b>${r.marcados}</b></div>
        <div class="numero"><span>Faltas</span><b>${r.faltas} <small class="suave">(${taxaFalta}%)</small></b></div>
        <div class="numero"><span>Cancelados</span><b>${r.cancelados}</b></div>
        <div class="numero"><span>Agendados pelo site</span><b>${r.pelo_site}</b></div>
        <div class="numero"><span>Clientes novos</span><b>${r.clientes_novos}</b></div>
        <div class="numero"><span>Clientes que voltaram</span><b>${r.clientes_voltaram}</b></div>
      </div>
      <div class="grade2 espaco">
        <div class="cartao"><h2>Por serviço</h2>${r.por_servico.length ? `<table class="tabela"><thead><tr><th>Serviço</th><th class="num-dir">Qtd.</th><th class="num-dir">Total</th></tr></thead><tbody>${r.por_servico.map((x) => `<tr><td>${esc(x.nome)}</td><td class="num-dir">${x.qtd}</td><td class="num-dir">${esc(moeda(x.total))}</td></tr>`).join('')}</tbody></table>` : '<p class="suave">Sem atendimentos no período.</p>'}</div>
        <div class="cartao"><h2>Por profissional</h2>${r.por_barbeiro.length ? `<table class="tabela"><thead><tr><th>Profissional</th><th class="num-dir">Qtd.</th><th class="num-dir">Total</th></tr></thead><tbody>${r.por_barbeiro.map((x) => `<tr><td>${esc(x.nome)}</td><td class="num-dir">${x.qtd}</td><td class="num-dir">${esc(moeda(x.total))}</td></tr>`).join('')}</tbody></table>` : '<p class="suave">Sem atendimentos no período.</p>'}</div>
      </div>
      <div class="cartao"><h2>Faturamento por dia</h2>${r.por_dia.length ? barras(r.por_dia, (x) => fmtDataCurta(`${x.dia}T12:00:00Z`, 'UTC').slice(0, 5), 'total', moeda) : '<p class="suave">Sem dados.</p>'}</div>
      <div class="cartao"><h2>Horários com mais movimento</h2><p class="ajuda">Ajuda a ver os horários vazios para fazer promoção.</p>${r.por_hora.length ? barras(r.por_hora, (x) => `${String(x.hora).padStart(2, '0')}h`, 'qtd', String) : '<p class="suave">Sem dados.</p>'}</div>`;
    $$('[data-larg]').forEach((el) => { el.style.width = `${el.dataset.larg}%`; });
  }

  // ---------------------------------------------------------------- SERVIÇOS
  TELAS.servicos = async () => {
    await carregarBase();
    main.innerHTML = `<div class="cartao"><div class="linha entre"><h2>Serviços e valores</h2><button class="botao" id="s-novo" type="button">Novo serviço</button></div>
      <div class="rolar"><table class="tabela"><thead><tr><th>Serviço</th><th class="num-dir">Duração</th><th class="num-dir">Preço</th><th>Na página</th><th><span class="so-leitor">Ações</span></th></tr></thead><tbody>
      ${S.servicos.map((s) => `<tr><td><strong>${esc(s.nome)}</strong>${s.descricao ? `<br><span class="pequeno suave">${esc(s.descricao)}</span>` : ''}</td><td class="num-dir">${s.duracao_min} min</td><td class="num-dir">${esc(moeda(s.preco))}</td><td>${s.ativo ? 'Aparece' : '<span class="suave">Pausado</span>'}</td><td><button class="botao mini sec" type="button" data-serv="${esc(s.id)}">Editar</button></td></tr>`).join('')}
      </tbody></table></div><p class="ajuda">Mudar o preço não altera horários já marcados.</p></div>`;
    $('#s-novo').addEventListener('click', () => editaServico(null));
    $$('[data-serv]').forEach((b) => b.addEventListener('click', () => editaServico(b.dataset.serv)));
  };
  function editaServico(id) {
    const s = S.servicos.find((x) => x.id === id) || { nome: '', descricao: '', duracao_min: 30, preco: 0, ativo: true, ordem: S.servicos.length + 1 };
    dialogo(`<h2>${id ? 'Editar serviço' : 'Novo serviço'}</h2>
      <form id="f-s" novalidate>
        <label for="s-nome">Nome</label><input id="s-nome" value="${esc(s.nome)}" maxlength="60">
        <label for="s-desc">Descrição curta <span class="suave">(opcional)</span></label><input id="s-desc" value="${esc(s.descricao || '')}" maxlength="200">
        <div class="grade2">
          <div><label for="s-dur">Duração (min)</label><input id="s-dur" type="number" min="5" max="480" step="5" value="${s.duracao_min}"></div>
          <div><label for="s-preco">Preço (R$)</label><input id="s-preco" inputmode="decimal" value="${esc(String(s.preco).replace('.', ','))}"></div>
          <div><label for="s-ordem">Ordem na lista</label><input id="s-ordem" type="number" min="0" max="999" value="${s.ordem}"></div>
        </div>
        <label class="marca"><input type="checkbox" id="s-ativo" ${s.ativo ? 'checked' : ''}> <span>Aparece na página de agendamento</span></label>
        <div class="aviso erro" id="s-erro" hidden></div>
        <div class="linha espaco"><button class="botao" type="submit">Salvar</button><button class="botao sec" type="button" data-fechar>Voltar</button>
        ${id ? '<button class="botao perigo" type="button" id="s-del">Excluir</button>' : ''}</div>
      </form>`, (d) => {
      $('#f-s', d).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const reg = { nome: $('#s-nome', d).value.trim(), descricao: $('#s-desc', d).value.trim() || null, duracao_min: Number($('#s-dur', d).value),
          preco: Number($('#s-preco', d).value.replace(/\./g, '').replace(',', '.')), ordem: Number($('#s-ordem', d).value) || 0, ativo: $('#s-ativo', d).checked };
        if (!reg.nome || !(reg.duracao_min >= 5) || !(reg.preco >= 0)) return erroEm($('#s-erro', d), ERROS.dados_invalidos);
        const q = id ? sb.from('servicos').update(reg).eq('id', id) : sb.from('servicos').insert({ ...reg, barbearia_id: S.b.id });
        const { error } = await q;
        if (error) return erroEm($('#s-erro', d), error);
        dlg.close(); abrir('servicos'); avisa('Serviço salvo.');
      });
      $('#s-del', d)?.addEventListener('click', async (ev) => {
        const b = ev.currentTarget;
        if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Confirmar exclusão'; return; }
        const { error } = await sb.from('servicos').delete().eq('id', id);
        if (error) return erroEm($('#s-erro', d), error);
        dlg.close(); abrir('servicos'); avisa('Serviço excluído. O histórico continua nos relatórios.');
      });
    });
  }

  // ---------------------------------------------------------------- HORÁRIOS E FOLGAS
  TELAS.horarios = async () => {
    await carregarBase();
    const config = pode('configurar');
    const barbs = config ? S.barbeiros : S.barbeiros.filter((r) => r.id === S.m.barbeiro_id);
    if (!barbs.length) { main.innerHTML = '<p class="aviso atencao">Seu login não está ligado a um profissional. Peça ao dono para ligar em Equipe.</p>'; return; }
    if (!S.barbHor || !barbs.some((r) => r.id === S.barbHor)) S.barbHor = barbs[0].id;
    main.innerHTML = `
      ${barbs.length > 1 ? `<div class="cartao"><label for="h-barb" class="sem-margem">Profissional</label>
        <select id="h-barb" class="campo-curto">${barbs.map((r) => `<option value="${esc(r.id)}" ${r.id === S.barbHor ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select></div>` : ''}
      ${config ? `<div class="cartao"><h2>Horário de trabalho</h2><p class="ajuda">Para o almoço, use dois intervalos no mesmo dia (ex.: 09:00 a 12:00 e 13:00 a 19:00). Dia sem intervalo = fechado.</p>
        <div id="h-semana"></div><div class="aviso erro" id="h-erro" hidden></div><button class="botao espaco" id="h-salvar" type="button">Salvar horário de trabalho</button></div>` : ''}
      <div class="cartao"><h2>Folgas e bloqueios</h2><p class="ajuda">Feriado, folga, curso ou qualquer período sem atendimento. Bloqueios não apagam horários já marcados.</p>
        <form id="f-blq" class="grade2" novalidate>
          ${config ? `<div><label for="b-quem">Quem</label><select id="b-quem"><option value="">Barbearia toda</option>${S.barbeiros.map((r) => `<option value="${esc(r.id)}" ${r.id === S.barbHor ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select></div>` : ''}
          <div><label for="b-motivo">Motivo <span class="suave">(opcional)</span></label><input id="b-motivo" maxlength="80" placeholder="Folga, feriado…"></div>
          <div><label for="b-d1">De (dia)</label><input type="date" id="b-d1" value="${hojeNoFuso(fuso())}"></div>
          <div><label for="b-h1">Hora</label><input type="time" id="b-h1" value="00:00"></div>
          <div><label for="b-d2">Até (dia)</label><input type="date" id="b-d2" value="${hojeNoFuso(fuso())}"></div>
          <div><label for="b-h2">Hora</label><input type="time" id="b-h2" value="23:59"></div>
          <div><button class="botao" type="submit">Adicionar bloqueio</button></div>
        </form><div class="aviso erro" id="b-erro" hidden></div>
        <div id="b-lista" class="espaco"></div></div>`;
    $('#h-barb')?.addEventListener('change', (e) => { S.barbHor = e.target.value; abrir('horarios'); });
    if (config) await semana();
    await listaBloqueios();
    $('#f-blq').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const ini = instanteNoFuso($('#b-d1').value, $('#b-h1').value, fuso());
      const fim = instanteNoFuso($('#b-d2').value, $('#b-h2').value, fuso());
      if (!(new Date(fim) > new Date(ini))) return erroEm($('#b-erro'), 'O fim precisa ser depois do início.');
      const quem = config ? ($('#b-quem').value || null) : S.m.barbeiro_id;
      const { error } = await sb.from('bloqueios').insert({ barbearia_id: S.b.id, barbeiro_id: quem, periodo: `[${ini},${fim})`, motivo: $('#b-motivo').value.trim() || null });
      if (error) return erroEm($('#b-erro'), error);
      $('#b-erro').hidden = true;
      avisa('Bloqueio adicionado.');
      listaBloqueios();
    });
  };
  async function semana() {
    const { data } = await sb.from('horarios').select('*').eq('barbeiro_id', S.barbHor).order('dia_semana').order('inicio');
    const porDia = DIAS.map((_, i) => (data || []).filter((h) => h.dia_semana === i));
    const linha = (i, h) => `<div class="intervalo"><input type="time" aria-label="${DIAS[i]}: início" value="${esc((h?.inicio || '09:00').slice(0, 5))}" data-ini>
      <input type="time" aria-label="${DIAS[i]}: fim" value="${esc((h?.fim || '18:00').slice(0, 5))}" data-fim><button type="button" class="botao mini sec" data-rem aria-label="Remover intervalo">Remover</button></div>`;
    $('#h-semana').innerHTML = DIAS.map((d, i) => `<div class="dia-semana" data-dsem="${i}"><div class="linha entre"><strong>${d}</strong><button type="button" class="botao mini sec" data-add="${i}">+ intervalo</button></div>
      <div data-ints>${porDia[i].map((h) => linha(i, h)).join('') || '<p class="suave pequeno" data-fechado>Fechado</p>'}</div></div>`).join('');
    const ligaRem = (r) => r.querySelectorAll('[data-rem]').forEach((b) => { b.onclick = () => { const box = b.closest('[data-ints]'); b.parentElement.remove(); if (!box.children.length) box.innerHTML = '<p class="suave pequeno" data-fechado>Fechado</p>'; }; });
    ligaRem($('#h-semana'));
    $$('[data-add]').forEach((b) => b.addEventListener('click', () => {
      const box = $(`[data-dsem="${b.dataset.add}"] [data-ints]`);
      box.querySelector('[data-fechado]')?.remove();
      box.insertAdjacentHTML('beforeend', linha(Number(b.dataset.add)));
      ligaRem(box);
    }));
    $('#h-salvar').onclick = async () => {
      const novos = [];
      let erro = '';
      $$('[data-dsem]').forEach((el) => {
        const i = Number(el.dataset.dsem);
        const ints = [...el.querySelectorAll('.intervalo')].map((x) => [x.querySelector('[data-ini]').value, x.querySelector('[data-fim]').value]).sort();
        ints.forEach(([a, b], k) => {
          if (!a || !b || b <= a) erro = `${DIAS[i]}: o fim precisa ser depois do início.`;
          if (k > 0 && a < ints[k - 1][1]) erro = `${DIAS[i]}: os intervalos estão se cruzando.`;
          novos.push({ barbearia_id: S.b.id, barbeiro_id: S.barbHor, dia_semana: i, inicio: a, fim: b });
        });
      });
      if (erro) return erroEm($('#h-erro'), erro);
      const r1 = await sb.from('horarios').delete().eq('barbeiro_id', S.barbHor);
      if (r1.error) return erroEm($('#h-erro'), r1.error);
      if (novos.length) {
        const r2 = await sb.from('horarios').insert(novos);
        if (r2.error) return erroEm($('#h-erro'), r2.error);
      }
      $('#h-erro').hidden = true;
      avisa('Horário de trabalho salvo.');
    };
  }
  async function listaBloqueios() {
    const agora = new Date().toISOString();
    let q = sb.from('bloqueios').select('*').order('periodo');
    if (!pode('configurar')) q = q.or(`barbeiro_id.is.null,barbeiro_id.eq.${S.m.barbeiro_id}`);
    const { data, error } = await q;
    if (error) return erroEm($('#b-erro'), error);
    const parse = (p) => { const m = p.match(/^[[(]"?([^",]+)"?,"?([^")\]]+)"?[\])]$/); return m ? [m[1], m[2]] : [null, null]; };
    const futuros = (data || []).map((b) => ({ ...b, r: parse(b.periodo) })).filter((b) => b.r[1] && new Date(b.r[1]) > new Date(agora));
    const nomeB = (id) => (id ? S.barbeiros.find((r) => r.id === id)?.nome || '' : 'Barbearia toda');
    const podeApagar = (b) => pode('configurar') || (b.barbeiro_id && b.barbeiro_id === S.m.barbeiro_id);
    $('#b-lista').innerHTML = futuros.length ? `<table class="tabela"><thead><tr><th>Quem</th><th>De</th><th>Até</th><th>Motivo</th><th><span class="so-leitor">Ações</span></th></tr></thead><tbody>
      ${futuros.map((b) => `<tr><td>${esc(nomeB(b.barbeiro_id))}</td><td>${esc(fmtDataCurta(b.r[0], fuso()))} ${esc(fmtHora(b.r[0], fuso()))}</td><td>${esc(fmtDataCurta(b.r[1], fuso()))} ${esc(fmtHora(b.r[1], fuso()))}</td><td>${esc(b.motivo || '')}</td>
      <td>${podeApagar(b) ? `<button class="botao mini sec" type="button" data-blq="${esc(b.id)}">Remover</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="suave">Nenhum bloqueio programado.</p>';
    $$('[data-blq]').forEach((b) => b.addEventListener('click', async () => {
      const { error: e2 } = await sb.from('bloqueios').delete().eq('id', b.dataset.blq);
      if (e2) return avisa(msgErro(e2));
      listaBloqueios();
    }));
  }

  // ---------------------------------------------------------------- MINHA BARBEARIA
  TELAS.barbearia = async () => {
    const { data: b } = await sb.from('barbearias').select('*').eq('id', S.b.id).single();
    S.b = b;
    const link = `${enderecoBase()}?b=${b.slug}`;
    const textoAuto = `Olá! Obrigado pela mensagem. Para agendar seu horário na ${b.nome} é só escolher o dia e a hora por aqui: ${link}`;
    const campo = (id, rot, v, extra = '') => `<div><label for="mb-${id}">${rot}</label><input id="mb-${id}" value="${esc(v ?? '')}" ${extra}></div>`;
    main.innerHTML = `
      <div class="cartao"><h2>Link de agendamento</h2>
        <p><a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a></p>
        <div class="linha"><button class="botao sec mini" type="button" data-copia="${esc(link)}">Copiar link</button>
        <button class="botao sec mini" type="button" data-copia="${esc(textoAuto)}">Copiar texto para a resposta automática do WhatsApp Business</button></div>
        <p class="ajuda">Coloque o link na bio do Instagram, no Google Meu Negócio e na mensagem de ausência e de saudação do WhatsApp Business.</p></div>
      <form class="cartao" id="f-mb" novalidate>
        <h2>Dados da barbearia</h2>
        <label class="marca"><input type="checkbox" id="mb-aberta" ${b.aberta ? 'checked' : ''}> <span>Agendamento pela internet ligado</span></label>
        <div class="grade2">
          ${campo('nome', 'Nome', b.nome, 'maxlength="80"')}
          ${campo('whatsapp', 'WhatsApp da barbearia', formataWhats(b.whatsapp), 'type="tel" maxlength="16"')}
          ${campo('endereco', 'Endereço', b.endereco, 'maxlength="200"')}
          ${campo('cidade', 'Cidade', b.cidade, 'maxlength="80"')}
          ${campo('instagram', 'Instagram (sem @)', b.instagram, 'maxlength="30"')}
        </div>
        <h3 class="espaco">Dados legais (aparecem no rodapé da página e na política de privacidade)</h3>
        <div class="grade2">
          ${campo('razao', 'Razão social ou nome do responsável', b.razao_social, 'maxlength="120"')}
          ${campo('doc', 'CNPJ (ou CPF/MEI, se quiser mostrar)', b.documento, 'maxlength="20"')}
          ${campo('canal', 'Contato para pedidos sobre dados pessoais', b.canal_privacidade, 'maxlength="120" placeholder="e-mail ou WhatsApp"')}
        </div>
        <p class="ajuda">A LGPD exige um canal para o cliente pedir acesso ou exclusão dos dados. Pode ser um e-mail ou o próprio WhatsApp.</p>
        <h3 class="espaco">Regras do agendamento</h3>
        <div class="grade2">
          ${campo('antec', 'Antecedência mínima (minutos)', b.antecedencia_min, 'type="number" min="0" max="2880"')}
          ${campo('dias', 'Até quantos dias à frente', b.dias_a_frente, 'type="number" min="1" max="90"')}
          ${campo('cancel', 'Cliente cancela pelo link até (minutos antes)', b.cancelar_ate_min, 'type="number" min="0" max="2880"')}
          <div><label for="mb-int">Intervalo entre horários</label><select id="mb-int">${[5, 10, 15, 20, 30, 60].map((n) => `<option value="${n}" ${b.intervalo_min === n ? 'selected' : ''}>${n} min</option>`).join('')}</select></div>
          ${campo('reter', 'Apagar cliente sem visita depois de (meses)', b.reter_meses, 'type="number" min="6" max="60"')}
        </div>
        <div class="aviso erro" id="mb-erro" hidden></div>
        <button class="botao espaco" type="submit">Salvar</button>
      </form>
      ${ehDono() ? '<div class="cartao"><h2>Registro de ações sensíveis</h2><p class="ajuda">Exportações, exclusões de clientes e mudanças de acesso.</p><div id="mb-aud" class="rolar"></div></div>' : ''}`;
    mascaraWhatsInput($('#mb-whatsapp'));
    $$('[data-copia]').forEach((x) => x.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(x.dataset.copia); avisa('Copiado.'); } catch { avisa('Não foi possível copiar.'); }
    }));
    $('#f-mb').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const w = waNumero($('#mb-whatsapp').value);
      const reg = {
        aberta: $('#mb-aberta').checked, nome: $('#mb-nome').value.trim(),
        whatsapp: w ? (w.length <= 11 ? `55${w}` : w) : null,
        endereco: $('#mb-endereco').value.trim() || null, cidade: $('#mb-cidade').value.trim() || null,
        instagram: $('#mb-instagram').value.trim().replace(/^@/, '') || null,
        razao_social: $('#mb-razao').value.trim() || null, documento: $('#mb-doc').value.trim() || null,
        canal_privacidade: $('#mb-canal').value.trim() || null,
        antecedencia_min: Number($('#mb-antec').value), dias_a_frente: Number($('#mb-dias').value),
        cancelar_ate_min: Number($('#mb-cancel').value), intervalo_min: Number($('#mb-int').value), reter_meses: Number($('#mb-reter').value),
      };
      const { error } = await sb.from('barbearias').update(reg).eq('id', S.b.id);
      if (error) return erroEm($('#mb-erro'), /check/.test(error.message) ? 'Confira os campos: algum valor está fora do permitido.' : error);
      $('#mb-erro').hidden = true;
      Object.assign(S.b, reg);
      $('#p-nome').textContent = reg.nome;
      avisa('Dados salvos.');
    });
    if (ehDono()) {
      const { data } = await sb.from('auditoria').select('*').order('criado', { ascending: false }).limit(50);
      const NOMES = { exportar_leads: 'Exportou contatos', ver_dados_cliente: 'Baixou dados de cliente', excluir_cliente: 'Excluiu dados de cliente', mudar_membro: 'Mudou acesso de barbeiro',
        criar_barbeiro: 'Criou login', trocar_senha_barbeiro: 'Trocou senha de barbeiro', remover_barbeiro: 'Removeu login', criar_barbearia: 'Barbearia criada', criar_dono: 'Login do dono criado' };
      $('#mb-aud').innerHTML = (data || []).length ? `<table class="tabela"><tbody>${data.map((a) => `<tr><td>${esc(fmtDataCurta(a.criado, fuso()))} ${esc(fmtHora(a.criado, fuso()))}</td><td>${esc(NOMES[a.acao] || a.acao)}</td></tr>`).join('')}</tbody></table>` : '<p class="suave">Nada registrado ainda.</p>';
    }
  };

  // ---------------------------------------------------------------- EQUIPE
  TELAS.equipe = async () => {
    await carregarBase();
    const { data: membros } = await sb.from('membros').select('*').order('papel').order('nome');
    S.membros = membros || [];
    const nomeB = (id) => S.barbeiros.find((r) => r.id === id)?.nome || '';
    main.innerHTML = `
      <div class="cartao"><div class="linha entre"><h2>Profissionais</h2><button class="botao" id="eq-novo-b" type="button">Novo profissional</button></div>
        <p class="ajuda">Quem atende. Cada profissional tem a própria agenda e horário de trabalho.</p>
        <table class="tabela"><tbody>${S.barbeiros.map((r) => `<tr><td><strong>${esc(r.nome)}</strong></td><td>${r.ativo ? 'Atendendo' : '<span class="suave">Pausado</span>'}</td><td><button class="botao mini sec" type="button" data-barb="${esc(r.id)}">Editar</button></td></tr>`).join('')}</tbody></table></div>
      <div class="cartao"><div class="linha entre"><h2>Logins do painel</h2><button class="botao" id="eq-novo-l" type="button">Criar login de barbeiro</button></div>
        <p class="ajuda">Cada pessoa tem o próprio login. Não compartilhe a sua senha.</p>
        <div class="rolar"><table class="tabela"><thead><tr><th>Pessoa</th><th>Profissional</th><th>Pode</th><th>Situação</th><th><span class="so-leitor">Ações</span></th></tr></thead><tbody>
        ${S.membros.map((m) => `<tr><td><strong>${esc(m.nome)}</strong><br><span class="pequeno suave">${esc(m.email)}</span></td><td>${esc(nomeB(m.barbeiro_id))}</td>
          <td class="pequeno">${m.papel === 'dono' ? 'Tudo (dono)' : (m.permissoes.length ? m.permissoes.map((p) => esc(NOME_PERM[p])).join('<br>') : 'Só a própria agenda')}</td>
          <td>${m.ativo ? 'Ativo' : '<span class="suave">Pausado</span>'}</td>
          <td>${m.papel === 'barbeiro' ? `<button class="botao mini sec" type="button" data-mem="${esc(m.user_id)}">Editar</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div></div>`;
    $('#eq-novo-b').addEventListener('click', () => editaBarbeiro(null));
    $$('[data-barb]').forEach((b) => b.addEventListener('click', () => editaBarbeiro(b.dataset.barb)));
    $('#eq-novo-l').addEventListener('click', () => editaMembro(null));
    $$('[data-mem]').forEach((b) => b.addEventListener('click', () => editaMembro(b.dataset.mem)));
  };
  function editaBarbeiro(id) {
    const r = S.barbeiros.find((x) => x.id === id) || { nome: '', ativo: true, ordem: S.barbeiros.length + 1 };
    dialogo(`<h2>${id ? 'Editar profissional' : 'Novo profissional'}</h2>
      <form id="f-b" novalidate><label for="b-nome">Nome que aparece para o cliente</label><input id="b-nome" value="${esc(r.nome)}" maxlength="60">
      <label for="b-ordem">Ordem</label><input id="b-ordem" type="number" min="0" max="999" value="${r.ordem}">
      <label class="marca"><input type="checkbox" id="b-ativo" ${r.ativo ? 'checked' : ''}> <span>Atendendo (aparece na página)</span></label>
      ${id ? '' : '<p class="ajuda">Depois de criar, cadastre o horário de trabalho em Horários.</p>'}
      <div class="aviso erro" id="bb-erro" hidden></div>
      <div class="linha espaco"><button class="botao" type="submit">Salvar</button><button class="botao sec" type="button" data-fechar>Voltar</button></div></form>`, (d) => {
      $('#f-b', d).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const reg = { nome: $('#b-nome', d).value.trim(), ordem: Number($('#b-ordem', d).value) || 0, ativo: $('#b-ativo', d).checked };
        if (!reg.nome) return erroEm($('#bb-erro', d), ERROS.nome_invalido);
        const { error } = id ? await sb.from('barbeiros').update(reg).eq('id', id) : await sb.from('barbeiros').insert({ ...reg, barbearia_id: S.b.id });
        if (error) return erroEm($('#bb-erro', d), error);
        dlg.close(); abrir('equipe');
      });
    });
  }
  function senhaAleatoria() {
    const a = new Uint32Array(14); crypto.getRandomValues(a);
    const c = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return [...a].map((n) => c[n % c.length]).join('');
  }
  function editaMembro(uid) {
    const m = S.membros.find((x) => x.user_id === uid);
    const perms = m ? m.permissoes : [];
    dialogo(`<h2>${m ? `Acesso de ${esc(m.nome)}` : 'Criar login de barbeiro'}</h2>
      <form id="f-m" novalidate>
        ${m ? '' : `<label for="m-nome">Nome</label><input id="m-nome" maxlength="60">
        <label for="m-email">E-mail</label><input id="m-email" type="email" maxlength="200" autocomplete="off">
        <label for="m-senha">Senha inicial</label><div class="linha"><input id="m-senha" value="${senhaAleatoria()}" autocomplete="new-password" class="campo-flex"><button type="button" class="botao sec mini" id="m-gerar">Gerar outra</button></div>
        <p class="ajuda">Mínimo de 10 caracteres. Entregue a senha pessoalmente e peça para trocar em Minha conta.</p>`}
        <label for="m-barb">Profissional ligado a este login</label>
        <select id="m-barb"><option value="">Nenhum</option>${S.barbeiros.map((r) => `<option value="${esc(r.id)}" ${m?.barbeiro_id === r.id ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>
        <fieldset class="espaco"><legend><strong>O que pode ver e fazer</strong></legend>
          <p class="ajuda">Sem nada marcado, vê e mexe só na própria agenda e nas próprias folgas.</p>
          ${Object.entries(NOME_PERM).map(([k, t]) => `<label class="marca"><input type="checkbox" data-perm="${k}" ${perms.includes(k) ? 'checked' : ''}> <span>${esc(t)}</span></label>`).join('')}
        </fieldset>
        ${m ? `<label class="marca"><input type="checkbox" id="m-ativo" ${m.ativo ? 'checked' : ''}> <span>Acesso ativo</span></label>` : ''}
        <div class="aviso erro" id="m-erro" hidden></div>
        <div class="linha espaco"><button class="botao" type="submit">Salvar</button><button class="botao sec" type="button" data-fechar>Voltar</button></div>
      </form>
      ${m ? `<hr class="divisor"><div class="linha"><button class="botao sec mini" type="button" id="m-senha-nova">Criar nova senha</button>
        <button class="botao perigo mini" type="button" id="m-remover">Remover login</button></div><div id="m-info"></div>` : ''}`, (d) => {
      $('#m-gerar', d)?.addEventListener('click', () => { $('#m-senha', d).value = senhaAleatoria(); });
      const permsMarcadas = () => $$('[data-perm]', d).filter((x) => x.checked).map((x) => x.dataset.perm);
      $('#f-m', d).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try {
          if (m) {
            await rpc('mudar_membro', { p_user: uid, p_permissoes: permsMarcadas(), p_ativo: $('#m-ativo', d).checked, p_barbeiro: $('#m-barb', d).value || null });
          } else {
            const corpo = { acao: 'criar_barbeiro', nome: $('#m-nome', d).value.trim(), email: $('#m-email', d).value.trim(), senha: $('#m-senha', d).value,
              barbeiro_id: $('#m-barb', d).value || null, permissoes: permsMarcadas() };
            const { data, error } = await sb.functions.invoke('contas', { body: corpo });
            if (error) { let det = error; try { det = await error.context.json(); } catch {} throw det; }
            if (!data?.ok) throw data;
          }
          dlg.close(); abrir('equipe'); avisa('Acesso salvo.');
        } catch (e) { erroEm($('#m-erro', d), e); }
      });
      $('#m-senha-nova', d)?.addEventListener('click', async () => {
        const s = senhaAleatoria();
        const { data, error } = await sb.functions.invoke('contas', { body: { acao: 'trocar_senha', user_id: uid, senha: s } });
        if (error || !data?.ok) return erroEm($('#m-erro', d), 'Não foi possível trocar a senha.');
        $('#m-info', d).innerHTML = `<p class="aviso ok">Nova senha: <strong>${esc(s)}</strong><br>Anote e entregue pessoalmente. Ela não aparece de novo.</p>`;
      });
      const rem = $('#m-remover', d);
      rem?.addEventListener('click', async () => {
        if (rem.dataset.ok !== '1') { rem.dataset.ok = '1'; rem.textContent = 'Confirmar remoção'; return; }
        const { data, error } = await sb.functions.invoke('contas', { body: { acao: 'remover_barbeiro', user_id: uid } });
        if (error || !data?.ok) return erroEm($('#m-erro', d), 'Não foi possível remover.');
        dlg.close(); abrir('equipe'); avisa('Login removido.');
      });
    });
  }

  // ---------------------------------------------------------------- MINHA CONTA
  TELAS.conta = async () => {
    const { data: { user } } = await sb.auth.getUser();
    main.innerHTML = `<form class="cartao" id="f-conta" novalidate><h2>Minha conta</h2>
      <p>${esc(user?.email || '')}</p>
      <label for="ct-nova">Nova senha</label><input id="ct-nova" type="password" autocomplete="new-password" minlength="10">
      <label for="ct-conf">Repita a nova senha</label><input id="ct-conf" type="password" autocomplete="new-password">
      <p class="ajuda">Use pelo menos 10 caracteres. Não use a mesma senha de outros sites.</p>
      <div class="aviso erro" id="ct-erro" hidden></div>
      <button class="botao espaco" type="submit">Trocar senha</button></form>
      <div class="cartao"><h2>Segurança</h2><button class="botao sec" type="button" id="ct-todos">Sair de todos os aparelhos</button>
      <p class="ajuda">O painel também sai sozinho depois de 4 horas sem uso.</p></div>`;
    $('#f-conta').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const n = $('#ct-nova').value;
      if (n.length < 10) return erroEm($('#ct-erro'), ERROS.senha_fraca);
      if (n !== $('#ct-conf').value) return erroEm($('#ct-erro'), 'As senhas não são iguais.');
      const { error } = await sb.auth.updateUser({ password: n });
      if (error) return erroEm($('#ct-erro'), /same|different/i.test(error.message) ? 'A nova senha precisa ser diferente da atual.' : error);
      $('#ct-erro').hidden = true;
      $('#ct-nova').value = ''; $('#ct-conf').value = '';
      avisa('Senha trocada.');
    });
    $('#ct-todos').addEventListener('click', async () => { await sb.auth.signOut({ scope: 'global' }); location.reload(); });
  };

  // ---------------------------------------------------------------- PLATAFORMA (administrador)
  TELAS.plataforma = async () => {
    const l = await rpc('lista_barbearias');
    main.innerHTML = `<div class="cartao"><div class="linha entre"><h2>Barbearias</h2><button class="botao" id="pl-nova" type="button">Nova barbearia</button></div>
      <div class="rolar"><table class="tabela"><thead><tr><th>Barbearia</th><th>Link</th><th>Dono</th><th class="num-dir">Agend. 30 dias</th><th>Situação</th><th><span class="so-leitor">Ações</span></th></tr></thead><tbody>
      ${l.map((b) => `<tr><td><strong>${esc(b.nome)}</strong></td><td><a href="?b=${esc(b.slug)}" data-link="${esc(b.slug)}" target="_blank" rel="noopener">${esc(b.slug)}</a></td>
        <td class="pequeno">${(b.donos || []).map(esc).join('<br>') || `<button class="botao mini" type="button" data-dono="${esc(b.id)}">Criar login do dono</button>`}</td>
        <td class="num-dir">${b.agendamentos_30d}</td><td>${b.ativa ? 'Ativa' : '<span class="suave">Suspensa</span>'}</td>
        <td><button class="botao mini sec" type="button" data-susp="${esc(b.id)}" data-ativa="${b.ativa}">${b.ativa ? 'Suspender' : 'Reativar'}</button></td></tr>`).join('')}
      </tbody></table></div><p class="ajuda">Antes de ativar uma barbearia, assine com o dono o contrato de tratamento de dados (você é operador; a barbearia é controladora).</p></div>`;
    $$('[data-link]').forEach((a) => { a.href = `${enderecoBase()}?b=${a.dataset.link}`; });
    $('#pl-nova').addEventListener('click', () => dialogo(`<h2>Nova barbearia</h2><form id="f-pl" novalidate>
      <label for="pl-nome">Nome</label><input id="pl-nome" maxlength="80">
      <label for="pl-slug">Endereço do link (letras minúsculas, números e hífen)</label><input id="pl-slug" maxlength="40" placeholder="th-artes">
      <label for="pl-w">WhatsApp</label><input id="pl-w" type="tel" maxlength="16">
      <div class="aviso erro" id="pl-erro" hidden></div>
      <div class="linha espaco"><button class="botao" type="submit">Criar</button><button class="botao sec" type="button" data-fechar>Voltar</button></div></form>`, (d) => {
      mascaraWhatsInput($('#pl-w', d));
      $('#pl-nome', d).addEventListener('input', (e) => {
        $('#pl-slug', d).value = e.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
      });
      $('#f-pl', d).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try { await rpc('criar_barbearia', { p_slug: $('#pl-slug', d).value, p_nome: $('#pl-nome', d).value, p_whatsapp: $('#pl-w', d).value || null }); dlg.close(); abrir('plataforma'); }
        catch (e) { erroEm($('#pl-erro', d), /check/.test(e.message || '') ? 'Confira o nome e o endereço do link (mínimo 3 letras).' : e); }
      });
    }));
    $$('[data-dono]').forEach((b) => b.addEventListener('click', () => dialogo(`<h2>Login do dono</h2><form id="f-dn" novalidate>
      <label for="dn-nome">Nome</label><input id="dn-nome" maxlength="60">
      <label for="dn-email">E-mail</label><input id="dn-email" type="email" autocomplete="off">
      <label for="dn-senha">Senha inicial</label><input id="dn-senha" value="${senhaAleatoria()}" autocomplete="new-password">
      <p class="ajuda">Entregue a senha pessoalmente e peça para o dono trocar em Minha conta.</p>
      <div class="aviso erro" id="dn-erro" hidden></div>
      <div class="linha espaco"><button class="botao" type="submit">Criar login</button><button class="botao sec" type="button" data-fechar>Voltar</button></div></form>`, (d) => {
      $('#f-dn', d).addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const { data, error } = await sb.functions.invoke('contas', { body: { acao: 'criar_dono', barbearia_id: b.dataset.dono, nome: $('#dn-nome', d).value.trim(), email: $('#dn-email', d).value.trim(), senha: $('#dn-senha', d).value } });
        if (error || !data?.ok) { let det = data; try { det = await error.context.json(); } catch {} return erroEm($('#dn-erro', d), det || 'Não deu certo.'); }
        dlg.close(); abrir('plataforma'); avisa('Login do dono criado.');
      });
    })));
    $$('[data-susp]').forEach((b) => b.addEventListener('click', async () => {
      try { await rpc('suspender_barbearia', { p_id: b.dataset.susp, p_ativa: b.dataset.ativa !== 'true' }); abrir('plataforma'); } catch (e) { avisa(msgErro(e)); }
    }));
  };

  iniciar();
})();
