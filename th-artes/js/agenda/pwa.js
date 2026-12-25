// Liga o modo aplicativo (PWA): registra o service worker, mostra o convite para instalar
// e, quando aberto como app instalado, faz o "Voltar" levar para o Início do app.
'use strict';
(() => {
  const instalado = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }

  // Página de agendamento aberta dentro do app: o botão do topo volta para o Início do app.
  const voltar = document.querySelector('.cab-voltar');
  if (instalado && voltar && CONFIG.paginaApp) {
    voltar.href = CONFIG.paginaApp;
    const t = voltar.querySelector('span');
    if (t) t.textContent = 'Início';
  }

  const caixa = document.getElementById('instalar');
  if (!caixa || instalado) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    caixa.hidden = false;
    document.getElementById('instalar-ios').hidden = false;
    return;
  }
  let pedido = null;
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    pedido = ev;
    caixa.hidden = false;
    document.getElementById('instalar-botao').hidden = false;
  });
  document.getElementById('instalar-botao').addEventListener('click', async () => {
    if (!pedido) return;
    pedido.prompt();
    await pedido.userChoice.catch(() => null);
    pedido = null;
    caixa.hidden = true;
  });
  window.addEventListener('appinstalled', () => { caixa.hidden = true; });
})();
