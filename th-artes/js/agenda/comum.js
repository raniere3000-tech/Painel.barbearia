// Funções comuns da página de agendamento e do painel.
'use strict';
// CONFIG fica em js/config.js (endereço do Supabase e chave pública).

const sb = window.supabase.createClient(CONFIG.url, CONFIG.chavePublica, {
  // Sessão do painel (equipe) e do app do cliente (login com Google) ficam separadas no aparelho.
  auth: { persistSession: true, autoRefreshToken: true, storageKey: /painel\.html$/.test(location.pathname) ? 'agenda-painel' : 'agenda-cliente' },
});

// Texto seguro para colocar dentro do HTML.
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
// Preço mostrado ao cliente: serviço com valor 0 aparece como "a confirmar".
const valorServico = (v) => (Number(v) > 0 ? moeda(v) : 'Valor a confirmar');

function fmt(iso, opcoes, fuso = CONFIG.fuso) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, ...opcoes }).format(new Date(iso));
}
const fmtHora = (iso, f) => fmt(iso, { hour: '2-digit', minute: '2-digit' }, f);
const fmtDia = (iso, f) => fmt(iso, { weekday: 'long', day: '2-digit', month: 'long' }, f);
const fmtDataCurta = (iso, f) => fmt(iso, { day: '2-digit', month: '2-digit', year: 'numeric' }, f);

