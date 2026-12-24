-- Agenda de barbearia: estrutura inicial.
-- Várias barbearias no mesmo banco. Cada uma só enxerga os próprios dados (RLS + funções que conferem a barbearia).
-- Regras herdadas do Balcão: tudo nasce fechado, visitante não grava direto em tabela, só pelas funções abaixo,
-- limite de pedidos por minuto, códigos validados e nenhum segredo no site.

create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
grant usage on schema privado to authenticated;

-- Tabelas e funções novas nascem fechadas para visitante e usuário logado.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema privado revoke execute on functions from public, anon, authenticated;

-- ============================================================ TABELAS

-- Quem administra a plataforma (o fornecedor do sistema). Cria barbearias e o login do dono.
create table public.administradores (
  user_id uuid primary key references auth.users(id) on delete cascade,
  criado timestamptz not null default now()
);

create table public.barbearias (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  nome text not null check (length(btrim(nome)) between 2 and 80),
  whatsapp text check (whatsapp ~ '^[0-9]{12,13}$'),
  endereco text check (length(endereco) <= 200),
  cidade text check (length(cidade) <= 80),
  instagram text check (instagram ~ '^[A-Za-z0-9_.]{1,30}$'),
  razao_social text check (length(razao_social) <= 120),
  documento text check (length(documento) <= 20),            -- CNPJ, ou CPF/MEI se o dono aceitar mostrar
  canal_privacidade text check (length(canal_privacidade) <= 120), -- e-mail ou WhatsApp para pedidos sobre dados (Res. ANPD 2/2022, art. 11)
  fuso text not null default 'America/Sao_Paulo',
  antecedencia_min int not null default 60 check (antecedencia_min between 0 and 2880),
  dias_a_frente int not null default 30 check (dias_a_frente between 1 and 90),
  cancelar_ate_min int not null default 120 check (cancelar_ate_min between 0 and 2880),
  intervalo_min int not null default 15 check (intervalo_min in (5, 10, 15, 20, 30, 60)),
  reter_meses int not null default 24 check (reter_meses between 6 and 60), -- cliente sem visita há mais tempo é anonimizado
  aberta boolean not null default true,                       -- false: página mostra "agendamento pausado"
  ativa boolean not null default true,                        -- false: suspensa pelo administrador
  criado timestamptz not null default now()
);

create table public.barbeiros (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 60),
  ativo boolean not null default true,
  ordem int not null default 0,
  criado timestamptz not null default now(),
  unique (barbearia_id, id)
);
create index barbeiros_barbearia_idx on public.barbeiros(barbearia_id);

-- Quem entra no painel. Dono vê tudo. Barbeiro vê a própria agenda e o que o dono liberar.
create table public.membros (
  user_id uuid primary key references auth.users(id) on delete cascade,
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  papel text not null check (papel in ('dono', 'barbeiro')),
  barbeiro_id uuid,
  nome text not null check (length(btrim(nome)) between 1 and 60),
  email text not null,
  permissoes text[] not null default '{}' check (permissoes <@ array['agenda_todos', 'clientes', 'financeiro', 'configurar']),
  ativo boolean not null default true,
  criado timestamptz not null default now(),
  foreign key (barbearia_id, barbeiro_id) references public.barbeiros(barbearia_id, id) on delete set null (barbeiro_id)
);
create index membros_barbearia_idx on public.membros(barbearia_id);

create table public.servicos (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 60),
  descricao text check (length(descricao) <= 200),
  duracao_min int not null check (duracao_min between 5 and 480),
  preco numeric(10, 2) not null check (preco >= 0 and preco < 100000),
  ativo boolean not null default true,
  ordem int not null default 0,
  criado timestamptz not null default now(),
  unique (barbearia_id, id)
);
create index servicos_barbearia_idx on public.servicos(barbearia_id);

-- Horário de trabalho de cada barbeiro. Mais de uma linha no mesmo dia = intervalo (ex.: 9h-12h e 13h-19h).
create table public.horarios (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  barbeiro_id uuid not null,
  dia_semana int not null check (dia_semana between 0 and 6), -- 0 = domingo
  inicio time not null,
  fim time not null check (fim > inicio),
  foreign key (barbearia_id, barbeiro_id) references public.barbeiros(barbearia_id, id) on delete cascade
);
create index horarios_barbeiro_idx on public.horarios(barbeiro_id, dia_semana);

-- Folga, feriado, almoço avulso. barbeiro_id vazio = a barbearia toda.
create table public.bloqueios (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  barbeiro_id uuid,
  periodo tstzrange not null check (not isempty(periodo) and upper(periodo) - lower(periodo) <= interval '90 days'),
  motivo text check (length(motivo) <= 80),
  criado timestamptz not null default now(),
  foreign key (barbearia_id, barbeiro_id) references public.barbeiros(barbearia_id, id) on delete cascade
);
create index bloqueios_periodo_idx on public.bloqueios using gist (barbearia_id, periodo);

-- Clientes (leads). Só o mínimo: nome e WhatsApp. E-mail é opcional.
create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 80),
  whatsapp text check (whatsapp ~ '^[0-9]{12,13}$'),
  email text check (email ~* '^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$'),
  novidades boolean not null default false,     -- aceitou receber novidades (estado atual; o histórico fica em consentimentos)
  anotacao text check (length(anotacao) <= 300), -- anotação do barbeiro (ex.: "prefere máquina 2")
  anonimizado boolean not null default false,
  criado timestamptz not null default now(),
  ultima_visita timestamptz,
  unique (barbearia_id, id)
);
create unique index clientes_whatsapp_idx on public.clientes(barbearia_id, whatsapp) where whatsapp is not null;

