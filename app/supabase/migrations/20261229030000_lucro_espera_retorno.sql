-- Melhorias pedidas pelo Raniere em 29/12/2026 ("as outras melhorias implante"):
-- 1. Comissão por profissional (só o dono define) e copiada no atendimento, para o histórico não mudar.
-- 2. Despesas da barbearia, para o Caixa mostrar "quanto sobrou".
-- 3. Perda com faltas no relatório.
-- 4. Clientes para chamar de volta (sem vir há 30, 45, 60 ou 90 dias). WhatsApp só de quem aceitou novidades (LGPD: é divulgação).
-- 5. Lista de espera para dia sem vaga. Apagada sozinha 2 dias depois do dia pedido.

-- ============================================================ 1. COMISSÃO
alter table public.barbeiros add column comissao_pct numeric(4, 1) check (comissao_pct between 0 and 100);
alter table public.agendamentos add column comissao_pct numeric(4, 1) check (comissao_pct between 0 and 100);

-- A tabela barbeiros pode ser editada por quem tem "configurar". A comissão, só pelo dono, pela função abaixo.
create function privado.trava_comissao() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.comissao_pct is distinct from old.comissao_pct and current_setting('app.comissao', true) is distinct from 'sim' then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger barbeiros_trava_comissao before update on public.barbeiros for each row execute function privado.trava_comissao();

create function privado.trava_comissao_nova() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.comissao_pct is not null and current_setting('app.comissao', true) is distinct from 'sim' then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger barbeiros_trava_comissao_nova before insert on public.barbeiros for each row execute function privado.trava_comissao_nova();

create function public.salvar_comissao(p_barbeiro uuid, p_pct numeric) returns numeric
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); v numeric := round(p_pct, 1); nome text;
begin
  if b is null or not privado.e_dono(b) then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_pct is not null and (p_pct < 0 or p_pct > 100) then raise exception 'dados_invalidos' using errcode = 'P0001'; end if;
  perform set_config('app.comissao', 'sim', true);
  update public.barbeiros set comissao_pct = v where id = p_barbeiro and barbearia_id = b returning barbeiros.nome into nome;
  perform set_config('app.comissao', 'nao', true);
  if nome is null then raise exception 'barbeiro_invalido' using errcode = 'P0001'; end if;
  perform privado.auditar(b, 'salvar_comissao', jsonb_build_object('barbeiro', nome, 'pct', v));
  return v;
end $$;

-- Ao marcar "atendido", guarda a porcentagem do momento. Ao desfazer, apaga.
create function privado.copia_comissao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'atendido' and old.status is distinct from 'atendido' then
    new.comissao_pct := (select comissao_pct from public.barbeiros where id = new.barbeiro_id);
  elsif new.status <> 'atendido' then
    new.comissao_pct := null;
  end if;
  return new;
end $$;
create trigger agendamentos_copia_comissao before update of status on public.agendamentos
  for each row execute function privado.copia_comissao();

-- ============================================================ 2. DESPESAS
create table public.despesas (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  dia date not null,
  descricao text not null check (length(btrim(descricao)) between 2 and 120),
  categoria text not null check (categoria in ('aluguel', 'contas', 'produtos', 'equipamento', 'marketing', 'impostos', 'outros')),
  valor numeric(10, 2) not null check (valor > 0 and valor < 1000000),
  criado timestamptz not null default now(),
  user_id uuid default auth.uid()
);
create index despesas_barbearia_dia_idx on public.despesas(barbearia_id, dia);
alter table public.despesas enable row level security;
revoke all on public.despesas from public, anon, authenticated;
grant all on public.despesas to service_role;

create function public.lista_despesas(p_de date, p_ate date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.pode(b, 'financeiro') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'dia', d.dia, 'descricao', d.descricao, 'categoria', d.categoria, 'valor', d.valor)
    order by d.dia desc, d.criado desc) from public.despesas d where d.barbearia_id = b and d.dia >= p_de and d.dia < p_ate), '[]');
end $$;

create function public.salvar_despesa(p_id uuid, p_dia date, p_descricao text, p_categoria text, p_valor numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); v uuid;
begin
  if b is null or not privado.pode(b, 'financeiro') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_dia is null or p_dia < current_date - 730 or p_dia > current_date + 366 or p_valor is null or p_valor <= 0 or p_valor >= 1000000
     or length(btrim(coalesce(p_descricao, ''))) not between 2 and 120
     or p_categoria not in ('aluguel', 'contas', 'produtos', 'equipamento', 'marketing', 'impostos', 'outros') then
    raise exception 'dados_invalidos' using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into public.despesas (barbearia_id, dia, descricao, categoria, valor) values (b, p_dia, btrim(p_descricao), p_categoria, round(p_valor, 2)) returning id into v;
  else
    update public.despesas set dia = p_dia, descricao = btrim(p_descricao), categoria = p_categoria, valor = round(p_valor, 2)
    where id = p_id and barbearia_id = b returning id into v;
    if v is null then raise exception 'dados_invalidos' using errcode = 'P0001'; end if;
  end if;
  return v;
end $$;

