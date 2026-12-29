// App do cliente da TH Artes: Início com "Meus horários", repetir o último serviço e contato.
// Sem login: os horários vêm dos códigos guardados neste aparelho (veja LOCAL em comum.js).
'use strict';
(() => {
  const fuso = CONFIG.fuso;
  const dados = LOCAL.ler('dados', null);
  if (dados?.nome) $('#ola').textContent = `Fala, ${dados.nome.split(' ')[0]}!`;

  const ROTULO = { marcado: 'Marcado', confirmado: 'Confirmado', atendido: 'Atendido', faltou: 'Faltou', cancelado: 'Cancelado' };

  function cartaoHorario(h, a) {
    const quando = `${fmtDia(a.inicio, fuso)} às ${fmtHora(a.inicio, fuso)}`;
    const ver = `agendar.html?a=${h.codigo}`;
    const remarca = `agendar.html?servico=${encodeURIComponent(a.servico)}&remarcar=${h.codigo}`;
    return `<article class="app-horario">
      <div class="app-horario__quando"><b>${esc(fmtHora(a.inicio, fuso))}</b><small>${esc(fmt(a.inicio, { day: '2-digit', month: 'short' }, fuso))}</small></div>
      <div>
        <p class="app-horario__servico">${esc(a.servico)}</p>
        <p class="pequeno suave">${esc(quando)} · com ${esc(a.barbeiro)}</p>
        <p><span class="etiqueta st-${esc(a.status)}">${esc(ROTULO[a.status] || a.status)}</span></p>
        <div class="linha espaco-p">
          <a class="botao mini sec" href="${esc(ver)}">Ver ou cancelar</a>
          ${a.pode_cancelar ? `<a class="botao mini sec" href="${esc(remarca)}">Remarcar</a>` : ''}
        </div>
      </div>
    </article>`;
  }

  async function carregaHorarios() {
    const lista = meusHorarios();
    const caixa = $('#meus');
    if (!lista.length) {
      caixa.innerHTML = '<p class="suave">Você ainda não marcou nenhum horário por este aparelho. Os horários que você marcar aparecem aqui.</p>';
      return;
    }
    const resultados = await Promise.all(lista.map(async (h) => {
      try { return { h, a: await rpc('ver_agendamento', { p_codigo: h.codigo }) }; } catch { return { h, a: null, falhou: true }; }
    }));
    const agora = Date.now();
    const proximos = resultados.filter((r) => r.a && ['marcado', 'confirmado'].includes(r.a.status) && new Date(r.a.inicio).getTime() > agora)
      .sort((x, y) => new Date(x.a.inicio) - new Date(y.a.inicio));
    const anteriores = resultados.filter((r) => r.a && !proximos.includes(r))
      .sort((x, y) => new Date(y.a.inicio) - new Date(x.a.inicio));
    const semRede = resultados.every((r) => r.falhou);

    if (semRede) {
      caixa.innerHTML = '<p class="aviso atencao">Sem internet agora. Seus horários aparecem quando a conexão voltar.</p>';
      return;
    }
    caixa.innerHTML = `
      ${proximos.length ? proximos.map((r) => cartaoHorario(r.h, r.a)).join('') : '<p class="suave">Nenhum horário marcado para os próximos dias.</p>'}
      ${anteriores.length ? `<details class="app-anteriores"><summary>Horários anteriores (${anteriores.length})</summary>
        ${anteriores.map((r) => cartaoHorario(r.h, r.a)).join('')}</details>` : ''}`;

    // "Repetir": o último serviço que a pessoa marcou, para agendar de novo em um toque.
    const ultimo = lista[0]?.servico;
    if (ultimo) {
      $('#repetir').innerHTML = `<a class="botao sec bloco app-repetir" href="agendar.html?servico=${encodeURIComponent(ultimo)}">Repetir: ${esc(ultimo)}</a>`;
    }
  }

  // Contato com os dados do banco (se mudar no painel, muda aqui).
  async function carregaContato() {
    try {
      const b = await rpc('pagina_barbearia', { p_slug: CONFIG.slugFixo });
      if (!b) return;
      if (b.whatsapp) $('#c-whats').href = linkWhats(b.whatsapp, 'Fala, TH! Vim pelo app.');
      if (b.endereco) {
        const end = [b.endereco, b.cidade].filter(Boolean).join(', ');
        $('#endereco').textContent = end;
        $('#c-rota').href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(end)}`;
      }
    } catch { /* sem rede: ficam os links que já estão na página */ }
  }

  $('#esquecer').addEventListener('click', (ev) => {
    const b = ev.currentTarget;
    if (b.dataset.confirma !== '1') { b.dataset.confirma = '1'; b.textContent = 'Toque de novo para apagar'; return; }
    LOCAL.apagar('horarios');
    LOCAL.apagar('dados');
    avisa('Pronto. Este aparelho não guarda mais seus horários nem seus dados.');
    b.textContent = 'Esquecer meus dados neste aparelho';
    b.dataset.confirma = '';
    $('#ola').textContent = 'Fala, tudo certo?';
    $('#repetir').innerHTML = '';
    carregaHorarios();
  });

  window.addEventListener('horarios-mudaram', carregaHorarios);
  carregaHorarios();
  carregaContato();
})();
