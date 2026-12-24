# Agenda de barbearia

Sistema de agendamento para várias barbearias. Cada uma tem os seus dados separados.

- `index.html?b=slug-da-barbearia`: página em que o cliente marca o horário.
- `index.html?a=codigo`: o cliente vê, cancela o horário ou para de receber novidades (o link aparece depois que ele agenda).
- `painel.html`: painel do dono, dos barbeiros e do administrador da plataforma.

O site é feito só de arquivos estáticos (HTML, CSS e JS). O banco é o Supabase.

## Como instalar no Supabase novo

Use a conta própria do sistema, não a conta pessoal.

1. Crie o projeto na região **South America (São Paulo)**. Assim os dados ficam no Brasil.
2. Abra o **SQL Editor** e rode o arquivo `supabase/migrations/20261224130000_agenda_inicial.sql` inteiro.
3. Publique a função de contas, com o Supabase CLI:
   ```
   supabase link --project-ref SEU_PROJETO
   supabase functions deploy contas
   supabase secrets set ORIGENS=https://endereco-do-site
   ```
   O segredo `ORIGENS` lista os sites que podem chamar a função, separados por vírgula.
4. Em **Authentication**:
   - desligue "Allow new users to sign up" (só a função de contas cria logins);
   - em URL Configuration, coloque o endereço do site;
   - configure um SMTP próprio (por exemplo Resend ou Brevo), porque o envio padrão é muito limitado.
5. Crie o seu login de administrador em Authentication > Users > Add user. Depois rode no SQL Editor:
   ```sql
   insert into public.administradores (user_id) select id from auth.users where email = 'seu-email';
   ```
6. Preencha `js/config.js` com a URL do projeto e a chave **pública** (anon ou publishable).
   Nunca coloque a chave `service_role` ou `secret` no site.
7. Agende a limpeza diária (Database > Extensions > ligue `pg_cron`, depois rode):
   ```sql
   select cron.schedule('limpeza-diaria', '15 3 * * *', 'select privado.limpeza()');
   ```
   Ela apaga registros de acesso com mais de 6 meses e anonimiza clientes sem movimento além do prazo de guarda de cada barbearia.

## Como publicar o site

Qualquer hospedagem estática serve (GitHub Pages, Netlify, Cloudflare Pages). Envie a pasta inteira, sem a pasta `supabase`.
Se a hospedagem permitir cabeçalhos, adicione também `X-Frame-Options: DENY`.

## Como colocar uma barbearia no ar

1. Entre no painel com o login de administrador. Aba **Plataforma** > Nova barbearia.
2. Crie o login do dono.
3. **Antes de ativar, assine com o dono o contrato de tratamento de dados.** A barbearia é a controladora dos dados dos clientes; você é o operador; a Supabase é suboperadora.
4. O dono entra no painel, preenche **Minha barbearia** (dados legais e canal de privacidade), ajusta serviços, horários e equipe.
5. O link de agendamento aparece em Minha barbearia, junto com um texto pronto para a resposta automática do WhatsApp Business.

## Modelo de segurança

- O site usa só a chave pública. Todas as tabelas nascem fechadas.
- O visitante só consegue chamar as funções do site: ver a barbearia, ver horários livres, agendar, ver ou cancelar pelo código secreto.
- Limites contra abuso: 10 agendamentos por minuto por barbearia, 5 a cada 10 minutos por IP, 3 horários futuros por WhatsApp.
- Dois horários nunca se sobrepõem para o mesmo barbeiro: o próprio banco recusa.
- No painel, cada pessoa só vê a própria barbearia. O barbeiro sem permissão vê só a própria agenda, com o WhatsApp dos outros mascarado.
- Exportar leads, ver dados completos e excluir cliente ficam registrados na auditoria, que não pode ser apagada.
- O histórico de aceite de novidades só cresce, com data e texto aceito.
- Logins são criados pela função `contas`, que confere quem pede. Senha com no mínimo 10 caracteres.
- Nada de cookies de rastreamento ou analytics.

## WhatsApp

Fase 1 (atual, sem custo): botões com link `wa.me` e mensagem pronta (confirmação do cliente e lembrete do barbeiro).
Fase 2 (opcional): WhatsApp Cloud API oficial da Meta para lembretes automáticos.
Não use Evolution, Baileys ou outros "WhatsApp não oficiais": a Meta bane o número.

## Teste local

Testado em 24/12/2026 com o Supabase local (Docker) e Chromium: agendamento, conflito de horário, cancelamento, recusa de novidades, painel do dono, barbeiro com acesso limitado, administrador, relatórios, isolamento entre barbearias.
