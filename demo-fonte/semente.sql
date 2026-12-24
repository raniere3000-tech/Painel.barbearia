-- Dados fictícios da demonstração. Roda uma vez, como dono do banco, logo depois da migração.
do $$
declare
  adm uuid := '00000000-0000-4000-8000-000000000001';
  dono uuid := '00000000-0000-4000-8000-000000000002';
  barb uuid := '00000000-0000-4000-8000-000000000003';
  b uuid; r1 uuid; r2 uuid; s record; c uuid; i int; j int; d date; ini timestamptz; hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  nomes text[] := array['Carlos Souza','Pedro Lima','Marcos Alves','Bruno Costa','Felipe Rocha','Diego Martins','André Silva','Gustavo Reis','Rodrigo Nunes','Thiago Melo','Vinícius Dias','Leonardo Pires'];
  horas int[] := array[9,10,11,14,15,16,17,18];
begin
  insert into auth.users(id, email) values (adm, 'admin@demo.com'), (dono, 'dono@demo.com'), (barb, 'lucas@demo.com');
  insert into public.administradores(user_id) values (adm);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  b := public.criar_barbearia(p_slug => 'exemplo', p_nome => 'Barbearia Exemplo', p_whatsapp => '22999990000');
  update public.barbearias set endereco = 'Rua Exemplo, 100, Centro', cidade = 'Cidade Exemplo', razao_social = 'Barbearia Exemplo LTDA',
    documento = '00.000.000/0001-00', canal_privacidade = 'privacidade@exemplo.com' where id = b;
  select id into r1 from public.barbeiros where barbearia_id = b limit 1;
  update public.barbeiros set nome = 'Rafael' where id = r1;
  insert into public.barbeiros(barbearia_id, nome, ordem) values (b, 'Lucas', 2) returning id into r2;
  insert into public.horarios(barbearia_id, barbeiro_id, dia_semana, inicio, fim)
    select barbearia_id, r2, dia_semana, inicio, fim from public.horarios where barbeiro_id = r1;
  insert into public.membros(user_id, barbearia_id, papel, nome, email) values (dono, b, 'dono', 'Thiago', 'dono@demo.com');
  insert into public.membros(user_id, barbearia_id, papel, barbeiro_id, nome, email) values (barb, b, 'barbeiro', r2, 'Lucas', 'lucas@demo.com');
  for i in 1..array_length(nomes, 1) loop
    insert into public.clientes(barbearia_id, nome, whatsapp, novidades)
      values (b, nomes[i], '552299' || lpad((1000000 + i * 7919)::text, 7, '0'), i % 3 = 0);
  end loop;
  -- Últimos 20 dias: atendimentos, algumas faltas. Próximos 3 dias: horários marcados.
  for i in -20..3 loop
    d := hoje + i;
    continue when extract(dow from d) in (0, 1);
    for j in 1..array_length(horas, 1) loop
      continue when (i * 7 + j * 3) % 5 in (0, 1);
      continue when i = 0 and horas[j] < extract(hour from now() at time zone 'America/Sao_Paulo') + 1 and (i * 3 + j) % 2 = 0;
      select * into s from public.servicos where barbearia_id = b order by md5(id::text || i::text || j::text) limit 1;
      select id into c from public.clientes where barbearia_id = b order by md5(id::text || j::text || i::text) limit 1;
      ini := (d + make_time(horas[j], 0, 0)) at time zone 'America/Sao_Paulo';
      insert into public.agendamentos(barbearia_id, barbeiro_id, servico_id, cliente_id, periodo, servico_nome, valor, status, origem, criado)
      values (b, case when j % 2 = 0 then r1 else r2 end, s.id, c, tstzrange(ini, ini + make_interval(mins => s.duracao_min)), s.nome, s.preco,
        case when ini > now() then (case when j % 3 = 0 then 'confirmado' else 'marcado' end)
             when (i + j) % 11 = 0 then 'faltou' else 'atendido' end,
        case when j % 3 = 0 then 'painel' else 'site' end, least(ini, now()) - interval '2 days');
    end loop;
  end loop;
  update public.clientes cl set ultima_visita = (select max(upper(periodo)) from public.agendamentos a where a.cliente_id = cl.id and a.status = 'atendido') where barbearia_id = b;
end $$;
