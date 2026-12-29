-- Sinal por Pix (pedido do Raniere em 29/12/2026): o horário só fica confirmado depois que o dono confere o Pix.
-- O Pix vai direto para a chave do dono (BR Code estático gerado no app). O sistema não recebe nem guarda dinheiro.
-- Fluxo: cliente marca -> sinal "pendente" com prazo -> cliente toca "Já fiz o Pix" ("informado") -> dono confere no
-- extrato e toca "Recebi" (horário "confirmado") ou "Não recebi" (cancelado). Pendente sem aviso no prazo: liberado sozinho.

-- ============================================================ CONFIGURAÇÃO (só o dono)
alter table public.barbearias
  add column sinal_pct int check (sinal_pct between 10 and 100),            -- null = sem sinal
  add column sinal_prazo_min int not null default 30 check (sinal_prazo_min between 10 and 240),
  add column pix_chave text check (length(pix_chave) between 5 and 77),
  add column pix_titular text check (length(pix_titular) between 2 and 25),
  add column pix_cidade text check (length(pix_cidade) between 2 and 15);

create function privado.trava_sinal() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.sinal_pct, new.sinal_prazo_min, new.pix_chave, new.pix_titular, new.pix_cidade)
     is distinct from (old.sinal_pct, old.sinal_prazo_min, old.pix_chave, old.pix_titular, old.pix_cidade)
     and current_setting('app.sinal', true) is distinct from 'sim' then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger barbearias_trava_sinal before update on public.barbearias for each row execute function privado.trava_sinal();

create function public.salvar_sinal(p_pct int, p_prazo_min int, p_chave text, p_titular text, p_cidade text) returns int
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia();
begin
  if b is null or not privado.e_dono(b) then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if p_pct is not null and (p_pct not between 10 and 100 or p_prazo_min not between 10 and 240
     or length(btrim(coalesce(p_chave, ''))) not between 5 and 77 or length(btrim(coalesce(p_titular, ''))) not between 2 and 25
     or length(btrim(coalesce(p_cidade, ''))) not between 2 and 15) then
    raise exception 'dados_invalidos' using errcode = 'P0001';
  end if;
  perform set_config('app.sinal', 'sim', true);
  if p_pct is null then
    update public.barbearias set sinal_pct = null where id = b;
  else
    update public.barbearias set sinal_pct = p_pct, sinal_prazo_min = p_prazo_min, pix_chave = btrim(p_chave),
      pix_titular = btrim(p_titular), pix_cidade = btrim(p_cidade) where id = b;
  end if;
  perform set_config('app.sinal', 'nao', true);
  perform privado.auditar(b, 'salvar_sinal', jsonb_build_object('pct', p_pct, 'prazo_min', p_prazo_min));
  return p_pct;
end $$;

-- ============================================================ SINAL NO AGENDAMENTO
alter table public.agendamentos
  add column sinal_valor numeric(10, 2) check (sinal_valor > 0),
  add column sinal_status text check (sinal_status in ('pendente', 'informado', 'pago', 'nao_pago', 'devolvido', 'retido')),
  add column sinal_expira timestamptz,
  add column sinal_informado_em timestamptz,
  add column sinal_regra jsonb,        -- regra mostrada e aceita (caixa "Li e concordo" no app), guardada como prova
  add column sinal_aceite_em timestamptz;

-- Pendente com prazo vencido não segura a vaga.
create function privado.sinal_vencido(st text, expira timestamptz) returns boolean
language sql stable set search_path = '' as $$ select st = 'pendente' and expira < now(); $$;

-- Ao inserir pelo app: calcula o sinal e libera horários cujo Pix venceu no mesmo profissional.
create function privado.aplica_sinal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.barbearias;
begin
  update public.agendamentos set status = 'cancelado', cancelado_por = 'barbearia', sinal_status = 'nao_pago'
  where barbeiro_id = new.barbeiro_id and status = 'marcado' and privado.sinal_vencido(sinal_status, sinal_expira)
    and periodo && new.periodo;
  if new.origem = 'site' and new.valor > 0 then
    select * into b from public.barbearias where id = new.barbearia_id;
    if b.sinal_pct is not null and b.pix_chave is not null then
      new.sinal_valor := round(new.valor * b.sinal_pct / 100.0, 2);
      new.sinal_status := 'pendente';
      new.sinal_expira := least(now() + make_interval(mins => b.sinal_prazo_min), lower(new.periodo));
      new.sinal_regra := jsonb_build_object('pct', b.sinal_pct, 'prazo_min', b.sinal_prazo_min, 'cancelar_ate_min', b.cancelar_ate_min,
        'titular', b.pix_titular, 'documento', b.documento, 'texto', 'revisao-juridica-2026-12-29');
      new.sinal_aceite_em := now();
    end if;
  end if;
  return new;
