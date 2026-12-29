// Política de privacidade e termos de uso do agendamento e do cartão fidelidade.
// Texto-base em juridico/03 e 04 (28/12/2026). Os campos vêm do que o dono preenche em "Minha barbearia".
// Se o sistema passar a guardar ou enviar outro dado, atualize o texto e a data abaixo. O dono deve revisar.
'use strict';
const LEGAL_DATA = '29/12/2026';
const TEXTO_NOVIDADES = (nome) =>
  `Tenho 18 anos ou mais e quero receber novidades e promoções da ${nome} pelo WhatsApp. Posso cancelar quando quiser.`;

function legalResponsavel(b) {
  const nome = esc(b.nome);
  return b.razao_social ? `${esc(b.razao_social)}${b.documento ? `, ${esc(b.documento)}` : ''}` : nome;
}

function legalPrivacidade(b) {
  const nome = esc(b.nome);
  const canal = b.canal_privacidade ? esc(b.canal_privacidade)
    : (b.whatsapp ? `WhatsApp ${esc(formataWhats(b.whatsapp))}` : 'o contato da barbearia');
  const fid = b.fidelidade ? `
    <li><strong>Carimbos do cartão fidelidade</strong>: para contar seus atendimentos e liberar o prêmio. Base legal: execução do serviço (art. 7º, V).</li>` : '';
  return `
  <h1>Política de privacidade</h1>
  <p class="suave pequeno">Atualizada em ${LEGAL_DATA}. Vale para o site, o aplicativo de agendamento${b.fidelidade ? ' e o cartão fidelidade' : ''} da ${nome}.</p>
  <h2>Quem cuida dos seus dados</h2>
  <p>A responsável pelos seus dados (controladora) é <strong>${legalResponsavel(b)}</strong>${b.endereco ? `, ${esc(b.endereco)}` : ''}.
  Para agendar${b.fidelidade ? ' e para o cartão fidelidade' : ''}, a barbearia usa um sistema de agendamento contratado, que trata os dados só em nome dela e conforme as instruções dela (operador). O sistema não usa seus dados para nada próprio e não os compartilha com outras barbearias.</p>
  <h2>Quais dados usamos e para quê</h2>
  <ul>
    <li><strong>Nome e WhatsApp</strong>: para marcar, confirmar e lembrar seu horário e avisar mudanças. Base legal: execução do serviço que você pediu (LGPD, art. 7º, V).</li>
    <li><strong>E-mail</strong> (opcional): para contato sobre o agendamento, se você preferir (art. 7º, V).</li>
    <li><strong>Serviço, dia, horário, profissional e valor</strong>: para organizar a agenda e o controle da barbearia. Base legal: execução do serviço e obrigações legais e fiscais (art. 7º, II e V).</li>${fid}
    <li><strong>Novidades e promoções pelo WhatsApp</strong>: só se você marcar a caixa de aceite, que vem desmarcada. Base legal: consentimento (art. 7º, I). Guardamos a data e o texto do aceite.</li>
    <li><strong>Endereço IP e data e hora do agendamento</strong>: por 6 meses, para segurança e por exigência do Marco Civil da Internet (art. 15). Base legal: obrigação legal (art. 7º, II).</li>
  </ul>
  <p><strong>Não pedimos</strong> CPF, data de nascimento nem endereço. <strong>Não usamos</strong> cookies de rastreamento, anúncios nem ferramentas de análise de comportamento. <strong>Não acessamos</strong> a localização do seu celular.</p>
  <h2>O que fica no seu aparelho</h2>
  <p>Para mostrar "Meus horários" sem senha, o seu aparelho guarda os códigos dos seus horários e, só se você pedir, seu nome e WhatsApp. Isso não é enviado a ninguém. Você apaga quando quiser em "Esquecer meus dados neste aparelho".</p>
  <h2>Com quem compartilhamos</h2>
  <p>Não vendemos nem cedemos seus dados. Têm acesso: a equipe da barbearia (cada pessoa só ao que o dono liberou), o sistema de agendamento contratado e a empresa que hospeda o banco de dados (Supabase). Quando você toca em um botão de WhatsApp, a conversa acontece no WhatsApp, que tem a própria política.</p>
  <h2>Onde os dados ficam</h2>
  <p>Os dados ficam guardados ${esc(CONFIG.ondeFicamDados || 'em servidores no Brasil (São Paulo)')}.</p>
  <h2>Por quanto tempo guardamos</h2>
  <ul>
    <li>Seu cadastro fica enquanto você for cliente. Se você não vier por ${Number(b.reter_meses || 24)} meses, seu nome e contato são apagados automaticamente.</li>
    <li>O histórico de atendimentos e valores pode ser mantido sem nome nem contato, para a contabilidade.</li>
    <li>O registro do aceite de novidades é mantido como prova, mesmo depois de você cancelar.</li>
    <li>Registros de IP: 6 meses.</li>
  </ul>
  <h2>Seus direitos</h2>
  <p>Você pode pedir a qualquer momento: confirmação de que temos seus dados, acesso, correção, exclusão, informação sobre com quem compartilhamos e cancelamento do aceite de novidades (LGPD, art. 18). Cancelar novidades: pelo link do agendamento, no aplicativo ou pelo WhatsApp. Outros pedidos: <strong>${canal}</strong>. Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD), em gov.br/anpd.</p>
  <h2>Crianças e adolescentes</h2>
  <p>O agendamento para menores de 18 anos deve ser feito pelo pai, mãe ou responsável, com os dados de contato do responsável. Não enviamos novidades nem promoções a menores de 18 anos, não fazemos perfil de consumo e não exibimos anúncios.</p>
  <h2>Fotos</h2>
  <p>Só publicamos fotos de clientes com autorização por escrito. Se você aparece em alguma foto e quer retirar, peça pelo canal acima e ela sai em até 5 dias úteis.</p>
  <h2>Segurança</h2>
  <p>Os dados trafegam com criptografia. Cada barbearia só enxerga os próprios clientes. Se acontecer um incidente que possa trazer risco a você, avisaremos você e a ANPD no prazo da lei.</p>
  <h2>Mudanças</h2>
  <p>Mudanças importantes são avisadas nesta página e no aplicativo. Se afetarem o aceite de novidades, pediremos novo aceite.</p>`;
}

