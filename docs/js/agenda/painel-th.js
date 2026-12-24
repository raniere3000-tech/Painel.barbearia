// Atalhos do painel da TH Artes: copiar o link da página de agendamento do cliente.
'use strict';
(() => {
  const link = linkAgendar(CONFIG.slugFixo);
  const botao = document.getElementById('copiar-link');
  const rotulo = botao.querySelector('span');
  botao.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link);
      rotulo.textContent = 'Link copiado';
      avisa(`Link copiado: ${link}`);
    } catch {
      avisa(`Não deu para copiar. O link é: ${link}`);
    }
    setTimeout(() => { rotulo.textContent = 'Copiar link'; }, 2500);
  });
})();