end $$;
create trigger agendamentos_aplica_sinal before insert on public.agendamentos for each row execute function privado.aplica_sinal();

-- O que o pg_cron roda a cada 5 minutos.
create function privado.expira_sinais() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.agendamentos set status = 'cancelado', cancelado_por = 'barbearia', sinal_status = 'nao_pago'
  where status = 'marcado' and sinal_status = 'pendente' and sinal_expira < now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Cliente avisa que pagou (pelo link secreto do horário). Não prova nada: quem confirma é o dono.
create function public.informar_pix(p_codigo text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_codigo !~ '^[0-9a-f]{36}$' then return false; end if;
  update public.agendamentos set sinal_status = 'informado', sinal_informado_em = now()
  where codigo = p_codigo and status = 'marcado' and sinal_status = 'pendente' and sinal_expira >= now();
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Dono ou barbeiro do horário confere o extrato.
create function public.conferir_sinal(p_id uuid, p_recebido boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m public.membros := privado.membro(); a public.agendamentos;
begin
  select * into a from public.agendamentos where id = p_id and barbearia_id = m.barbearia_id;
  if a.id is null or not (privado.pode(m.barbearia_id, 'agenda_todos') or a.barbeiro_id = m.barbeiro_id) then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  if a.status <> 'marcado' or a.sinal_status not in ('pendente', 'informado') then raise exception 'status_invalido' using errcode = 'P0001'; end if;
  if p_recebido then
    update public.agendamentos set sinal_status = 'pago', status = 'confirmado' where id = a.id;
  else
    update public.agendamentos set sinal_status = 'nao_pago', status = 'cancelado', cancelado_por = 'barbearia' where id = a.id;
  end if;
  perform privado.auditar(a.barbearia_id, 'conferir_sinal', jsonb_build_object('agendamento', a.id, 'recebido', p_recebido));
  return true;
end $$;

-- Depois de cancelamento ou falta com sinal pago: anotar se devolveu ou ficou (conforme a regra mostrada ao cliente).
create function public.fechar_sinal(p_id uuid, p_destino text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b uuid := privado.minha_barbearia(); a public.agendamentos;
begin
  if b is null or not privado.pode(b, 'financeiro') then raise exception 'sem_permissao' using errcode = '42501'; end if;
  select * into a from public.agendamentos where id = p_id and barbearia_id = b;
  if a.id is null or a.sinal_status <> 'pago' or a.status not in ('cancelado', 'faltou') or p_destino not in ('devolvido', 'retido') then
    raise exception 'status_invalido' using errcode = 'P0001';
  end if;
  update public.agendamentos set sinal_status = p_destino where id = a.id;
  perform privado.auditar(b, 'fechar_sinal', jsonb_build_object('agendamento', a.id, 'destino', p_destino));
  return true;
end $$;

-- ============================================================ FUNÇÕES QUE MUDAM PARA MOSTRAR O SINAL
-- Horários livres: igual à versão inicial, mais "pendente vencido não ocupa".
create or replace function privado.livres(p_barbearia uuid, p_servico uuid, p_barbeiro uuid, p_dia date)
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
        and not privado.sinal_vencido(a.sinal_status, a.sinal_expira)
        and a.periodo && tstzrange(c.ini, c.ini + make_interval(mins => c.dur)))
    and not exists (
      select 1 from public.bloqueios k
      where k.barbearia_id = p_barbearia and (k.barbeiro_id is null or k.barbeiro_id = c.barbeiro_id)
        and k.periodo && tstzrange(c.ini, c.ini + make_interval(mins => c.dur)))
  order by c.ini, c.barbeiro_id;
$$;

-- Página pública: a regra do sinal aparece ANTES de marcar (CDC art. 6º, III: informação clara).
create or replace function public.pagina_barbearia(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'nome', b.nome, 'slug', b.slug, 'whatsapp', b.whatsapp, 'endereco', b.endereco, 'cidade', b.cidade,
    'instagram', b.instagram, 'razao_social', b.razao_social, 'documento', b.documento,
    'canal_privacidade', b.canal_privacidade, 'aberta', b.aberta, 'dias_a_frente', b.dias_a_frente,
    'cancelar_ate_min', b.cancelar_ate_min, 'fuso', b.fuso,
    'fidelidade', case when (privado.programa(b.id)->>'ativo')::boolean then privado.programa(b.id) end,
    'sinal', case when b.sinal_pct is not null and b.pix_chave is not null
      then jsonb_build_object('pct', b.sinal_pct, 'prazo_min', b.sinal_prazo_min, 'titular', b.pix_titular, 'documento', b.documento) end,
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

-- Link do cliente: mostra o sinal e a chave Pix só enquanto o horário espera o pagamento.
create or replace function public.ver_agendamento(p_codigo text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'inicio', lower(a.periodo), 'fim', upper(a.periodo), 'servico', a.servico_nome, 'valor', a.valor,
    'status', case when a.status = 'marcado' and privado.sinal_vencido(a.sinal_status, a.sinal_expira) then 'cancelado' else a.status end,
    'barbeiro', r.nome, 'cliente', c.nome, 'novidades', coalesce(c.novidades, false),
    'fidelidade', privado.fidelidade_cliente(c.id),
    'barbearia', jsonb_build_object('nome', b.nome, 'slug', b.slug, 'whatsapp', b.whatsapp, 'endereco', b.endereco,
      'cancelar_ate_min', b.cancelar_ate_min, 'fuso', b.fuso, 'canal_privacidade', b.canal_privacidade),
    'pode_cancelar', a.status in ('marcado', 'confirmado') and not privado.sinal_vencido(a.sinal_status, a.sinal_expira)
      and lower(a.periodo) - make_interval(mins => b.cancelar_ate_min) > now(),
    'sinal', case when a.sinal_status is not null then jsonb_build_object(
      'valor', a.sinal_valor,
      'status', case when privado.sinal_vencido(a.sinal_status, a.sinal_expira) then 'nao_pago' else a.sinal_status end,
      'expira', a.sinal_expira, 'regra', a.sinal_regra,
      'pix_chave', case when a.sinal_status = 'pendente' and a.sinal_expira >= now() then b.pix_chave end,
      'pix_titular', case when a.sinal_status = 'pendente' and a.sinal_expira >= now() then b.pix_titular end,
      'pix_cidade', case when a.sinal_status = 'pendente' and a.sinal_expira >= now() then b.pix_cidade end) end)
  from public.agendamentos a
  join public.barbearias b on b.id = a.barbearia_id
  join public.barbeiros r on r.id = a.barbeiro_id
  left join public.clientes c on c.id = a.cliente_id
  where p_codigo ~ '^[0-9a-f]{36}$' and a.codigo = p_codigo
    and lower(a.periodo) > now() - interval '30 days';
$$;

-- Agenda do painel: mais os campos do sinal.
create or replace function public.agenda(p_de timestamptz, p_ate timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (select * from privado.membro())
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'inicio', lower(a.periodo), 'fim', upper(a.periodo), 'barbeiro_id', a.barbeiro_id,
    'servico_id', a.servico_id, 'servico', a.servico_nome, 'valor', a.valor, 'status', a.status,
    'cancelado_por', a.cancelado_por, 'origem', a.origem, 'observacao', a.observacao,
    'cliente_id', a.cliente_id, 'cliente', c.nome, 'novo', c.criado > lower(a.periodo) - interval '1 day',
    'whatsapp', case when privado.pode(a.barbearia_id, 'clientes') or m.barbeiro_id = a.barbeiro_id
                     then c.whatsapp else privado.mascara_whatsapp(c.whatsapp) end,
    'sinal_valor', a.sinal_valor, 'sinal_status', a.sinal_status, 'sinal_expira', a.sinal_expira
  ) order by lower(a.periodo)), '[]'::jsonb)
  from m
  join public.agendamentos a on a.barbearia_id = m.barbearia_id
  left join public.clientes c on c.id = a.cliente_id
  where a.periodo && tstzrange(p_de, p_ate)
    and p_ate - p_de <= interval '45 days'
    and (privado.pode(m.barbearia_id, 'agenda_todos') or a.barbeiro_id = m.barbeiro_id);
$$;

-- ============================================================ TAREFAS AGENDADAS (pg_cron)
-- Também liga a limpeza diária da LGPD, que existia mas não estava agendada.
create extension if not exists pg_cron;
select cron.schedule('expira-sinais', '*/5 * * * *', 'select privado.expira_sinais()');
select cron.schedule('limpeza-lgpd', '15 6 * * *', 'select privado.limpeza()'); -- 03:15 em Brasília

-- ============================================================ PERMISSÕES
revoke all on function privado.trava_sinal(), privado.aplica_sinal(), privado.expira_sinais() from public, anon, authenticated;
revoke all on function public.salvar_sinal(int, int, text, text, text), public.informar_pix(text), public.conferir_sinal(uuid, boolean),
  public.fechar_sinal(uuid, text) from public, anon, authenticated;
grant execute on function public.salvar_sinal(int, int, text, text, text), public.conferir_sinal(uuid, boolean), public.fechar_sinal(uuid, text) to authenticated;
grant execute on function public.informar_pix(text) to anon, authenticated;
