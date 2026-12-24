// Gera index.html a partir de template.html + dados/barbearia.json.
// Uso: node build.mjs   (sem dependências)
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const raiz = new URL(".", import.meta.url);
const ler = (p) => readFileSync(new URL(p, raiz), "utf8");
const dados = JSON.parse(ler("dados/barbearia.json"));
const demo = dados.modoDemonstracao === true;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const wa = (texto) => `https://wa.me/${dados.whatsapp.numero}?text=${encodeURIComponent(texto)}`;
const e = dados.endereco;
const enderecoLinha = `${e.rua}, ${e.bairro}, ${e.cidade}, ${e.uf}`;
const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${e.rua}, ${e.bairro}, ${e.cidade} ${e.uf}`)}`;
const pendente = (titulo, texto) => (demo ? `<div class="pendente"><strong>${titulo}</strong>${texto}</div>` : "");

// Serviços
const servicos = dados.categorias.map((cat) => `
        <div class="categoria">
          <h3>${esc(cat.nome)}</h3>
          <ul class="placas">${cat.servicos.map((s) => {
            const preco = s.preco
              ? `<p class="placa__preco">${esc(s.preco)}</p>`
              : (demo ? `<p class="placa__preco placa__preco--pendente">Valor a confirmar</p>` : `<span></span>`);
            const duracao = s.duracao ? `<p>${esc(s.duracao)}</p>` : "";
            return `
            <li><article class="placa">
              <span class="medalha" aria-hidden="true"><img src="img/icones/${s.icone}-136.webp" srcset="img/icones/${s.icone}-136.webp 1x, img/icones/${s.icone}-272.webp 2x" width="68" height="68" loading="lazy" alt=""></span>
              <h4>${esc(s.nome)}</h4>
              <div><p>${esc(s.descricao)}</p>${duracao}</div>
              <div class="placa__rodape">${preco}<a class="btn btn--escuro" href="agendar.html?servico=${encodeURIComponent(s.nome)}" data-evento="servico" aria-label="Agendar: ${esc(s.nome)}">Agendar</a></div>
            </article></li>`;
          }).join("")}
          </ul>
        </div>`).join("");

// Galeria (só fotos com autorização)
const fotos = dados.galeria.filter((f) => f.autorizada);
const galeria = `<ul class="galeria">${fotos.map((f, i) => `
          <li><button type="button" class="foto" data-indice="${i}" data-grande="img/galeria/${f.arquivo}-900.webp">
            <span class="foto__quadro"><img src="img/galeria/${f.arquivo}-480.webp" srcset="img/galeria/${f.arquivo}-480.webp 480w, img/galeria/${f.arquivo}-900.webp 900w" sizes="(min-width: 960px) 370px, (min-width: 640px) 31vw, 46vw" width="480" height="600" loading="lazy" alt="${esc(f.alt)}"></span>
            <span class="foto__legenda">${esc(f.legenda)}</span>
          </button></li>`).join("")}
        </ul>`;

// Valores
const linhas = dados.valores.itens.map((v) => `<tr><th scope="row">${esc(v.nome)}${v.obs ? `<small>${esc(v.obs)}</small>` : ""}</th><td><span class="preco-promo">${esc(v.promocao)}</span></td><td><s class="preco-cheio"><span class="sr">de </span>${esc(v.cheio)}</s></td></tr>`).join("\n              ");

// Horários
const horarios = [1, 2, 3, 4, 5, 6, 0].map((d) => {
  const h = dados.horarios[d];
  const fmt = (x) => x.replace(/^0/, "").replace(":00", "h");
  const txt = h.abre ? `${fmt(h.abre)} às ${fmt(h.fecha)}` : "Fechado";
  return `<li data-dia="${d}"><span class="dia">${h.dia}</span><span class="${h.abre ? "" : "fechado"}">${txt}</span></li>`;
}).join("\n              ");

// JSON-LD (dados estruturados de barbearia)
const diasEn = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const jsonld = {
  "@context": "https://schema.org",
  "@type": "BarberShop",
  name: dados.nome,
  url: dados.url + "/",
  image: dados.url + "/img/og-image.jpg",
  logo: dados.url + "/img/logo.png",
  telephone: "+" + dados.whatsapp.numero,
  sameAs: [dados.instagram],
  address: { "@type": "PostalAddress", streetAddress: e.rua, addressLocality: e.cidade, addressRegion: e.uf, postalCode: e.cep, addressCountry: "BR" },
  areaServed: `${e.bairro}, ${e.cidade}`,
  openingHoursSpecification: dados.horarios.map((h, i) => h.abre && { "@type": "OpeningHoursSpecification", dayOfWeek: diasEn[i], opens: h.abre, closes: h.fecha }).filter(Boolean),
};

// Script de abertura (inline no <head> para não piscar a página)
const scriptAbertura = "(function(){var d=document.documentElement;d.classList.add('js');d.classList.add('com-intro');})();";
const hashAbertura = createHash("sha256").update(scriptAbertura).digest("base64");

const analytics = dados.analytics.goatcounter
  ? `<script data-goatcounter="https://${dados.analytics.goatcounter}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>`
  : "";

