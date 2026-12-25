// Política de privacidade e termos de uso da página de agendamento.
// Montados com os dados que o dono preenche em "Minha barbearia". Se o sistema passar a guardar
// ou enviar outro dado, atualize o texto e a data abaixo. Os textos devem ser revisados pelo dono.
'use strict';
const LEGAL_DATA = '24/12/2026';
const TEXTO_NOVIDADES = (nome) =>
  `Tenho 18 anos ou mais e quero receber novidades e promoções da ${nome} pelo WhatsApp. Posso cancelar quando quiser.`;

function legalPrivacidade(b) {
  const nome = esc(b.nome);
  const resp = b.razao_social ? `${esc(b.razao_social)}${b.documento ? `, ${esc(b.documento)}` : ''}` : nome;
  const canal = b.canal_privacidade ? esc(b.canal_privacidade)
    : (b.whatsapp ? `WhatsApp ${esc(formataWhats(b.whatsapp))}` : 'o contato da barbearia');
  return `
  <h1>Política de privacidade</h1>
  <p class="suave pequeno">Atualizada em ${LEGAL_DATA}.</p>
  <h2>Quem cuida dos seus dados</h2>
  <p>A responsável pelos seus dados (controladora) é <strong>${resp}</strong>${b.endereco ? `, ${esc(b.endereco)}` : ''}.
  A barbearia usa um sistema de agendamento contratado, que trata os dados só para ela e conforme as instruções dela (operador).
  Os dados ficam guardados na Supabase, ${esc(CONFIG.ondeFicamDados || 'em servidores no Brasil (São Paulo)')}.</p>${CONFIG.transferenciaInternacional ? `
  <p>Como os servidores ficam fora do Brasil, isso é uma transferência internacional de dados. Ela é feita porque é necessária para marcar e prestar o serviço que você pediu (LGPD, art. 33, IX, com art. 7º, V). A Supabase se compromete por contrato a proteger os dados e a usá-los só para hospedar o sistema.</p>` : ''}
  <h2>Quais dados coletamos e para quê</h2>
  <ul>
    <li><strong>Nome e WhatsApp</strong>: para marcar o seu horário, confirmar, lembrar e avisar se algo mudar. Base legal: execução do serviço que você pediu (LGPD, art. 7º, V).</li>
    <li><strong>E-mail</strong> (opcional): para contato sobre o agendamento, se você preferir.</li>
    <li><strong>Serviço, dia, horário, profissional e valor</strong>: para organizar a agenda e o controle financeiro da barbearia. Base legal: execução do serviço e obrigações legais e fiscais (art. 7º, II e V).</li>
    <li><strong>Novidades e promoções pelo WhatsApp</strong>: só se você marcar a caixa de aceite, que vem desmarcada. Base legal: consentimento (art. 7º, I). Guardamos a data e o texto do aceite.</li>
    <li><strong>Endereço IP e data e hora do agendamento</strong>: por 6 meses, por exigência do Marco Civil da Internet (Lei 12.965/2014, art. 15) e para evitar agendamentos falsos.</li>
  </ul>
  <p>Não pedimos CPF, data de nascimento nem endereço. Esta página não usa cookies de rastreamento, anúncios nem ferramentas de análise.</p>
  <p>Para mostrar "Meus horários" sem login, o seu aparelho guarda os códigos dos horários que você marcou e, só se você pedir, seu nome e WhatsApp para preencher da próxima vez. Isso fica no seu celular, não é enviado a ninguém, e você apaga quando quiser no botão "Esquecer meus dados neste aparelho".</p>
  <h2>Com quem compartilhamos</h2>
  <p>Não vendemos nem cedemos seus dados. Eles são acessados pela equipe da barbearia, pelo sistema de agendamento contratado e pela empresa de hospedagem (Supabase). Quando você toca em um botão de WhatsApp, a conversa acontece no aplicativo WhatsApp, que tem a própria política de privacidade.</p>
  <h2>Por quanto tempo guardamos</h2>
  <ul>
    <li>Seu cadastro fica enquanto você for cliente. Se você não vier por ${Number(b.reter_meses || 24)} meses, seu nome e contato são apagados automaticamente.</li>
    <li>O histórico de atendimentos e valores pode ser mantido sem nome nem contato, para a contabilidade da barbearia.</li>
    <li>O registro do aceite de novidades é mantido como prova, mesmo depois de você cancelar.</li>
  </ul>
  <h2>Seus direitos</h2>
  <p>Você pode pedir a qualquer momento: confirmação de que temos seus dados, acesso a eles, correção, exclusão, informação sobre com quem compartilhamos e o cancelamento do aceite de novidades (LGPD, art. 18). Para cancelar as novidades, use o link do seu agendamento ou peça pelo WhatsApp. Para os outros pedidos, fale com: <strong>${canal}</strong>. Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>
  <h2>Crianças e adolescentes</h2>
  <p>Agendamentos para menores de 18 anos devem ser feitos pelo pai, mãe ou responsável, com os dados de contato do responsável. O aceite de novidades é só para maiores de 18 anos.</p>
  <h2>Segurança</h2>
  <p>Os dados trafegam com criptografia (HTTPS). Cada barbearia só enxerga os próprios clientes, e cada pessoa da equipe só vê o que o dono liberou. Se acontecer um incidente que possa trazer risco a você, avisaremos você e a ANPD.</p>
  <h2>Mudanças nesta política</h2>
  <p>Se mudarmos esta política de forma importante, avisaremos nesta página. Se a mudança afetar o aceite de novidades, pediremos um novo aceite.</p>`;
}

function legalTermos(b) {
  const nome = esc(b.nome);
  const horas = Math.round((Number(b.cancelar_ate_min) || 0) / 60 * 10) / 10;
  return `
  <h1>Termos de uso do agendamento</h1>
  <p class="suave pequeno">Atualizados em ${LEGAL_DATA}.</p>
  <h2>Como funciona</h2>
  <p>Esta página serve para marcar horários na <strong>${nome}</strong>. O horário fica reservado assim que você confirma, e você recebe um link para ver ou cancelar o agendamento. Os preços mostrados são os da barbearia no momento do agendamento e são pagos na barbearia.</p>
  <h2>Cancelamento e atraso</h2>
  <ul>
    <li>Você pode cancelar pelo link do agendamento até ${horas > 0 ? `${String(horas).replace('.', ',')} hora${horas === 1 ? '' : 's'} antes do horário` : 'o horário marcado'}. Depois disso, fale com a barbearia pelo WhatsApp.</li>
    <li>Atrasos podem reduzir o tempo do atendimento ou exigir remarcação, para não atrasar o próximo cliente.</li>
    <li>A barbearia pode remarcar ou cancelar em caso de imprevisto, avisando você pelo WhatsApp.</li>
  </ul>
  <h2>Uso correto</h2>
  <p>Use seus dados verdadeiros (ou os do responsável, no caso de menores). Agendamentos falsos ou em excesso podem ser bloqueados.</p>
  <h2>Dados pessoais</h2>
  <p>O uso dos seus dados está explicado na <a href="#privacidade">política de privacidade</a>.</p>
  <h2>Contato</h2>
  <p>${b.whatsapp ? `WhatsApp ${esc(formataWhats(b.whatsapp))}` : ''}${b.endereco ? ` · ${esc(b.endereco)}` : ''}${b.razao_social ? ` · ${esc(b.razao_social)}` : ''}${b.documento ? ` · ${esc(b.documento)}` : ''}</p>`;
}