create table public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  barbeiro_id uuid not null,
  servico_id uuid,
  cliente_id uuid,
  periodo tstzrange not null check (not isempty(periodo)),
  servico_nome text not null,                   -- cópia: o histórico não muda se o serviço for renomeado
  valor numeric(10, 2) not null check (valor >= 0 and valor < 100000),
  status text not null default 'marcado' check (status in ('marcado', 'confirmado', 'atendido', 'faltou', 'cancelado')),
  cancelado_por text check (cancelado_por in ('cliente', 'barbearia')),
  origem text not null default 'site' check (origem in ('site', 'painel')),
  codigo text not null unique default encode(extensions.gen_random_bytes(18), 'hex'), -- link secreto do cliente
  observacao text check (length(observacao) <= 300),
  criado timestamptz not null default now(),
  alterado timestamptz not null default now(),
  foreign key (barbearia_id, barbeiro_id) references public.barbeiros(barbearia_id, id) on delete cascade,
  foreign key (barbearia_id, servico_id) references public.servicos(barbearia_id, id) on delete set null (servico_id),
  foreign key (barbearia_id, cliente_id) references public.clientes(barbearia_id, id) on delete set null (cliente_id),
  -- Trava do banco: o mesmo barbeiro não pode ter dois horários que se cruzam.
  constraint agendamentos_sem_conflito exclude using gist (barbeiro_id with =, periodo with &&)
    where (status in ('marcado', 'confirmado', 'atendido'))
);
create index agendamentos_barbearia_periodo_idx on public.agendamentos using gist (barbearia_id, periodo);
create index agendamentos_cliente_idx on public.agendamentos(cliente_id);
create index agendamentos_criado_idx on public.agendamentos(barbearia_id, criado);

-- Histórico de consentimento para novidades (LGPD art. 8º: prova do aceite e revogação fácil). Só cresce.
create table public.consentimentos (
  id bigint generated always as identity primary key,
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  cliente_id uuid references public.clientes(id) on delete set null,
  evento text not null check (evento in ('concedido', 'revogado')),
  finalidade text not null default 'novidades_whatsapp',
  texto text not null,                  -- o texto exato que a pessoa viu
  canal text not null check (canal in ('site', 'link', 'painel')),
  criado timestamptz not null default now()
);
create index consentimentos_cliente_idx on public.consentimentos(cliente_id);

-- Registro de acesso do agendamento pelo site (Marco Civil, art. 15: 6 meses). Também serve de limite contra abuso.
create table privado.registros_acesso (
  id bigint generated always as identity primary key,
  barbearia_id uuid references public.barbearias(id) on delete cascade,
  acao text not null,
  ip text,
  criado timestamptz not null default now()
);
create index registros_acesso_ip_idx on privado.registros_acesso(ip, criado);
create index registros_acesso_criado_idx on privado.registros_acesso(criado);

-- Quem fez o quê no painel em dados sensíveis (exportar, excluir cliente, mudar permissão). Só cresce.
create table public.auditoria (
  id bigint generated always as identity primary key,
  barbearia_id uuid references public.barbearias(id) on delete cascade,
  user_id uuid,
  acao text not null,
  detalhe jsonb,
  criado timestamptz not null default now()
);
create index auditoria_barbearia_idx on public.auditoria(barbearia_id, criado desc);

-- ============================================================ FUNÇÕES DE APOIO (esquema privado, não exposto)

create function privado.membro() returns public.membros
language sql stable security definer set search_path = '' as $$
  select m.* from public.membros m
  join public.barbearias b on b.id = m.barbearia_id and b.ativa
  where m.user_id = (select auth.uid()) and m.ativo;
$$;

create function privado.minha_barbearia() returns uuid
language sql stable security definer set search_path = '' as $$
  select (privado.membro()).barbearia_id;
$$;

create function privado.e_dono(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.papel = 'dono' and m.barbearia_id = b from privado.membro() m), false);
$$;

-- Dono tem todas. Barbeiro tem as que o dono marcou.
create function privado.pode(b uuid, p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.barbearia_id = b and (m.papel = 'dono' or p = any(m.permissoes)) from privado.membro() m), false);
$$;

create function privado.e_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.administradores where user_id = (select auth.uid()));
$$;