create function public.apagar_despesa(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.pode(b, 'financeiro') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  delete from public.despesas where id = p_id and barbearia_id = b;
  return found;
end $$;

-- ============================================================ 3. RELATÓRIO com comissão, despesas e faltas
create or replace function public.relatorio(p_de timestamptz, p_ate timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); fz text;
begin
  if b is null or not privado.pode(b, 'financeiro') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  select fuso into fz from public.barbearias where id = b;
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
      'perdido_faltas', coalesce((select sum(valor) from a where status = 'faltou'), 0),
      'cancelados', (select count(*) from a where status = 'cancelado'),
      'pelo_site', (select count(*) from a where origem = 'site'),
      'clientes_novos', (select count(*) from public.clientes c where c.barbearia_id = b and c.criado >= p_de and c.criado < p_ate),
      'clientes_voltaram', (select count(distinct cliente_id) from a where status = 'atendido' and exists (
          select 1 from public.agendamentos x where x.cliente_id = a.cliente_id and x.status = 'atendido' and lower(x.periodo) < p_de)),
      'despesas', coalesce((select sum(d.valor) from public.despesas d where d.barbearia_id = b
          and d.dia >= (p_de at time zone fz)::date and d.dia < (p_ate at time zone fz)::date), 0),
      'por_servico', coalesce((select jsonb_agg(x order by x.total desc) from (
          select servico_nome as nome, count(*) as qtd, sum(valor) as total from a where status = 'atendido' group by servico_nome) x), '[]'),
      -- Comissão: a porcentagem guardada no atendimento; atendimentos de antes desta versão usam a atual.
      'por_barbeiro', coalesce((select jsonb_agg(x order by x.total desc) from (
          select r.id, r.nome, r.comissao_pct, count(a.id) as qtd, coalesce(sum(a.valor), 0) as total,
            coalesce(round(sum(a.valor * coalesce(a.comissao_pct, r.comissao_pct, 0) / 100), 2), 0) as comissao
          from public.barbeiros r left join a on a.barbeiro_id = r.id and a.status = 'atendido'
          where r.barbearia_id = b group by r.id, r.nome, r.comissao_pct
          having count(a.id) > 0 or r.comissao_pct is not null) x), '[]'),
      'por_dia', coalesce((select jsonb_agg(x order by x.dia) from (
          select (ini at time zone fz)::date as dia, count(*) filter (where status = 'atendido') as qtd,
            coalesce(sum(valor) filter (where status = 'atendido'), 0) as total from a group by 1) x), '[]'),
      'por_hora', coalesce((select jsonb_agg(x order by x.hora) from (
          select extract(hour from ini at time zone fz)::int as hora, count(*) as qtd
          from a where status in ('atendido', 'marcado', 'confirmado') group by 1) x), '[]'))
  );
end $$;

-- ============================================================ 4. CHAMAR DE VOLTA
alter table public.clientes add column chamado_em timestamptz;

create function public.clientes_sumidos(p_dias int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); d int := case when p_dias in (30, 45, 60, 90) then p_dias else 30 end;
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.ultima desc) from (
    select c.id, c.nome, c.novidades, case when c.novidades then c.whatsapp end as whatsapp, c.chamado_em,
      max(lower(a.periodo)) as ultima, count(*) as visitas, round(avg(a.valor), 2) as gasto_medio,
      (array_agg(a.servico_nome order by lower(a.periodo) desc))[1] as servico
    from public.clientes c join public.agendamentos a on a.cliente_id = c.id and a.status = 'atendido'
    where c.barbearia_id = b and not c.anonimizado
      and not exists (select 1 from public.agendamentos f where f.cliente_id = c.id and f.status in ('marcado', 'confirmado') and lower(f.periodo) > now())
    group by c.id
    having max(lower(a.periodo)) < now() - make_interval(days => d)) x), '[]');
end $$;

create function public.marcar_chamado(p_cliente uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); c public.clientes;
begin
  if b is null or not privado.pode(b, 'clientes') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  select * into c from public.clientes where id = p_cliente and barbearia_id = b and not anonimizado;
  if c.id is null then raise exception 'cliente_nao_encontrado' using errcode = 'P0001'; end if;
  if not c.novidades then raise exception 'sem_aceite_novidades' using errcode = 'P0001'; end if;
  update public.clientes set chamado_em = now() where id = c.id;
  perform privado.auditar(b, 'chamar_de_volta', jsonb_build_object('cliente', c.id));
  return now();
end $$;

-- ============================================================ 5. LISTA DE ESPERA
create table public.espera (
  id uuid primary key default gen_random_uuid(),
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  dia date not null,
  servico_id uuid,
  servico text not null,
  periodo text not null default 'qualquer' check (periodo in ('manha', 'tarde', 'noite', 'qualquer')),
  nome text not null check (length(btrim(nome)) between 2 and 80),
  whatsapp text not null check (whatsapp ~ '^[0-9]{12,13}$'),
  status text not null default 'esperando' check (status in ('esperando', 'avisado', 'removido')),
  criado timestamptz not null default now(),
  foreign key (barbearia_id, servico_id) references public.servicos(barbearia_id, id) on delete set null (servico_id)
);
create index espera_barbearia_dia_idx on public.espera(barbearia_id, dia);
create index espera_whatsapp_idx on public.espera(whatsapp, dia);
alter table public.espera enable row level security;
revoke all on public.espera from public, anon, authenticated;
grant all on public.espera to service_role;

