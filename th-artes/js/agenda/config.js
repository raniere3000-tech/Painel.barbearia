// Banco (Supabase) do agendamento da TH Artes e chave PÚBLICA (publishable).
// A chave pública foi feita para ficar no site: sem login, ela só deixa chamar as funções do agendamento.
// NUNCA coloque aqui a chave service_role / secret.
'use strict';
const CONFIG = {
  url: 'https://xqaqjzmuqyhmdalqtwje.supabase.co',
  chavePublica: 'sb_publishable_vaMCk7b1VaNb7zNZlMFA7w_k8QPC0GL',
  fuso: 'America/Sao_Paulo',
  slugFixo: 'th-artes',          // site de uma barbearia só: a página de agendamento não precisa de ?b=
  paginaAgendar: 'agendar.html', // usada pelo painel para montar o link do cliente
  paginaApp: 'app.html',         // app do cliente (Início e Meus horários)
  site: 'index.html',
  ondeFicamDados: 'em servidores no Brasil (São Paulo)',
  transferenciaInternacional: false,
  // Login do cliente com o Google. Deixe false até configurar o Google no Supabase (passo a passo no README).
  loginGoogle: false,
};