create function privado.ip() returns text
language sql stable set search_path = '' as $$
  select left(btrim(split_part(coalesce(
    nullif(current_setting('request.headers', true), '')::json->>'cf-connecting-ip',
    nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)), 64);
$$;

create function privado.so_digitos(t text) returns text
language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g'), '');
$$;

-- WhatsApp brasileiro: aceita com ou sem 55, devolve 55 + DDD + número.
create function privado.whatsapp_br(t text) returns text
language sql immutable set search_path = '' as $$
  select case
    when d ~ '^55[1-9][0-9]{9,10}$' then d
    when d ~ '^[1-9][0-9]{9,10}$' then '55' || d
    else null end
  from (select privado.so_digitos(t) as d) x;
$$;

create function privado.mascara_whatsapp(w text) returns text
language sql immutable set search_path = '' as $$
  select case when w is null then null else '(' || substr(w, 3, 2) || ') ••••-' || right(w, 4) end;
$$;

create function privado.auditar(b uuid, acao text, detalhe jsonb default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.auditoria (barbearia_id, user_id, acao, detalhe) values (b, (select auth.uid()), acao, detalhe);
$$;

-- Bloqueia alteração e exclusão nas tabelas que só crescem.
create function privado.so_cresce() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Registro permanente: não pode ser alterado nem apagado' using errcode = '42501';
end $$;
create trigger consentimentos_so_cresce before update or delete on public.consentimentos
  for each row when (current_setting('app.limpeza', true) is distinct from 'sim') execute function privado.so_cresce();
create trigger auditoria_so_cresce before update or delete on public.auditoria
  for each row when (current_setting('app.limpeza', true) is distinct from 'sim') execute function privado.so_cresce();

create function privado.carimba_alterado() returns trigger
language plpgsql set search_path = '' as $$
begin new.alterado := now(); return new; end $$;
create trigger agendamentos_alterado before update on public.agendamentos
  for each row execute function privado.carimba_alterado();

-- ============================================================ HORÁRIOS LIVRES

-- Calcula os horários livres de um dia: horário de trabalho, menos bloqueios, menos o que já está marcado,
-- respeitando antecedência mínima e até quantos dias à frente.
create function privado.livres(p_barbearia uuid, p_servico uuid, p_barbeiro uuid, p_dia date)
returns table (barbeiro_id uuid, inicio timestamptz)
language sql stable security definer set search_path = '' as $$
  with b as (
    select * from public.barbearias where id = p_barbearia and ativa and aberta
  ), s as (
    select duracao_min from public.servicos where id = p_servico and barbearia_id = p_barbearia and ativo
  ), hoje as (
    select (now() at time zone (select fuso from b))::date as d
  ), cand as (
    select h.barbeiro_id,
      (((p_dia + h.inicio) at time zone b.fuso) + make_interval(mins => g * b.intervalo_min)) as ini,
      b.fuso, b.antecedencia_min, (select duracao_min from s) as dur
    from b
    join public.horarios h on h.barbearia_id = b.id and h.dia_semana = extract(dow from p_dia)::int
    join public.barbeiros br on br.id = h.barbeiro_id and br.ativo
    cross join lateral generate_series(0, (extract(epoch from (h.fim - h.inicio)) / 60 / b.intervalo_min)::int) g
    where (p_barbeiro is null or h.barbeiro_id = p_barbeiro)
      and exists (select 1 from s)
      and p_dia >= (select d from hoje)
      and p_dia <= (select d from hoje) + b.dias_a_frente
      and h.inicio + make_interval(mins => g * b.intervalo_min + (select duracao_min from s)) <= h.fim
      and h.inicio + make_interval(mins => g * b.intervalo_min) >= h.inicio
  )
  select c.barbeiro_id, c.ini
  from cand c
  where c.ini >= now() + make_interval(mins => c.antecedencia_min)
    and not exists (
      select 1 from public.agendamentos a
      where a.barbeiro_id = c.barbeiro_id and a.status in ('marcado', 'confirmado', 'atendido')
        and a.periodo && tstzrange(c.ini, c.ini + make_interval(mins => c.dur)))
    and not exists (
      select 1 from public.bloqueios k
      where k.barbearia_id = p_barbearia and (k.barbeiro_id is null or k.barbeiro_id = c.barbeiro_id)
        and k.periodo && tstzrange(c.ini, c.ini + make_interval(mins => c.dur)))
  order by c.ini, c.barbeiro_id;
$$;

-- ============================================================ FUNÇÕES DO SITE (visitante)

-- Dados públicos da página de agendamento. Nada de cliente, valor faturado ou login.
create function public.pagina_barbearia(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'nome', b.nome, 'slug', b.slug, 'whatsapp', b.whatsapp, 'endereco', b.endereco, 'cidade', b.cidade,
    'instagram', b.instagram, 'razao_social', b.razao_social, 'documento', b.documento,
    'canal_privacidade', b.canal_privacidade, 'aberta', b.aberta, 'dias_a_frente', b.dias_a_frente,
    'cancelar_ate_min', b.cancelar_ate_min, 'fuso', b.fuso,
    'servicos', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'descricao', s.descricao,
        'duracao_min', s.duracao_min, 'preco', s.preco) order by s.ordem, s.nome)
      from public.servicos s where s.barbearia_id = b.id and s.ativo), '[]'::jsonb),
    'barbeiros', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.nome) order by r.ordem, r.nome)
      from public.barbeiros r where r.barbearia_id = b.id and r.ativo
        and exists (select 1 from public.horarios h where h.barbeiro_id = r.id)), '[]'::jsonb))
  from public.barbearias b
  where b.slug = lower(p_slug) and b.ativa;
$$;