create function public.entrar_espera(p_slug text, p_dia date, p_servico uuid, p_periodo text, p_nome text, p_whatsapp text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare br public.barbearias; s public.servicos; w text := privado.whatsapp_br(p_whatsapp); hoje date; ja public.espera; pos int;
begin
  select * into br from public.barbearias where slug = lower(p_slug) and ativa and aberta;
  if br.id is null then raise exception 'barbearia_indisponivel' using errcode = 'P0001'; end if;
  hoje := (now() at time zone br.fuso)::date;
  if length(btrim(coalesce(p_nome, ''))) not between 2 and 80 then raise exception 'nome_invalido' using errcode = 'P0001'; end if;
  if w is null then raise exception 'whatsapp_invalido' using errcode = 'P0001'; end if;
  select * into s from public.servicos where id = p_servico and barbearia_id = br.id and ativo;
  if s.id is null then raise exception 'servico_indisponivel' using errcode = 'P0001'; end if;
  if p_dia is null or p_dia < hoje or p_dia > hoje + br.dias_a_frente then raise exception 'dados_invalidos' using errcode = 'P0001'; end if;
  -- Limites contra abuso: 3 pedidos ativos por número e 20 por minuto por barbearia.
  if (select count(*) from public.espera where whatsapp = w and dia >= hoje and status = 'esperando') >= 3
     or (select count(*) from public.espera where barbearia_id = br.id and criado > now() - interval '1 minute') >= 20 then
    raise exception 'muitos_agendamentos' using errcode = 'P0001';
  end if;
  select * into ja from public.espera where barbearia_id = br.id and whatsapp = w and dia = p_dia and status = 'esperando';
  if ja.id is null then
    insert into public.espera (barbearia_id, dia, servico_id, servico, periodo, nome, whatsapp)
    values (br.id, p_dia, s.id, s.nome, case when p_periodo in ('manha', 'tarde', 'noite') then p_periodo else 'qualquer' end, btrim(p_nome), w)
    returning * into ja;
  end if;
  select count(*) into pos from public.espera where barbearia_id = br.id and dia = p_dia and status = 'esperando' and criado <= ja.criado;
  insert into privado.registros_acesso (barbearia_id, acao, ip) values (br.id, 'entrar_espera', nullif(privado.ip(), ''));
  return jsonb_build_object('ok', true, 'posicao', pos);
end $$;

create function public.lista_espera(p_dia date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'servico', e.servico, 'periodo', e.periodo, 'nome', e.nome,
      'whatsapp', e.whatsapp, 'status', e.status, 'criado', e.criado) order by e.criado)
    from public.espera e where e.barbearia_id = b and e.dia = p_dia and e.status <> 'removido'), '[]');
end $$;

create function public.mudar_espera(p_id uuid, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_status not in ('esperando', 'avisado', 'removido') then raise exception 'status_invalido' using errcode = 'P0001'; end if;
  update public.espera set status = p_status where id = p_id and barbearia_id = b;
  if not found then raise exception 'dados_invalidos' using errcode = 'P0001'; end if;
  return true;
end $$;

-- Limpeza diária: lista de espera some 2 dias depois do dia pedido (minimização, LGPD art. 15).
create or replace function privado.limpeza() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from privado.registros_acesso where criado < now() - interval '6 months';
  delete from public.espera where dia < current_date - 2;
  update public.clientes c set nome = 'Cliente anonimizado', whatsapp = null, email = null, anotacao = null,
    novidades = false, anonimizado = true, chamado_em = null
  from public.barbearias b
  where b.id = c.barbearia_id and not c.anonimizado
    and greatest(c.criado, coalesce((select max(upper(a.periodo)) from public.agendamentos a where a.cliente_id = c.id), c.criado))
        < now() - make_interval(months => b.reter_meses);
end $$;

-- ============================================================ PERMISSÕES
revoke all on function privado.trava_comissao(), privado.trava_comissao_nova(), privado.copia_comissao() from public, anon, authenticated;
revoke all on function public.salvar_comissao(uuid, numeric), public.lista_despesas(date, date), public.salvar_despesa(uuid, date, text, text, numeric),
  public.apagar_despesa(uuid), public.clientes_sumidos(int), public.marcar_chamado(uuid), public.lista_espera(date), public.mudar_espera(uuid, text),
  public.entrar_espera(text, date, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.salvar_comissao(uuid, numeric), public.lista_despesas(date, date), public.salvar_despesa(uuid, date, text, text, numeric),
  public.apagar_despesa(uuid), public.clientes_sumidos(int), public.marcar_chamado(uuid), public.lista_espera(date), public.mudar_espera(uuid, text)
  to authenticated;
grant execute on function public.entrar_espera(text, date, uuid, text, text, text) to anon, authenticated;
