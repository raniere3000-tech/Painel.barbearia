// Endereço do banco (Supabase) e chave PÚBLICA (anon ou publishable).
// A chave pública foi feita para ficar no site: sem login, ela só deixa chamar as funções do agendamento.
// NUNCA coloque aqui a chave service_role / secret. Ela fica só nos segredos do Supabase.
'use strict';
const CONFIG = {
  url: 'COLE_AQUI_A_URL_DO_PROJETO',          // ex.: https://abcdefgh.supabase.co
  chavePublica: 'COLE_AQUI_A_CHAVE_PUBLICA',  // Project Settings > API Keys > anon / publishable
  fuso: 'America/Sao_Paulo',
};