create function public.horarios_livres(p_slug text, p_servico uuid, p_barbeiro uuid, p_dia date)
returns table (barbeiro_id uuid, inicio timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.barbeiro_id, l.inicio
  from public.barbearias b, privado.livres(b.id, p_servico, p_barbeiro, p_dia) l
  where b.slug = lower(p_slug) and b.ativa;
$$;

-- Agenda pelo site. Confere tudo de novo no banco: horário livre, serviço ativo, limite por minuto.
create function public.agendar(
  p_slug text, p_servico uuid, p_barbeiro uuid, p_inicio timestamptz,
  p_nome text, p_whatsapp text, p_email text default null,
  p_novidades boolean default false, p_texto_novidades text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.barbearias;
  s public.servicos;
  v_barbeiro uuid;
  v_cliente uuid;
  v_ag public.agendamentos;
  v_whats text := privado.whatsapp_br(p_whatsapp);
  v_email text := nullif(lower(btrim(p_email)), '');
  v_nome text := left(regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g'), 80);
  v_ip text := privado.ip();
begin
  select * into b from public.barbearias where slug = lower(p_slug) and ativa and aberta;
  if b.id is null then raise exception 'barbearia_indisponivel' using errcode = 'P0001'; end if;
  if length(v_nome) < 2 then raise exception 'nome_invalido' using errcode = 'P0001'; end if;
  if v_whats is null then raise exception 'whatsapp_invalido' using errcode = 'P0001'; end if;
  if v_email is not null and v_email !~* '^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,24}$' then
    raise exception 'email_invalido' using errcode = 'P0001';
  end if;
  if p_novidades and length(btrim(coalesce(p_texto_novidades, ''))) < 10 then
    raise exception 'texto_consentimento_faltando' using errcode = 'P0001';
  end if;

  -- Limites contra agendamento falso em massa.
  if (select count(*) from public.agendamentos where barbearia_id = b.id and origem = 'site' and criado > now() - interval '1 minute') >= 10
    or (v_ip <> '' and (select count(*) from privado.registros_acesso where ip = v_ip and acao = 'agendar' and criado > now() - interval '10 minutes') >= 5)
    or (select count(*) from public.agendamentos a join public.clientes c on c.id = a.cliente_id
        where c.barbearia_id = b.id and c.whatsapp = v_whats and a.status in ('marcado', 'confirmado') and upper(a.periodo) > now()) >= 3 then
    raise exception 'muitos_agendamentos' using errcode = 'P0001';
  end if;

  select * into s from public.servicos where id = p_servico and barbearia_id = b.id and ativo;
  if s.id is null then raise exception 'servico_indisponivel' using errcode = 'P0001'; end if;

  select l.barbeiro_id into v_barbeiro
  from privado.livres(b.id, s.id, p_barbeiro, (p_inicio at time zone b.fuso)::date) l
  where l.inicio = p_inicio
  order by (select count(*) from public.agendamentos a where a.barbeiro_id = l.barbeiro_id
            and lower(a.periodo)::date = p_inicio::date and a.status <> 'cancelado'), l.barbeiro_id
  limit 1;
  if v_barbeiro is null then raise exception 'horario_ocupado' using errcode = 'P0001'; end if;

  insert into public.clientes as c (barbearia_id, nome, whatsapp, email)
  values (b.id, v_nome, v_whats, v_email)
  on conflict (barbearia_id, whatsapp) where whatsapp is not null
  do update set nome = excluded.nome, email = coalesce(excluded.email, c.email), anonimizado = false
  returning id into v_cliente;

  if p_novidades then
    update public.clientes set novidades = true where id = v_cliente;
    insert into public.consentimentos (barbearia_id, cliente_id, evento, texto, canal)
    values (b.id, v_cliente, 'concedido', left(p_texto_novidades, 500), 'site');
  end if;

  begin
    insert into public.agendamentos (barbearia_id, barbeiro_id, servico_id, cliente_id, periodo, servico_nome, valor, origem)
    values (b.id, v_barbeiro, s.id, v_cliente, tstzrange(p_inicio, p_inicio + make_interval(mins => s.duracao_min)), s.nome, s.preco, 'site')
    returning * into v_ag;
  exception when exclusion_violation then
    raise exception 'horario_ocupado' using errcode = 'P0001';
  end;

  insert into privado.registros_acesso (barbearia_id, acao, ip) values (b.id, 'agendar', nullif(v_ip, ''));

  return jsonb_build_object('codigo', v_ag.codigo, 'inicio', lower(v_ag.periodo), 'fim', upper(v_ag.periodo),
    'servico', v_ag.servico_nome, 'valor', v_ag.valor,
    'barbeiro', (select nome from public.barbeiros where id = v_barbeiro));
end $$;

-- O cliente abre o link secreto do agendamento.
create function public.ver_agendamento(p_codigo text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'inicio', lower(a.periodo), 'fim', upper(a.periodo), 'servico', a.servico_nome, 'valor', a.valor,
    'status', a.status, 'barbeiro', r.nome, 'cliente', c.nome, 'novidades', coalesce(c.novidades, false),
    'barbearia', jsonb_build_object('nome', b.nome, 'slug', b.slug, 'whatsapp', b.whatsapp, 'endereco', b.endereco,
      'cancelar_ate_min', b.cancelar_ate_min, 'fuso', b.fuso, 'canal_privacidade', b.canal_privacidade),
    'pode_cancelar', a.status in ('marcado', 'confirmado') and lower(a.periodo) - make_interval(mins => b.cancelar_ate_min) > now())
  from public.agendamentos a
  join public.barbearias b on b.id = a.barbearia_id
  join public.barbeiros r on r.id = a.barbeiro_id
  left join public.clientes c on c.id = a.cliente_id
  where p_codigo ~ '^[0-9a-f]{36}$' and a.codigo = p_codigo
    and lower(a.periodo) > now() - interval '30 days';
$$;

create function public.cancelar_agendamento(p_codigo text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_codigo !~ '^[0-9a-f]{36}$' then return false; end if;
  update public.agendamentos a set status = 'cancelado', cancelado_por = 'cliente'
  from public.barbearias b
  where b.id = a.barbearia_id and a.codigo = p_codigo and a.status in ('marcado', 'confirmado')
    and lower(a.periodo) - make_interval(mins => b.cancelar_ate_min) > now();
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- "Não quero mais receber novidades": tão fácil quanto aceitar (LGPD art. 8º, § 5º).
create function public.parar_novidades(p_codigo text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_cliente uuid; v_barbearia uuid;
begin
  if p_codigo !~ '^[0-9a-f]{36}$' then return false; end if;
  select a.cliente_id, a.barbearia_id into v_cliente, v_barbearia from public.agendamentos a where a.codigo = p_codigo;
  if v_cliente is null then return false; end if;
  update public.clientes set novidades = false where id = v_cliente and novidades;
  if found then
    insert into public.consentimentos (barbearia_id, cliente_id, evento, texto, canal)
    values (v_barbearia, v_cliente, 'revogado', 'Cliente pediu para não receber mais novidades pelo link do agendamento.', 'link');
  end if;
  return true;
end $$;

-- ============================================================ FUNÇÕES DO PAINEL (logado)

-- Quem sou eu no painel.
create function public.meu_acesso() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'admin', privado.e_admin(),
    'membro', (select to_jsonb(m) - 'user_id' from privado.membro() m where m.user_id is not null),
    'barbearia', (select to_jsonb(b) from public.barbearias b where b.id = privado.minha_barbearia()));
$$;

-- Agenda de um período. Barbeiro sem "agenda_todos" vê só a própria. Sem "clientes", o WhatsApp vem mascarado.
create function public.agenda(p_de timestamptz, p_ate timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (select * from privado.membro())
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'inicio', lower(a.periodo), 'fim', upper(a.periodo), 'barbeiro_id', a.barbeiro_id,
    'servico_id', a.servico_id, 'servico', a.servico_nome, 'valor', a.valor, 'status', a.status,
    'cancelado_por', a.cancelado_por, 'origem', a.origem, 'observacao', a.observacao,
    'cliente_id', a.cliente_id, 'cliente', c.nome, 'novo', c.criado > lower(a.periodo) - interval '1 day',
    'whatsapp', case when privado.pode(a.barbearia_id, 'clientes') or m.barbeiro_id = a.barbeiro_id
                     then c.whatsapp else privado.mascara_whatsapp(c.whatsapp) end
  ) order by lower(a.periodo)), '[]'::jsonb)
  from m
  join public.agendamentos a on a.barbearia_id = m.barbearia_id
  left join public.clientes c on c.id = a.cliente_id
  where a.periodo && tstzrange(p_de, p_ate)
    and p_ate - p_de <= interval '45 days'
    and (privado.pode(m.barbearia_id, 'agenda_todos') or a.barbeiro_id = m.barbeiro_id);
$$;

-- Barbeiro ou dono marca um horário pelo painel (cliente que ligou ou chegou na hora).
create function public.agendar_pelo_painel(
  p_barbeiro uuid, p_servico uuid, p_inicio timestamptz, p_nome text, p_whatsapp text default null, p_observacao text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.membros := privado.membro();
  s public.servicos;
  v_cliente uuid;
  v_whats text := privado.whatsapp_br(p_whatsapp);
  v_id uuid;
begin
  if m.user_id is null or not (privado.pode(m.barbearia_id, 'agenda_todos') or p_barbeiro = m.barbeiro_id) then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  select * into s from public.servicos where id = p_servico and barbearia_id = m.barbearia_id;
  if s.id is null or not exists (select 1 from public.barbeiros where id = p_barbeiro and barbearia_id = m.barbearia_id) then
    raise exception 'dados_invalidos' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_nome, ''))) < 1 then raise exception 'nome_invalido' using errcode = 'P0001'; end if;
  if p_whatsapp is not null and btrim(p_whatsapp) <> '' and v_whats is null then
    raise exception 'whatsapp_invalido' using errcode = 'P0001';
  end if;
  if v_whats is not null then
    insert into public.clientes as c (barbearia_id, nome, whatsapp) values (m.barbearia_id, left(btrim(p_nome), 80), v_whats)
    on conflict (barbearia_id, whatsapp) where whatsapp is not null do update set anonimizado = false
    returning id into v_cliente;
  else
    insert into public.clientes (barbearia_id, nome) values (m.barbearia_id, left(btrim(p_nome), 80)) returning id into v_cliente;
  end if;
  begin
    insert into public.agendamentos (barbearia_id, barbeiro_id, servico_id, cliente_id, periodo, servico_nome, valor, origem, observacao, status)
    values (m.barbearia_id, p_barbeiro, s.id, v_cliente, tstzrange(p_inicio, p_inicio + make_interval(mins => s.duracao_min)),
      s.nome, s.preco, 'painel', nullif(left(btrim(p_observacao), 300), ''), 'confirmado')
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'horario_ocupado' using errcode = 'P0001';
  end;
  return v_id;
