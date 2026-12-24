// TH Artes Barber Shop: comportamentos da página (sem dependências).
(function () {
  "use strict";

  var dados = {};
  try { dados = JSON.parse(document.getElementById("dados").textContent); } catch (e) { /* página segue sem os extras */ }

  // ---------- Medição de cliques (só funciona se o GoatCounter estiver configurado) ----------
  document.addEventListener("click", function (ev) {
    var alvo = ev.target.closest("[data-evento]");
    if (!alvo || !window.goatcounter || !window.goatcounter.count) return;
    window.goatcounter.count({ path: "clique-" + alvo.getAttribute("data-evento"), title: alvo.textContent.trim(), event: true });
  });

  // ---------- Cabeçalho que encolhe ao rolar ----------
  var cabecalho = document.querySelector(".cabecalho");
  var zap = document.querySelector(".zap-flutuante");
  var hero = document.getElementById("inicio");
  var chamada = document.getElementById("agendar");
  var passouHero = false, chamadaVisivel = false;

  function atualizaZap() {
    if (zap) zap.classList.toggle("visivel", passouHero && !chamadaVisivel);
  }
  function aoRolar() {
    cabecalho.classList.toggle("rolou", window.scrollY > 24);
  }
  window.addEventListener("scroll", aoRolar, { passive: true });
  aoRolar();

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (e) { passouHero = !e[0].isIntersecting; atualizaZap(); }, { threshold: 0.15 }).observe(hero);
    new IntersectionObserver(function (e) { chamadaVisivel = e[0].isIntersecting; atualizaZap(); }, { threshold: 0.2 }).observe(chamada);

    // Item do menu da seção atual
    var links = document.querySelectorAll('.nav a[href^="#"]');
    var porId = {};
    links.forEach(function (a) { porId[a.getAttribute("href").slice(1)] = a; });
    var observador = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (en) {
        var a = porId[en.target.id];
        if (!a) return;
        if (en.isIntersecting) {
          links.forEach(function (l) { l.removeAttribute("aria-current"); });
          a.setAttribute("aria-current", "true");
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    Object.keys(porId).forEach(function (id) { var s = document.getElementById(id); if (s) observador.observe(s); });
  } else {
    passouHero = true; atualizaZap();
  }

  // ---------- Menu do celular ----------
  var botaoMenu = document.querySelector(".menu-botao");
  var menu = document.getElementById("menu-movel");
  function fechaMenu(devolverFoco) {
    botaoMenu.setAttribute("aria-expanded", "false");
    botaoMenu.querySelector(".sr").textContent = "Abrir menu";
    menu.classList.remove("aberto");
    document.body.style.overflow = "";
    setTimeout(function () { if (!menu.classList.contains("aberto")) menu.hidden = true; }, 260);
    if (devolverFoco) botaoMenu.focus();
  }
  function abreMenu() {
    menu.hidden = false;
    requestAnimationFrame(function () { menu.classList.add("aberto"); });
    botaoMenu.setAttribute("aria-expanded", "true");
    botaoMenu.querySelector(".sr").textContent = "Fechar menu";
    document.body.style.overflow = "hidden";
    var primeiro = menu.querySelector("a");
    if (primeiro) primeiro.focus();
  }
  if (botaoMenu && menu) {
    botaoMenu.querySelector(".sr").textContent = "Abrir menu";
    botaoMenu.addEventListener("click", function () {
      botaoMenu.getAttribute("aria-expanded") === "true" ? fechaMenu(false) : abreMenu();
    });
    menu.addEventListener("click", function (ev) { if (ev.target.closest("a")) fechaMenu(false); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && botaoMenu.getAttribute("aria-expanded") === "true") fechaMenu(true);
    });
    window.matchMedia("(min-width: 960px)").addEventListener("change", function (m) { if (m.matches) fechaMenu(false); });
  }

  // ---------- Aberto agora (horário de Brasília) ----------
  var nomesDia = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  function agoraBrasilia() {
    var partes = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    var m = {};
    partes.forEach(function (p) { m[p.type] = p.value; });
    var dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(m.weekday);
    return { dia: dia, minutos: parseInt(m.hour, 10) * 60 + parseInt(m.minute, 10) };
  }
  function emMinutos(hhmm) { var p = hhmm.split(":"); return +p[0] * 60 + +p[1]; }
  function hora(hhmm) { var p = hhmm.split(":"); return (+p[0]) + "h" + (p[1] !== "00" ? p[1] : ""); }

  function situacao(agora, horarios) {
    var h = horarios[agora.dia];
    if (h.abre && agora.minutos >= emMinutos(h.abre) && agora.minutos < emMinutos(h.fecha)) {
      return { aberto: true, texto: "Aberto agora, fecha às " + hora(h.fecha) };
    }
    if (h.abre && agora.minutos < emMinutos(h.abre)) {
      return { aberto: false, texto: "Fechado agora, abre hoje às " + hora(h.abre) };
    }
    for (var i = 1; i <= 7; i++) {
      var d = (agora.dia + i) % 7;
      if (horarios[d].abre) {
        var quando = i === 1 ? "amanhã" : nomesDia[d];
        return { aberto: false, texto: "Fechado agora, abre " + quando + " às " + hora(horarios[d].abre) };
      }
    }
    return { aberto: false, texto: "Fechado agora" };
  }
  window.__thSituacao = situacao; // usado nos testes

  function atualizaHorario() {
    if (!dados.horarios) return;
    var agora = agoraBrasilia();
    var s = situacao(agora, dados.horarios);
    document.querySelectorAll("[data-status]").forEach(function (el) {
      el.textContent = s.texto;
      el.setAttribute("data-aberto", s.aberto ? "sim" : "nao");
    });
    document.querySelectorAll(".horarios li").forEach(function (li) {
      li.classList.toggle("hoje", +li.getAttribute("data-dia") === agora.dia);
    });
  }
  atualizaHorario();
  setInterval(atualizaHorario, 60000);

  // ---------- Copiar endereço ----------
  var botaoCopiar = document.querySelector("[data-copiar]");
  if (botaoCopiar) {
    var rotulo = botaoCopiar.querySelector("span");
    botaoCopiar.addEventListener("click", function () {
      var texto = dados.endereco || document.querySelector("[data-endereco]").textContent;
      function sucesso() {
        rotulo.textContent = "Endereço copiado";
        botaoCopiar.classList.add("copiado");
        setTimeout(function () { rotulo.textContent = "Copiar endereço"; botaoCopiar.classList.remove("copiado"); }, 2000);
      }
      function falha() {
        // Sem acesso à área de transferência: seleciona o endereço para a pessoa copiar.
        var alvo = document.querySelector("[data-endereco]");
        var faixa = document.createRange(); faixa.selectNodeContents(alvo);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(faixa);
        rotulo.textContent = "Endereço selecionado, é só copiar";
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(sucesso, falha);
      } else { falha(); }
    });
  }

  // ---------- Mapa sob demanda ----------
  var botaoMapa = document.querySelector("[data-mostrar-mapa]");
  if (botaoMapa && dados.mapaEmbed) {
    botaoMapa.addEventListener("click", function () {
      var caixa = document.querySelector("[data-mapa]");
      var iframe = document.createElement("iframe");
      iframe.src = dados.mapaEmbed;
      iframe.title = "Mapa com a localização da TH Artes Barber Shop";
      iframe.loading = "lazy";
      iframe.referrerPolicy = "no-referrer-when-downgrade";
      caixa.appendChild(iframe);
      iframe.focus();
    });
  }

  // ---------- Fotos que não carregam ----------
  document.querySelectorAll(".foto__quadro img, .retrato__circulo img, .espelho__moldura img").forEach(function (img) {
    function marca() { img.parentElement.classList.add("falhou"); }
    if (img.complete && img.naturalWidth === 0 && img.currentSrc) marca();
    img.addEventListener("error", marca);
  });

  // ---------- Galeria com foto ampliada ----------
  var dialogo = document.querySelector(".lightbox");
  var botoesFoto = document.querySelectorAll(".foto");
  if (dialogo && botoesFoto.length && typeof dialogo.showModal === "function") {
    var imgGrande = dialogo.querySelector(".lightbox__palco img");
    var legenda = dialogo.querySelector(".lightbox__legenda");
    var contador = dialogo.querySelector(".lightbox__contador");
    var lista = dados.galeria || [];
    var atual = 0, origem = null;

    imgGrande.addEventListener("load", function () { imgGrande.classList.remove("carregando"); });
    imgGrande.addEventListener("error", function () { imgGrande.classList.remove("carregando"); });
    function mostra(i) {
      atual = (i + lista.length) % lista.length;
      var f = lista[atual];
      // Some a foto anterior até a nova chegar, para a legenda não ficar com a foto errada
      imgGrande.classList.add("carregando");
      imgGrande.src = f.grande;
      if (imgGrande.complete && imgGrande.naturalWidth) imgGrande.classList.remove("carregando");
      imgGrande.alt = f.alt;
      legenda.textContent = f.legenda;
      contador.textContent = "Foto " + (atual + 1) + " de " + lista.length;
    }
    botoesFoto.forEach(function (b) {
      b.addEventListener("click", function () {
        origem = b;
        mostra(+b.getAttribute("data-indice"));
        dialogo.showModal();
        dialogo.querySelector(".lightbox__fechar").focus();
      });
    });
    dialogo.querySelector(".lightbox__fechar").addEventListener("click", function () { dialogo.close(); });
    dialogo.querySelector(".seta--anterior").addEventListener("click", function () { mostra(atual - 1); });
    dialogo.querySelector(".seta--proxima").addEventListener("click", function () { mostra(atual + 1); });
    dialogo.addEventListener("close", function () { if (origem) origem.focus(); });
    dialogo.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowLeft") mostra(atual - 1);
      if (ev.key === "ArrowRight") mostra(atual + 1);
    });
    // Toque no fundo escuro fecha
    dialogo.addEventListener("click", function (ev) {
      if (ev.target === dialogo || ev.target.classList.contains("lightbox__palco")) dialogo.close();
    });
    // Deslizar o dedo troca de foto
    var inicioX = null;
    var palco = dialogo.querySelector(".lightbox__palco");
    palco.addEventListener("touchstart", function (ev) { inicioX = ev.touches[0].clientX; }, { passive: true });
    palco.addEventListener("touchend", function (ev) {
      if (inicioX === null) return;
      var dx = ev.changedTouches[0].clientX - inicioX;
      if (Math.abs(dx) > 40) mostra(atual + (dx < 0 ? 1 : -1));
      inicioX = null;
    });
  }
})();

