// Abertura cinematográfica: só o vídeo da logo (cerca de 5 s) ou cena ilustrada (5 s), pulável, toca sempre que a página carrega.
// Quem decide se ela aparece é o script inline no <head> (classe "com-intro").
(function () {
  "use strict";
  var html = document.documentElement;
  var intro = document.getElementById("abertura");
  if (!intro || !html.classList.contains("com-intro")) return;

  var dados = {};
  try { dados = JSON.parse(document.getElementById("dados").textContent).abertura || {}; } catch (e) {}

  var logo = intro.querySelector(".intro__logo");
  var video = intro.querySelector(".intro__video");
  var botaoPular = intro.querySelector(".intro__pular");
  var botaoSom = intro.querySelector(".intro__som");
  var timers = [];
  var terminou = false;
  var audio = null;

  function limpa() {
    timers.forEach(clearTimeout);
    html.classList.remove("com-intro");
    intro.setAttribute("hidden", "");
    if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
    if (audio) audio.pause();
    removeOuvintes();
  }

  // Fim natural: a logo encolhe até o cabeçalho e a página aparece
  function termina() {
    if (terminou) return;
    terminou = true;
    var destino = document.querySelector(".marca img");
    var de = logo.getBoundingClientRect();
    var para = destino ? destino.getBoundingClientRect() : null;
    intro.classList.add("saindo");
    if (para && de.width) {
      var escala = para.width / de.width;
      var dx = (para.left + para.width / 2) - (de.left + de.width / 2);
      var dy = (para.top + para.height / 2) - (de.top + de.height / 2);
      logo.style.transform = "translate(" + dx + "px," + dy + "px) scale(" + escala + ")";
    }
    timers.push(setTimeout(limpa, 650));
  }

  // Pular: some rápido, sem a viagem da logo
  function pula() {
    if (terminou) return;
    terminou = true;
    intro.classList.add("oculta");
    timers.push(setTimeout(limpa, 320));
  }

  function aoTeclar(ev) {
    if (ev.key === "Tab") return; // deixa navegar até os botões
    if (ev.key === "Enter" && document.activeElement === botaoSom) return;
    pula();
  }
  function aoTocar(ev) { if (!ev.target.closest(".intro__controles")) pula(); }
  function aoRodar() { pula(); }
  function removeOuvintes() {
    document.removeEventListener("keydown", aoTeclar);
    intro.removeEventListener("pointerdown", aoTocar);
    window.removeEventListener("wheel", aoRodar);
  }
  document.addEventListener("keydown", aoTeclar);
  intro.addEventListener("pointerdown", aoTocar);
  window.addEventListener("wheel", aoRodar, { passive: true });
  botaoPular.addEventListener("click", pula);

  // Linha do tempo da cena ilustrada (usada quando não há vídeo ou ele não consegue tocar)
  function cenaIlustrada() {
    intro.classList.remove("com-video");
    timers.push(setTimeout(function () { intro.classList.add("cena-2"); }, 1800));
    timers.push(setTimeout(function () { intro.classList.add("cena-3"); }, 3000));
    timers.push(setTimeout(termina, 4300));
  }

  // Vídeo da abertura: vertical no celular, horizontal no computador (usa o outro se faltar um).
  // Com vídeo, a tela fica só com ele desde o início; se não tocar em 2,5 s, entra a cena ilustrada.
  var retrato = window.matchMedia("(orientation: portrait)").matches;
  var fonte = retrato ? (dados.videoVertical || dados.videoHorizontal) : (dados.videoHorizontal || dados.videoVertical);
  if (fonte && video) {
    intro.classList.add("com-video");
    var tocou = false;
    video.src = fonte;
    video.addEventListener("playing", function () {
      if (terminou || tocou) return;
      tocou = true;
      timers.forEach(clearTimeout);
      timers = [];
      video.classList.add("tocando");
      timers.push(setTimeout(pula, 7000)); // garantia, caso o "ended" não chegue
    });
    video.addEventListener("ended", pula);
    timers.push(setTimeout(function () { if (!tocou && !terminou) cenaIlustrada(); }, 2500));
    var p = video.play();
    if (p && p.catch) p.catch(function () { if (!tocou && !terminou) { timers.forEach(clearTimeout); timers = []; cenaIlustrada(); } });
  } else {
    cenaIlustrada();
  }

  // Som: o do próprio vídeo, ou um arquivo à parte. Só toca se a pessoa pedir.
  if (botaoSom && ((dados.videoComSom && fonte) || dados.audio)) {
    botaoSom.hidden = false;
    botaoSom.addEventListener("click", function () {
      if (dados.videoComSom && fonte) {
        video.muted = !video.muted;
        botaoSom.textContent = video.muted ? "Ligar som" : "Desligar som";
        return;
      }
      if (!audio) { audio = new Audio(dados.audio); audio.volume = 0.6; }
      if (audio.paused) { audio.play(); botaoSom.textContent = "Desligar som"; }
      else { audio.pause(); botaoSom.textContent = "Ligar som"; }
    });
  }

  botaoPular.focus({ preventScroll: true });
})();