end $$;

-- Muda o status (confirmado, atendido, faltou, cancelado) e, se quiser, o valor cobrado.
create function public.mudar_agendamento(p_id uuid, p_status text, p_valor numeric default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m public.membros := privado.membro(); a public.agendamentos;
begin
  select * into a from public.agendamentos where id = p_id and barbearia_id = m.barbearia_id;
  if a.id is null or not (privado.pode(m.barbearia_id, 'agenda_todos') or a.barbeiro_id = m.barbeiro_id) then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  if p_status not in ('marcado', 'confirmado', 'atendido', 'faltou', 'cancelado') then
    raise exception 'status_invalido' using errcode = 'P0001';
  end if;
  if p_valor is not null and (p_valor < 0 or p_valor >= 100000) then raise exception 'valor_invalido' using errcode = 'P0001'; end if;
  begin
    update public.agendamentos set status = p_status, valor = coalesce(p_valor, valor),
      cancelado_por = case when p_status = 'cancelado' then coalesce(cancelado_por, 'barbearia') else null end
    where id = p_id;
  exception when exclusion_violation then
    raise exception 'horario_ocupado' using errcode = 'P0001';
  end;
  if p_status = 'atendido' and a.cliente_id is not null then
    update public.clientes set ultima_visita = greatest(coalesce(ultima_visita, lower(a.periodo)), lower(a.periodo)) where id = a.cliente_id;
  end if;
  return true;
end $$;

-- Relatório do período (faturamento, por serviço, por barbeiro, faltas, clientes novos). Precisa de "financeiro".
create function public.relatorio(p_de timestamptz, p_ate timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.pode(b, 'financeiro') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return (
    with a as (
      select ag.*, lower(ag.periodo) as ini from public.agendamentos ag
      where ag.barbearia_id = b and lower(ag.periodo) >= p_de and lower(ag.periodo) < p_ate
    )
    select jsonb_build_object(
      'faturamento', coalesce((select sum(valor) from a where status = 'atendido'), 0),
      'atendimentos', (select count(*) from a where status = 'atendido'),
      'ticket_medio', coalesce((select round(avg(valor), 2) from a where status = 'atendido'), 0),
      'marcados', (select count(*) from a where status in ('marcado', 'confirmado')),
      'faltas', (select count(*) from a where status = 'faltou'),
      'cancelados', (select count(*) from a where status = 'cancelado'),
      'pelo_site', (select count(*) from a where origem = 'site'),
      'clientes_novos', (select count(*) from public.clientes c where c.barbearia_id = b and c.criado >= p_de and c.criado < p_ate),
      'clientes_voltaram', (select count(distinct cliente_id) from a where status = 'atendido' and exists (
          select 1 from public.agendamentos x where x.cliente_id = a.cliente_id and x.status = 'atendido' and lower(x.periodo) < p_de)),
      'por_servico', coalesce((select jsonb_agg(x order by x.total desc) from (
          select servico_nome as nome, count(*) as qtd, sum(valor) as total from a where status = 'atendido' group by servico_nome) x), '[]'),
      'por_barbeiro', coalesce((select jsonb_agg(x order by x.total desc) from (
          select r.nome, count(*) as qtd, sum(a.valor) as total from a join public.barbeiros r on r.id = a.barbeiro_id
          where a.status = 'atendido' group by r.nome) x), '[]'),
      'por_dia', coalesce((select jsonb_agg(x order by x.dia) from (
          select (ini at time zone (select fuso from public.barbearias where id = b))::date as dia, count(*) filter (where status = 'atendido') as qtd,
            coalesce(sum(valor) filter (where status = 'atendido'), 0) as total from a group by 1) x), '[]'),
      'por_hora', coalesce((select jsonb_agg(x order by x.hora) from (
          select extract(hour from ini at time zone (select fuso from public.barbearias where id = b))::int as hora, count(*) as qtd
          from a where status in ('atendido', 'marcado', 'confirmado') group by 1) x), '[]'))
  );
end $$;

-- Clientes (leads). Precisa de "clientes".
create function public.lista_clientes(p_busca text default null, p_so_novidades boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.ultima desc nulls last, x.nome) from (
    select c.id, c.nome, c.whatsapp, c.email, c.novidades, c.anotacao, c.criado,
      (select max(lower(a.periodo)) from public.agendamentos a where a.cliente_id = c.id and a.status = 'atendido') as ultima,
      (select count(*) from public.agendamentos a where a.cliente_id = c.id and a.status = 'atendido') as visitas,
      (select count(*) from public.agendamentos a where a.cliente_id = c.id and a.status = 'faltou') as faltas,
      (select coalesce(sum(a.valor), 0) from public.agendamentos a where a.cliente_id = c.id and a.status = 'atendido') as gasto
    from public.clientes c
    where c.barbearia_id = b and not c.anonimizado
      and (not p_so_novidades or c.novidades)
      and (p_busca is null or c.nome ilike '%' || p_busca || '%' or c.whatsapp like '%' || privado.so_digitos(p_busca) || '%')
    limit 2000) x), '[]'::jsonb);