// ---------- Postes de barbeiro: as listras andam com a rolagem e a barra do cabeçalho mostra o progresso ----------
(function () {
  "use strict";
  var raiz = document.documentElement;
  var parado = window.matchMedia("(prefers-reduced-motion: reduce)");
  var pedido = false;
  var montagens = document.querySelectorAll("[data-montagem]");
  // Peças de cada seção: entram uma a uma; itens lado a lado ganham um pequeno atraso
  var seletorPecas = ".titulo-secao, .lead, .categoria, .placa, .foto, .galeria__mais, .quadro-precos, .valores__rodape, " +
    ".chamada__selo, .chamada__corpo > h2, .chamada__corpo > p, .chamada__corpo > .btn, .endereco, .local__acoes, .horarios li, .mapa, " +
    ".historia__texto > p, .curso, .divisor-arte, .historia__bancada";
  var pecas = [];
  document.querySelectorAll("[data-pecas]").forEach(function (secao) {
    secao.querySelectorAll(seletorPecas).forEach(function (el) {
      var irmaos = Array.prototype.filter.call(el.parentElement.children, function (x) { return x.matches(seletorPecas); });
      var pos = irmaos.indexOf(el);
      var atraso = el.matches(".horarios li") ? pos * 0.08 : (el.matches(".placa, .foto") ? (pos % 3) * 0.15 : 0);
      el.setAttribute("data-peca", "");
      pecas.push({ el: el, atraso: atraso });
    });
  });
  function atualiza() {
    pedido = false;
    var rolador = document.body.scrollTop > 0 ? document.body : raiz;
    var topo = rolador === raiz ? window.scrollY : rolador.scrollTop;
    var max = rolador.scrollHeight - rolador.clientHeight;
    raiz.style.setProperty("--progresso", max > 0 ? (topo / max).toFixed(4) : 0);
    raiz.style.setProperty("--rola", parado.matches ? 0 : Math.round(topo * 0.35));
    var noFim = topo >= max - 2; // no fim da página tudo aparece, mesmo o que não sobe o bastante
    // Cada peça: 0 quando o topo entra na tela, 1 depois de subir 35% da altura
    pecas.forEach(function (p) {
      var t = parado.matches || noFim ? 1 : (window.innerHeight - p.el.getBoundingClientRect().top) / (window.innerHeight * 0.35) - p.atraso;
      p.el.style.setProperty("--t", Math.min(1, Math.max(0, t)).toFixed(3));
    });
    // Seções que se montam: 0 quando o topo entra na tela, 1 quando chega a 30% da altura
    montagens.forEach(function (secao) {
      var p = parado.matches ? 1 : (window.innerHeight - secao.getBoundingClientRect().top) / (window.innerHeight * 0.7);
      secao.style.setProperty("--monta", Math.min(1, Math.max(0, p)).toFixed(3));
    });
  }
  // Captura a rolagem de qualquer elemento: em algumas prévias quem rola é o body, não a janela
  document.addEventListener("scroll", function () {
    if (!pedido) { pedido = true; requestAnimationFrame(atualiza); }
  }, { passive: true, capture: true });
  window.addEventListener("resize", atualiza);
  atualiza();
})();
