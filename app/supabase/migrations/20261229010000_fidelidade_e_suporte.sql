-- Ajustes jurídicos (análise de riscos de 28/12/2026):
-- 1. Cartão fidelidade com regras travadas no banco: carimbo só pela equipe (ao marcar "atendido"),
--    sem sorteio e sem limite de "primeiros X"; mudança ou encerramento só vale 30 dias depois do aviso.
-- 2. Acesso de suporte do administrador só com autorização do dono, por tempo limitado, e sempre registrado na auditoria.
-- 3. Administrador vê só números agregados por barbearia.

-- ============================================================ FIDELIDADE

create table public.programas (
  barbearia_id uuid primary key references public.barbearias(id) on delete cascade,
  ativo boolean not null default false,
  meta int not null default 10 check (meta between 3 and 30),             -- atendimentos para ganhar o prêmio
  premio text not null default 'Um corte grátis' check (length(btrim(premio)) between 3 and 80),
  validade_meses int not null default 12 check (validade_meses between 6 and 24), -- validade de cada carimbo
  -- Mudança avisada: só passa a valer em mudanca_em (30 dias depois do aviso). Campos iguais aos de cima.
  mudanca jsonb check (mudanca is null or (mudanca ?& array['ativo', 'meta', 'premio', 'validade_meses'])),
  mudanca_em timestamptz,
  alterado timestamptz not null default now(),
  check ((mudanca is null) = (mudanca_em is null))
);
comment on table public.programas is 'Cartão fidelidade: um prêmio fixo a cada N atendimentos. Não existe sorteio, ranking nem limite de primeiros clientes.';

create table public.carimbos (
  id bigint generated always as identity primary key,
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  agendamento_id uuid not null unique references public.agendamentos(id) on delete cascade, -- um carimbo por atendimento
  resgate_id bigint,
  criado timestamptz not null default now()
);
create index carimbos_cliente_idx on public.carimbos(cliente_id, criado);

create table public.resgates (
  id bigint generated always as identity primary key,
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  premio text not null,
  user_id uuid,
  criado timestamptz not null default now()
);
create index resgates_cliente_idx on public.resgates(cliente_id);
alter table public.carimbos add foreign key (resgate_id) references public.resgates(id) on delete set null;

