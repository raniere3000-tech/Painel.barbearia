// Banco (Supabase) do agendamento da TH Artes e chave PÚBLICA (publishable).
// A chave pública foi feita para ficar no site: sem login, ela só deixa chamar as funções do agendamento.
// NUNCA coloque aqui a chave service_role / secret.
'use strict';
const CONFIG = {
  url: 'https://tvjckfmiavqwjfujnudy.supabase.co',
  chavePublica: 'sb_publishable_yLI2O_nlzKSOx2O1l9_KPw_ZEtJM3qC',
  fuso: 'America/Sao_Paulo',
  slugFixo: 'th-artes',          // site de uma barbearia só: a página de agendamento não precisa de ?b=
  paginaAgendar: 'agendar.html', // usada pelo painel para montar o link do cliente
  paginaApp: 'app.html',         // app do cliente (Início e Meus horários)
  site: 'index.html',
  ondeFicamDados: 'em servidores nos Estados Unidos (região Virgínia)',
  transferenciaInternacional: true,
};