const legal = dados.legal.responsavel
  ? `${esc(dados.nome)} · ${esc(dados.legal.responsavel)} · ${esc(dados.legal.documento)}`
  : (demo ? "Dados legais (nome do responsável e CNPJ ou CPF) a confirmar com o dono." : esc(dados.nome));

const dadosRuntime = {
  horarios: dados.horarios,
  endereco: `${enderecoLinha}, CEP ${e.cep}`,
  mapaEmbed: `https://www.google.com/maps?q=${encodeURIComponent(`${e.rua}, ${e.bairro}, ${e.cidade} ${e.uf}`)}&output=embed`,
  galeria: fotos.map((f) => ({ grande: `img/galeria/${f.arquivo}-900.webp`, legenda: f.legenda, alt: f.alt })),
  abertura: dados.abertura,
};

const trocas = {
  URL: dados.url,
  SLOGAN: esc(dados.slogan),
  SCRIPT_ABERTURA: scriptAbertura,
  JSONLD: JSON.stringify(jsonld),
  DEMO_AVISO: demo ? `<p class="demo-aviso"><strong>Versão de demonstração para a TH Artes.</strong> Os quadros tracejados mostram o que ainda depende de confirmação do dono.</p>` : "",
  WA_PADRAO: esc(wa(dados.whatsapp.mensagemPadrao)),
  WA_DUVIDA: esc(wa(dados.whatsapp.mensagemDuvida)),
  WA_EXIBICAO: esc(dados.whatsapp.exibicao),
  INSTAGRAM: esc(dados.instagram),
  INSTAGRAM_USUARIO: esc(dados.instagramUsuario),
  CURSO_NOME: esc(dados.curso.nome),
  CURSO_URL: esc(dados.curso.url),
  STATUS_INICIAL: "Segunda a sábado, a partir das 9h",
  SERVICOS: servicos,
  GALERIA: galeria,
  VALORES_LINHAS: linhas,
  VALORES_NOTA: esc(dados.valores.nota),
  VALORES_PENDENTES: pendente("Valores a confirmar", `${esc(dados.valores.pendentes)}: o dono precisa informar os preços.`),
  PENDENTE_FOTOS_ESPACO: pendente("Fotos do espaço e da equipe", "Aqui entram fotos reais da cadeira, do balcão e dos barbeiros, quando o dono mandar."),
  PENDENTE_HISTORIA: demo ? `<div class="pendente retrato-pendente"><strong>Foto e história do barbeiro</strong>Aqui entram uma foto dele na cadeira e a história contada por ele: como começou a cortar, há quanto tempo está na Penha e o que mais gosta de fazer.</div>` : "",
  HORARIOS: horarios,
  HORARIO_RESUMO: "Seg. a qua. 9h às 21h · Qui. e sex. 9h às 22h · Sáb. 9h às 20h",
  ENDERECO_LINHA: esc(enderecoLinha),
  CEP: esc(e.cep),
  MAPS_URL: esc(mapsUrl),
  LEGAL: legal,
  ANALYTICS: analytics,
  JSON_DADOS: JSON.stringify(dadosRuntime).replace(/</g, "\\u003c"),
};

let html = ler("template.html");
for (const [k, v] of Object.entries(trocas)) html = html.replaceAll(`{{${k}}}`, v);
const sobrou = html.match(/{{[A-Z_]+}}/g);
if (sobrou) throw new Error("Marcadores sem valor: " + sobrou.join(", "));
writeFileSync(new URL("index.html", raiz), html);

// Cabeçalhos de segurança (Netlify e Cloudflare Pages leem o mesmo arquivo _headers)
const gc = dados.analytics.goatcounter;
const csp = [
  "default-src 'self'",
  `script-src 'self' 'sha256-${hashAbertura}'${gc ? " https://gc.zgo.at" : ""}`,
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "media-src 'self'",
  "frame-src https://www.google.com",
  `connect-src 'self'${gc ? ` https://${gc}.goatcounter.com` : ""}`,
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
writeFileSync(new URL("_headers", raiz), `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Frame-Options: DENY

/img/*
  Cache-Control: public, max-age=2592000

/css/*
  Cache-Control: public, max-age=86400

/js/*
  Cache-Control: public, max-age=86400
`);

// Sitemap
const hoje = new Date().toISOString().slice(0, 10);
writeFileSync(new URL("sitemap.xml", raiz), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${dados.url}/</loc><lastmod>${hoje}</lastmod></url>
  <url><loc>${dados.url}/privacidade.html</loc><lastmod>${hoje}</lastmod></url>
  <url><loc>${dados.url}/termos.html</loc><lastmod>${hoje}</lastmod></url>
</urlset>
`);
writeFileSync(new URL("robots.txt", raiz), `User-agent: *\nAllow: /\n\nSitemap: ${dados.url}/sitemap.xml\n`);

console.log(`index.html gerado (${demo ? "modo demonstração" : "modo final"}), ${fotos.length} fotos, ${dados.categorias.reduce((n, c) => n + c.servicos.length, 0)} serviços.`);