-- Regra em vigor agora (aplica a mudança avisada quando o prazo de 30 dias passou).
create function privado.programa(b uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p.mudanca is not null and p.mudanca_em <= now() then p.mudanca
    else jsonb_build_object('ativo', p.ativo, 'meta', p.meta, 'premio', p.premio, 'validade_meses', p.validade_meses) end
  || jsonb_build_object('mudanca', case when p.mudanca_em > now() then p.mudanca || jsonb_build_object('vale_a_partir', p.mudanca_em) end)
  from public.programas p where p.barbearia_id = b;
$$;

-- Carimbos válidos e ainda não usados de um cliente.
create function privado.saldo(c uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.carimbos k
  where k.cliente_id = c and k.resgate_id is null
    and k.criado > now() - make_interval(months => coalesce((privado.programa(k.barbearia_id)->>'validade_meses')::int, 12));
$$;

create function privado.fidelidade_cliente(c uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (privado.programa(cl.barbearia_id)->>'ativo')::boolean then
    privado.programa(cl.barbearia_id) || jsonb_build_object('carimbos', privado.saldo(cl.id),
      'resgates', (select count(*) from public.resgates r where r.cliente_id = cl.id)) end
  from public.clientes cl where cl.id = c;
$$;

-- Carimbo automático: só quando a equipe marca "atendido". Desfazer o atendimento tira o carimbo, se ainda não foi usado.
create function privado.carimbar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'atendido' and old.status is distinct from 'atendido' and new.cliente_id is not null
     and coalesce((privado.programa(new.barbearia_id)->>'ativo')::boolean, false) then
    insert into public.carimbos (barbearia_id, cliente_id, agendamento_id) values (new.barbearia_id, new.cliente_id, new.id)
    on conflict (agendamento_id) do nothing;
  elsif old.status = 'atendido' and new.status <> 'atendido' then
    delete from public.carimbos where agendamento_id = new.id and resgate_id is null;
  end if;
  return new;
end $$;
create trigger agendamentos_carimbo after update of status on public.agendamentos
  for each row execute function privado.carimbar();

-- Dono configura. Primeira ativação vale na hora. Com o programa já ativo, mudar ou encerrar só vale 30 dias depois.
create function public.salvar_programa(p_ativo boolean, p_meta int, p_premio text, p_validade_meses int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); atual jsonb; nova jsonb;
begin
  if b is null or not privado.e_dono(b) then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_meta not between 3 and 30 or p_validade_meses not between 6 and 24 or length(btrim(coalesce(p_premio, ''))) not between 3 and 80 then
    raise exception 'dados_invalidos' using errcode = 'P0001';
  end if;
  if btrim(p_premio) ~* '(sorteio|sorteado|primeir[oa]s|ranking)' then
    raise exception 'premio_nao_permitido' using errcode = 'P0001';
  end if;
  nova := jsonb_build_object('ativo', p_ativo, 'meta', p_meta, 'premio', btrim(p_premio), 'validade_meses', p_validade_meses);
  atual := privado.programa(b);
  if atual is null or not (atual->>'ativo')::boolean then
    insert into public.programas (barbearia_id, ativo, meta, premio, validade_meses)
    values (b, p_ativo, p_meta, btrim(p_premio), p_validade_meses)
    on conflict (barbearia_id) do update set ativo = excluded.ativo, meta = excluded.meta, premio = excluded.premio,
      validade_meses = excluded.validade_meses, mudanca = null, mudanca_em = null, alterado = now();
  else
    update public.programas set
      ativo = (atual->>'ativo')::boolean, meta = (atual->>'meta')::int, premio = atual->>'premio',
      validade_meses = (atual->>'validade_meses')::int,
      mudanca = case when nova = atual - 'mudanca' then null else nova end,
      mudanca_em = case when nova = atual - 'mudanca' then null else now() + interval '30 days' end,
      alterado = now()
    where barbearia_id = b;
  end if;
  perform privado.auditar(b, 'salvar_programa', nova);
  return privado.programa(b);
end $$;

-- Usar o prêmio: gasta os carimbos mais antigos. Só a equipe faz, no balcão.
create function public.resgatar_premio(p_cliente uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.membros := privado.membro(); p jsonb; v_id bigint;
begin
  if m.user_id is null or not exists (select 1 from public.clientes where id = p_cliente and barbearia_id = m.barbearia_id and not anonimizado) then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  p := privado.programa(m.barbearia_id);
  if p is null or not (p->>'ativo')::boolean or privado.saldo(p_cliente) < (p->>'meta')::int then
    raise exception 'premio_nao_liberado' using errcode = 'P0001';
  end if;
  insert into public.resgates (barbearia_id, cliente_id, premio, user_id) values (m.barbearia_id, p_cliente, p->>'premio', (select auth.uid()))
  returning id into v_id;
  update public.carimbos set resgate_id = v_id where id in (
    select k.id from public.carimbos k where k.cliente_id = p_cliente and k.resgate_id is null
      and k.criado > now() - make_interval(months => (p->>'validade_meses')::int)
    order by k.criado limit (p->>'meta')::int);
  return privado.fidelidade_cliente(p_cliente);
end $$;

create function public.fidelidade_programa() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return jsonb_build_object('programa', privado.programa(b),
    'carimbos_30d', (select count(*) from public.carimbos where barbearia_id = b and criado > now() - interval '30 days'),
    'resgates_30d', (select count(*) from public.resgates where barbearia_id = b and criado > now() - interval '30 days'),
    'clientes', case when privado.pode(b, 'clientes') then coalesce((select jsonb_agg(x order by x.carimbos desc) from (
      select c.id, c.nome, privado.saldo(c.id) as carimbos from public.clientes c
      where c.barbearia_id = b and not c.anonimizado and privado.saldo(c.id) > 0) x), '[]') end);
end $$;

-- Página pública e link do cliente passam a mostrar a regra do cartão (o regulamento é montado no app com estes números).
create or replace function public.pagina_barbearia(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'nome', b.nome, 'slug', b.slug, 'whatsapp', b.whatsapp, 'endereco', b.endereco, 'cidade', b.cidade,
    'instagram', b.instagram, 'razao_social', b.razao_social, 'documento', b.documento,
    'canal_privacidade', b.canal_privacidade, 'aberta', b.aberta, 'dias_a_frente', b.dias_a_frente,
    'cancelar_ate_min', b.cancelar_ate_min, 'fuso', b.fuso,
    'fidelidade', case when (privado.programa(b.id)->>'ativo')::boolean then privado.programa(b.id) end,
    'funcionamento', (select jsonb_agg((select jsonb_build_array(to_char(min(h.inicio), 'HH24:MI'), to_char(max(h.fim), 'HH24:MI'))
        from public.horarios h join public.barbeiros r on r.id = h.barbeiro_id and r.ativo
        where h.barbearia_id = b.id and h.dia_semana = d having count(*) > 0) order by d) from generate_series(0, 6) d),
    'servicos', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'descricao', s.descricao,
        'duracao_min', s.duracao_min, 'preco', s.preco) order by s.ordem, s.nome)
      from public.servicos s where s.barbearia_id = b.id and s.ativo), '[]'::jsonb),
    'barbeiros', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nome', r.nome) order by r.ordem, r.nome)
      from public.barbeiros r where r.barbearia_id = b.id and r.ativo
        and exists (select 1 from public.horarios h where h.barbeiro_id = r.id)), '[]'::jsonb))
  from public.barbearias b
  where b.slug = lower(p_slug) and b.ativa;