end $$;

-- Exportar a lista de quem aceitou novidades. Fica registrado em auditoria.
create function public.exportar_leads() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); r jsonb;
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  r := coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'whatsapp', whatsapp, 'email', email,
      'aceite', (select max(k.criado) from public.consentimentos k where k.cliente_id = c.id and k.evento = 'concedido')) order by nome)
    from public.clientes c where barbearia_id = b and novidades and not anonimizado), '[]'::jsonb);
  perform privado.auditar(b, 'exportar_leads', jsonb_build_object('qtd', jsonb_array_length(r)));
  return r;
end $$;

-- Tudo o que a barbearia tem sobre um cliente (para atender pedido de acesso do titular, LGPD art. 18).
create function public.dados_do_cliente(p_cliente uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); r jsonb;
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  select jsonb_build_object(
    'cliente', jsonb_build_object('nome', c.nome, 'whatsapp', c.whatsapp, 'email', c.email, 'novidades', c.novidades,
      'anotacao', c.anotacao, 'cadastrado_em', c.criado),
    'agendamentos', coalesce((select jsonb_agg(jsonb_build_object('inicio', lower(a.periodo), 'servico', a.servico_nome,
      'valor', a.valor, 'status', a.status) order by lower(a.periodo)) from public.agendamentos a where a.cliente_id = c.id), '[]'),
    'consentimentos', coalesce((select jsonb_agg(jsonb_build_object('evento', k.evento, 'texto', k.texto, 'canal', k.canal,
      'quando', k.criado) order by k.criado) from public.consentimentos k where k.cliente_id = c.id), '[]'),
    'finalidades', 'Agendamento e lembrete do horário; controle de atendimentos e valores; novidades pelo WhatsApp somente com aceite.',
    'compartilhamento', 'Os dados ficam no sistema de agendamento contratado pela barbearia (operador) e na Supabase (hospedagem no Brasil, São Paulo).')
  into r from public.clientes c where c.id = p_cliente and c.barbearia_id = b;
  if r is null then raise exception 'cliente_nao_encontrado' using errcode = 'P0001'; end if;
  perform privado.auditar(b, 'ver_dados_cliente', jsonb_build_object('cliente', p_cliente));
  return r;
