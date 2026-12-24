# Site da TH Artes Barber Shop (versão anos 50)

Site de uma página, feito em HTML, CSS e JavaScript puro. Não usa banco de dados, login nem mensalidade de sistema. Todo o conteúdo que muda (preços, horários, serviços, fotos, links) fica em um único arquivo: `dados/barbearia.json`.

## Situação atual

| Item | Situação |
|---|---|
| Página completa, celular e computador | Implementado e testado |
| Botões de WhatsApp (geral, por serviço, dúvida de valores) | Implementado e testado |
| "Aberto agora" pelo horário de Brasília | Implementado e testado |
| Galeria com foto ampliada (setas, teclado, deslizar) | Implementado e testado |
| Mapa que só carrega no toque | Implementado e testado |
| Abertura com o vídeo da logo (cerca de 5 s), pulável, sempre que a página carrega | Implementado e testado (som só se a pessoa tocar em "Ligar som") |
| Privacidade, termos, SEO, cabeçalhos de segurança | Implementado |
| Publicado na internet | Pendente |
| Domínio do dono apontado | Pendente de configuração externa |
| Medição de cliques (GoatCounter) | Pronto no código, pendente de conta |

Lighthouse (servidor local com compressão): celular 98 de desempenho, 100 de acessibilidade, 100 de boas práticas, 100 de SEO. Computador 100 de desempenho e 100 de acessibilidade.

## Como editar

1. Abra `dados/barbearia.json` e altere o que precisar. Campo `null` não aparece no site.
2. No terminal, dentro desta pasta, rode:

   ```
   node build.mjs
   ```

   Ele gera o `index.html`, o `_headers`, o `sitemap.xml` e o `robots.txt`. Precisa do Node 18 ou mais novo, sem instalar nada.
3. Nunca edite o `index.html` direto: ele é refeito a cada build. A estrutura fica em `template.html`.

### O que cada parte do JSON controla

- `modoDemonstracao`: com `true`, mostra os quadros tracejados "a confirmar". Antes de entregar ao dono, troque para `false`.
- `url`: endereço final do site (hoje está um provisório, `thartesbarbershop.com.br`). Troque pelo domínio real do dono.
- `whatsapp`: número com 55 e DDD, e as mensagens que já vão escritas. `{servico}` é trocado pelo nome do serviço.
- `horarios`: começa no domingo (posição 0). `abre: null` significa fechado.
- `categorias` e `servicos`: nome, ícone, descrição, `duracao` e `preco` (texto livre, por exemplo `"a partir de R$ 30"`).
- `valores`: a tabela completa no fim da página.
- `galeria`: cada foto precisa de `autorizada: true` para aparecer. As imagens ficam em `img/galeria/` nos tamanhos `-480.webp` e `-900.webp`, recorte 4:5.
- `legal`: nome do responsável e CNPJ ou CPF, que aparecem no rodapé.
- `abertura`: caminhos dos vídeos (`videoVertical`, `videoHorizontal`), `videoComSom` (mostra o botão de som) e `audio` opcional. Hoje usa `video/abertura-*.mp4`. Se os vídeos ficarem `null`, roda a cena ilustrada (`img/abertura-cena.webp`).
- `analytics.goatcounter`: o código da conta GoatCounter (por exemplo `"thartes"`).

### Abertura

Toca o vídeo da logo sempre que a página carrega (inclusive ao recarregar). Começa sem som; o botão "Ligar som" liga o áudio. Dá para pular no botão, em qualquer tecla ou tocando na tela. A abertura aparece sempre, inclusive para quem usa "reduzir movimento" no celular, a pedido do Raniere.

## Como publicar (grátis)

**Netlify**: crie uma conta, arraste esta pasta inteira para netlify.com/drop. O arquivo `_headers` é lido automaticamente.

**Cloudflare Pages**: em Workers e Pages, crie um projeto do tipo Pages, escolha "Enviar arquivos" e envie esta pasta. O `_headers` também é lido.

Os arquivos `template.html`, `build.mjs`, `dados/` e este README podem ir junto sem problema, mas não são necessários no ar.

### Domínio

O domínio é do dono da barbearia. No painel da hospedagem, adicione o domínio personalizado e siga as instruções de DNS no Registro.br (ou onde o domínio estiver). Depois troque o `url` no JSON e rode o build de novo, para os links de compartilhamento e o sitemap ficarem certos.

## Medição de cliques

O Cloudflare Web Analytics conta visitas, mas não conta cliques em botões. Para saber quantas pessoas tocaram em cada botão de WhatsApp, use o GoatCounter (grátis para uso pessoal):

1. Crie a conta em goatcounter.com e escolha um código.
2. Coloque o código em `analytics.goatcounter` e rode o build.

Os botões já têm `data-evento` (`whatsapp-hero`, `servico`, `whatsapp-rodape` e outros). Cada clique aparece no painel como `clique-<evento>`. O build já libera o GoatCounter na política de segurança.

## O que depende do dono

- Foto do dono no topo: a atual foi gerada por IA. Só vai ao ar se for o próprio dono (foto real ou versão melhorada aprovada por ele); senão, troque por uma foto real
- Arquivo original da logo (a atual foi recortada do Instagram)
- Preços e duração dos serviços que estão "a confirmar"
- História e foto do barbeiro para "Nossa cadeira, nossa história"
- Fotos reais do espaço e da equipe
- Autorização das fotos de clientes (a do corte infantil está fora até haver autorização do responsável)
- Aprovação do vídeo da abertura
- Nome do responsável e CNPJ ou CPF
- Regras de atraso e cancelamento para os termos de uso
- Domínio e acesso ao DNS

## Estrutura

```
dados/barbearia.json   conteúdo editável
template.html          estrutura da página
build.mjs              gera index.html, _headers, sitemap.xml, robots.txt
css/estilo.css         todo o visual
js/site.js             menu, aberto agora, galeria, mapa, copiar endereço
js/abertura.js         abertura animada
fonts/                 Rokkitt e Libre Franklin (licença SIL OFL)
img/                   logo, foto do dono, ícones dos serviços, divisor, cena da abertura, compartilhamento, galeria
video/                 abertura horizontal e vertical
privacidade.html       política de privacidade
termos.html            termos de uso
```
