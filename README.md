# Agenda de barbearia

- `app/`: o sistema de verdade (site, painel, banco Supabase). Veja `app/README.md` para instalar.
- `docs/`: o que o GitHub Pages publica. Raiz = site da TH Artes com agendamento (gerado por `publicar.sh`); `docs/demo/` = demonstração com o banco dentro do navegador e dados fictícios.
- `demo-fonte/`: arquivos que transformam o app na demonstração (`sh demo-fonte/montar.sh docs CAMINHO_DO_PGLITE/dist`).

Nenhuma chave secreta fica neste repositório.

## Site da TH Artes com agendamento (pasta `th-artes/`)

Cópia do site da TH Artes (v3) com o sistema de agendamento dentro, no mesmo visual (Rokkitt, Libre Franklin, madeira, creme e ouro).

| Página | Para quem |
|---|---|
| `index.html` | Site da barbearia. Os botões "Agendar" levam para `agendar.html`; o WhatsApp continua como opção. |
| `agendar.html` | Cliente escolhe serviço, dia e horário. `?servico=Nome` já deixa o serviço marcado. |
| `app.html` | App do cliente (PWA instalável): Agendar, Repetir o último serviço, Meus horários (ver, remarcar, cancelar), contato. Os códigos dos horários ficam só no aparelho. |
| `painel.html` | Equipe: agenda, clientes, relatórios, horários, serviços, dados da barbearia. Atalhos para o site, a página do cliente e copiar o link. |

- Banco: projeto Supabase `xqaqjzmuqyhmdalqtwje` (região São Paulo, sa-east-1, desde 29/12/2026). Endereço e chave pública em `th-artes/js/agenda/config.js`.
- Os arquivos em `th-artes/js/agenda/` são cópias de `app/js/` mais `config.js` e `painel-th.js`. Ao mudar `app/js/`, copie de novo.
- Textos do site: edite `th-artes/dados/barbearia.json` e rode `node build.mjs` dentro de `th-artes/`.
- Publicação: rode `./publicar.sh` (monta `docs/` com o site da TH na raiz e a demonstração antiga em `docs/demo/`), faça commit e push. O GitHub Pages publica a pasta `/docs` da branch main.

- PWA: `site.webmanifest` (app do cliente, abre em `app.html`), `painel.webmanifest` (Painel TH) e `sw.js` (cache das telas, nunca dos dados do banco). Ao mudar arquivos, troque `VERSAO` no `sw.js`.