end $$;

-- Excluir os dados pessoais de um cliente (pedido do titular). Os atendimentos e valores continuam, sem nome nem contato.
create function public.excluir_cliente(p_cliente uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  update public.clientes set nome = 'Cliente excluído', whatsapp = null, email = null, anotacao = null,
    novidades = false, anonimizado = true
  where id = p_cliente and barbearia_id = b;
  if not found then return false; end if;
  update public.agendamentos set observacao = null where cliente_id = p_cliente;
  perform privado.auditar(b, 'excluir_cliente', jsonb_build_object('cliente', p_cliente));
  return true;
end $$;

-- Anotação e novidades pelo painel (quando o cliente pede pessoalmente).
create function public.atualizar_cliente(p_cliente uuid, p_nome text, p_anotacao text, p_novidades boolean, p_texto text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); antes boolean;
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  select novidades into antes from public.clientes where id = p_cliente and barbearia_id = b and not anonimizado;
  if antes is null then return false; end if;
  if p_novidades and not antes and length(btrim(coalesce(p_texto, ''))) < 10 then
    raise exception 'texto_consentimento_faltando' using errcode = 'P0001';
  end if;
  update public.clientes set nome = coalesce(nullif(left(btrim(p_nome), 80), ''), nome),
    anotacao = nullif(left(btrim(p_anotacao), 300), ''), novidades = p_novidades
  where id = p_cliente;
  if p_novidades <> antes then
    insert into public.consentimentos (barbearia_id, cliente_id, evento, texto, canal)
    values (b, p_cliente, case when p_novidades then 'concedido' else 'revogado' end,
      coalesce(left(p_texto, 500), 'Cliente pediu para não receber mais novidades (registrado no painel).'), 'painel');
  end if;
  return true;
end $$;

-- Dono muda o que cada barbeiro pode ver.
create function public.mudar_membro(p_user uuid, p_permissoes text[], p_ativo boolean, p_barbeiro uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.e_dono(b) then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'nao_pode_mudar_a_si' using errcode = 'P0001'; end if;
  update public.membros set permissoes = coalesce(p_permissoes, '{}'), ativo = p_ativo, barbeiro_id = p_barbeiro
  where user_id = p_user and barbearia_id = b and papel = 'barbeiro';
  if not found then return false; end if;
  perform privado.auditar(b, 'mudar_membro', jsonb_build_object('user', p_user, 'permissoes', p_permissoes, 'ativo', p_ativo));
  return true;
end $$;

-- ============================================================ LIMPEZA (LGPD art. 15 e 16; Marco Civil art. 15)

create function privado.limpeza() returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Registro de acesso: 6 meses.
  delete from privado.registros_acesso where criado < now() - interval '6 months';
  -- Cliente sem visita nem horário futuro há mais que o prazo da barbearia: anonimizado.
  update public.clientes c set nome = 'Cliente anonimizado', whatsapp = null, email = null, anotacao = null,
    novidades = false, anonimizado = true
  from public.barbearias b
  where b.id = c.barbearia_id and not c.anonimizado
    and greatest(c.criado, coalesce((select max(upper(a.periodo)) from public.agendamentos a where a.cliente_id = c.id), c.criado))
        < now() - make_interval(months => b.reter_meses);
end $$;
revoke all on function privado.limpeza() from public, anon, authenticated;

-- ============================================================ ADMINISTRAÇÃO DA PLATAFORMA

-- O administrador cria a barbearia. O login do dono é criado pela função "contas" (Edge Function), que liga os dois.
create function public.criar_barbearia(p_slug text, p_nome text, p_whatsapp text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_barbeiro uuid;
begin
  if not privado.e_admin() then raise exception 'sem_permissao' using errcode = '42501'; end if;
  insert into public.barbearias (slug, nome, whatsapp) values (lower(btrim(p_slug)), btrim(p_nome), privado.whatsapp_br(p_whatsapp))
  returning id into v_id;
  -- Serviços e horário de exemplo para a barbearia não começar vazia. O dono ajusta no painel.
  insert into public.servicos (barbearia_id, nome, duracao_min, preco, ordem) values
    (v_id, 'Corte', 30, 35, 1), (v_id, 'Barba', 30, 25, 2), (v_id, 'Corte + barba', 60, 55, 3);
  insert into public.barbeiros (barbearia_id, nome) values (v_id, 'Barbeiro 1') returning id into v_barbeiro;
  insert into public.horarios (barbearia_id, barbeiro_id, dia_semana, inicio, fim)
    select v_id, v_barbeiro, d, t.i, t.f from generate_series(2, 6) d,
    (values (time '09:00', time '12:00'), (time '13:00', time '19:00')) t(i, f);
  perform privado.auditar(v_id, 'criar_barbearia', jsonb_build_object('slug', p_slug));
  return v_id;
end $$;

create function public.lista_barbearias() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.e_admin() then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'nome', b.nome, 'ativa', b.ativa, 'criado', b.criado,
    'donos', (select jsonb_agg(m.email) from public.membros m where m.barbearia_id = b.id and m.papel = 'dono'),
    'agendamentos_30d', (select count(*) from public.agendamentos a where a.barbearia_id = b.id and a.criado > now() - interval '30 days'))
    order by b.criado desc) from public.barbearias b), '[]'::jsonb);
end $$;