$$;

create or replace function public.ver_agendamento(p_codigo text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'inicio', lower(a.periodo), 'fim', upper(a.periodo), 'servico', a.servico_nome, 'valor', a.valor,
    'status', a.status, 'barbeiro', r.nome, 'cliente', c.nome, 'novidades', coalesce(c.novidades, false),
    'fidelidade', privado.fidelidade_cliente(c.id),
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

-- ============================================================ SUPORTE E ADMINISTRADOR

alter table public.barbearias add column suporte_ate timestamptz; -- até quando o dono autorizou o suporte

-- O dono autoriza (ou corta) o suporte por algumas horas. Fica na auditoria.
create function public.autorizar_suporte(p_horas int) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); ate timestamptz;
begin
  if b is null or not privado.e_dono(b) then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_horas not between 0 and 72 then raise exception 'dados_invalidos' using errcode = 'P0001'; end if;
  ate := case when p_horas = 0 then null else now() + make_interval(hours => p_horas) end;
  update public.barbearias set suporte_ate = ate where id = b;
  perform privado.auditar(b, case when ate is null then 'suporte_encerrado' else 'suporte_autorizado' end, jsonb_build_object('ate', ate));
  return ate;
end $$;

-- O administrador registra que vai atender um chamado. Sem autorização válida do dono, não passa.
-- O registro fica na auditoria da barbearia, que o dono lê.
create function public.registrar_suporte(p_barbearia uuid, p_motivo text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.e_admin() then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'dados_invalidos' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.barbearias where id = p_barbearia and suporte_ate > now()) then
    raise exception 'suporte_nao_autorizado' using errcode = 'P0001';
  end if;
  perform privado.auditar(p_barbearia, 'acesso_suporte', jsonb_build_object('motivo', left(btrim(p_motivo), 300)));
  return true;
end $$;

-- Administrador: só números por barbearia. Nenhum nome, telefone ou e-mail de cliente.
create or replace function public.lista_barbearias() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.e_admin() then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'nome', b.nome, 'cidade', b.cidade,
    'ativa', b.ativa, 'aberta', b.aberta, 'criado', b.criado, 'suporte_ate', b.suporte_ate,
    'donos', (select jsonb_agg(m.email) from public.membros m where m.barbearia_id = b.id and m.papel = 'dono'),
    'equipe', (select count(*) from public.membros m where m.barbearia_id = b.id and m.ativo),
    'clientes', (select count(*) from public.clientes c where c.barbearia_id = b.id and not c.anonimizado),
    'agendamentos_30d', (select count(*) from public.agendamentos a where a.barbearia_id = b.id and a.criado > now() - interval '30 days'),
    'pelo_app_30d', (select count(*) from public.agendamentos a where a.barbearia_id = b.id and a.origem = 'site' and a.criado > now() - interval '30 days'),
    'fidelidade', coalesce((privado.programa(b.id)->>'ativo')::boolean, false),
    'carimbos_30d', (select count(*) from public.carimbos k where k.barbearia_id = b.id and k.criado > now() - interval '30 days'))
    order by b.criado desc) from public.barbearias b), '[]'::jsonb);
end $$;

-- ============================================================ PERMISSÕES

alter table public.programas enable row level security;
alter table public.carimbos enable row level security;
alter table public.resgates enable row level security;
revoke all on public.programas, public.carimbos, public.resgates from public, anon, authenticated;
grant all on public.programas, public.carimbos, public.resgates to service_role;

revoke all on function privado.programa(uuid), privado.saldo(uuid), privado.fidelidade_cliente(uuid), privado.carimbar()
  from public, anon, authenticated;
revoke all on function public.salvar_programa(boolean, int, text, int), public.resgatar_premio(uuid), public.fidelidade_programa(),
  public.autorizar_suporte(int), public.registrar_suporte(uuid, text) from public, anon, authenticated;
grant execute on function public.salvar_programa(boolean, int, text, int), public.resgatar_premio(uuid), public.fidelidade_programa(),
  public.autorizar_suporte(int), public.registrar_suporte(uuid, text) to authenticated;
-- As substituídas mantêm as permissões de antes (create or replace não muda o grant).