function legalTermos(b) {
  const nome = esc(b.nome);
  const horas = Math.round((Number(b.cancelar_ate_min) || 0) / 60 * 10) / 10;
  return `
  <h1>Termos de uso do agendamento</h1>
  <p class="suave pequeno">Atualizados em ${LEGAL_DATA}.</p>
  <h2>Como funciona</h2>
  <p>O site e o aplicativo servem para marcar horários na <strong>${nome}</strong>${b.razao_social ? `, ${legalResponsavel(b)}` : ''}${b.endereco ? `, ${esc(b.endereco)}` : ''}. O horário fica reservado quando você confirma, e você recebe um link para ver, remarcar ou cancelar. O agendamento é gratuito.</p>
  <h2>Preços</h2>
  <p>Os preços mostrados são os da barbearia no momento do agendamento e são pagos na barbearia. Se o preço mudar depois que você marcou, vale o preço do momento do agendamento.</p>
  <h2>Cancelamento, atraso e falta</h2>
  <ul>
    <li>Você pode cancelar ou remarcar pelo link ou pelo aplicativo até ${horas > 0 ? `${String(horas).replace('.', ',')} hora${horas === 1 ? '' : 's'} antes do horário` : 'o horário marcado'}. Depois disso, fale com a barbearia pelo WhatsApp.</li>
    <li>Atrasos podem reduzir o tempo do atendimento ou exigir remarcação, para não atrasar o próximo cliente.</li>
    <li>A barbearia pode remarcar ou cancelar por imprevisto, avisando você pelo WhatsApp o quanto antes.</li>
  </ul>${b.fidelidade ? `
  <h2>Cartão fidelidade</h2>
  <p>As regras estão no regulamento do cartão fidelidade, mostrado no próprio cartão.</p>` : ''}
  <h2>Uso correto</h2>
  <p>Use seus dados verdadeiros (ou os do responsável, para menores). Agendamentos falsos ou em excesso podem ser bloqueados.</p>
  <h2>Documento fiscal</h2>
  <p>A nota fiscal do serviço é emitida pela barbearia, quando pedida ou obrigatória. O aplicativo não emite nota.</p>
  <h2>Dados pessoais</h2>
  <p>O uso dos seus dados está na <a href="#privacidade">política de privacidade</a>.</p>
  <h2>Contato</h2>
  <p>${b.whatsapp ? `WhatsApp ${esc(formataWhats(b.whatsapp))}` : ''}${b.endereco ? ` · ${esc(b.endereco)}` : ''}${b.razao_social ? ` · ${esc(b.razao_social)}` : ''}${b.documento ? ` · ${esc(b.documento)}` : ''}</p>`;
}
