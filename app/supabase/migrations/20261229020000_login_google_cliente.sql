-- Login do cliente com o Google (opcional; o agendamento sem login continua).
-- O Google entrega nome e e-mail verificados. O WhatsApp o cliente informa uma vez, porque o login básico não traz telefone.
-- Cada barbearia continua dona dos próprios clientes: a conta Google é ligada a um cadastro POR barbearia,
-- e uma barbearia nunca vê a ligação com outra.

create table public.contas_cliente (
  user_id uuid not null references auth.users(id) on delete cascade,
  barbearia_id uuid not null references public.barbearias(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  criado timestamptz not null default now(),
  primary key (user_id, barbearia_id),
  unique (cliente_id)
);
alter table public.contas_cliente enable row level security;
revoke all on public.contas_cliente from public, anon, authenticated;
grant all on public.contas_cliente to service_role;

-- E-mail verificado do login (vem do Auth, não do que o navegador manda).
create function privado.email_login() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
$$;

create function privado.cliente_logado(b uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select k.cliente_id from public.contas_cliente k join public.clientes c on c.id = k.cliente_id and not c.anonimizado
  where k.user_id = (select auth.uid()) and k.barbearia_id = b;
$$;

-- O que o app mostra para o cliente logado nesta barbearia. Só os dados dele, só desta barbearia.
create function public.minha_conta(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.barbearias; c public.clientes;
begin
  if (select auth.uid()) is null then raise exception 'sem_login' using errcode = '42501'; end if;
  select * into b from public.barbearias where slug = lower(p_slug) and ativa;
  if b.id is null then raise exception 'barbearia_indisponivel' using errcode = 'P0001'; end if;
  select * into c from public.clientes where id = privado.cliente_logado(b.id);
  return jsonb_build_object(
    'email', privado.email_login(),
    'vinculado', c.id is not null,
    'cliente', case when c.id is not null then jsonb_build_object('nome', c.nome, 'whatsapp', c.whatsapp, 'email', c.email, 'novidades', c.novidades) end,
    'fidelidade', case when c.id is not null then privado.fidelidade_cliente(c.id) end,
    'horarios', case when c.id is not null then coalesce((select jsonb_agg(jsonb_build_object('codigo', a.codigo, 'inicio', lower(a.periodo),
        'servico', a.servico_nome, 'status', a.status) order by lower(a.periodo) desc)
      from public.agendamentos a where a.cliente_id = c.id and lower(a.periodo) > now() - interval '180 days'), '[]'::jsonb) end);
end $$;

-- Primeira vez nesta barbearia: liga a conta Google a um cadastro, com o WhatsApp que a pessoa informou.
-- Se já existe cadastro com esse WhatsApp e ele é de outra pessoa (outro e-mail ou outra conta), não liga:
-- isso evita que alguém veja o histórico de outra pessoa só sabendo o número.
create function public.vincular_conta(p_slug text, p_nome text, p_whatsapp text,
  p_novidades boolean default false, p_texto_novidades text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b public.barbearias; c public.clientes;
  v_email text := privado.email_login();
  v_whats text := privado.whatsapp_br(p_whatsapp);
  v_nome text := left(regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g'), 80);
begin
  if (select auth.uid()) is null or v_email is null then raise exception 'sem_login' using errcode = '42501'; end if;
  if exists (select 1 from public.membros where user_id = (select auth.uid())) then raise exception 'conta_da_equipe' using errcode = 'P0001'; end if;
  select * into b from public.barbearias where slug = lower(p_slug) and ativa;
  if b.id is null then raise exception 'barbearia_indisponivel' using errcode = 'P0001'; end if;
  if privado.cliente_logado(b.id) is not null then return public.minha_conta(p_slug); end if;
  if length(v_nome) < 2 then raise exception 'nome_invalido' using errcode = 'P0001'; end if;
  if v_whats is null then raise exception 'whatsapp_invalido' using errcode = 'P0001'; end if;
  if p_novidades and length(btrim(coalesce(p_texto_novidades, ''))) < 10 then raise exception 'texto_consentimento_faltando' using errcode = 'P0001'; end if;

  select * into c from public.clientes where barbearia_id = b.id and whatsapp = v_whats;
  if c.id is not null then
    if exists (select 1 from public.contas_cliente where cliente_id = c.id)
       or (c.email is not null and lower(c.email) <> v_email) then
      raise exception 'whatsapp_em_outra_conta' using errcode = 'P0001';
    end if;
    update public.clientes set email = v_email, anonimizado = false where id = c.id;
  else
    insert into public.clientes (barbearia_id, nome, whatsapp, email) values (b.id, v_nome, v_whats, v_email) returning * into c;
  end if;
  insert into public.contas_cliente (user_id, barbearia_id, cliente_id) values ((select auth.uid()), b.id, c.id);

  if p_novidades and not c.novidades then
    update public.clientes set novidades = true where id = c.id;
    insert into public.consentimentos (barbearia_id, cliente_id, evento, texto, canal)
    values (b.id, c.id, 'concedido', left(p_texto_novidades, 500), 'site');
  end if;
  insert into privado.registros_acesso (barbearia_id, acao, ip) values (b.id, 'vincular_conta', nullif(privado.ip(), ''));
  return public.minha_conta(p_slug);
end $$;

-- Desligar o login desta barbearia (o cadastro e o histórico continuam com a barbearia; para apagar, o pedido é à barbearia).
create function public.desvincular_conta(p_slug text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sem_login' using errcode = '42501'; end if;
  delete from public.contas_cliente k using public.barbearias b
  where k.barbearia_id = b.id and b.slug = lower(p_slug) and k.user_id = (select auth.uid());
  return found;
end $$;

-- Apagar a conta de login inteira (todas as barbearias). Só para quem não é da equipe.
create function public.apagar_minha_conta() returns boolean
language plpgsql security definer set search_path = '' as $$
declare u uuid := (select auth.uid());
begin
  if u is null then raise exception 'sem_login' using errcode = '42501'; end if;
  if exists (select 1 from public.membros where user_id = u) or exists (select 1 from public.administradores where user_id = u) then
    raise exception 'conta_da_equipe' using errcode = 'P0001';
  end if;
  delete from public.contas_cliente where user_id = u;
  delete from auth.users where id = u;
  return true;
end $$;

revoke all on function privado.email_login(), privado.cliente_logado(uuid) from public, anon, authenticated;
revoke all on function public.minha_conta(text), public.vincular_conta(text, text, text, boolean, text),
  public.desvincular_conta(text), public.apagar_minha_conta() from public, anon, authenticated;
grant execute on function public.minha_conta(text), public.vincular_conta(text, text, text, boolean, text),
  public.desvincular_conta(text), public.apagar_minha_conta() to authenticated;

-- Equipe não usa a conta de cliente; e conta de cliente (Google) não entra na central: meu_acesso já devolve membro nulo.