create function public.suspender_barbearia(p_id uuid, p_ativa boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.e_admin() then raise exception 'sem_permissao' using errcode = '42501'; end if;
  update public.barbearias set ativa = p_ativa where id = p_id;
  perform privado.auditar(p_id, case when p_ativa then 'reativar_barbearia' else 'suspender_barbearia' end);
  return found;
end $$;

-- ============================================================ RLS E PERMISSÕES

alter table public.administradores enable row level security;
alter table public.barbearias enable row level security;
alter table public.barbeiros enable row level security;
alter table public.membros enable row level security;
alter table public.servicos enable row level security;
alter table public.horarios enable row level security;
alter table public.bloqueios enable row level security;
alter table public.clientes enable row level security;
alter table public.agendamentos enable row level security;
alter table public.consentimentos enable row level security;
alter table public.auditoria enable row level security;
alter table privado.registros_acesso enable row level security;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all tables in schema privado from public, anon, authenticated;

-- Configuração da barbearia: membros leem; quem tem "configurar" altera (sem mexer em slug, ativa ou id).
grant select on public.barbearias to authenticated;
grant update (nome, whatsapp, endereco, cidade, instagram, razao_social, documento, canal_privacidade,
  antecedencia_min, dias_a_frente, cancelar_ate_min, intervalo_min, reter_meses, aberta) on public.barbearias to authenticated;
create policy "membro ve a barbearia" on public.barbearias for select to authenticated
  using (id = (select privado.minha_barbearia()) or (select privado.e_admin()));
create policy "configurar altera a barbearia" on public.barbearias for update to authenticated
  using (privado.pode(id, 'configurar')) with check (privado.pode(id, 'configurar'));

-- Barbeiros, serviços, horários e bloqueios: membros leem; "configurar" grava.
-- Barbeiro pode lançar bloqueio (folga) só para ele mesmo.
grant select, insert, update, delete on public.barbeiros, public.servicos, public.horarios to authenticated;
grant select, insert, update, delete on public.bloqueios to authenticated;

create policy "membro ve barbeiros" on public.barbeiros for select to authenticated using (barbearia_id = (select privado.minha_barbearia()));
create policy "configurar grava barbeiros" on public.barbeiros for all to authenticated
  using (privado.pode(barbearia_id, 'configurar')) with check (privado.pode(barbearia_id, 'configurar'));
create policy "membro ve servicos" on public.servicos for select to authenticated using (barbearia_id = (select privado.minha_barbearia()));
create policy "configurar grava servicos" on public.servicos for all to authenticated
  using (privado.pode(barbearia_id, 'configurar')) with check (privado.pode(barbearia_id, 'configurar'));
create policy "membro ve horarios" on public.horarios for select to authenticated using (barbearia_id = (select privado.minha_barbearia()));
create policy "configurar grava horarios" on public.horarios for all to authenticated
  using (privado.pode(barbearia_id, 'configurar')) with check (privado.pode(barbearia_id, 'configurar'));
create policy "membro ve bloqueios" on public.bloqueios for select to authenticated using (barbearia_id = (select privado.minha_barbearia()));
create policy "configurar grava bloqueios" on public.bloqueios for all to authenticated
  using (privado.pode(barbearia_id, 'configurar')) with check (privado.pode(barbearia_id, 'configurar'));
create policy "barbeiro grava a propria folga" on public.bloqueios for all to authenticated
  using (barbearia_id = (select privado.minha_barbearia()) and barbeiro_id is not null and barbeiro_id = (select (privado.membro()).barbeiro_id))
  with check (barbearia_id = (select privado.minha_barbearia()) and barbeiro_id is not null and barbeiro_id = (select (privado.membro()).barbeiro_id));

-- Membros: cada um vê o próprio; o dono vê a equipe. Alteração só pela função mudar_membro.
grant select on public.membros to authenticated;
create policy "ve o proprio acesso" on public.membros for select to authenticated using (user_id = (select auth.uid()));
create policy "dono ve a equipe" on public.membros for select to authenticated using (privado.e_dono(barbearia_id));

-- Auditoria: só o dono lê.
grant select on public.auditoria to authenticated;
create policy "dono ve auditoria" on public.auditoria for select to authenticated using (privado.e_dono(barbearia_id));

-- Clientes, agendamentos, consentimentos e administradores: sem acesso direto. Tudo passa pelas funções acima.

-- Funções: visitante só usa as do site; logado usa as do painel.
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema privado from public, anon, authenticated;
grant execute on function public.pagina_barbearia(text), public.horarios_livres(text, uuid, uuid, date),
  public.agendar(text, uuid, uuid, timestamptz, text, text, text, boolean, text),
  public.ver_agendamento(text), public.cancelar_agendamento(text), public.parar_novidades(text) to anon, authenticated;
grant execute on function public.meu_acesso(), public.agenda(timestamptz, timestamptz),
  public.agendar_pelo_painel(uuid, uuid, timestamptz, text, text, text), public.mudar_agendamento(uuid, text, numeric),
  public.relatorio(timestamptz, timestamptz), public.lista_clientes(text, boolean), public.exportar_leads(),
  public.dados_do_cliente(uuid), public.excluir_cliente(uuid), public.atualizar_cliente(uuid, text, text, boolean, text),
  public.mudar_membro(uuid, text[], boolean, uuid), public.criar_barbearia(text, text, text),
  public.lista_barbearias(), public.suspender_barbearia(uuid, boolean) to authenticated;
-- As de apoio usadas dentro das regras de RLS.
grant execute on function privado.membro(), privado.minha_barbearia(), privado.e_dono(uuid), privado.pode(uuid, text),
  privado.e_admin() to authenticated;
grant all on all tables in schema public to service_role;
grant all on all tables in schema privado to service_role;