// Data (AAAA-MM-DD) de hoje no fuso da barbearia.
function hojeNoFuso(fuso = CONFIG.fuso, mais = 0) {
  const d = new Date(Date.now() + mais * 86400000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function somaDias(dataStr, n) {
  const [a, m, d] = dataStr.split('-').map(Number);
  const x = new Date(Date.UTC(a, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}
// "2026-12-24" + "14:30" no fuso da barbearia -> instante ISO (UTC).
function instanteNoFuso(dataStr, horaStr, fuso = CONFIG.fuso) {
  const [a, m, d] = dataStr.split('-').map(Number);
  const [h, mi] = horaStr.split(':').map(Number);
  let palpite = Date.UTC(a, m - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(palpite)).map((x) => [x.type, x.value]));
    const visto = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    palpite += Date.UTC(a, m - 1, d, h, mi) - visto;
  }
  return new Date(palpite).toISOString();
}
function diaDoIso(iso, fuso = CONFIG.fuso) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

function waNumero(n) { return String(n || '').replace(/\D/g, ''); }
function linkWhats(numero, texto) {
  const n = waNumero(numero);
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}
function formataWhats(n) {
  const d = waNumero(n).replace(/^55/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return n || '';
}
// Máscara enquanto digita: (22) 99999-9999
function mascaraWhatsInput(el) {
  el.addEventListener('input', () => {
    const d = el.value.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
    let s = d;
    if (d.length > 2) s = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length > 7) s = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    el.value = s;
  });
}

const ERROS = {
  barbearia_indisponivel: 'O agendamento on-line desta barbearia está pausado no momento.',
  nome_invalido: 'Escreva seu nome.',
  whatsapp_invalido: 'Confira o WhatsApp: DDD e número, por exemplo (22) 99999-9999.',
  email_invalido: 'Confira o e-mail ou deixe em branco.',
  muitos_agendamentos: 'Muitos agendamentos seguidos. Espere alguns minutos ou fale com a barbearia pelo WhatsApp.',
  servico_indisponivel: 'Este serviço não está mais disponível. Escolha outro.',
  horario_ocupado: 'Esse horário acabou de ser ocupado ou não está mais livre. Escolha outro.',
  texto_consentimento_faltando: 'Não foi possível registrar o aceite. Tente de novo.',
  sem_permissao: 'Seu acesso não permite fazer isso. Fale com o dono da barbearia.',
  dados_invalidos: 'Confira os campos e tente de novo.',
  status_invalido: 'Situação inválida.',
  valor_invalido: 'Confira o valor.',
  cliente_nao_encontrado: 'Cliente não encontrado.',
  nao_pode_mudar_a_si: 'Você não pode mudar o seu próprio acesso.',
  email_em_uso_ou_invalido: 'Este e-mail já tem login ou é inválido.',
  senha_fraca: 'A senha precisa ter pelo menos 10 caracteres.',
  limite_de_logins: 'Limite de logins atingido.',
  barbeiro_invalido: 'Profissional inválido.',
  'Invalid login credentials': 'E-mail ou senha incorretos.',
  sem_login: 'Entre com o Google de novo.',
  conta_da_equipe: 'Esta conta é da equipe da barbearia. Use a central para entrar.',
  whatsapp_em_outra_conta: 'Esse WhatsApp já está em outro cadastro. Fale com a barbearia pelo WhatsApp.',
};
function msgErro(e) {
  const t = (e && (e.message || e.error_description || e.erro)) || String(e || '');
  for (const k of Object.keys(ERROS)) if (t.includes(k)) return ERROS[k];
  if (/duplicate key.*slug/.test(t)) return 'Esse endereço (slug) já está em uso.';
  if (/Failed to fetch|NetworkError|network/i.test(t)) return 'Sem conexão. Confira a internet e tente de novo.';
  return 'Não deu certo. Tente de novo em instantes.';
}

function avisa(texto) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(avisa.t);
  avisa.t = setTimeout(() => { t.hidden = true; }, 3500);
}

async function rpc(nome, args) {
  const { data, error } = await sb.rpc(nome, args);
  if (error) throw error;
  return data;
}

// Arquivo .ics para o cliente salvar o horário na agenda do celular.
function arquivoIcs({ titulo, inicio, fim, local, descricao }) {
  const f = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const limpa = (s) => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda Barbearia//PT-BR', 'BEGIN:VEVENT',
    `UID:${f(inicio)}-${Math.random().toString(36).slice(2)}@agenda`, `DTSTAMP:${f(new Date().toISOString())}`,
    `DTSTART:${f(inicio)}`, `DTEND:${f(fim)}`, `SUMMARY:${limpa(titulo)}`, `LOCATION:${limpa(local)}`,
    `DESCRIPTION:${limpa(descricao)}`, 'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${limpa(titulo)}`,
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
}

function baixar(nome, conteudo, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  a.download = nome;
  document.body.append(a);
  a.click();
  a.remove();
}

function enderecoBase() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}
// Link da página de agendamento. Num site de uma barbearia só (CONFIG.slugFixo), o link fica sem ?b=.
function linkAgendar(slug) {
  const pagina = enderecoBase() + (CONFIG.paginaAgendar || '');
  return CONFIG.slugFixo && CONFIG.slugFixo === slug ? pagina : `${pagina}?b=${slug}`;
}

// ---------- Guardado só neste aparelho (localStorage). Nada disso vai para o servidor.
// Códigos dos agendamentos feitos aqui: é o que mostra "Meus horários" sem login nem senha.
const LOCAL = {
  chave: (n) => `agenda-${CONFIG.slugFixo || 'geral'}-${n}`,
  ler(n, padrao) { try { return JSON.parse(localStorage.getItem(this.chave(n))) ?? padrao; } catch { return padrao; } },
  gravar(n, v) { try { localStorage.setItem(this.chave(n), JSON.stringify(v)); } catch { /* modo privado: segue sem guardar */ } },
  apagar(n) { try { localStorage.removeItem(this.chave(n)); } catch { /* nada */ } },
};
function meusHorarios() { return LOCAL.ler('horarios', []).filter((h) => /^[0-9a-f]{36}$/.test(h.codigo)); }
function guardaHorario(h) {
  const lista = meusHorarios().filter((x) => x.codigo !== h.codigo);
  lista.unshift({ codigo: h.codigo, servico: h.servico, inicio: h.inicio });
  LOCAL.gravar('horarios', lista.slice(0, 12));
}
function esqueceHorario(codigo) { LOCAL.gravar('horarios', meusHorarios().filter((x) => x.codigo !== codigo)); }
