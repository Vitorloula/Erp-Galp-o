// Testa as migrações de supabase/migrations num PostgreSQL embutido (PGlite),
// simulando o ambiente do Supabase (roles anon/authenticated, auth.uid(), auth.jwt()).
// Uso: npm run test:sql
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'

const PASTA = new URL('../supabase/migrations/', import.meta.url)
const migracoes = readdirSync(PASTA).filter(f => /^\d{14}_.+\.sql$/.test(f)).sort()

// Mesmo ambiente simulado usado pelo servidor local (roles, auth.users, auth.uid(), auth.jwt()).
const AMBIENTE_SUPABASE = readFileSync(new URL('../servidor-local/ambiente-supabase.sql', import.meta.url), 'utf8')

const db = new PGlite()
let ok = 0
let falhas = 0
const emails = new Map()

const passou = nome => { ok++; console.log('  ✓ ' + nome) }
const falhou = (nome, det) => { falhas++; console.log('  ✗ ' + nome + (det ? ' -> ' + det : '')) }
const secao = titulo => console.log('\n' + titulo)
const confere = (cond, nome, det) => (cond ? passou(nome) : falhou(nome, det))
const um = async (sql, params) => (await db.query(sql, params)).rows[0]

async function comoUsuario(uid, fn) {
  await db.exec('reset role')
  const claims = uid ? JSON.stringify({ sub: uid, email: emails.get(uid), role: 'authenticated' }) : ''
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [uid ?? '', claims])
  await db.exec(uid ? 'set role authenticated' : 'set role anon')
  try { return await fn() } finally { await db.exec('reset role') }
}

async function esperaErro(nome, fn, trecho) {
  try {
    await fn()
    falhou(nome, 'deveria ter falhado')
  } catch (e) {
    if (trecho && !(trecho instanceof RegExp ? trecho.test(e.message) : e.message.includes(trecho))) falhou(nome, 'erro inesperado: ' + e.message)
    else passou(`${nome}  [${e.message.split('\n')[0].slice(0, 90)}]`)
  }
}

/** UPDATE/DELETE que não pode afetar nada: aceita 0 linhas ou permissão negada. */
async function semEfeito(nome, fn) {
  try {
    const r = await fn()
    confere(r.affectedRows === 0, nome, `${r.affectedRows} linha(s) afetada(s)`)
  } catch (e) {
    if (/permission denied|row-level security/.test(e.message)) passou(nome + '  [negado]')
    else falhou(nome, 'erro inesperado: ' + e.message)
  }
}

async function criarUsuario(email, nome) {
  const id = (await um(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, JSON.stringify({ nome })])).id
  emails.set(id, email)
  return id
}

/** Mesma troca de papel/claims de comoUsuario, para um banco PGlite separado (teste de upgrade). */
async function comoUsuarioEm(dbAlvo, uid, fn) {
  await dbAlvo.exec('reset role')
  const claims = uid ? JSON.stringify({ sub: uid, email: emails.get(uid), role: 'authenticated' }) : ''
  await dbAlvo.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [uid ?? '', claims])
  await dbAlvo.exec(uid ? 'set role authenticated' : 'set role anon')
  try { return await fn() } finally { await dbAlvo.exec('reset role') }
}

// ======================================================================
console.log('Criando ambiente Supabase simulado...')
await db.exec(AMBIENTE_SUPABASE)
for (const m of migracoes) {
  await db.exec(readFileSync(new URL(m, PASTA), 'utf8'))
  passou(`migração ${m}`)
}

// ----------------------------------------------------------------------
secao('Estrutura (metatestes — falham se alguém criar tabela sem proteção):')
{
  const tabelas = (await db.query(`select c.relname as nome, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' order by 1`)).rows
  const semRls = tabelas.filter(t => !t.rls).map(t => t.nome)
  confere(semRls.length === 0, `todas as ${tabelas.length} tabelas têm RLS ligado`, semRls.join(', '))

  const sistema = ['perfis', 'planos', 'plataforma_admins', 'empresas', 'admin_auditoria', 'admin_incidentes', 'admin_incidente_acoes', 'admin_inspecoes', 'admin_incidente_analises']
  const comEmpresa = new Set((await db.query(`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'empresa_id'`)).rows.map(r => r.table_name))
  const semEmpresa = tabelas.map(t => t.nome).filter(t => !sistema.includes(t) && !comEmpresa.has(t))
  confere(semEmpresa.length === 0, 'toda tabela de negócio tem empresa_id', semEmpresa.join(', '))

  const politicas = (await db.query(`select tablename, policyname, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr from pg_policies where schemaname = 'public'`)).rows
  const diretas = politicas.filter(p => [...p.expr.matchAll(/(\(?\s*SELECT\s+)?\b(auth|app)\.\w+\(/gi)].some(m => !m[1])).map(p => `${p.tablename}.${p.policyname}`)
  confere(diretas.length === 0, `as ${politicas.length} políticas chamam funções via (select …) (avaliadas uma vez por consulta)`, diretas.join(', '))

  const anonLe = (await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v') and has_table_privilege('anon', c.oid, 'select')`)).rows.map(r => r.relname)
  confere(anonLe.length === 0, 'visitante sem login não tem acesso a nenhuma tabela ou visão', anonLe.join(', '))

  // Única exceção: ver o convite antes de criar a conta (só com o token em mãos).
  const anonExec = (await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute')`)).rows.map(r => r.proname)
  confere(anonExec.join() === 'ver_convite', 'visitante sem login só executa ver_convite', anonExec.join(', '))
}

// ----------------------------------------------------------------------
secao('Cadastro e criação de empresas:')
const donoA = await criarUsuario('ana@galpao.test', 'Ana Dona')
const donoB = await criarUsuario('bruno@mercado.test', 'Bruno Dono')
const estoquista = await criarUsuario('edu@galpao.test', 'Edu Estoque')
const caixa = await criarUsuario('carla@galpao.test', 'Carla Caixa')
const gerente = await criarUsuario('gil@galpao.test', 'Gil Gerente')
const lojista1 = await criarUsuario('lia@galpao.test', 'Lia Loja 1')
const intruso = await criarUsuario('ivo@outro.test', 'Ivo Intruso')

await comoUsuario(donoA, async () => {
  confere((await um('select count(*)::int as n from public.empresas')).n === 0, 'conta nova não enxerga nenhuma empresa')
})
const empA = await comoUsuario(donoA, async () => (await um(`select public.criar_empresa('Galpão Agro', 'galpao') as id`)).id)
const empB = await comoUsuario(donoB, async () => (await um(`select public.criar_empresa('Mercadinho Bom Preço', 'mercadinho', 'Matriz') as id`)).id)
let lojaA1, lojaB1
await comoUsuario(donoA, async () => {
  const e = await um('select e.segmento, a.plano_id, a.status, a.trial_ate > now() + interval \'13 days\' as trial_ok from public.empresas e join public.assinaturas a on a.empresa_id = e.id')
  confere(e.segmento === 'galpao' && e.plano_id === 'teste' && e.status === 'trial' && e.trial_ok, 'criar_empresa: empresa + teste grátis de 14 dias', JSON.stringify(e))
  lojaA1 = (await um('select id from public.lojas')).id
  confere(!!lojaA1, 'criar_empresa: loja principal criada')
  const m = await um('select papel from public.membros where usuario_id = $1', [donoA])
  confere(m?.papel === 'dono', 'criar_empresa: quem cria vira dono')
  const cats = (await db.query('select nome from public.categorias order by nome')).rows.map(r => r.nome)
  confere(cats.includes('Defensivo agrícola') && cats.length === 5, 'categorias padrão do segmento galpão', cats.join(', '))
})
await comoUsuario(donoB, async () => {
  lojaB1 = (await um('select id from public.lojas')).id
  const cfg = (await um('select config from public.empresas')).config
  confere(cfg.venda_sem_estoque === 'permitir' && cfg.balanca?.prefixo === '2', 'mercadinho já vem com venda sem estoque e etiqueta de balança', JSON.stringify(cfg))
  confere((await um('select count(*)::int as n from public.empresas')).n === 1, 'cada dono só enxerga a própria empresa')
})

// ----------------------------------------------------------------------
secao('Convites e papéis:')
const convidar = (quem, papel, email, lojas = null) =>
  comoUsuario(quem, async () => (await um('select public.criar_convite($1, $2, $3, $4) as t', [empA, papel, email, lojas])).t)

const tEst = await convidar(donoA, 'estoquista', 'edu@galpao.test')
confere(/^[0-9a-f]{64}$/.test(tEst), 'dono gera convite com token de 64 caracteres')
await comoUsuario(intruso, () => esperaErro('convite para outro e-mail não pode ser usado', () => db.query('select public.aceitar_convite($1)', [tEst]), 'outro e-mail'))
await comoUsuario(estoquista, async () => {
  confere((await um('select public.aceitar_convite($1) as e', [tEst])).e === empA, 'convidado aceita e entra na empresa')
})
await comoUsuario(estoquista, () => esperaErro('o mesmo convite não serve duas vezes', () => db.query('select public.aceitar_convite($1)', [tEst]), 'já utilizado'))

const tCaixa = await convidar(donoA, 'caixa', null)
await comoUsuario(caixa, async () => { await db.query('select public.aceitar_convite($1)', [tCaixa]) })
passou('convite sem e-mail (link para WhatsApp) funciona uma vez')
const tGer = await convidar(donoA, 'gerente', 'gil@galpao.test')
await comoUsuario(gerente, async () => { await db.query('select public.aceitar_convite($1)', [tGer]) })

const tExp = await convidar(donoA, 'caixa', 'ivo@outro.test')
await db.query(`update public.convites set expira_em = now() - interval '1 minute' where email = 'ivo@outro.test'`)
await comoUsuario(intruso, () => esperaErro('convite expirado é recusado', () => db.query('select public.aceitar_convite($1)', [tExp]), 'expirado'))
await comoUsuario(intruso, () => esperaErro('token inventado é recusado', () => db.query('select public.aceitar_convite($1)', ['0'.repeat(64)]), 'inválido'))

await comoUsuario(gerente, () => esperaErro('gerente não convida outro gerente', () => db.query('select public.criar_convite($1, $2)', [empA, 'gerente']), 'Somente o dono'))
await comoUsuario(caixa, () => esperaErro('caixa não convida ninguém', () => db.query('select public.criar_convite($1, $2)', [empA, 'caixa']), 'Somente dono ou gerente'))
await comoUsuario(estoquista, async () => {
  confere((await um('select count(*)::int as n from public.convites')).n === 0, 'estoquista não vê a lista de convites')
})
await comoUsuario(donoA, async () => {
  confere((await um('select count(*)::int as n from public.convites')).n === 4, 'dono vê os convites da empresa')
  await esperaErro('ninguém lê o hash do token', () => db.query('select token_hash from public.convites'), 'permission denied')
})

// ----------------------------------------------------------------------
secao('Catálogo:')
let prodA, prodB
await comoUsuario(donoA, async () => {
  const p = await um(`insert into public.produtos (empresa_id, nome, unidade, preco_venda, rastreio) values ($1, '  Glifosato   480 SL ', 'L', 89.9, 'lote') returning id, nome, codigo_interno, versao`, [empA])
  prodA = p.id
  confere(p.codigo_interno === 'P0001' && p.nome === 'Glifosato 480 SL', 'código interno automático por empresa e nome padronizado', JSON.stringify(p))
  const c = await um(`insert into public.produtos_codigos (empresa_id, produto_id, codigo) values ($1, $2, '7891000000014') returning codigo`, [empA, prodA])
  confere(c.codigo === '07891000000014', 'EAN-13 guardado como GTIN-14 (busca direta)')
  await esperaErro('código de barras repetido na mesma empresa', () =>
    db.query(`insert into public.produtos_codigos (empresa_id, produto_id, codigo) values ($1, $2, '07891000000014')`, [empA, prodA]), 'duplicate key')
})
await comoUsuario(donoB, async () => {
  const p = await um(`insert into public.produtos (empresa_id, nome, unidade, preco_venda, pesavel, codigo_balanca) values ($1, 'Queijo mussarela', 'kg', 49.9, true, '0042') returning id, codigo_interno`, [empB])
  prodB = p.id
  confere(p.codigo_interno === 'P0001', 'outra empresa também começa do P0001 (numeração independente)')
  await db.query(`insert into public.produtos_codigos (empresa_id, produto_id, codigo) values ($1, $2, '7891000000014')`, [empB, prodB])
  passou('o mesmo código de barras pode existir em empresas diferentes')
})
await comoUsuario(caixa, () => esperaErro('caixa não cadastra produto', () =>
  db.query(`insert into public.produtos (empresa_id, nome, unidade) values ($1, 'X', 'un')`, [empA]), 'row-level security'))
await comoUsuario(estoquista, async () => {
  await db.query(`insert into public.produtos (empresa_id, nome, unidade) values ($1, 'Ureia 45%', 'sc')`, [empA])
  const r = await db.query(`update public.produtos set preco_venda = 95 where id = $1`, [prodA])
  confere(r.affectedRows === 1, 'estoquista cadastra e edita produtos')
})
await comoUsuario(caixa, async () => {
  confere((await um('select count(*)::int as n from public.produtos')).n === 2, 'caixa consulta o catálogo da empresa')
})

// ----------------------------------------------------------------------
secao('Estoque por loja e histórico imutável:')
let entrada1, loteA, lojaA2
await comoUsuario(estoquista, async () => {
  const origem = '11111111-1111-4111-8111-111111111111'
  entrada1 = (await um(`select public.registrar_entrada($1, $2, ' lt-01 ', '2027-06-30', 120, 'NF 1', null, $3, 2.5) as id`, [lojaA1, prodA, origem])).id
  const repetida = (await um(`select public.registrar_entrada($1, $2, 'LT-01', '2027-06-30', 120, 'NF 1', null, $3) as id`, [lojaA1, prodA, origem])).id
  confere(repetida === entrada1, 'reenvio da mesma entrada (mesmo origem_id) não duplica')
  const s = await um('select lote_id, lote, saldo from public.vw_estoque where produto_id = $1', [prodA])
  loteA = s.lote_id
  confere(s.lote === 'LT-01' && Number(s.saldo) === 120, 'saldo materializado = 120 e lote normalizado', JSON.stringify(s))
  const custo = await um('select custo_ultimo::float as custo from public.produtos where id = $1', [prodA])
  const custoMov = await um('select custo_unitario::float as custo from public.movimentacoes where id = $1', [entrada1])
  confere(custo.custo === 2.5 && custoMov.custo === 2.5, 'custo unitário da entrada e último custo do produto ficam auditáveis')

  const m = await um(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade, ocorrido_em, usuario_id, origem)
    values ($1, $2, $3, 'SAIDA', 30, '2020-01-01', $4, 'manual') returning ocorrido_em, usuario_id, usuario_nome`, [empA, lojaA1, loteA, donoA])
  confere(new Date(m.ocorrido_em).getFullYear() >= 2026 && m.usuario_id === estoquista && m.usuario_nome === 'Edu Estoque',
    'data e autor carimbados pelo servidor (não dá para retroagir nem lançar em nome de outro)', JSON.stringify(m))
  await esperaErro('saída maior que o saldo', () =>
    db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade) values ($1, $2, $3, 'SAIDA', 91)`, [empA, lojaA1, loteA]), 'Saldo insuficiente. Disponível neste lote: 90 L')
  await esperaErro('ajuste exige motivo', () =>
    db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade) values ($1, $2, $3, 'AJUSTE', -2)`, [empA, lojaA1, loteA]), 'ajuste_com_motivo')
  await db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade, observacao, referencia_id)
    values ($1, $2, $3, 'CORRECAO', 5, 'Saída eram 25', $4)`, [empA, lojaA1, loteA, entrada1])
  confere(Number((await um('select saldo from public.vw_estoque where lote_id = $1', [loteA])).saldo) === 95, 'correção vinculada ajusta o saldo (90 + 5)')
  await esperaErro('lançamento de PDV não entra por inserção direta', () =>
    db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade, origem) values ($1, $2, $3, 'SAIDA', 1, 'pdv')`, [empA, lojaA1, loteA]), 'row-level security')
  await esperaErro('venda não entra por inserção direta', () =>
    db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade) values ($1, $2, $3, 'VENDA', 1)`, [empA, lojaA1, loteA]), 'row-level security')
  await esperaErro('não altera movimentação', () => db.query(`update public.movimentacoes set quantidade = 1 where id = $1`, [entrada1]), 'permission denied')
  await esperaErro('não exclui movimentação', () => db.query(`delete from public.movimentacoes where id = $1`, [entrada1]), 'permission denied')
  await esperaErro('não altera o saldo diretamente', () => db.query(`update public.estoque_saldos set saldo = 9999`), 'permission denied')
})
await comoUsuario(caixa, () => esperaErro('caixa não faz lançamento manual de estoque', () =>
  db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade) values ($1, $2, $3, 'ENTRADA', 1)`, [empA, lojaA1, loteA]), 'row-level security'))
await esperaErro('nem o dono do banco apaga o histórico', () => db.query('delete from public.movimentacoes'), 'não pode ser alterado')

await comoUsuario(donoA, async () => {
  lojaA2 = (await um(`insert into public.lojas (empresa_id, nome) values ($1, 'Filial Rio Verde') returning id`, [empA])).id
  await db.query(`select public.registrar_entrada($1, $2, 'LT-01', '2027-06-30', 40)`, [lojaA2, prodA])
  const porLoja = (await db.query('select loja_id, saldo from public.vw_estoque where lote_id = $1 order by saldo', [loteA])).rows
  confere(porLoja.length === 2 && Number(porLoja[0].saldo) === 40 && Number(porLoja[1].saldo) === 95, 'mesmo lote com saldo separado por loja (40 e 95)', JSON.stringify(porLoja))
  const transferId = '77777777-7777-4777-8777-777777777777'
  const movs = await um(`select * from public.transferir_estoque($1, $2, $3, $4, 5, 'Abastecimento filial', $5)`, [empA, lojaA1, lojaA2, loteA, transferId])
  const repetida = await um(`select * from public.transferir_estoque($1, $2, $3, $4, 5, 'Abastecimento filial', $5)`, [empA, lojaA1, lojaA2, loteA, transferId])
  confere(movs.saida_id === repetida.saida_id && movs.entrada_id === repetida.entrada_id, 'repetir a mesma transferência não duplica os lançamentos')
  await esperaErro('id de transferência não pode ser reutilizado para dados diferentes', () => db.query(
    `select * from public.transferir_estoque($1, $2, $3, $4, 4, 'Outro motivo', $5)`,
    [empA, lojaA1, lojaA2, loteA, transferId],
  ), 'reutilizado com dados diferentes')
  const aposTransferencia = (await db.query('select loja_id, saldo from public.vw_estoque where lote_id = $1 order by loja_id', [loteA])).rows
  confere(aposTransferencia.some(x => x.loja_id === lojaA1 && Number(x.saldo) === 90) && aposTransferencia.some(x => x.loja_id === lojaA2 && Number(x.saldo) === 45), 'transferência reduz e aumenta os saldos das lojas na mesma transação')
  await esperaErro('transferência não pode retirar acima do saldo', () => db.query(`select * from public.transferir_estoque($1, $2, $3, $4, 500, 'Excesso', gen_random_uuid())`, [empA, lojaA1, lojaA2, loteA]), 'Saldo insuficiente')
  await esperaErro('correção não pode apontar para lançamento de outra loja', () =>
    db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade, observacao, referencia_id) values ($1, $2, $3, 'CORRECAO', 1, 'teste', $4)`, [empA, lojaA2, loteA, entrada1]), 'mesmo produto, lote e loja')
})
const tLoja1 = await convidar(donoA, 'estoquista', 'lia@galpao.test', [lojaA1])
await comoUsuario(lojista1, async () => {
  await db.query('select public.aceitar_convite($1)', [tLoja1])
  const lojas = (await db.query('select distinct loja_id from public.vw_estoque')).rows
  confere(lojas.length === 1 && lojas[0].loja_id === lojaA1, 'funcionário restrito à loja 1 só vê o estoque da loja 1')
  confere((await um('select count(*)::int as n from public.movimentacoes where loja_id = $1', [lojaA2])).n === 0, '…e não vê o histórico da filial')
  await esperaErro('…nem lança na filial', () => db.query(`select public.registrar_entrada($1, $2, 'X', null, 1)`, [lojaA2, prodA]), 'row-level security')
})
{
  // Desempenho: o custo de um lançamento não pode crescer com o tamanho do histórico
  // (num mercadinho, o mesmo produto recebe milhares de vendas por mês).
  await db.exec(`create function pg_temp.medir(p_empresa uuid, p_loja uuid, p_lote uuid, n int) returns numeric language plpgsql as $$
    declare t timestamptz := clock_timestamp();
    begin
      for i in 1..n loop
        insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade, origem) values (p_empresa, p_loja, p_lote, 'ENTRADA', 1, 'sistema');
      end loop;
      return extract(epoch from clock_timestamp() - t) * 1000 / n;
    end $$`)
  const inicio = Number((await um('select pg_temp.medir($1, $2, $3, 300) as ms', [empA, lojaA1, loteA])).ms)
  await db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade, origem)
    select $1, $2, $3, 'ENTRADA', 1, 'sistema' from generate_series(1, 10000)`, [empA, lojaA1, loteA])
  const depois = Number((await um('select pg_temp.medir($1, $2, $3, 300) as ms', [empA, lojaA1, loteA])).ms)
  confere(depois < inicio * 2.5 + 0.2, `lançamento custa o mesmo com 10 mil registros no lote (${inicio.toFixed(2)} ms → ${depois.toFixed(2)} ms)`)
}
confere((await db.query('select * from app.verificar_saldos()')).rows.length === 0, 'saldo materializado confere com a soma do histórico')

// ----------------------------------------------------------------------
secao('Isolamento entre empresas (matriz automática — empresa A tentando acessar a B):')
await comoUsuario(donoB, async () => {
  await db.query(`select public.registrar_entrada($1, $2, '', null, 10)`, [lojaB1, prodB])
  await db.query(`select public.criar_convite($1, 'caixa')`, [empB])
  await db.query(`insert into public.categorias (empresa_id, nome) values ($1, 'Frios')`, [empB])
})
{
  const objetos = (await db.query(`select c.table_name as nome, t.table_type as tipo from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'empresa_id' order by 1`)).rows
  const colunasUpdate = new Map()
  for (const o of objetos) {
    const c = await um(`select column_name from information_schema.column_privileges where table_schema = 'public' and table_name = $1 and grantee = 'authenticated' and privilege_type = 'UPDATE' limit 1`, [o.nome])
    colunasUpdate.set(o.nome, c?.column_name ?? 'empresa_id')
  }
  // Tabelas sem leitura por authenticated (só service role / SECURITY DEFINER):
  // as admin_*, a fila de eventos e os pagamentos da cobrança (provas negativas abaixo).
  const plataforma = ['admin_auditoria', 'admin_incidentes', 'admin_incidente_acoes', 'admin_inspecoes', 'admin_incidente_analises', 'cobranca_eventos', 'cobranca_pagamentos', 'fiscal_credenciais', 'fiscal_emissao', 'fiscal_eventos']
  await comoUsuario(donoA, async () => {
    for (const { nome, tipo } of objetos) {
      if (plataforma.includes(nome)) continue
      const n = (await um(`select count(*)::int as n from public.${nome} where empresa_id = $1`, [empB])).n
      confere(n === 0, `${nome}: não lê dados da outra empresa`, `${n} linha(s) visível(is)`)
      if (tipo === 'VIEW') continue
      const col = colunasUpdate.get(nome)
      await semEfeito(`${nome}: não altera dados da outra empresa`, () => db.query(`update public.${nome} set ${col} = ${col} where empresa_id = $1`, [empB]))
      await semEfeito(`${nome}: não apaga dados da outra empresa`, () => db.query(`delete from public.${nome} where empresa_id = $1`, [empB]))
    }
  })
  passou(`matriz cobriu ${objetos.length} tabelas/visões com empresa_id`)
}
await comoUsuario(donoA, async () => {
  const catB = (await um(`select id from public.categorias where empresa_id = $1 limit 1`, [empB]))?.id
  confere(catB === undefined, 'ids da outra empresa não aparecem nem por consulta direta')
  const loteB = (await db.query(`select id from public.lotes where empresa_id = $1`, [empB])).rows
  confere(loteB.length === 0, 'lotes da outra empresa invisíveis')
})
const [loteDeB] = (await db.query(`select id from public.lotes where empresa_id = $1`, [empB])).rows
const [catDeB] = (await db.query(`select id from public.categorias where empresa_id = $1`, [empB])).rows
await comoUsuario(donoA, async () => {
  await esperaErro('não cria produto dentro da outra empresa', () =>
    db.query(`insert into public.produtos (empresa_id, nome, unidade) values ($1, 'Invasor', 'un')`, [empB]), 'row-level security')
  await esperaErro('não vincula lote próprio a produto da outra empresa (FK composta)', () =>
    db.query(`insert into public.lotes (empresa_id, produto_id, lote) values ($1, $2, 'X')`, [empA, prodB]), 'foreign key')
  await esperaErro('não vincula código de barras a produto da outra empresa', () =>
    db.query(`insert into public.produtos_codigos (empresa_id, produto_id, codigo) values ($1, $2, '123')`, [empA, prodB]), 'foreign key')
  await esperaErro('não lança movimentação em lote da outra empresa', () =>
    db.query(`insert into public.movimentacoes (empresa_id, loja_id, lote_id, tipo, quantidade) values ($1, $2, $3, 'ENTRADA', 1)`, [empA, lojaA1, loteDeB.id]), /Lote não encontrado|foreign key/)
  await esperaErro('não usa categoria da outra empresa', () =>
    db.query(`update public.produtos set categoria_id = $1 where id = $2`, [catDeB.id, prodA]), 'foreign key')
  await esperaErro('não registra entrada de produto da outra empresa', () =>
    db.query(`select public.registrar_entrada($1, $2, 'X', null, 1)`, [lojaA1, prodB]), 'Produto não encontrado')
  await esperaErro('não registra entrada na loja da outra empresa', () =>
    db.query(`select public.registrar_entrada($1, $2, 'X', null, 1)`, [lojaB1, prodA]), /foreign key|row-level security/)
  await esperaErro('não convida pessoas para a outra empresa', () =>
    db.query(`select public.criar_convite($1, 'caixa')`, [empB]), 'Somente dono ou gerente')
  await esperaErro('não se adiciona como membro de outra empresa', () =>
    db.query(`insert into public.membros (empresa_id, usuario_id, papel) values ($1, $2, 'dono')`, [empB, donoA]), 'permission denied')
  const perfisVisiveis = (await db.query('select id from public.perfis')).rows.map(r => r.id)
  confere(!perfisVisiveis.includes(donoB), 'não vê os dados pessoais de quem é só da outra empresa')
})
await comoUsuario(intruso, async () => {
  const n = (await um(`select (select count(*) from public.produtos) + (select count(*) from public.movimentacoes) + (select count(*) from public.empresas) as n`)).n
  confere(Number(n) === 0, 'conta sem empresa não vê nada de ninguém')
})

// ----------------------------------------------------------------------
secao('Equipe:')
await comoUsuario(donoA, async () => {
  const r = await db.query(`update public.membros set papel = 'caixa' where usuario_id = $1`, [donoA])
  confere(r.affectedRows === 0, 'dono não altera o próprio papel')
  const r2 = await db.query(`update public.membros set papel = 'caixa' where usuario_id = $1 and empresa_id = $2`, [estoquista, empA])
  confere(r2.affectedRows === 1, 'dono muda o papel de outra pessoa')
})
await comoUsuario(gerente, async () => {
  const r = await db.query(`update public.membros set papel = 'gerente' where usuario_id = $1`, [caixa])
  confere(r.affectedRows === 0, 'gerente não altera papéis (só o dono)')
})
await esperaErro('empresa nunca fica sem dono', () => db.query(`delete from public.membros where usuario_id = $1 and empresa_id = $2`, [donoA, empA]), 'pelo menos um dono')
{
  const antes = (await um('select count(*)::int as n from public.movimentacoes where usuario_id = $1', [estoquista])).n
  await db.query('delete from auth.users where id = $1', [estoquista])
  const depois = await um('select count(*)::int as n, min(usuario_nome) as nome from public.movimentacoes where usuario_id = $1', [estoquista])
  confere(depois.n === antes && depois.nome === 'Edu Estoque', `excluir funcionário preserva o histórico (${antes} lançamentos de "${depois.nome}")`)
}
await esperaErro('excluir a conta do único dono é bloqueado (transferir antes)', () => db.query('delete from auth.users where id = $1', [donoB]), 'pelo menos um dono')

// ----------------------------------------------------------------------
secao('Funções das telas:')
await comoUsuario(donoA, async () => {
  const e = (await db.query('select * from public.minhas_empresas()')).rows
  confere(e.length === 1 && e[0].empresa_id === empA && e[0].papel === 'dono' && e[0].estado === 'ativa' && e[0].plano_id === 'teste',
    'minhas_empresas: empresa, papel e estado da assinatura', JSON.stringify(e))
})
await comoUsuario(caixa, async () => {
  const e = (await db.query('select papel, nome from public.minhas_empresas()')).rows
  confere(e.length === 1 && e[0].papel === 'caixa' && e[0].nome === 'Galpão Agro', 'minhas_empresas: caixa vê a empresa em que trabalha')
})
await comoUsuario(intruso, async () => {
  confere((await db.query('select * from public.minhas_empresas()')).rows.length === 0, 'minhas_empresas: quem não é membro não vê nada')
})
{
  const t = await convidar(donoA, 'caixa', null)
  const ver = async token => comoUsuario(null, async () => (await db.query('select * from public.ver_convite($1)', [token])).rows)
  const v = await ver(t)
  confere(v.length === 1 && v[0].empresa === 'Galpão Agro' && v[0].papel === 'caixa' && v[0].situacao === 'valido',
    'ver_convite: visitante com o link vê empresa e papel', JSON.stringify(v))
  await comoUsuario(intruso, async () => { await db.query('select public.aceitar_convite($1)', [t]) })
  confere((await ver(t))[0]?.situacao === 'usado', 'ver_convite: convite aceito aparece como usado')
  confere((await ver('f'.repeat(64))).length === 0, 'ver_convite: token inventado não revela nada')
  await db.query('delete from public.membros where usuario_id = $1 and empresa_id = $2', [intruso, empA])
}
{
  const salvar = (quem, empresa, id, dados, codigos = []) =>
    comoUsuario(quem, async () => (await um('select public.salvar_produto($1, $2, $3, $4) as id', [empresa, id, dados, JSON.stringify(codigos)])).id)
  const dados = { nome: 'Lambda-cialotrina 50 EC', unidade: 'L', preco_venda: 96, rastreio: 'lote' }
  const novo = await salvar(gerente, empA, null, dados, [{ codigo: '7891000000045' }, { codigo: '17891000000042', fator: 12 }])
  const cods = (await db.query('select codigo, fator::float as fator from public.produtos_codigos where produto_id = $1 order by codigo', [novo])).rows
  confere(cods.length === 2 && cods[0].codigo === '07891000000045' && cods[1].fator === 12, 'salvar_produto: produto e códigos (com fator da caixa) juntos', JSON.stringify(cods))
  await salvar(gerente, empA, novo, { ...dados, preco_venda: 99 }, [{ codigo: '7891000000045' }])
  const depois = await um('select (select count(*)::int from public.produtos_codigos where produto_id = $1) as n, preco_venda::float as preco from public.produtos where id = $1', [novo])
  confere(depois.n === 1 && depois.preco === 99, 'salvar_produto: edição atualiza dados e remove código retirado')
  await esperaErro('salvar_produto: código de outro produto é recusado com o nome dele',
    () => salvar(gerente, empA, novo, dados, [{ codigo: '7891000000014' }]), 'já está cadastrado no produto "Glifosato 480 SL"')
  confere((await um('select count(*)::int as n from public.produtos_codigos where produto_id = $1', [novo])).n === 1, '…e nada muda (tudo ou nada)')
  await esperaErro('salvar_produto: caixa não cadastra', () => salvar(caixa, empA, null, dados), 'row-level security')
  await esperaErro('salvar_produto: outra empresa não cadastra na minha', () => salvar(intruso, empA, null, dados), 'row-level security')
  await esperaErro('salvar_produto: outra empresa não edita produto meu', () => salvar(intruso, empA, prodA, dados), 'não encontrado')
}
{
  const novato = await criarUsuario('nina@exemplo.test', 'Nina Novata')
  const emp = await comoUsuario(novato, async () => (await um('select public.criar_empresa_exemplo() as id')).id)
  await comoUsuario(novato, async () => {
    const c = await um(`select (select count(*)::int from public.produtos) as produtos, (select count(*)::int from public.produtos_codigos) as codigos,
      (select count(*)::int from public.lotes) as lotes, (select nome from public.empresas) as nome`)
    confere(c.produtos === 12 && c.codigos === 9 && c.lotes === 13 && c.nome === 'Agro Exemplo', 'empresa de exemplo: 12 produtos, 9 códigos de barras, 13 lotes', JSON.stringify(c))
    const saldo = async (produto, lote) => Number((await um(`select s.saldo from public.vw_estoque s join public.produtos p on p.id = s.produto_id
      where p.nome = $1 and s.lote = $2`, [produto, lote])).saldo)
    confere(await saldo('Glifosato 480 SL', 'GL2508') === 260, 'exemplo: Glifosato com 260 L (400 − 160 + correção de 20)')
    confere(await saldo('Atrazina 500 SC', 'AT2401') === 40, 'exemplo: lote vencido da Atrazina com 40 L')
    const vencido = await um(`select validade < (now() at time zone 'America/Sao_Paulo')::date as v from public.lotes where lote = 'AT2401'`)
    confere(vencido.v === true, 'exemplo: AT2401 já vencido')
    const ordem = (await db.query('select id, ocorrido_em from public.movimentacoes order by id')).rows
    confere(ordem.every((m, i) => i === 0 || m.ocorrido_em >= ordem[i - 1].ocorrido_em), `exemplo: ${ordem.length} lançamentos numerados em ordem cronológica`)
    const cor = await um(`select c.quantidade::float as q, s.quantidade::float as orig from public.movimentacoes c join public.movimentacoes s on s.id = c.referencia_id where c.tipo = 'CORRECAO'`)
    confere(cor?.q === 20 && cor?.orig === 60, 'exemplo: correção de +20 ligada à saída de 60')
    const estado = (await db.query('select estado, config from public.minhas_empresas()')).rows[0]
    confere(estado.estado === 'ativa' && estado.config.exemplo === true, 'exemplo: em teste grátis e marcada como exemplo')
  })
  confere((await db.query('select * from app.verificar_saldos($1)', [emp])).rows.length === 0, 'exemplo: saldos batem com o histórico')
  await comoUsuario(novato, () => esperaErro('a semente não é chamável diretamente', () => db.query('select app.semear_exemplo_galpao($1, $1)', [emp]), 'permission denied'))
}

// ----------------------------------------------------------------------
secao('Serviços (ordens de serviço):')
{
  // Garantia (meses) do produto: o RPC do cadastro passa a gravar a coluna.
  const salvar = (quem, dados) => comoUsuario(quem, async () =>
    (await um('select public.salvar_produto($1, null, $2, $3) as id', [empA, dados, '[]'])).id)
  const tela = await salvar(donoA, { nome: 'Tela iPhone 12', unidade: 'un', preco_venda: 450, garantia_meses: 6 })
  confere((await um('select garantia_meses from public.produtos where id = $1', [tela])).garantia_meses === 6,
    'salvar_produto: grava a garantia do produto (meses)')
  const semGarantia = await salvar(gerente, { nome: 'Película de vidro', unidade: 'un', preco_venda: 30 })
  confere((await um('select garantia_meses from public.produtos where id = $1', [semGarantia])).garantia_meses === null,
    'salvar_produto: sem garantia informada fica null')
  const garantiaZero = await salvar(lojista1, { nome: 'Serviço de limpeza de placa', unidade: 'un', preco_venda: 80, garantia_meses: 0 })
  confere((await um('select garantia_meses from public.produtos where id = $1', [garantiaZero])).garantia_meses === 0,
    'salvar_produto: estoquista grava garantia (0 = sem garantia)')

  // Peça com dois lotes: o que vence primeiro sai antes na entrega (FEFO).
  await comoUsuario(lojista1, async () => {
    await db.query(`select public.registrar_entrada($1, $2, 'FA-2027', '2027-06-30', 3)`, [lojaA1, tela])
    await db.query(`select public.registrar_entrada($1, $2, '', null, 5)`, [lojaA1, tela])
  })
  const saldoLote = async lote => Number((await um(`select coalesce(s.saldo, 0) as s from public.vw_estoque s
    join public.lotes l on l.id = s.lote_id where s.produto_id = $1 and l.lote = $2`, [tela, lote])).s)
  confere(await saldoLote('FA-2027') === 3 && await saldoLote('') === 5,
    'peça recebida em dois lotes (3 com validade e 5 sem)')

  const os1 = await comoUsuario(donoA, async () => (await um(`insert into public.ordens_servico
    (empresa_id, loja_id, cliente_nome, cliente_telefone, cliente_documento, aparelho_tipo, aparelho_marca_modelo,
     aparelho_serie_imei, aparelho_cor, aparelho_senha, aparelho_acessorios, aparelho_estado, defeito_relatado, prazo_prometido)
    values ($1, $2, 'Marcos Pereira', '(64) 99999-0001', '123.456.789-00', 'celular', 'iPhone 12', '356789104567891',
            'preto', '1234', 'capa e carregador', 'riscado na tela', 'Tela quebrada, não liga', current_date + 7)
    returning id, numero, status, criado_por_nome`, [empA, lojaA1])))
  confere(Number(os1.numero) === 1 && os1.status === 'aberta' && os1.criado_por_nome === 'Ana Dona',
    'ordem criada: numeração por empresa e carimbo do servidor', JSON.stringify(os1))
  const os2 = await comoUsuario(donoA, async () => (await um(`insert into public.ordens_servico (empresa_id, loja_id, cliente_nome, cliente_telefone)
    values ($1, $2, 'Júlia Alves', '(64) 99999-0002') returning id, numero`, [empA, lojaA1])))
  confere(Number(os2.numero) === 2, 'segunda ordem da empresa segue a numeração (2)')

  await comoUsuario(caixa, async () => {
    confere((await um('select count(*)::int as n from public.ordens_servico')).n === 2, 'caixa consulta as ordens da loja')
  })
  await comoUsuario(caixa, () => esperaErro('caixa não recebe aparelho (não abre OS)', () =>
    db.query(`insert into public.ordens_servico (empresa_id, loja_id, cliente_nome) values ($1, $2, 'X')`, [empA, lojaA1]), 'row-level security'))
  const osB = await comoUsuario(donoB, async () => (await um(`insert into public.ordens_servico (empresa_id, loja_id, cliente_nome)
    values ($1, $2, 'Cliente de Bruno') returning id, numero`, [empB, lojaB1])))
  confere(Number(osB.numero) === 1, 'numeração é por empresa: a outra empresa também começa do 1')

  const mover = (quem, os, status, motivo = null) => comoUsuario(quem, () =>
    db.query('select public.os_mudar_status($1, $2, $3)', [os, status, motivo]))
  const definirItens = (quem, os, itens) => comoUsuario(quem, () =>
    db.query('select public.os_definir_itens($1, $2)', [os, JSON.stringify(itens)]))
  const pagar = (quem, os, forma, valor) => comoUsuario(quem, () =>
    db.query(`insert into public.os_pagamentos (empresa_id, os_id, loja_id, forma, valor) values ($1, $2, $3, $4, $5)`,
      [empA, os, lojaA1, forma, valor]))

  const itensTela = [{ origem: 'estoque', produto_id: tela, descricao: 'Tela iPhone 12', quantidade: 4, preco_unitario: 450 }]
  await definirItens(lojista1, os1.id, itensTela)
  const item1 = await um('select origem, produto_id, quantidade::float as q, preco_unitario::float as p, total::float as t from public.os_itens where os_id = $1', [os1.id])
  confere(item1.q === 4 && item1.t === 1800, 'itens da OS gravados com o total calculado no servidor', JSON.stringify(item1))
  await definirItens(lojista1, os1.id, itensTela)
  confere((await um('select count(*)::int as n from public.os_itens where os_id = $1', [os1.id])).n === 1,
    'redefinir os itens substitui (nada duplicado)')
  await esperaErro('caixa não define itens', () => definirItens(caixa, os1.id, itensTela), 'não tem permissão')
  await esperaErro('item sem descrição é recusado', () =>
    definirItens(lojista1, os2.id, [{ produto_id: tela, quantidade: 1, preco_unitario: 1 }]), 'Informe a descrição')
  await esperaErro('item sem quantidade é recusado', () =>
    definirItens(lojista1, os2.id, [{ descricao: 'X', quantidade: 0, preco_unitario: 1 }]), 'Informe a quantidade')

  await mover(lojista1, os1.id, 'em_diagnostico')
  await esperaErro('não repete o mesmo status', () => mover(lojista1, os1.id, 'em_diagnostico'), 'A OS já está nesse status.')
  await esperaErro('não volta na cadeia', () => mover(lojista1, os1.id, 'aberta'), 'não pode voltar de Em diagnóstico para Aberta')
  await esperaErro('caixa não move a ordem', () => mover(caixa, os1.id, 'em_execucao'), 'não tem permissão')
  await mover(lojista1, os1.id, 'aguardando_aprovacao')
  confere((await um('select orcado_em is not null as ok from public.ordens_servico where id = $1', [os1.id])).ok,
    'marco "orçado" carimbado ao enviar para aprovação')
  await mover(lojista1, os1.id, 'aprovada')
  const aprov = await um('select aprovada_em is not null as ok, aprovada_por_nome from public.ordens_servico where id = $1', [os1.id])
  confere(aprov.ok && aprov.aprovada_por_nome === 'Lia Loja 1', 'aprovação do cliente registrada com quem aprovou', JSON.stringify(aprov))
  await esperaErro('itens travados depois da aprovação (RPC)', () => definirItens(lojista1, os1.id, itensTela), 'não podem ser alterados')
  await esperaErro('itens travados depois da aprovação (insert direto)', () =>
    db.query(`insert into public.os_itens (empresa_id, os_id, loja_id, descricao, quantidade, preco_unitario) values ($1, $2, $3, 'Película extra', 1, 30)`,
      [empA, os1.id, lojaA1]), 'não podem ser alterados')
  await mover(lojista1, os1.id, 'em_execucao')
  await mover(lojista1, os1.id, 'pronta')
  confere((await um('select pronta_em is not null as ok from public.ordens_servico where id = $1', [os1.id])).ok, 'marco "pronta" carimbado')
  await esperaErro('estoquista não entrega', () => mover(lojista1, os1.id, 'entregue'), 'dono, gerente ou caixa')

  await esperaErro('estoquista não registra pagamento', () => pagar(lojista1, os1.id, '01', 100), 'row-level security')
  await esperaErro('só recebe pagamento com a OS pronta', () => pagar(caixa, os2.id, '01', 100), 'row-level security')
  await esperaErro('entrega sem pagamento é recusada', () => mover(caixa, os1.id, 'entregue'),
    'Registre o pagamento de R$ 1800,00 antes de entregar')
  await pagar(caixa, os1.id, '01', 100)
  const pag1 = await um('select valor::float as v, registrado_por_nome from public.os_pagamentos where os_id = $1', [os1.id])
  confere(pag1.v === 100 && pag1.registrado_por_nome === 'Carla Caixa', 'pagamento carimbado com quem registrou', JSON.stringify(pag1))
  await esperaErro('pagamento insuficiente é recusado', () => mover(caixa, os1.id, 'entregue'),
    'Registre o pagamento de R$ 1700,00 antes de entregar')
  await pagar(caixa, os1.id, '17', 1700)
  await mover(caixa, os1.id, 'entregue')
  const entregue = await um(`select status, entregue_em is not null as ok, entregue_por_nome, garantia_dias
    from public.ordens_servico where id = $1`, [os1.id])
  confere(entregue.status === 'entregue' && entregue.ok && entregue.entregue_por_nome === 'Carla Caixa',
    'entrega carimbada (quem entregou e quando)', JSON.stringify(entregue))
  confere(await saldoLote('FA-2027') === 0 && await saldoLote('') === 4,
    'baixa FEFO: o lote que vence primeiro sai antes (FA-2027 zerado, sem-lote com 4)')
  const movs = (await db.query(`select l.lote, m.quantidade::float as q, m.documento, m.usuario_nome
    from public.movimentacoes m join public.lotes l on l.id = m.lote_id
    where m.origem_id is not null and m.documento = 'OS 000001' order by l.validade nulls last`)).rows
  confere(movs.length === 2 && movs[0].lote === 'FA-2027' && movs[0].q === 3 && movs[1].lote === '' && movs[1].q === 1
    && movs[0].usuario_nome === 'Carla Caixa',
    'entrega grava SAIDAs FEFO com documento "OS 000001" e o autor do lançamento', JSON.stringify(movs))
  confere((await um('select baixado_em is not null as ok from public.os_itens where os_id = $1', [os1.id])).ok,
    'item de estoque fica marcado com a baixa (baixado_em)')

  await esperaErro('OS entregue não muda mais (mesmo pelo app)', () => mover(donoA, os1.id, 'cancelada', 'Cliente arrependido'), 'não pode ser alterada')
  await comoUsuario(donoA, async () => {
    await esperaErro('OS entregue não muda mais (dono, direto)', () =>
      db.query(`update public.ordens_servico set cliente_telefone = 'x' where id = $1`, [os1.id]), 'não pode ser alterada')
    await semEfeito('OS entregue não é excluída', () => db.query(`delete from public.ordens_servico where id = $1`, [os1.id]))
    await esperaErro('status não muda por UPDATE direto (coluna sem grant)', () =>
      db.query(`update public.ordens_servico set status = 'cancelada' where id = $1`, [os1.id]), 'permission denied')
  })

  await definirItens(lojista1, os2.id, [{ origem: 'estoque', produto_id: tela, descricao: 'Tela iPhone 12', quantidade: 6, preco_unitario: 450 }])
  await comoUsuario(lojista1, async () => {
    const r = await db.query(`update public.ordens_servico set diagnostico = 'Necessária troca da tela', prazo_prometido = current_date + 3 where id = $1`, [os2.id])
    confere(r.affectedRows === 1, 'estoquista edita o diagnóstico e o prazo da OS')
  })
  await mover(lojista1, os2.id, 'pronta')
  await pagar(caixa, os2.id, '01', 2700)
  await esperaErro('entrega sem peça suficiente cita o produto', () => mover(caixa, os2.id, 'entregue'),
    'Estoque insuficiente: Tela iPhone 12 — necessário 6, disponível 4')
  await esperaErro('caixa não cancela a ordem', () => mover(caixa, os2.id, 'cancelada', 'Cliente desistiu'), 'não tem permissão')
  await esperaErro('estoquista não cancela a ordem', () => mover(lojista1, os2.id, 'cancelada', 'Cliente desistiu'), 'não tem permissão')
  await esperaErro('cancelamento exige motivo', () => mover(gerente, os2.id, 'cancelada'), 'Informe o motivo do cancelamento')
  await mover(gerente, os2.id, 'cancelada', 'Cliente não aprovou o orçamento')
  const cancelada = await um(`select status, cancelada_por_nome, motivo_cancelamento from public.ordens_servico where id = $1`, [os2.id])
  confere(cancelada.status === 'cancelada' && cancelada.cancelada_por_nome === 'Gil Gerente'
    && cancelada.motivo_cancelamento === 'Cliente não aprovou o orçamento',
    'cancelamento guarda motivo e quem cancelou', JSON.stringify(cancelada))
  await esperaErro('OS cancelada não volta para a fila', () => mover(donoA, os2.id, 'pronta'), 'não pode ser alterada')

  // Item avulso (peça/serviço sem cadastro): não baixa estoque.
  const os3 = await comoUsuario(donoA, async () => (await um(`insert into public.ordens_servico (empresa_id, loja_id, cliente_nome)
    values ($1, $2, 'Renata Souza') returning id, numero`, [empA, lojaA1])))
  confere(Number(os3.numero) === 3, 'terceira ordem segue a numeração (3)')
  await definirItens(lojista1, os3.id, [{ origem: 'avulsa', descricao: 'Solda em placa', quantidade: 1, preco_unitario: 100 }])
  await mover(lojista1, os3.id, 'pronta')
  await pagar(caixa, os3.id, '01', 100)
  await mover(caixa, os3.id, 'entregue')
  confere((await um(`select count(*)::int as n from public.movimentacoes where documento = 'OS 000003'`)).n === 0,
    'item avulso não movimenta o estoque')
  confere((await um('select baixado_em from public.os_itens where os_id = $1', [os3.id])).baixado_em === null,
    'item avulso não recebe baixa')

  await comoUsuario(donoB, async () => {
    confere((await um('select count(*)::int as n from public.ordens_servico where empresa_id = $1', [empA])).n === 0,
      'outra empresa não vê as minhas ordens')
    confere((await um('select count(*)::int as n from public.os_itens where empresa_id = $1', [empA])).n === 0, '…nem os itens')
    confere((await um('select count(*)::int as n from public.os_pagamentos where empresa_id = $1', [empA])).n === 0, '…nem os pagamentos')
    await semEfeito('outra empresa não altera a minha ordem', () =>
      db.query(`update public.ordens_servico set cliente_telefone = 'x' where id = $1`, [os1.id]))
    await esperaErro('outra empresa não define itens', () =>
      db.query('select public.os_definir_itens($1, $2)', [os1.id, '[]']), 'não tem permissão')
    await esperaErro('outra empresa não move a ordem', () =>
      db.query('select public.os_mudar_status($1, $2)', [os1.id, 'em_diagnostico']), 'não tem permissão')
    await esperaErro('outra empresa não registra pagamento', () =>
      db.query(`insert into public.os_pagamentos (empresa_id, os_id, loja_id, forma, valor) values ($1, $2, $3, '01', 10)`,
        [empA, os1.id, lojaA1]), 'row-level security')
  })

  confere((await db.query('select * from app.verificar_saldos()')).rows.length === 0,
    'saldos do estoque batem depois das baixas das ordens')
}

// ----------------------------------------------------------------------
secao('PDV — caixa que vende sem internet:')
{
  const dono = await criarUsuario('paulo@mercado.test', 'Paulo Dono')
  const operadora = await criarUsuario('olga@mercado.test', 'Olga Caixa')
  const operador2 = await criarUsuario('otto@mercado.test', 'Otto Caixa')
  const repositor = await criarUsuario('rita@mercado.test', 'Rita Estoque')
  const empP = await comoUsuario(dono, async () => (await um(`select public.criar_empresa('Mercado do Paulo', 'mercadinho') as id`)).id)
  for (const [quem, papel] of [[operadora, 'caixa'], [operador2, 'caixa'], [repositor, 'estoquista']]) {
    const t = await comoUsuario(dono, async () => (await um('select public.criar_convite($1, $2) as t', [empP, papel])).t)
    await comoUsuario(quem, () => db.query('select public.aceitar_convite($1)', [t]))
  }
  const { loja, caixa1, diversos } = await comoUsuario(dono, async () => um(`select (select id from public.lojas) as loja,
    (select id from public.caixas where numero = 1) as caixa1, (select id from public.produtos where codigo_interno = 'DIVERSOS') as diversos`))
  confere(!!caixa1 && !!diversos, 'empresa nova já vem com o Caixa 01 (e o mercadinho com o produto "Diversos")')
  const caixa2 = await comoUsuario(dono, async () => (await um(`insert into public.caixas (empresa_id, loja_id, nome) values ($1, $2, 'Caixa 02') returning id, numero`, [empP, loja])))
  confere(caixa2.numero === 2, 'número do caixa novo é o próximo da loja')

  // Produtos com estoque
  const produto = async (nome, preco, lotes) => comoUsuario(dono, async () => {
    const id = (await um(`insert into public.produtos (empresa_id, nome, unidade, preco_venda, rastreio) values ($1, $2, 'un', $3, 'lote') returning id`, [empP, nome, preco])).id
    for (const [lote, dias, qtd] of lotes) await db.query(`select public.registrar_entrada($1, $2, $3, current_date + $4::int, $5)`, [loja, id, lote, dias, qtd])
    return id
  })
  const arroz = await produto('Arroz 5kg', 27.5, [['A1', 200, 10]])
  const leite = await produto('Leite 1L', 5.49, [['L1', 10, 2], ['L2', 100, 5]])
  const ultimo = await produto('Café 500g', 18.9, [['C1', 300, 1]])
  const saldo = async (prod, lote) => Number((await um(`select coalesce(sum(s.saldo), 0) as s from public.estoque_saldos s join public.lotes l on l.id = s.lote_id
    where s.produto_id = $1 and ($2::text is null or l.lote = $2)`, [prod, lote ?? null])).s)

  const ev = (tipo, dados, id = crypto.randomUUID()) => ({ id, tipo, dados })
  const sinc = (quem, eventos, aparelho = 'aparelho-1') =>
    comoUsuario(quem, async () => (await um('select public.pdv_sincronizar(1, $1, $2) as r', [aparelho, JSON.stringify(eventos)])).r)
  const venda = (caixa, sessao, numero, itens, pagamentos, extra = {}) => {
    const total = Math.round(itens.reduce((s, i) => s + i.total, 0) * 100) / 100
    const troco = Math.round((pagamentos.reduce((s, p) => s + p.valor, 0) - total) * 100) / 100
    return ev('venda', {
      caixa_id: caixa, sessao_id: sessao, venda_id: crypto.randomUUID(), numero, ocorrido_em: new Date().toISOString(),
      subtotal: total, desconto: 0, total, troco,
      itens: itens.map((i, ordem) => ({ id: crypto.randomUUID(), ordem, unidade: 'un', preco_tabela: i.preco_unitario, desconto: 0, ...i })),
      pagamentos: pagamentos.map(p => ({ id: crypto.randomUUID(), ...p })), ...extra,
    })
  }

  // Ligar o aparelho ao caixa
  await comoUsuario(repositor, () => esperaErro('estoquista não usa o caixa', () => db.query(`select public.pdv_assumir_caixa($1, 'x')`, [caixa1]), 'Sem permissão'))
  const assumido = await comoUsuario(operadora, async () => (await um(`select public.pdv_assumir_caixa($1, 'aparelho-1') as r`, [caixa1])).r)
  confere(assumido.ultimo_numero === 0 && assumido.numero === 1, 'caixa ligado ao aparelho, começando do número 1')

  // Abre a sessão e vende (offline: tudo chega junto depois)
  const sessao = crypto.randomUUID()
  const abrir = ev('abrir_sessao', { caixa_id: caixa1, sessao_id: sessao, aberta_em: new Date().toISOString(), valor_abertura: 100 })
  const v1 = venda(caixa1, sessao, 1,
    [{ produto_id: arroz, descricao: 'Arroz 5kg', quantidade: 3, preco_unitario: 27.5, total: 82.5 },
     { produto_id: diversos, descricao: 'Diversos', quantidade: 1, preco_unitario: 4, total: 4 }],
    [{ forma: '01', valor: 100 }])
  const lote1 = [abrir, v1]
  let r = await sinc(operadora, lote1)
  confere(r.resultados.every(x => x.status === 'aplicado'), 'abrir caixa e vender: eventos aplicados', JSON.stringify(r.resultados))
  confere(await saldo(arroz) === 7, 'venda baixa o estoque (10 − 3 = 7)')
  const vg = await um('select status, total::float, troco::float, operador_nome from public.vendas where id = $1', [v1.dados.venda_id])
  confere(vg.total === 86.5 && vg.troco === 13.5 && vg.operador_nome === 'Olga Caixa', 'venda gravada com total, troco e operador', JSON.stringify(vg))
  const movs = (await db.query(`select tipo, origem, usuario_nome from public.movimentacoes m join public.vendas_itens i on i.id = m.venda_item_id where i.venda_id = $1`, [v1.dados.venda_id])).rows
  confere(movs.length === 1 && movs[0].tipo === 'VENDA' && movs[0].origem === 'pdv', '"Diversos" não movimenta estoque; o arroz sim (VENDA, origem pdv)')

  r = await sinc(operadora, lote1)
  confere(r.resultados.every(x => x.status === 'duplicado') && await saldo(arroz) === 7, 'reenviar os mesmos eventos não duplica nada')
  r = await sinc(operadora, [{ ...v1, dados: { ...v1.dados, numero: 99 } }])
  confere(r.resultados[0].status === 'quarentena', 'mesmo id com conteúdo diferente vai para quarentena')
  confere((await um(`select count(*)::int as n from public.divergencias where evento_id = $1 and tipo = 'evento_conflitante'`, [v1.id])).n === 1, '…e gera divergência para conferência')

  const errada = venda(caixa1, sessao, 2, [{ produto_id: arroz, descricao: 'Arroz', quantidade: 1, preco_unitario: 27.5, total: 27.5 }], [{ forma: '01', valor: 27.5 }])
  errada.dados.total = 10
  const boa = venda(caixa1, sessao, 3, [{ produto_id: arroz, descricao: 'Arroz', quantidade: 1, preco_unitario: 27.5, total: 27.5 }], [{ forma: '03', valor: 27.5 }])
  r = await sinc(operadora, [errada, boa])
  confere(r.resultados[0].status === 'invalido' && r.resultados[0].mensagem.includes('Total da venda não confere'), 'evento malformado é recusado com o motivo', JSON.stringify(r.resultados[0]))
  confere(r.resultados[1].status === 'aplicado' && await saldo(arroz) === 6, '…sem atrapalhar os eventos seguintes')

  // FEFO: sai primeiro o lote que vence antes, dividindo entre lotes
  r = await sinc(operadora, [venda(caixa1, sessao, 4, [{ produto_id: leite, descricao: 'Leite', quantidade: 4, preco_unitario: 5.49, total: 21.96 }], [{ forma: '17', valor: 21.96 }])])
  confere(await saldo(leite, 'L1') === 0 && await saldo(leite, 'L2') === 3, 'venda divide entre lotes pelo que vence primeiro (L1 zerado, L2 com 3)')

  // Dois caixas offline vendem a última unidade
  const sessao2 = crypto.randomUUID()
  await comoUsuario(operador2, () => db.query(`select public.pdv_assumir_caixa($1, 'aparelho-2')`, [caixa2.id]))
  const daUm = venda(caixa1, sessao, 5, [{ produto_id: ultimo, descricao: 'Café', quantidade: 1, preco_unitario: 18.9, total: 18.9 }], [{ forma: '01', valor: 20 }])
  const doOutro = venda(caixa2.id, sessao2, 1, [{ produto_id: ultimo, descricao: 'Café', quantidade: 1, preco_unitario: 18.9, total: 18.9 }], [{ forma: '04', valor: 18.9 }])
  await sinc(operadora, [daUm])
  r = await sinc(operador2, [ev('abrir_sessao', { caixa_id: caixa2.id, sessao_id: sessao2, aberta_em: new Date().toISOString(), valor_abertura: 0 }), doOutro], 'aparelho-2')
  confere(r.resultados.every(x => x.status === 'aplicado'), 'venda offline sem saldo não é recusada (já aconteceu)')
  confere(await saldo(ultimo) === -1, 'saldo fica −1 …')
  confere((await um(`select count(*)::int as n from public.divergencias where produto_id = $1 and tipo = 'saldo_negativo'`, [ultimo])).n === 1, '…e vira uma divergência para conferência')

  // Número repetido e relógio adiantado
  r = await sinc(operadora, [venda(caixa1, sessao, 5, [{ produto_id: diversos, descricao: 'Diversos', quantidade: 1, preco_unitario: 2, total: 2 }], [{ forma: '01', valor: 2 }])])
  confere(r.resultados[0].status === 'aplicado' && (await um(`select count(*)::int as n from public.divergencias where tipo = 'numero_repetido' and empresa_id = $1`, [empP])).n === 1,
    'número de venda repetido é aceito e vira divergência')
  const futuro = venda(caixa1, sessao, 6, [{ produto_id: diversos, descricao: 'Diversos', quantidade: 1, preco_unitario: 3, total: 3 }], [{ forma: '01', valor: 3 }])
  futuro.dados.ocorrido_em = new Date(Date.now() + 2 * 86_400_000).toISOString()
  await sinc(operadora, [futuro])
  const vf = await um('select relogio_suspeito, ocorrido_em < now() + interval \'1 minute\' as ok from public.vendas where id = $1', [futuro.dados.venda_id])
  confere(vf.relogio_suspeito && vf.ok, 'relógio do aparelho adiantado: usa a hora do servidor e marca a venda')

  // Cancelamento
  r = await sinc(operadora, [ev('cancelar_venda', { caixa_id: caixa1, venda_id: boa.dados.venda_id, motivo: 'Cliente desistiu' })])
  confere(r.resultados[0].status === 'invalido' && r.resultados[0].codigo === '42501', 'caixa não cancela venda sozinho (precisa de gerente ou dono)')
  r = await sinc(dono, [ev('cancelar_venda', { caixa_id: caixa1, venda_id: boa.dados.venda_id, motivo: 'Cliente desistiu' })])
  const cancelada = await um('select status, cancelada_por_nome from public.vendas where id = $1', [boa.dados.venda_id])
  confere(r.resultados[0].status === 'aplicado' && cancelada.status === 'cancelada' && cancelada.cancelada_por_nome === 'Paulo Dono', 'dono cancela pelo caixa, com motivo e autor')
  confere(await saldo(arroz) === 7, 'cancelamento devolve o item ao estoque (estorno no razão)')
  await sinc(dono, [ev('cancelar_venda', { caixa_id: caixa1, venda_id: boa.dados.venda_id, motivo: 'De novo' })])
  confere(await saldo(arroz) === 7, 'cancelar de novo não estorna duas vezes')
  await comoUsuario(dono, () => db.query(`select public.cancelar_venda($1, 'Erro de digitação')`, [daUm.dados.venda_id]))
  confere(await saldo(ultimo) === 0, 'cancelamento também pela retaguarda (com internet)')

  // T-036: custo do produto vira snapshot no item, para CMV/lucro histórico.
  await comoUsuario(dono, () => db.query('update public.produtos set custo_ultimo = 12.3456 where id = $1', [arroz]))
  const comCusto = venda(caixa1, sessao, 20, [{ produto_id: arroz, descricao: 'Arroz', quantidade: 2, preco_unitario: 27.5, total: 55 }], [{ forma: '01', valor: 55 }])
  const semCusto = venda(caixa1, sessao, 21, [{ produto_id: diversos, descricao: 'Diversos', quantidade: 1, preco_unitario: 4, total: 4 }], [{ forma: '01', valor: 4 }])
  r = await sinc(operadora, [comCusto, semCusto])
  confere(r.resultados.every(x => x.status === 'aplicado'), 'custo: vendas com e sem custo aplicadas', JSON.stringify(r.resultados))
  const itemCusto = await um('select custo_unitario::float as c from public.vendas_itens where venda_id = $1', [comCusto.dados.venda_id])
  const itemSemCusto = await um('select custo_unitario from public.vendas_itens where venda_id = $1', [semCusto.dados.venda_id])
  confere(itemCusto.c === 12.3456, 'custo: item guarda o último custo do produto (snapshot)', JSON.stringify(itemCusto))
  confere(itemSemCusto.custo_unitario === null, 'custo: produto sem custo fica null no item', JSON.stringify(itemSemCusto))

  // Sangria, suprimento e fechamento às cegas
  const sessao3 = crypto.randomUUID()
  await sinc(operadora, [ev('fechar_sessao', { caixa_id: caixa1, sessao_id: sessao, fechada_em: new Date().toISOString(), contado: { '01': 0 } })])
  r = await sinc(operadora, [
    ev('abrir_sessao', { caixa_id: caixa1, sessao_id: sessao3, aberta_em: new Date().toISOString(), valor_abertura: 100 }),
    venda(caixa1, sessao3, 7, [{ produto_id: arroz, descricao: 'Arroz', quantidade: 1, preco_unitario: 20, total: 20 }], [{ forma: '01', valor: 50 }]),
    venda(caixa1, sessao3, 8, [{ produto_id: arroz, descricao: 'Arroz', quantidade: 1, preco_unitario: 30, total: 30 }], [{ forma: '03', valor: 30 }]),
    ev('movimento_caixa', { caixa_id: caixa1, sessao_id: sessao3, movimento_id: crypto.randomUUID(), tipo: 'suprimento', valor: 10, motivo: 'Troco' }),
    ev('movimento_caixa', { caixa_id: caixa1, sessao_id: sessao3, movimento_id: crypto.randomUUID(), tipo: 'sangria', valor: 40, motivo: 'Cofre' }),
    ev('fechar_sessao', { caixa_id: caixa1, sessao_id: sessao3, fechada_em: new Date().toISOString(), contado: { '01': 85, '03': 30 } }),
  ])
  confere(r.resultados.every(x => x.status === 'aplicado'), 'sessão completa: abrir, vender, suprimento, sangria e fechar', JSON.stringify(r.resultados.filter(x => x.status !== 'aplicado')))
  const f = await um('select esperado, diferenca_dinheiro::float as dif from public.sessoes_caixa_fechamentos where sessao_id = $1', [sessao3])
  confere(Number(f.esperado['01']) === 90 && Number(f.esperado['03']) === 30 && f.dif === -5,
    'fechamento às cegas: esperado em dinheiro 100 + 50 − 30 (troco) + 10 − 40 = 90; contado 85 → falta 5', JSON.stringify(f))

  // Imutabilidade e permissões
  await esperaErro('venda não pode ser alterada', () => db.query('update public.vendas set total = 1 where id = $1', [v1.dados.venda_id]), 'não pode ser alterada')
  await esperaErro('item de venda não pode ser apagado', () => db.query('delete from public.vendas_itens where venda_id = $1', [v1.dados.venda_id]), 'não pode ser alterado')
  await esperaErro('sessão fechada não reabre', () => db.query('update public.sessoes_caixa set fechada_em = null where id = $1', [sessao3]), 'não pode ser alterada')
  await comoUsuario(operadora, () => esperaErro('ninguém grava venda direto na tabela (só pela sincronização)', () =>
    db.query(`insert into public.vendas (empresa_id, id, loja_id, caixa_id, sessao_id, numero, ocorrido_em, subtotal, total) values ($1, gen_random_uuid(), $2, $3, $4, 9, now(), 1, 1)`, [empP, loja, caixa1, sessao3]), 'permission denied'))
  await comoUsuario(intruso, async () => {
    confere((await um('select count(*)::int as n from public.vendas')).n === 0, 'outra empresa não vê as vendas')
    const x = (await um('select public.pdv_sincronizar(1, $1, $2) as r', ['intruso', JSON.stringify([venda(caixa1, sessao3, 50, [{ produto_id: arroz, descricao: 'X', quantidade: 1, preco_unitario: 1, total: 1 }], [{ forma: '01', valor: 1 }])])])).r
    confere(x.resultados[0].status === 'invalido', 'outra empresa não lança no caixa alheio')
  })
  await comoUsuario(operadora, async () => {
    confere((await um('select count(*)::int as n from public.divergencias')).n === 0, 'caixa não vê a lista de divergências (dono/gerente)')
  })

  // Aparelhos e catálogo
  await sinc(operadora, [ev('abrir_sessao', { caixa_id: caixa1, sessao_id: crypto.randomUUID(), aberta_em: new Date().toISOString(), valor_abertura: 0 })])
  await comoUsuario(operador2, () => esperaErro('caixa aberto num aparelho não abre em outro', () => db.query(`select public.pdv_assumir_caixa($1, 'aparelho-2')`, [caixa1]), 'aberto em outro aparelho'))
  const cat = await comoUsuario(operadora, async () => (await um('select public.pdv_catalogo($1) as c', [loja])).c)
  const arrozCat = cat.produtos.find(p => p.id === arroz)
  confere(cat.completo && cat.produtos.length === 4 && arrozCat.preco_venda === 27.5 && cat.saldos.find(s => s.produto_id === arroz)?.saldo === 3,
    'catálogo do caixa: produtos, preços e saldos da loja', JSON.stringify({ completo: cat.completo, n: cat.produtos.length, arroz: arrozCat, saldo: cat.saldos.find(s => s.produto_id === arroz)?.saldo }))
  const nada = await comoUsuario(operadora, async () => (await um('select public.pdv_catalogo($1, $2) as c', [loja, cat.agora])).c)
  confere(nada.produtos.length === 0 && nada.saldos.length === 0, 'sincronização incremental: nada mudou, nada vem')
  await comoUsuario(dono, () => db.query(`select public.salvar_produto($1, $2, $3, $4)`, [empP, leite, { nome: 'Leite 1L', unidade: 'un', preco_venda: 5.99, rastreio: 'lote' }, JSON.stringify([{ codigo: '7891000100103' }])]))
  const mudou = await comoUsuario(operadora, async () => (await um('select public.pdv_catalogo($1, $2) as c', [loja, cat.agora])).c)
  confere(mudou.produtos.length === 1 && mudou.produtos[0].preco_venda === 5.99 && mudou.produtos[0].codigos[0].codigo === '07891000100103',
    'mudou preço e código: só aquele produto vem, já com o código novo', JSON.stringify(mudou.produtos))
  await comoUsuario(intruso, () => esperaErro('outra empresa não baixa o catálogo', () => db.query('select public.pdv_catalogo($1)', [loja]), 'sem acesso'))

  // Divergências e plano
  const div = (await um(`select id from public.divergencias where empresa_id = $1 and tipo = 'saldo_negativo'`, [empP])).id
  await comoUsuario(operadora, () => esperaErro('caixa não resolve divergência', () => db.query(`select public.resolver_divergencia($1, 'Conferido no caixa')`, [div]), 'sem permissão'))
  await comoUsuario(dono, () => db.query(`select public.resolver_divergencia($1, 'Contagem feita, ajuste lançado')`, [div]))
  confere(!!(await um('select resolvida_em from public.divergencias where id = $1', [div])).resolvida_em, 'dono resolve a divergência com a explicação')
  await comoUsuario(dono, () => esperaErro('divergência resolvida não é reaberta', () => db.query(`select public.resolver_divergencia($1, 'outra')`, [div]), 'já resolvida'))
  await db.query(`update public.assinaturas set plano_id = 'essencial' where empresa_id = $1`, [empP])
  await comoUsuario(dono, () => esperaErro('limite de caixas do plano', () =>
    db.query(`insert into public.caixas (empresa_id, loja_id, nome) values ($1, $2, 'Caixa 03')`, [empP, loja]), 'no máximo 2 caixas'))
  // Fila de gestão da NFC-e (BF-N4): escrita só por função, papel checado no banco.
  secao('Fila NFC-e — erro, resolução e isolamento:')
  await comoUsuario(operadora, async () => {
    // A-3: salvar_nfce (gravação de resultado pelo cliente) foi removida; o
    // resultado fiscal só entra pelo servidor (fiscal_resultado_registrar).
    confere((await um(`select to_regprocedure('public.salvar_nfce(uuid,text,text,text,text)') is null as removida`)).removida === true,
      'NFC-e: RPC cliente salvar_nfce removida (achado A-3)')
    const antes = await um('select status, nfce_status, nfce_chave from public.vendas where id = $1', [boa.dados.venda_id])
    confere(antes.status === 'cancelada' && antes.nfce_status === 'pendente',
      'NFC-e: venda cancelada segue cancelada e com nota pendente', JSON.stringify(antes))
    await esperaErro('NFC-e: cliente não grava resultado fiscal na venda cancelada', () =>
      db.query(`select public.salvar_nfce($1, 'emitida', 'CHAVE-FALSA', 'https://qr.falso', null)`, [boa.dados.venda_id]), 'does not exist')
    const depois = await um('select status, nfce_status, nfce_chave from public.vendas where id = $1', [boa.dados.venda_id])
    confere(depois.status === 'cancelada' && depois.nfce_status === 'pendente' && depois.nfce_chave === null,
      'NFC-e: a tentativa não altera a venda cancelada', JSON.stringify(depois))
    confere((await um(`select count(*)::int as n from public.vendas where id = $1 and status = 'concluida' and nfce_status = 'pendente'`, [boa.dados.venda_id])).n === 0,
      'NFC-e: venda cancelada não volta para a fila de emissão')

    await esperaErro('NFC-e: caixa não resolve a fila', () =>
      db.query(`select public.marcar_nfce_resolvida($1, 'Resolvido pelo caixa')`, [v1.dados.venda_id]), 'Somente dono ou gerente')
    await esperaErro('NFC-e: caixa não grava resultado fiscal pelo servidor', () =>
      db.query(`select public.fiscal_resultado_registrar(null, 'inv_nao_existe', 'emitida', 'CHAVE', 'PROT', 'QR')`), 'permission denied')
    await esperaErro('NFC-e: caixa não inicia tentativa de emissão server-side', () =>
      db.query(`select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'chave-teste-001', 'hash', '{}'::jsonb, 'homologacao')`, [empP, loja, v1.dados.venda_id]), 'permission denied')
    await esperaErro('NFC-e: UPDATE direto na venda é negado', () =>
      db.query(`update public.vendas set nfce_status = 'resolvida', nfce_resolucao = 'pelo caixa' where id = $1`, [v1.dados.venda_id]), 'permission denied')
  })
  await comoUsuario(dono, async () => {
    await esperaErro('NFC-e: dono também não grava resultado fiscal direto', () =>
      db.query(`select public.fiscal_resultado_registrar(null, 'inv_nao_existe', 'emitida', 'CHAVE', 'PROT', 'QR')`), 'permission denied')
    await esperaErro('NFC-e: resolvida exige motivo', () =>
      db.query(`select public.marcar_nfce_resolvida($1, 'ab')`, [v1.dados.venda_id]), 'Informe o motivo da resolução')
    await db.query(`select public.marcar_nfce_resolvida($1, 'Erro fiscal conferido')`, [v1.dados.venda_id])
    const v = await um('select nfce_status, nfce_resolucao, nfce_erro from public.vendas where id = $1', [v1.dados.venda_id])
    confere(v.nfce_status === 'resolvida' && v.nfce_resolucao === 'Erro fiscal conferido' && v.nfce_erro === null,
      'NFC-e: dono resolve com motivo, limpa o erro e sai da fila', JSON.stringify(v))
    await esperaErro('NFC-e: nota resolvida não volta para a emissão', () =>
      db.query(`select public.decidir_nfce($1, 'emitir')`, [v1.dados.venda_id]), 'já foi registrada sem nota')
  })
  await comoUsuario(intruso, async () => {
    await esperaErro('NFC-e: outra empresa não resolve a fila', () =>
      db.query(`select public.marcar_nfce_resolvida($1, 'invasao')`, [v1.dados.venda_id]), 'Somente dono ou gerente')
    await semEfeito('NFC-e: outra empresa não altera a venda', () =>
      db.query(`update public.vendas set nfce_status = 'erro', nfce_erro = 'invasao' where id = $1`, [v1.dados.venda_id]))
    confere((await um(`select count(*)::int as n from public.vendas where nfce_status = 'resolvida'`)).n === 0, 'NFC-e: outra empresa não vê a fila')
  })

  // Conferência fiscal (T-034 / F1): a loja decide o que emitir; nada retroativo.
  secao('Conferência fiscal — decisão da loja e fim do dia:')
  const diaFiscal = (await um(`select (now() at time zone 'America/Sao_Paulo')::date as d`)).d
  const vendaFiscal = futuro.dados.venda_id
  await comoUsuario(operadora, async () => {
    await esperaErro('conferência: caixa não decide a nota', () =>
      db.query(`select public.decidir_nfce($1, 'emitir')`, [vendaFiscal]), 'Somente dono ou gerente')
    const linhas = (await db.query(`select * from public.conferencia_fiscal($1, $2, $3)`, [empP, loja, diaFiscal])).rows
    confere(linhas.length > 0, 'conferência: caixa vê as vendas do dia')
  })
  await comoUsuario(intruso, () =>
    esperaErro('conferência: outra empresa não vê o dia', () =>
      db.query(`select * from public.conferencia_fiscal($1, $2, $3)`, [empP, loja, diaFiscal]), 'Sem permissão'))

  // Venda de outro dia não pode mais ser decidida (nada retroativo).
  const aberta = (await um(`select id from public.sessoes_caixa where caixa_id = $1 and fechada_em is null order by aberta_em desc limit 1`, [caixa1])).id
  const antiga = venda(caixa1, aberta, 41, [{ produto_id: diversos, descricao: 'Diversos', quantidade: 1, preco_unitario: 1, total: 1 }], [{ forma: '01', valor: 1 }])
  antiga.dados.ocorrido_em = new Date(Date.now() - 86_400_000).toISOString()
  await sinc(operadora, [antiga])

  await comoUsuario(dono, async () => {
    await esperaErro('conferência: venda de outro dia não é decidida', () =>
      db.query(`select public.decidir_nfce($1, 'emitir')`, [antiga.dados.venda_id]), 'Vendas de outros dias')

    await db.query(`select public.decidir_nfce($1, 'emitir')`, [vendaFiscal])
    const e = await um('select nfce_decisao, nfce_status, nfce_decidido_por_nome from public.vendas where id = $1', [vendaFiscal])
    confere(e.nfce_decisao === 'emitir' && e.nfce_status === 'pendente' && e.nfce_decidido_por_nome === 'Paulo Dono',
      'conferência: dono escolhe emitir e registra quem decidiu', JSON.stringify(e))

    await esperaErro('conferência: sem nota exige motivo', () =>
      db.query(`select public.decidir_nfce($1, 'sem_nota', 'ab')`, [vendaFiscal]), 'Informe o motivo')
    await db.query(`select public.decidir_nfce($1, 'sem_nota', 'Venda encerrada sem nota')`, [vendaFiscal])
    const s = await um('select nfce_decisao, nfce_status, nfce_motivo from public.vendas where id = $1', [vendaFiscal])
    confere(s.nfce_decisao === 'sem_nota' && s.nfce_status === 'resolvida' && s.nfce_motivo === 'Venda encerrada sem nota',
      'conferência: sem nota guarda o motivo e sai da fila', JSON.stringify(s))
    await esperaErro('conferência: sem nota não volta atrás', () =>
      db.query(`select public.decidir_nfce($1, 'emitir')`, [vendaFiscal]), 'já foi registrada sem nota')

    const pendentes = (await db.query(`select id from public.vendas
       where empresa_id = $1 and loja_id = $2 and status = 'concluida'
         and nfce_decisao is null and nfce_status in ('pendente', 'erro')
         and (ocorrido_em at time zone 'America/Sao_Paulo')::date = $3`, [empP, loja, diaFiscal])).rows
    confere(pendentes.length > 0, 'conferência: há vendas a decidir antes do fim do dia')
    const n = Number((await um('select public.fechar_dia_fiscal($1, $2, $3) as n', [empP, loja, diaFiscal])).n)
    confere(n === pendentes.length, 'fim do dia: conta as vendas sem decisão como pendência explícita', `${n} de ${pendentes.length}`)
    const fechada = await um('select nfce_decisao, nfce_status, nfce_motivo, nfce_decidido_em, nfce_resolucao from public.vendas where id = $1', [pendentes[0].id])
    confere(fechada.nfce_decisao === null && fechada.nfce_status === 'pendente' && fechada.nfce_motivo === null
      && fechada.nfce_decidido_em === null && fechada.nfce_resolucao === null,
      'fim do dia: venda sem decisão continua pendente e nunca vira sem nota automática', JSON.stringify(fechada))
    const semNotaAuto = await um(`select count(*)::int as n from public.vendas
       where empresa_id = $1 and loja_id = $2 and nfce_decisao = 'sem_nota'
         and nfce_motivo = 'Dia encerrado sem decisão da loja'`, [empP, loja])
    confere(semNotaAuto.n === 0, 'fim do dia: nenhuma venda recebe o motivo automático antigo', JSON.stringify(semNotaAuto))
    const linhas = (await db.query(`select nfce_decisao from public.conferencia_fiscal($1, $2, $3)`, [empP, loja, diaFiscal])).rows
    confere(linhas.filter(l => l.nfce_decisao === null).length === pendentes.length,
      'fim do dia: as pendências continuam visíveis na conferência', JSON.stringify(linhas))
    const n2 = Number((await um('select public.fechar_dia_fiscal($1, $2, $3) as n', [empP, loja, diaFiscal])).n)
    confere(n2 === n, 'fim do dia: repetir o fechamento só reconfirma as mesmas pendências', `${n2} vs ${n}`)

    // Dias anteriores são conferidos à parte (sem p_dia): seguem pendentes.
    confere((await um('select nfce_decisao from public.vendas where id = $1', [antiga.dados.venda_id])).nfce_decisao === null,
      'fim do dia: venda de outro dia não é fechada junto')
    const nAnt = Number((await um('select public.fechar_dia_fiscal($1, $2) as n', [empP, loja])).n)
    const antigaDepois = await um('select nfce_decisao, nfce_status, nfce_motivo from public.vendas where id = $1', [antiga.dados.venda_id])
    confere(nAnt >= 1 && antigaDepois.nfce_decisao === null && antigaDepois.nfce_status === 'pendente' && antigaDepois.nfce_motivo === null,
      'fim do dia: dias anteriores continuam pendentes, sem sem_nota automático', JSON.stringify(antigaDepois))
    const pendAnt = (await db.query(`select quantidade, primeira from public.fiscal_pendentes_anteriores($1, $2)`, [empP, loja])).rows[0]
    confere(Number(pendAnt.quantidade) >= 1, 'fim do dia: a pendência anterior aparece no aviso da tela', JSON.stringify(pendAnt))
  })

  await comoUsuario(operadora, () =>
    esperaErro('fim do dia: caixa não fecha', () =>
      db.query(`select public.fechar_dia_fiscal($1, $2, $3)`, [empP, loja, diaFiscal]), 'Somente dono ou gerente'))

  confere((await db.query('select * from app.verificar_saldos($1)', [empP])).rows.length === 0, 'saldos do PDV batem com o histórico')
}

// ----------------------------------------------------------------------
secao('Importação de catálogo e saldo inicial:')
{
  const donoImp = await criarUsuario('importador@mercado.test', 'Iara Importadora')
  const empImp = await comoUsuario(donoImp, async () => (await um(`select public.criar_empresa('Loja Importada', 'galpao') as id`)).id)
  const lojaImp = await comoUsuario(donoImp, async () => (await um('select id from public.lojas limit 1')).id)
  const caixaImp = await criarUsuario('caixa.importador@mercado.test', 'Caio Importador')
  const conviteImp = await comoUsuario(donoImp, async () => (await um('select public.criar_convite($1, $2) as t', [empImp, 'caixa'])).t)
  await comoUsuario(caixaImp, () => db.query('select public.aceitar_convite($1)', [conviteImp]))
  const linhas = [
    {
      linha: 2,
      nome: 'Produto Importado',
      codigo_interno: 'IMP-1',
      categoria: 'Importados',
      unidade: 'L',
      preco_venda: 9.9,
      estoque_minimo: 3,
      quantidade: 12.5,
      lote: 'IMP-L1',
      validade: '2027-12-31',
      controla_estoque: true,
      rastreio: 'lote',
      codigos: [{ codigo: '7890000000011', fator: 1 }],
    },
    {
      linha: 3,
      nome: 'Duplicado',
      codigo_interno: 'IMP-1',
      categoria: 'Importados',
      unidade: 'un',
      preco_venda: 1,
      estoque_minimo: null,
      quantidade: 0,
      lote: '',
      validade: null,
      controla_estoque: true,
      rastreio: 'nenhum',
      codigos: [],
    },
    {
      linha: 4,
      nome: 'Quantidade Negativa',
      codigo_interno: 'IMP-2',
      categoria: 'Importados',
      unidade: 'un',
      preco_venda: 1,
      estoque_minimo: null,
      quantidade: -1,
      lote: '',
      validade: null,
      controla_estoque: true,
      rastreio: 'nenhum',
      codigos: [],
    },
  ]
  const r = await comoUsuario(donoImp, async () => (await um(
    'select public.importar_catalogo($1, $2, $3::jsonb) as r',
    [empImp, lojaImp, JSON.stringify(linhas)],
  )).r)
  confere(r.criados === 1 && r.estoques === 1 && r.erros.length === 2, 'importa linha válida e devolve os erros das linhas inválidas', JSON.stringify(r))
  confere((await um(`select count(*)::int as n from public.produtos where empresa_id = $1 and codigo_interno in ('IMP-1', 'IMP-2')`, [empImp])).n === 1, 'linha com quantidade negativa não deixa produto parcial')
  const p = await um(`select id, estoque_minimo::float, categoria_id from public.produtos where empresa_id = $1 and codigo_interno = 'IMP-1'`, [empImp])
  confere(p && p.estoque_minimo === 3, 'importação grava o ponto de pedido', JSON.stringify(p))
  confere((await um('select count(*)::int as n from public.categorias where empresa_id = $1 and nome = $2', [empImp, 'Importados'])).n === 1, 'importação cria a categoria que não existia')
  const saldoImp = await um('select saldo::float, lote from public.vw_estoque where empresa_id = $1 and produto_id = $2', [empImp, p.id])
  confere(saldoImp?.saldo === 12.5 && saldoImp?.lote === 'IMP-L1', 'importação lança o saldo inicial no lote', JSON.stringify(saldoImp))

  await comoUsuario(caixaImp, () => esperaErro('caixa não importa catálogo', () =>
    db.query('select public.importar_catalogo($1, $2, $3::jsonb)', [empImp, lojaImp, '[]']), /row-level security|permission denied|Sem permissao/))
}

// ----------------------------------------------------------------------
secao('Monitoramento de erros do piloto:')
{
  const erroId = await comoUsuario(donoA, async () => (await um(
    `insert into public.erros_cliente (empresa_id, loja_id, usuario_id, mensagem, stack)
     values ($1, $2, $3, 'Falha de teste', 'stack de teste') returning id`,
    [empA, lojaA1, donoA],
  )).id)
  confere(!!erroId, 'usuário registra um erro para a própria empresa')
  const visiveis = await comoUsuario(donoA, async () => (await um('select count(*)::int as n from public.erros_cliente where empresa_id = $1', [empA])).n)
  confere(visiveis === 1, 'dono consulta os erros da própria empresa')
  const deOutra = await comoUsuario(donoB, async () => (await um('select count(*)::int as n from public.erros_cliente')).n)
  confere(deOutra === 0, 'outra empresa não vê o erro')
  await comoUsuario(estoquista, () => esperaErro('não registra erro em nome de outro usuário', () =>
    db.query(
      `insert into public.erros_cliente (empresa_id, loja_id, usuario_id, mensagem)
       values ($1, $2, $3, 'Tentativa indevida')`,
      [empA, lojaA1, donoA],
    ), /row-level security/))
}

// ----------------------------------------------------------------------
secao('Plano e assinatura:')
await db.query(`update public.assinaturas set plano_id = 'essencial' where empresa_id = $1`, [empB])
await comoUsuario(donoB, () => esperaErro('limite de lojas do plano', () =>
  db.query(`insert into public.lojas (empresa_id, nome) values ($1, 'Filial')`, [empB]), 'Limite do plano Essencial atingido: no máximo 1 lojas'))
await db.query(`update public.assinaturas set trial_ate = now() - interval '3 days' where empresa_id = $1`, [empA])
await comoUsuario(donoA, async () => {
  confere((await um('select app.estado_empresa($1) as e', [empA])).e === 'atrasada', '3 dias de atraso: estado "atrasada" (só aviso)')
  await db.query(`insert into public.produtos (empresa_id, nome, unidade) values ($1, 'Em carência', 'un')`, [empA])
  passou('…e continua gravando normalmente')
})
await db.query(`update public.assinaturas set trial_ate = now() - interval '10 days' where empresa_id = $1`, [empA])
await comoUsuario(donoA, async () => {
  confere((await um('select app.estado_empresa($1) as e', [empA])).e === 'somente_leitura', '10 dias de atraso: somente leitura')
  confere((await um('select count(*)::int as n from public.produtos')).n > 0, '…consulta continua liberada')
  await esperaErro('…cadastro bloqueado', () => db.query(`insert into public.produtos (empresa_id, nome, unidade) values ($1, 'Bloqueado', 'un')`, [empA]), 'row-level security')
  await esperaErro('…lançamento bloqueado', () => db.query(`select public.registrar_entrada($1, $2, 'X', null, 1)`, [lojaA1, prodA]), 'row-level security')
})
await db.query(`update public.assinaturas set trial_ate = now() - interval '30 days' where empresa_id = $1`, [empA])
confere((await um('select app.estado_empresa($1) as e', [empA])).e === 'suspensa', '30 dias de atraso: suspensa')
await db.query(`update public.assinaturas set status = 'cortesia' where empresa_id = $1`, [empA])
confere((await um('select app.estado_empresa($1) as e', [empA])).e === 'ativa', 'conta cortesia (ex.: cliente galpão) fica sempre ativa')

// ----------------------------------------------------------------------
secao('Cobrança Asaas — eventos com dedup, contexto e RPC de ids:')
{
  // Positiva: o dono lê o contexto da própria empresa e o preço vem do banco.
  const ctx = await comoUsuario(donoB, async () =>
    (await um('select public.cobranca_contexto($1, $2) as c', [empB, 'essencial'])).c)
  confere(ctx.empresa.id === empB && ctx.plano.id === 'essencial' && Number(ctx.plano.preco_mensal) === 79.9
    && ctx.assinatura.status === 'trial' && ctx.assinatura.asaas_customer_id === null && ctx.assinatura.asaas_subscription_id === null
    && ctx.contato_email === 'bruno@mercado.test',
    'cobrança: dono lê o contexto da própria empresa com o preço do plano vindo do banco', JSON.stringify(ctx))
  const ctxPro = await comoUsuario(donoB, async () =>
    (await um(`select public.cobranca_contexto($1, 'profissional') as c`, [empB])).c)
  confere(Number(ctxPro.plano.preco_mensal) === 149.9,
    'cobrança: preço do Profissional também vem do seed do banco', JSON.stringify(ctxPro.plano))

  await comoUsuario(donoB, () => esperaErro('cobrança: plano privado é recusado', () =>
    db.query(`select public.cobranca_contexto($1, 'teste')`, [empB]), 'Plano não disponível'))
  await comoUsuario(caixa, () => esperaErro('cobrança: caixa não lê o contexto de cobrança', () =>
    db.query('select public.cobranca_contexto($1, $2)', [empA, 'essencial']), 'Somente o dono gerencia a assinatura'))
  await comoUsuario(donoA, () => esperaErro('cobrança: dono de outra empresa não lê o contexto', () =>
    db.query('select public.cobranca_contexto($1, $2)', [empB, 'essencial']), 'Somente o dono gerencia a assinatura'))
  await comoUsuario(null, () => esperaErro('cobrança: visitante não lê o contexto', () =>
    db.query('select public.cobranca_contexto($1, $2)', [empB, 'essencial']), 'permission denied'))
  // Empresa cortesia não gera cobrança (empA está em cortesia neste ponto).
  await comoUsuario(donoA, () => esperaErro('cobrança: conta cortesia não gera cobrança', () =>
    db.query('select public.cobranca_contexto($1, $2)', [empA, 'essencial']), 'Conta cortesia não tem cobrança'))

  // Positiva: a RPC server-side grava os ids do Asaas sem ativar nem mudar o plano.
  const antes = await um('select plano_id, status, trial_ate, pago_ate from public.assinaturas where empresa_id = $1', [empB])
  await db.query(`select public.cobranca_salvar_ids_asaas($1, $2, $3)`, [empB, 'cus_golden_001', 'sub_golden_001'])
  const depois = await um('select plano_id, status, trial_ate, pago_ate, asaas_customer_id, asaas_subscription_id from public.assinaturas where empresa_id = $1', [empB])
  confere(depois.asaas_customer_id === 'cus_golden_001' && depois.asaas_subscription_id === 'sub_golden_001'
    && depois.plano_id === antes.plano_id && depois.status === antes.status
    && String(depois.trial_ate) === String(antes.trial_ate) && depois.pago_ate === antes.pago_ate,
    'cobrança: RPC grava os ids Asaas e preserva plano, status e datas', JSON.stringify(depois))

  await db.query(`select public.cobranca_salvar_ids_asaas($1, null, $2)`, [empB, 'sub_golden_002'])
  const parcial = await um('select plano_id, status, pago_ate, asaas_customer_id, asaas_subscription_id from public.assinaturas where empresa_id = $1', [empB])
  confere(parcial.asaas_customer_id === 'cus_golden_001' && parcial.asaas_subscription_id === 'sub_golden_002'
    && parcial.status === 'trial' && parcial.pago_ate === antes.pago_ate,
    'cobrança: atualização parcial preserva o outro id e não ativa a assinatura', JSON.stringify(parcial))
  await esperaErro('cobrança: RPC de ids exige ao menos um identificador', () =>
    db.query('select public.cobranca_salvar_ids_asaas($1, null, null)', [empB]), 'Informe ao menos um identificador')
  await esperaErro('cobrança: RPC de ids recusa empresa sem assinatura', () =>
    db.query('select public.cobranca_salvar_ids_asaas(gen_random_uuid(), $1, null)', ['cus_x']), 'Assinatura não encontrada')

  // Negativa: usuário autenticado não chama a RPC server-side nem altera a própria assinatura.
  await comoUsuario(donoB, () =>
    esperaErro('cobrança: dono não chama a RPC server-side de ids', () =>
      db.query(`select public.cobranca_salvar_ids_asaas($1, 'cus_falso', 'sub_falso')`, [empB]), 'permission denied'))
  await comoUsuario(donoB, async () => {
    confere((await um('select count(*)::int as n from public.assinaturas where empresa_id = $1', [empB])).n === 1,
      'cobrança: dono continua lendo a própria assinatura (select permitido)')
    await esperaErro('cobrança: dono não altera o status da própria assinatura', () =>
      db.query(`update public.assinaturas set status = 'ativa', pago_ate = now() + interval '1 year' where empresa_id = $1`, [empB]), 'permission denied')
    await esperaErro('cobrança: dono não altera o plano da própria assinatura', () =>
      db.query(`update public.assinaturas set plano_id = 'rede' where empresa_id = $1`, [empB]), 'permission denied')
    await esperaErro('cobrança: dono não troca os ids Asaas da própria assinatura', () =>
      db.query(`update public.assinaturas set asaas_subscription_id = 'sub_invasor' where empresa_id = $1`, [empB]), 'permission denied')
    await esperaErro('cobrança: dono não insere assinatura paralela', () =>
      db.query(`insert into public.assinaturas (empresa_id, plano_id, status) values ($1, 'rede', 'ativa')`, [empB]), 'permission denied')
    await esperaErro('cobrança: dono não apaga a assinatura', () =>
      db.query('delete from public.assinaturas where empresa_id = $1', [empB]), 'permission denied')
  })
  const aposTentativas = await um('select plano_id, status, pago_ate, asaas_customer_id, asaas_subscription_id from public.assinaturas where empresa_id = $1', [empB])
  confere(aposTentativas.plano_id === parcial.plano_id && aposTentativas.status === parcial.status
    && aposTentativas.pago_ate === parcial.pago_ate && aposTentativas.asaas_customer_id === 'cus_golden_001'
    && aposTentativas.asaas_subscription_id === 'sub_golden_002',
    'cobrança: tentativas negadas não deixaram rastro na assinatura', JSON.stringify(aposTentativas))

  // Negativa: a tabela de eventos é invisível e intocável para authenticated e anon.
  await comoUsuario(donoB, async () => {
    await esperaErro('eventos: dono não lê a tabela de eventos', () =>
      db.query('select * from public.cobranca_eventos'), 'permission denied')
    await esperaErro('eventos: dono não insere evento direto', () =>
      db.query(`insert into public.cobranca_eventos (evento_id, tipo, empresa_id) values ('evt_invasor', 'X', $1)`, [empB]), 'permission denied')
    await esperaErro('eventos: dono não altera evento', () =>
      db.query(`update public.cobranca_eventos set resultado = 'x'`), 'permission denied')
    await esperaErro('eventos: dono não apaga evento', () =>
      db.query('delete from public.cobranca_eventos'), 'permission denied')
    await esperaErro('eventos: dono não chama a RPC server-side de evento', () =>
      db.query(`select public.cobranca_evento_registrar('evt_falso', 'X')`), 'permission denied')
  })
  await comoUsuario(null, () =>
    esperaErro('eventos: visitante não lê a tabela de eventos', () =>
      db.query('select * from public.cobranca_eventos'), 'permission denied'))

  // Positiva: dedup pelo id do evento no servidor (repetição não duplica nem sobrescreve).
  const payloadEvento = JSON.stringify({ id: 'evt_golden_001', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_golden_001', subscription: 'sub_golden_002' } })
  const novo = (await um('select public.cobranca_evento_registrar($1, $2, $3, $4, $5, $6::jsonb) as novo',
    ['evt_golden_001', 'PAYMENT_RECEIVED', empB, 'pay_golden_001', 'sub_golden_002', payloadEvento])).novo
  confere(novo === true, 'eventos: RPC server-side registra um evento novo')
  const repetido = (await um('select public.cobranca_evento_registrar($1, $2, $3, $4, $5, $6::jsonb) as novo',
    ['evt_golden_001', 'PAYMENT_RECEIVED', empB, 'pay_golden_001', 'sub_golden_002', JSON.stringify({ id: 'evt_golden_001', event: 'PAYMENT_RECEIVED', duplicado: true })])).novo
  confere(repetido === false, 'eventos: evento duplicado é ignorado pelo id (dedup)')
  const eventos = (await db.query('select evento_id, tipo, empresa_id, asaas_pagamento_id, asaas_assinatura_id, payload, processado_em from public.cobranca_eventos')).rows
  confere(eventos.length === 1 && eventos[0].evento_id === 'evt_golden_001' && eventos[0].empresa_id === empB
    && eventos[0].tipo === 'PAYMENT_RECEIVED' && eventos[0].asaas_pagamento_id === 'pay_golden_001'
    && eventos[0].asaas_assinatura_id === 'sub_golden_002' && eventos[0].payload.event === 'PAYMENT_RECEIVED'
    && eventos[0].payload.duplicado === undefined && eventos[0].processado_em === null,
    'eventos: só uma linha do mesmo evento fica gravada com o payload original', JSON.stringify(eventos))
  await esperaErro('eventos: id do evento é obrigatório', () =>
    db.query(`select public.cobranca_evento_registrar('  ', 'PAYMENT_RECEIVED')`), 'Informe o id do evento')
  await esperaErro('eventos: tipo do evento é obrigatório', () =>
    db.query(`select public.cobranca_evento_registrar('evt_x', ' ')`), 'Informe o tipo do evento')
  await esperaErro('eventos: payload precisa ser objeto JSON', () =>
    db.query(`select public.cobranca_evento_registrar('evt_x', 'PAYMENT_RECEIVED', null, null, null, '[]'::jsonb)`), 'Payload do evento inválido')
}

// ----------------------------------------------------------------------
secao('Cobrança Asaas — A2: revalidação, prorrogação idempotente, estorno e cancelamento:')
{
  const ms = v => (v == null ? null : new Date(v).getTime())
  const donoW = await criarUsuario('webhook.dono@galpao.test', 'Wagner Dono Webhook')
  const empW = await comoUsuario(donoW, async () =>
    (await um(`select public.criar_empresa('Assinatura Webhook', 'outro', 'Matriz Webhook') as id`)).id)
  const inicialW = await um('select plano_id, status, trial_ate, pago_ate, asaas_customer_id, asaas_subscription_id from public.assinaturas where empresa_id = $1', [empW])
  confere(inicialW.status === 'trial' && inicialW.pago_ate === null && inicialW.asaas_subscription_id === null,
    'A2: empresa nova nasce em trial, sem pago_ate e sem ids Asaas', JSON.stringify(inicialW))
  await db.query(`select public.cobranca_salvar_ids_asaas($1, $2, $3)`, [empW, 'cus_webhook_001', 'sub_webhook_001'])

  // Padrão obrigatório: SECURITY DEFINER + search_path fixo + execute só para service_role/superusuário.
  const funcoesA2 = ['cobranca_empresa_por_asaas', 'cobranca_evento_marcar', 'cobranca_pagamento_confirmar',
    'cobranca_pagamento_estornar', 'cobranca_pagamento_cancelar', 'cobranca_assinatura_cancelar']
  const definicao = (await db.query(
    `select p.proname, p.prosecdef, p.proconfig,
            has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
            has_function_privilege('anon', p.oid, 'execute') as anon_exec
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any($1::text[]) order by 1`, [funcoesA2])).rows
  confere(definicao.length === funcoesA2.length
    && definicao.every(f => f.prosecdef && (f.proconfig ?? []).some(c => String(c).startsWith('search_path='))),
    'A2: as 6 RPCs novas são SECURITY DEFINER com search_path fixo', JSON.stringify(definicao))
  confere(definicao.every(f => f.auth_exec === false && f.anon_exec === false),
    'A2: nenhuma RPC nova é executável por authenticated ou anon (só service_role)', JSON.stringify(definicao))
  const tabelaPag = (await um(`select relrowsecurity from pg_class where oid = 'public.cobranca_pagamentos'::regclass`))
  confere(tabelaPag.relrowsecurity === true, 'A2: cobranca_pagamentos tem RLS ligada')

  // Resolve a empresa pelos ids revalidados do Asaas (assinatura, cliente ou referência externa).
  confere((await um('select public.cobranca_empresa_por_asaas($1, null, null) as e', ['sub_webhook_001'])).e === empW,
    'A2: resolve empresa pelo id da assinatura Asaas')
  confere((await um('select public.cobranca_empresa_por_asaas(null, $1, null) as e', ['cus_webhook_001'])).e === empW,
    'A2: resolve empresa pelo id do cliente Asaas')
  confere((await um('select public.cobranca_empresa_por_asaas(null, null, $1) as e', [empW])).e === empW,
    'A2: resolve empresa pela referência externa (uuid da empresa)')
  confere((await um(`select public.cobranca_empresa_por_asaas('sub_inexistente', 'cus_inexistente', 'nao-e-uuid') as e`)).e === null,
    'A2: ids desconhecidos não resolvem empresa (devolve null)')

  // 1) Primeiro pagamento confirmado: trial → ativa e pago_ate +1 mês.
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_001', 'PAYMENT_RECEIVED', null, 'pay_a2_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const conf1 = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_001', $1, 'pay_a2_001', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-16') as r`, [empW])).r
  confere(conf1.resultado === 'prorrogado' && conf1.alterado === true && conf1.status_anterior === 'trial' && conf1.status === 'ativa'
    && conf1.pago_ate_anterior === null && !!conf1.pago_ate,
    'A2: primeiro pagamento confirmado prorroga pago_ate e faz trial→ativa', JSON.stringify(conf1))
  const assin1 = await um('select status, pago_ate, trial_ate, plano_id from public.assinaturas where empresa_id = $1', [empW])
  const pag1 = await um(`select status, empresa_id, asaas_assinatura_id, asaas_customer_id, valor::float8 as valor, pago_em::text as pago_em,
    evento_confirmacao_id, pago_ate_anterior, pago_ate_base, pago_ate_novo, revertido_em from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_a2_001'`)
  const periodo1 = await um(`select pago_ate_novo = pago_ate_base + interval '1 month' as um_mes,
    pago_ate_base >= now() - interval '1 minute' as base_agora, pago_ate_base <= now() + interval '1 minute' as base_ok
    from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_a2_001'`)
  confere(assin1.status === 'ativa' && ms(assin1.pago_ate) === ms(conf1.pago_ate) && assin1.plano_id === inicialW.plano_id
    && ms(assin1.trial_ate) === ms(inicialW.trial_ate),
    'A2: assinatura fica ativa com o novo pago_ate, sem mudar plano nem trial_ate', JSON.stringify(assin1))
  confere(pag1.status === 'aplicado' && pag1.empresa_id === empW && pag1.asaas_assinatura_id === 'sub_webhook_001'
    && pag1.asaas_customer_id === 'cus_webhook_001' && pag1.valor === 79.9 && pag1.pago_em === '2026-12-16'
    && pag1.evento_confirmacao_id === 'evt_a2_conf_001' && pag1.pago_ate_anterior === null && pag1.revertido_em === null
    && ms(pag1.pago_ate_novo) === ms(conf1.pago_ate),
    'A2: pagamento aplicado é registrado uma vez com período e evento de confirmação', JSON.stringify(pag1))
  confere(periodo1.um_mes === true && periodo1.base_agora === true && periodo1.base_ok === true,
    'A2: período concedido é de exatamente +1 mês a partir de agora (trial não encurta nem alonga)', JSON.stringify(periodo1))
  const evConf1 = await um(`select empresa_id, resultado, processado_em from public.cobranca_eventos where evento_id = 'evt_a2_conf_001'`)
  confere(evConf1.empresa_id === empW && evConf1.resultado === 'prorrogado' && evConf1.processado_em !== null,
    'A2: evento de confirmação fica processado com resultado prorrogado e empresa vinculada', JSON.stringify(evConf1))

  // 2) Idempotência pelo mesmo evento: chamar de novo não prorroga outra vez.
  const conf1b = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_001', $1, 'pay_a2_001', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-16') as r`, [empW])).r
  const assinDepoisRepeticao = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  const qtdPag1 = await um(`select count(*)::int as n from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_a2_001'`)
  const evConf1b = await um(`select resultado, processado_em from public.cobranca_eventos where evento_id = 'evt_a2_conf_001'`)
  confere(conf1b.resultado === 'ja_aplicado' && conf1b.alterado === false
    && ms(assinDepoisRepeticao.pago_ate) === ms(assin1.pago_ate) && assinDepoisRepeticao.status === 'ativa'
    && qtdPag1.n === 1 && evConf1b.resultado === 'prorrogado',
    'A2: repetir o mesmo evento devolve ja_aplicado e não prorroga nem sobrescreve o evento', JSON.stringify({ conf1b, evConf1b }))

  // 3) Idempotência por pagamento: outro evento do Asaas para o mesmo pagamento não prorroga de novo.
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_002', 'PAYMENT_CONFIRMED', null, 'pay_a2_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const conf2 = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_002', $1, 'pay_a2_001', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-16') as r`, [empW])).r
  const assin2 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  const evConf2 = await um(`select resultado, processado_em, empresa_id from public.cobranca_eventos where evento_id = 'evt_a2_conf_002'`)
  confere(conf2.resultado === 'ja_aplicado' && conf2.alterado === false
    && ms(assin2.pago_ate) === ms(assin1.pago_ate) && assin2.status === 'ativa'
    && evConf2.resultado === 'ja_aplicado' && evConf2.processado_em !== null && evConf2.empresa_id === empW,
    'A2: outro evento do mesmo pagamento (CONFIRMED após RECEIVED) não prorroga duas vezes', JSON.stringify({ conf2, evConf2 }))

  // 4) Renovação: pagamento diferente prorroga novamente, empilhando +1 mês.
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_003', 'PAYMENT_RECEIVED', null, 'pay_a2_002', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const conf3 = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_003', $1, 'pay_a2_002', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-17') as r`, [empW])).r
  const empilhou = await um(`select pago_ate_novo = pago_ate_anterior + interval '1 month' as ok, pago_ate_base = pago_ate_anterior as base_igual
    from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_a2_002'`)
  confere(conf3.resultado === 'prorrogado' && conf3.alterado === true && conf3.status_anterior === 'ativa'
    && ms(conf3.pago_ate_anterior) === ms(assin1.pago_ate) && empilhou.ok === true && empilhou.base_igual === true,
    'A2: pagamento seguinte prorroga sobre o pago_ate vigente (+1 mês empilhado)', JSON.stringify({ conf3, empilhou }))

  // 5) Estorno de renovação: reverte o período e mantém ativa porque ainda há mês pago.
  await um(`select public.cobranca_evento_registrar('evt_a2_est_001', 'PAYMENT_REFUNDED', null, 'pay_a2_002', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const est1 = (await um(`select public.cobranca_pagamento_estornar('evt_a2_est_001', $1, 'pay_a2_002', 'sub_webhook_001', 'PAYMENT_REFUNDED') as r`, [empW])).r
  const assinEst1 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  const pagEst1 = await um(`select status, evento_estorno_id, revertido_em, motivo from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_a2_002'`)
  const evEst1 = await um(`select resultado, processado_em from public.cobranca_eventos where evento_id = 'evt_a2_est_001'`)
  confere(est1.resultado === 'estorno_aplicado' && est1.alterado === true && est1.status === 'ativa'
    && ms(est1.pago_ate) === ms(assin1.pago_ate) && ms(assinEst1.pago_ate) === ms(assin1.pago_ate)
    && assinEst1.status === 'ativa',
    'A2: estorno de renovação devolve o pago_ate anterior e mantém ativa (ainda há mês pago)', JSON.stringify({ est1, assinEst1 }))
  confere(pagEst1.status === 'estornado' && pagEst1.evento_estorno_id === 'evt_a2_est_001' && pagEst1.revertido_em !== null
    && evEst1.resultado === 'estorno_aplicado' && evEst1.processado_em !== null,
    'A2: pagamento estornado e evento ficam com estado claro', JSON.stringify({ pagEst1, evEst1 }))

  // Estorno repetido do mesmo pagamento (outro evento) é idempotente.
  await um(`select public.cobranca_evento_registrar('evt_a2_est_002', 'PAYMENT_CHARGEBACK_REQUESTED', null, 'pay_a2_002', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const est2 = (await um(`select public.cobranca_pagamento_estornar('evt_a2_est_002', $1, 'pay_a2_002', 'sub_webhook_001', 'CHARGEBACK_REQUESTED') as r`, [empW])).r
  const assinEst2 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  confere(est2.resultado === 'estorno_ja_aplicado' && est2.alterado === false
    && ms(assinEst2.pago_ate) === ms(assin1.pago_ate) && assinEst2.status === 'ativa',
    'A2: segundo estorno do mesmo pagamento é idempotente (não reverte de novo)', JSON.stringify(est2))

  // 6) Estorno do único pagamento restante: pago_ate volta a null e assinatura fica cancelada.
  await um(`select public.cobranca_evento_registrar('evt_a2_est_003', 'PAYMENT_REFUNDED', null, 'pay_a2_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const est3 = (await um(`select public.cobranca_pagamento_estornar('evt_a2_est_003', $1, 'pay_a2_001', 'sub_webhook_001', 'PAYMENT_REFUNDED') as r`, [empW])).r
  const assinEst3 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  const estadoEst3 = (await um('select app.estado_empresa($1) as e', [empW])).e
  confere(est3.resultado === 'estorno_aplicado' && est3.alterado === true && est3.status_anterior === 'ativa'
    && est3.status === 'cancelada' && est3.pago_ate === null
    && assinEst3.status === 'cancelada' && assinEst3.pago_ate === null && estadoEst3 === 'cancelada',
    'A2: estorno do pagamento que sustentava a assinatura a deixa cancelada, com pago_ate revertido e estado claro',
    JSON.stringify({ est3, assinEst3, estadoEst3 }))

  // Confirmação atrasada do pagamento já estornado nunca prorroga de novo.
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_tarde', 'PAYMENT_RECEIVED', null, 'pay_a2_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const confTarde = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_tarde', $1, 'pay_a2_001', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-16') as r`, [empW])).r
  const assinTarde = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  confere(confTarde.resultado === 'pagamento_estornado' && confTarde.alterado === false
    && assinTarde.status === 'cancelada' && assinTarde.pago_ate === null,
    'A2: evento de confirmação que chega depois do estorno não prorroga o pagamento estornado', JSON.stringify(confTarde))

  // 7) Estorno antes da confirmação (fora de ordem): registra e bloqueia prorrogação futura do mesmo pagamento.
  await um(`select public.cobranca_evento_registrar('evt_a2_est_antes', 'PAYMENT_REFUNDED', null, 'pay_a2_futuro', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const estAntes = (await um(`select public.cobranca_pagamento_estornar('evt_a2_est_antes', $1, 'pay_a2_futuro', 'sub_webhook_001', 'PAYMENT_REFUNDED') as r`, [empW])).r
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_depois', 'PAYMENT_RECEIVED', null, 'pay_a2_futuro', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const confDepois = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_depois', $1, 'pay_a2_futuro', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-18') as r`, [empW])).r
  confere(estAntes.resultado === 'estorno_registrado' && estAntes.alterado === false
    && confDepois.resultado === 'pagamento_estornado' && confDepois.alterado === false
    && (await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])).status === 'cancelada',
    'A2: estorno que chega antes da confirmação fica registrado e impede prorrogação futura do mesmo pagamento',
    JSON.stringify({ estAntes, confDepois }))

  // 8) Pagamento novo reativa assinatura cancelada (base = agora, +1 mês).
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_reativa', 'PAYMENT_RECEIVED', null, 'pay_a2_003', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const confReativa = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_reativa', $1, 'pay_a2_003', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-19') as r`, [empW])).r
  const estadoReativa = (await um('select app.estado_empresa($1) as e', [empW])).e
  const periodoReativa = await um(`select pago_ate > greatest(trial_ate, now()) as maior, pago_ate_novo = pago_ate_base + interval '1 month' as um_mes
    from public.assinaturas a join public.cobranca_pagamentos p on p.empresa_id = a.empresa_id
    where a.empresa_id = $1 and p.asaas_pagamento_id = 'pay_a2_003'`, [empW])
  confere(confReativa.resultado === 'prorrogado' && confReativa.status_anterior === 'cancelada' && confReativa.status === 'ativa'
    && estadoReativa === 'ativa' && periodoReativa.maior === true && periodoReativa.um_mes === true,
    'A2: pagamento novo reativa assinatura cancelada com período contado de agora em diante', JSON.stringify({ confReativa, periodoReativa }))

  // 9) Cancelamento de cobrança não paga (PAYMENT_DELETED) não mexe na assinatura.
  await um(`select public.cobranca_evento_registrar('evt_a2_del_001', 'PAYMENT_DELETED', null, 'pay_a2_del_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const del1 = (await um(`select public.cobranca_pagamento_cancelar('evt_a2_del_001', $1, 'pay_a2_del_001', 'sub_webhook_001') as r`, [empW])).r
  const pagDel1 = await um(`select status, motivo from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_a2_del_001'`)
  const assinDel1 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  confere(del1.resultado === 'cobranca_cancelada' && del1.alterado === false
    && pagDel1.status === 'cancelado' && assinDel1.status === 'ativa' && ms(assinDel1.pago_ate) === ms(confReativa.pago_ate),
    'A2: cobrança cancelada (não paga) fica registrada como cancelada sem alterar a assinatura', JSON.stringify({ del1, pagDel1, assinDel1 }))
  await um(`select public.cobranca_evento_registrar('evt_a2_del_002', 'PAYMENT_DELETED', null, 'pay_a2_del_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const del2 = (await um(`select public.cobranca_pagamento_cancelar('evt_a2_del_002', $1, 'pay_a2_del_001', 'sub_webhook_001') as r`, [empW])).r
  confere(del2.resultado === 'cancelamento_ja_registrado' && del2.alterado === false,
    'A2: cancelamento repetido do mesmo pagamento é idempotente', JSON.stringify(del2))
  await um(`select public.cobranca_evento_registrar('evt_a2_conf_del', 'PAYMENT_RECEIVED', null, 'pay_a2_del_001', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const confDel = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_conf_del', $1, 'pay_a2_del_001', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-20') as r`, [empW])).r
  confere(confDel.resultado === 'pagamento_cancelado' && confDel.alterado === false,
    'A2: pagamento cancelado não prorroga se chegar confirmação para ele', JSON.stringify(confDel))
  await um(`select public.cobranca_evento_registrar('evt_a2_del_003', 'PAYMENT_DELETED', null, 'pay_a2_003', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const del3 = (await um(`select public.cobranca_pagamento_cancelar('evt_a2_del_003', $1, 'pay_a2_003', 'sub_webhook_001') as r`, [empW])).r
  const assinDel3 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  confere(del3.resultado === 'cancelamento_ignorado_pagamento_aplicado' && del3.alterado === false
    && assinDel3.status === 'ativa' && ms(assinDel3.pago_ate) === ms(confReativa.pago_ate),
    'A2: cancelar cobrança já paga não reverte período (só estorno reverte)', JSON.stringify(del3))

  // 10) Cancelamento da assinatura: estado claro "cancelada", idempotente e sem confundir empresas.
  await um(`select public.cobranca_evento_registrar('evt_a2_sub_001', 'SUBSCRIPTION_DELETED', null, null, 'sub_webhook_001', '{}'::jsonb) as novo`)
  const sub1 = (await um(`select public.cobranca_assinatura_cancelar('evt_a2_sub_001', $1, 'sub_webhook_001', 'SUBSCRIPTION_DELETED') as r`, [empW])).r
  const assinSub1 = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empW])
  const estadoSub1 = (await um('select app.estado_empresa($1) as e', [empW])).e
  const evSub1 = await um(`select resultado, processado_em, empresa_id from public.cobranca_eventos where evento_id = 'evt_a2_sub_001'`)
  confere(sub1.resultado === 'assinatura_cancelada' && sub1.alterado === true && sub1.status_anterior === 'ativa' && sub1.status === 'cancelada'
    && assinSub1.status === 'cancelada' && estadoSub1 === 'cancelada'
    && evSub1.resultado === 'assinatura_cancelada' && evSub1.processado_em !== null && evSub1.empresa_id === empW,
    'A2: cancelamento da assinatura deixa status cancelada e estado_empresa cancelada', JSON.stringify({ sub1, assinSub1, estadoSub1 }))
  await um(`select public.cobranca_evento_registrar('evt_a2_sub_002', 'SUBSCRIPTION_INACTIVATED', null, null, 'sub_webhook_001', '{}'::jsonb) as novo`)
  const sub2 = (await um(`select public.cobranca_assinatura_cancelar('evt_a2_sub_002', $1, 'sub_webhook_001', 'SUBSCRIPTION_INACTIVATED') as r`, [empW])).r
  confere(sub2.resultado === 'cancelamento_ja_aplicado' && sub2.alterado === false && sub2.status === 'cancelada',
    'A2: cancelamento repetido da assinatura é idempotente', JSON.stringify(sub2))
  await um(`select public.cobranca_evento_registrar('evt_a2_sub_troca', 'SUBSCRIPTION_DELETED', null, null, 'sub_outra', '{}'::jsonb) as novo`)
  await esperaErro('A2: assinatura Asaas de outra empresa não cancela a assinatura', () =>
    db.query(`select public.cobranca_assinatura_cancelar('evt_a2_sub_troca', $1, 'sub_outra', 'SUBSCRIPTION_DELETED')`, [empW]),
  'Assinatura do Asaas não confere com a empresa')

  // 11) Conta cortesia nunca é alterada por pagamento/estorno/cancelamento (empA está em cortesia).
  await um(`select public.cobranca_evento_registrar('evt_a2_cortesia', 'PAYMENT_RECEIVED', null, 'pay_cortesia', null, '{}'::jsonb) as novo`)
  const confCortesia = (await um(`select public.cobranca_pagamento_confirmar('evt_a2_cortesia', $1, 'pay_cortesia', null, null, 79.9, '2026-12-16') as r`, [empA])).r
  const assinCortesia = await um('select status, pago_ate from public.assinaturas where empresa_id = $1', [empA])
  confere(confCortesia.resultado === 'conta_cortesia' && confCortesia.alterado === false
    && assinCortesia.status === 'cortesia' && assinCortesia.pago_ate === null,
    'A2: conta cortesia é ignorada por pagamento confirmado (não vira ativa nem ganha pago_ate)', JSON.stringify(confCortesia))

  // 12) Marcação de evento (ignorado / pendente de conciliação).
  await um(`select public.cobranca_evento_registrar('evt_a2_pendente', 'PAYMENT_RECEIVED', null, 'pay_a2_pendente', 'sub_webhook_001', '{}'::jsonb) as novo`)
  const marcouPend = (await um(`select public.cobranca_evento_marcar('evt_a2_pendente', 'pendente_conciliacao', $1, false) as ok`, [empW])).ok
  const evPend = await um(`select empresa_id, resultado, processado_em from public.cobranca_eventos where evento_id = 'evt_a2_pendente'`)
  confere(marcouPend === true && evPend.resultado === 'pendente_conciliacao' && evPend.empresa_id === empW && evPend.processado_em === null,
    'A2: evento pendente de conciliação fica com resultado e processado_em nulo (fila para o A4)', JSON.stringify(evPend))
  const marcouIgn = (await um(`select public.cobranca_evento_marcar('evt_a2_pendente', 'ignorado', null, true) as ok`)).ok
  const evIgn = await um(`select empresa_id, resultado, processado_em from public.cobranca_eventos where evento_id = 'evt_a2_pendente'`)
  confere(marcouIgn === true && evIgn.resultado === 'ignorado' && evIgn.empresa_id === empW && evIgn.processado_em !== null,
    'A2: evento ignorado fica processado com resultado ignorado', JSON.stringify(evIgn))
  confere((await um(`select public.cobranca_evento_marcar('evt_nao_existe', 'ignorado', null, true) as ok`)).ok === false,
    'A2: marcar evento inexistente devolve false')
  await esperaErro('A2: resultado do evento é obrigatório', () =>
    db.query(`select public.cobranca_evento_marcar('evt_a2_pendente', '  ')`), 'Informe o resultado do evento')

  // 13) Validações de entrada das RPCs server-side.
  await esperaErro('A2: confirmar exige evento existente', () =>
    db.query(`select public.cobranca_pagamento_confirmar('evt_nao_existe', $1, 'pay_x')`, [empW]), 'Evento não encontrado')
  await esperaErro('A2: confirmar exige id do pagamento', () =>
    db.query(`select public.cobranca_pagamento_confirmar('evt_a2_pendente', $1, '  ')`, [empW]), 'Informe o id do pagamento no Asaas')
  await esperaErro('A2: confirmar recusa valor negativo', () =>
    db.query(`select public.cobranca_pagamento_confirmar('evt_a2_pendente', $1, 'pay_x', null, null, -1, null)`, [empW]), 'Valor do pagamento inválido')
  await esperaErro('A2: confirmar exige empresa com assinatura', () =>
    db.query(`select public.cobranca_pagamento_confirmar('evt_a2_pendente', gen_random_uuid(), 'pay_x')`), 'Assinatura não encontrada')
  await esperaErro('A2: estornar exige evento existente', () =>
    db.query(`select public.cobranca_pagamento_estornar('evt_nao_existe', $1, 'pay_x')`, [empW]), 'Evento não encontrado')
  await esperaErro('A2: cancelar cobrança exige evento existente', () =>
    db.query(`select public.cobranca_pagamento_cancelar('evt_nao_existe', $1, 'pay_x')`, [empW]), 'Evento não encontrado')
  await esperaErro('A2: cancelar assinatura exige evento existente', () =>
    db.query(`select public.cobranca_assinatura_cancelar('evt_nao_existe', $1)`, [empW]), 'Evento não encontrado')
  await esperaErro('A2: confirmar com assinatura Asaas divergente é recusado', () =>
    db.query(`select public.cobranca_pagamento_confirmar('evt_a2_pendente', $1, 'pay_x', 'sub_outra')`, [empW]), 'Assinatura do Asaas não confere com a empresa')
  await esperaErro('A2: pagamento já aplicado em outra empresa não é confirmado de novo', () =>
    db.query(`select public.cobranca_pagamento_confirmar('evt_a2_conf_001', $1, 'pay_a2_001', null, null, 79.9, null)`, [empB]), 'Pagamento pertence a outra empresa')

  // 14) Provas NEGATIVAS: nenhum usuário autenticado prorroga/estorna/cancela a própria assinatura
  //     nem lê/escreve as tabelas internas de pagamentos/eventos.
  const antesNegativas = await um('select status, pago_ate, plano_id from public.assinaturas where empresa_id = $1', [empW])
  await comoUsuario(donoW, async () => {
    await esperaErro('A2 negativa: dono não executa a RPC de confirmar pagamento', () =>
      db.query(`select public.cobranca_pagamento_confirmar('evt_a2_pendente', $1, 'pay_invasor', 'sub_webhook_001', 'cus_webhook_001', 79.9, '2026-12-16')`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não executa a RPC de estornar pagamento', () =>
      db.query(`select public.cobranca_pagamento_estornar('evt_a2_pendente', $1, 'pay_a2_pendente')`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não executa a RPC de cancelar cobrança', () =>
      db.query(`select public.cobranca_pagamento_cancelar('evt_a2_pendente', $1, 'pay_a2_pendente')`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não executa a RPC de cancelar assinatura', () =>
      db.query(`select public.cobranca_assinatura_cancelar('evt_a2_pendente', $1)`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não executa a RPC de marcar evento', () =>
      db.query(`select public.cobranca_evento_marcar('evt_a2_pendente', 'prorrogado', $1, true)`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não executa a RPC de resolver empresa', () =>
      db.query(`select public.cobranca_empresa_por_asaas('sub_webhook_001', null, null)`), 'permission denied')
    await esperaErro('A2 negativa: dono não lê cobranca_pagamentos', () =>
      db.query('select * from public.cobranca_pagamentos'), 'permission denied')
    await esperaErro('A2 negativa: dono não insere pagamento direto', () =>
      db.query(`insert into public.cobranca_pagamentos (asaas_pagamento_id, empresa_id, status) values ('pay_invasor', $1, 'cancelado')`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não altera pagamento', () =>
      db.query(`update public.cobranca_pagamentos set status = 'estornado'`), 'permission denied')
    await esperaErro('A2 negativa: dono não apaga pagamento', () =>
      db.query('delete from public.cobranca_pagamentos'), 'permission denied')
    await esperaErro('A2 negativa: dono não altera pago_ate da própria assinatura', () =>
      db.query(`update public.assinaturas set pago_ate = now() + interval '10 years' where empresa_id = $1`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: dono não cancela a própria assinatura', () =>
      db.query(`update public.assinaturas set status = 'cancelada' where empresa_id = $1`, [empW]), 'permission denied')
  })
  await comoUsuario(null, async () => {
    await esperaErro('A2 negativa: visitante não lê cobranca_pagamentos', () =>
      db.query('select * from public.cobranca_pagamentos'), 'permission denied')
    await esperaErro('A2 negativa: visitante não chama RPC de confirmar pagamento', () =>
      db.query(`select public.cobranca_pagamento_confirmar('evt_a2_pendente', $1, 'pay_invasor')`, [empW]), 'permission denied')
    await esperaErro('A2 negativa: visitante não chama RPC de resolver empresa', () =>
      db.query(`select public.cobranca_empresa_por_asaas('sub_webhook_001', null, null)`), 'permission denied')
  })
  const depoisNegativas = await um('select status, pago_ate, plano_id from public.assinaturas where empresa_id = $1', [empW])
  confere(depoisNegativas.status === antesNegativas.status && ms(depoisNegativas.pago_ate) === ms(antesNegativas.pago_ate)
    && depoisNegativas.plano_id === antesNegativas.plano_id
    && (await um(`select count(*)::int as n from public.cobranca_pagamentos where asaas_pagamento_id = 'pay_invasor'`)).n === 0,
    'A2 negativa: tentativas de usuário/visitante não alteraram assinatura nem criaram pagamento', JSON.stringify(depoisNegativas))
}

// ----------------------------------------------------------------------
secao('Modelo fiscal (T-048 / P2) — cadastro por loja, classificação versionada e snapshot:')
{
  // Fixtures por CRT usam SOMENTE dados de teste/placeholders marcados como
  // dados do contador/matriz ("DADO-CONTADOR-*", CNPJ fictício de 14 dígitos).
  // Nenhum valor de alíquota/CST/cClassTrib real é afirmado pelo ERP.
  const det = x => JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  const fDono = await criarUsuario('fiscal.dona@galpao.test', 'Fernanda Dona Fiscal')
  const fGerente = await criarUsuario('fiscal.gerente@galpao.test', 'Geraldo Gerente Fiscal')
  const fCaixa = await criarUsuario('fiscal.caixa@galpao.test', 'Cecília Caixa Fiscal')
  const fEstoquista = await criarUsuario('fiscal.estoque@galpao.test', 'Elias Estoque Fiscal')
  const fOutro = await criarUsuario('fiscal.outro@outro.test', 'Otávio Outra Empresa')

  const empF = await comoUsuario(fDono, async () =>
    (await um(`select public.criar_empresa('Comércio Fiscal Multi', 'outro', 'Loja Pendente') as id`)).id)
  const empG = await comoUsuario(fOutro, async () =>
    (await um(`select public.criar_empresa('Outra Empresa Fiscal', 'outro', 'Loja Alheia') as id`)).id)
  const lojaPendente = await comoUsuario(fDono, async () => (await um('select id from public.lojas')).id)
  const lojaOutra = await comoUsuario(fOutro, async () => (await um('select id from public.lojas')).id)

  // Equipe da empresa F; estoquista fica restrito à primeira loja (RLS por loja).
  const convidarF = (papel, email, lojaUnica = null) => comoUsuario(fDono, async () => (await um(
    lojaUnica
      ? 'select public.criar_convite($1, $2, $3, array[$4::uuid]) as t'
      : 'select public.criar_convite($1, $2, $3) as t',
    lojaUnica ? [empF, papel, email, lojaUnica] : [empF, papel, email],
  )).t)
  const tFG = await convidarF('gerente', 'fiscal.gerente@galpao.test')
  const tFC = await convidarF('caixa', 'fiscal.caixa@galpao.test')
  const tFE = await convidarF('estoquista', 'fiscal.estoque@galpao.test', lojaPendente)
  for (const [quem, token] of [[fGerente, tFG], [fCaixa, tFC], [fEstoquista, tFE]]) {
    await comoUsuario(quem, () => db.query('select public.aceitar_convite($1)', [token]))
  }
  // Plano cortesia só para o teste comportar várias lojas (cada uma com CRT próprio).
  await db.query(`update public.assinaturas set plano_id = 'cortesia', status = 'cortesia' where empresa_id = $1`, [empF])

  // ───────────────────────── 1) Cadastro fiscal por loja ─────────────────────────
  const vistaInicial = await comoUsuario(fDono, async () =>
    (await db.query('select * from public.fiscal_cadastro_loja where loja_id = $1', [lojaPendente])).rows[0])
  confere(
    vistaInicial
      && vistaInicial.obrigacoes_ativas === false && vistaInicial.situacao === 'pendente'
      && vistaInicial.cnpj === null && vistaInicial.inscricao_estadual === null
      && vistaInicial.inscricao_municipal === null && vistaInicial.serie === null
      && vistaInicial.certificado_ou_procuracao === null && vistaInicial.crt === null
      && vistaInicial.regime_ibs_cbs === null && vistaInicial.ambiente === 'homologacao'
      && vistaInicial.endereco === null && vistaInicial.uf === null
      && vistaInicial.cod_municipio_ibge === null && vistaInicial.cep === null
      && vistaInicial.pendencias.length === 11,
    'cadastro fiscal: loja nova nasce pendente e sem CRT/CNPJ/inscrições/série/certificado/endereço/UF/IBGE/CEP presumidos (ambiente homologação)',
    det(vistaInicial),
  )
  confere(
    vistaInicial.pendencias.some(p => p.includes('CNPJ'))
      && vistaInicial.pendencias.some(p => p.includes('inscrição estadual'))
      && vistaInicial.pendencias.some(p => p.includes('inscrição municipal'))
      && vistaInicial.pendencias.some(p => p.includes('série fiscal'))
      && vistaInicial.pendencias.some(p => p.includes('certificado A1 ou a procuração RFB'))
      && vistaInicial.pendencias.some(p => p.includes('regime tributário (CRT)'))
      && vistaInicial.pendencias.some(p => p.includes('regime de IBS/CBS'))
      && vistaInicial.pendencias.includes('Informe o endereço da loja (rua, número, bairro, cidade).')
      && vistaInicial.pendencias.includes('Informe a UF da loja.')
      && vistaInicial.pendencias.includes('Informe o código IBGE do município da loja.')
      && vistaInicial.pendencias.includes('Informe o CEP da loja.'),
    'cadastro fiscal: cada campo vazio aparece como pendência explícita em pt-BR (inclui endereço/UF/IBGE/CEP)',
    det(vistaInicial.pendencias),
  )
  // T-064: coluna lojas.cep (check de 8 dígitos, grant da coluna e normalização no gatilho).
  const colunaCep = await um(`select exists(
    select 1 from information_schema.columns where table_schema = 'public' and table_name = 'lojas' and column_name = 'cep'
  ) as col, has_column_privilege('authenticated', 'public.lojas', 'cep', 'update') as grant_ok,
  to_regprocedure('app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text)') is null as antiga_removida,
  to_regprocedure('app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text, text, text, text, text)') is not null as nova_ok`)
  confere(colunaCep.col && colunaCep.grant_ok && colunaCep.antiga_removida && colunaCep.nova_ok,
    'T-064: lojas.cep existe com grant update para authenticated; pendências só na versão de 12 args', det(colunaCep))
  const msgInvalidas = await um(
    `select app.fiscal_cadastro_pendencias('00000000000101', 'ISENTO', 'ISENTO', 1::smallint, 'certificado_a1', 1::smallint, 'simples_das', 'homologacao',
       'Rua X, 1, Centro, Cidade - BA', 'XX', '123', '12345') as p`)
  confere(
    msgInvalidas.p.includes('UF da loja inválida: use a sigla do estado (ex.: BA).')
      && msgInvalidas.p.includes('Código IBGE inválido: são 7 dígitos do município.')
      && msgInvalidas.p.includes('CEP da loja inválido: informe os 8 dígitos.'),
    'T-064: UF/IBGE/CEP preenchidos errados geram as mensagens exatas de inválido (vazio só gera "Informe")',
    det(msgInvalidas.p),
  )

  // Só o dono edita; os demais papéis e outra empresa não alteram nada.
  for (const [quem, rotulo] of [[fGerente, 'gerente'], [fCaixa, 'caixa'], [fEstoquista, 'estoquista']]) {
    await comoUsuario(quem, () => semEfeito(`cadastro fiscal: ${rotulo} não edita dados fiscais da loja`, () =>
      db.query(`update public.lojas set cnpj = '00000000000001', crt = 1 where id = $1`, [lojaPendente])))
  }
  await comoUsuario(fOutro, () => semEfeito('cadastro fiscal: dono de outra empresa não edita a loja', () =>
    db.query(`update public.lojas set cnpj = '00000000000001' where id = $1`, [lojaPendente])))
  await comoUsuario(fDono, () => semEfeito('cadastro fiscal: dono não edita loja de outra empresa', () =>
    db.query(`update public.lojas set cnpj = '00000000000001' where id = $1`, [lojaOutra])))
  await comoUsuario(fCaixa, async () => {
    const v = (await db.query('select loja_id from public.fiscal_cadastro_loja')).rows
    confere(v.length === 1 && v[0].loja_id === lojaPendente, 'cadastro fiscal: caixa lê a visão só da própria empresa (RLS)')
  })
  await comoUsuario(fOutro, async () => {
    const v = (await db.query('select loja_id from public.fiscal_cadastro_loja')).rows
    confere(v.length === 1 && v[0].loja_id === lojaOutra, 'cadastro fiscal: outra empresa só enxerga a própria loja', det(v))
  })

  // Validações e defaults bloqueantes (só o dono consegue chegar ao gatilho).
  await comoUsuario(fDono, async () => {
    await esperaErro('cadastro fiscal: CNPJ fora dos 14 dígitos é recusado', () =>
      db.query(`update public.lojas set cnpj = '123' where id = $1`, [lojaPendente]), 'CNPJ da loja inválido')
    await esperaErro('cadastro fiscal: série fora de 1 a 999 é recusada', () =>
      db.query(`update public.lojas set serie_fiscal = 0 where id = $1`, [lojaPendente]), 'Série fiscal inválida')
    await esperaErro('cadastro fiscal: indicador de certificado/procuração inválido é recusado', () =>
      db.query(`update public.lojas set certificado_ou_procuracao = 'senha_solta' where id = $1`, [lojaPendente]), 'Indicador de certificado ou procuração inválido')
    await esperaErro('cadastro fiscal: regime de IBS/CBS fora do domínio é recusado', () =>
      db.query(`update public.lojas set regime_ibs_cbs = 'inventado' where id = $1`, [lojaPendente]), 'Regime de IBS/CBS inválido')
    await esperaErro('cadastro fiscal: CRT fora de 1..4 é recusado', () =>
      db.query(`update public.lojas set crt = 9 where id = $1`, [lojaPendente]), 'Regime tributário (CRT) inválido')

    // Preenche só parte: normaliza CNPJ com máscara, apara textos e troca vazio por null.
    await db.query(`update public.lojas set cnpj = '00.000.000/0001-01', ie = ' ISENTO ', im = '' where id = $1`, [lojaPendente])
    const parcial = (await db.query('select * from public.fiscal_cadastro_loja where loja_id = $1', [lojaPendente])).rows[0]
    confere(
      parcial.cnpj === '00000000000101' && parcial.inscricao_estadual === 'ISENTO' && parcial.inscricao_municipal === null
      && parcial.obrigacoes_ativas === false && parcial.situacao === 'pendente' && parcial.pendencias.length === 9,
      'cadastro fiscal: preenchimento parcial normaliza CNPJ/IE e mantém obrigações desligadas com as 9 pendências restantes',
      det(parcial),
    )
    await esperaErro('cadastro fiscal: produção bloqueada enquanto houver pendência', () =>
      db.query(`update public.lojas set ambiente_fiscal = 'producao' where id = $1`, [lojaPendente]), 'Ambiente de produção bloqueado')
    // T-064: normalização dos campos novos no gatilho e check de 8 dígitos no CEP.
    await db.query(`update public.lojas set endereco = ' Rua Teste, 100, Centro, Cidade - BA ', uf = 'ba',
      cod_municipio_ibge = '29.183-57', cep = '44750-000' where id = $1`, [lojaPendente])
    const normalizada = (await db.query('select * from public.fiscal_cadastro_loja where loja_id = $1', [lojaPendente])).rows[0]
    confere(
      normalizada.endereco === 'Rua Teste, 100, Centro, Cidade - BA' && String(normalizada.uf).trim() === 'BA'
      && normalizada.cod_municipio_ibge === '2918357' && normalizada.cep === '44750000',
      'T-064: gatilho normaliza endereço/UF/IBGE/CEP (UF maiúscula, IBGE/CEP só dígitos)',
      det(normalizada),
    )
    await esperaErro('T-064: CEP fora de 8 dígitos é recusado pelo check do banco', () =>
      db.query(`update public.lojas set cep = '12345' where id = $1`, [lojaPendente]), 'lojas_cep_check')
    let erroProducaoCep = null
    try {
      await db.query(`update public.lojas set endereco = null, ambiente_fiscal = 'producao' where id = $1`, [lojaPendente])
    } catch (e) {
      erroProducaoCep = e
    }
    confere(
      erroProducaoCep && /Ambiente de produção bloqueado/.test(erroProducaoCep.message)
        && /Informe o endereço da loja/.test(erroProducaoCep.message)
        && erroProducaoCep.hint === 'CADASTRO_FISCAL_PENDENTE',
      'T-064: produção com endereço/CEP faltando é recusada pelo gatilho com hint CADASTRO_FISCAL_PENDENTE',
      String(erroProducaoCep?.message) + ' hint=' + erroProducaoCep?.hint,
    )
    await db.query(`update public.lojas set endereco = 'Rua Teste, 100, Centro, Cidade - BA' where id = $1`, [lojaPendente])
  })

  // Primeira fixture (CRT 1 Simples) completa a loja principal.
  const fixtures = [
    { chave: 'crt1_simples', nome: 'Loja Pendente', ie: 'FIXTURE-IE-CRT1', im: 'ISENTO', serie: 11, cert: 'certificado_a1', crt: 1, regime: 'simples_das', rotulo: 'CRT 1 (Simples Nacional)', matriz: 'DADO-CONTADOR-MATRIZ-CRT1-SIMPLES', endereco: 'Rua Fixture, 100, Centro, Cidade - BA', uf: 'BA', ibge: '2918357', cep: '44750000' },
    { chave: 'crt2_sublimite', nome: 'Loja CRT2 Excesso Sublimite', ie: 'FIXTURE-IE-CRT2', im: 'FIXTURE-IM-CRT2', serie: 22, cert: 'procuracao_rfb', crt: 2, regime: 'simples_das', rotulo: 'CRT 2 (Simples com excesso de sublimite)', matriz: 'DADO-CONTADOR-MATRIZ-CRT2-SUBLIMITE', endereco: 'Rua Fixture, 200, Centro, Cidade - BA', uf: 'BA', ibge: '2918357', cep: '44750001' },
    { chave: 'crt3_presumido', nome: 'Loja CRT3 Presumido', ie: 'FIXTURE-IE-CRT3P', im: 'FIXTURE-IM-CRT3P', serie: 33, cert: 'certificado_a1', crt: 3, regime: 'regime_normal', rotulo: 'CRT 3 (Lucro Presumido)', matriz: 'DADO-CONTADOR-MATRIZ-CRT3-PRESUMIDO', endereco: 'Rua Fixture, 300, Centro, Cidade - BA', uf: 'BA', ibge: '2918357', cep: '44750002' },
    { chave: 'crt3_real', nome: 'Loja CRT3 Real', ie: 'FIXTURE-IE-CRT3R', im: 'FIXTURE-IM-CRT3R', serie: 34, cert: 'procuracao_rfb', crt: 3, regime: 'regime_normal', rotulo: 'CRT 3 (Lucro Real)', matriz: 'DADO-CONTADOR-MATRIZ-CRT3-REAL', endereco: 'Rua Fixture, 400, Centro, Cidade - BA', uf: 'BA', ibge: '2918357', cep: '44750003' },
    { chave: 'crt4_mei', nome: 'Loja CRT4 MEI', ie: 'FIXTURE-IE-CRT4', im: 'FIXTURE-IM-CRT4', serie: 44, cert: 'procuracao_rfb', crt: 4, regime: 'simples_das', rotulo: 'CRT 4 (MEI)', matriz: 'DADO-CONTADOR-MATRIZ-CRT4-MEI', endereco: 'Rua Fixture, 500, Centro, Cidade - BA', uf: 'BA', ibge: '2918357', cep: '44750004' },
    { chave: 'crt1_regular_opcao', nome: 'Loja CRT1 Opcao Regime Regular IBS CBS', ie: 'FIXTURE-IE-CRT1R', im: 'FIXTURE-IM-CRT1R', serie: 55, cert: 'certificado_a1', crt: 1, regime: 'regular_opcao', rotulo: 'Simples com opcao pelo regime regular de IBS/CBS', matriz: 'DADO-CONTADOR-MATRIZ-CRT1-REGIME-REGULAR', endereco: 'Rua Fixture, 600, Centro, Cidade - BA', uf: 'BA', ibge: '2918357', cep: '44750005' },
  ]
  fixtures.forEach((f, i) => { f.cnpj = i === 0 ? '00000000000101' : String(2000 + i * 11).padStart(14, '0') })
  const lojasCrt = { crt1_simples: lojaPendente }

  await comoUsuario(fDono, async () => {
    await db.query(`update public.lojas set ie = $2, im = $3, serie_fiscal = $4, certificado_ou_procuracao = $5,
      crt = $6, regime_ibs_cbs = $7, endereco = $8, uf = $9, cod_municipio_ibge = $10, cep = $11 where id = $1`,
      [lojaPendente, fixtures[0].ie, fixtures[0].im, fixtures[0].serie, fixtures[0].cert, fixtures[0].crt, fixtures[0].regime,
        fixtures[0].endereco, fixtures[0].uf, fixtures[0].ibge, fixtures[0].cep])
    const completa = (await db.query('select * from public.fiscal_cadastro_loja where loja_id = $1', [lojaPendente])).rows[0]
    confere(completa.obrigacoes_ativas === true && completa.situacao === 'completo' && completa.pendencias.length === 0,
      'cadastro fiscal: com todos os dados do contador a loja CRT 1 fica completa (obrigações ativas)', det(completa))
    await db.query(`update public.lojas set ambiente_fiscal = 'producao' where id = $1`, [lojaPendente])
    confere((await db.query('select ambiente from public.fiscal_cadastro_loja where loja_id = $1', [lojaPendente])).rows[0].ambiente === 'producao',
      'cadastro fiscal: ambiente produção é permitido quando o cadastro está completo')
    await db.query(`update public.lojas set ambiente_fiscal = 'homologacao' where id = $1`, [lojaPendente])

    for (const f of fixtures.slice(1)) {
      const nova = await um(`insert into public.lojas
        (empresa_id, nome, cnpj, ie, im, serie_fiscal, certificado_ou_procuracao, crt, regime_ibs_cbs,
         endereco, uf, cod_municipio_ibge, cep)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
        [empF, f.nome, f.cnpj, f.ie, f.im, f.serie, f.cert, f.crt, f.regime, f.endereco, f.uf, f.ibge, f.cep])
      lojasCrt[f.chave] = nova.id
      const v = (await db.query('select * from public.fiscal_cadastro_loja where loja_id = $1', [nova.id])).rows[0]
      confere(
        v.obrigacoes_ativas === true && v.situacao === 'completo' && v.pendencias.length === 0
        && v.cnpj === f.cnpj && v.inscricao_estadual === f.ie && v.inscricao_municipal === f.im
        && v.serie === f.serie && v.certificado_ou_procuracao === f.cert
        && v.crt === f.crt && v.regime_ibs_cbs === f.regime && v.ambiente === 'homologacao'
        && v.endereco === f.endereco && String(v.uf).trim() === f.uf && v.cod_municipio_ibge === f.ibge && v.cep === f.cep,
        `cadastro fiscal ${f.rotulo}: dados próprios completos (sem herdar valores de outra loja)`, det(v))
    }
  })
  const vistasCrt = await comoUsuario(fDono, async () => (await db.query('select * from public.fiscal_cadastro_loja')).rows)
  confere(
    vistasCrt.length === fixtures.length
      && new Set(vistasCrt.map(v => v.cnpj)).size === fixtures.length
      && new Set(vistasCrt.map(v => v.serie)).size === fixtures.length
      && new Set(vistasCrt.map(v => `${v.crt}:${v.regime_ibs_cbs}:${v.certificado_ou_procuracao}`)).size === fixtures.length,
    'cadastro fiscal: 6 lojas com CRT/regime/certificado/série/CNPJ próprios e distintos (1 Simples, 2 sublimite, 3 Presumido, 3 Real, 4 MEI, Simples regime regular)',
    det(vistasCrt.map(v => ({ loja: v.loja_nome, crt: v.crt, regime: v.regime_ibs_cbs, serie: v.serie, cert: v.certificado_ou_procuracao }))),
  )

  // ───────────────────────── 2) Classificação fiscal versionada ─────────────────────────
  const classPendente = await comoUsuario(fDono, async () => um(
    `insert into public.fiscal_classificacao (empresa_id, codigo) values ($1, 'FIXTURE-PENDENTE') returning id, versao, situacao`, [empF]))
  confere(Number(classPendente.versao) === 1 && classPendente.situacao === 'pendente',
    'classificação: nasce pendente na versão 1 (default bloqueante, sem dados fiscais presumidos)', det(classPendente))
  await comoUsuario(fDono, () => esperaErro('classificação: ativa sem os dados do contador/matriz é recusada pelo banco', () =>
    db.query(`insert into public.fiscal_classificacao (empresa_id, codigo, situacao, crt, regime_ibs_cbs)
      values ($1, 'FIXTURE-INCOMPLETA', 'ativa', 1, 'simples_das')`, [empF]), 'fiscal_classificacao_ativa_completa_check'))

  const classificacoes = {}
  for (const f of fixtures) {
    const suffix = f.chave.toUpperCase()
    classificacoes[f.chave] = await comoUsuario(fDono, async () => um(
      `insert into public.fiscal_classificacao
        (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
         cst_ibs_cbs, cclass_trib, vigente_de, vigente_ate, fonte)
       values ($1, $2, 'ativa', $3, $4, $5, $6, $7, 0, $8, $9, current_date - 1, null, $10)
       returning id, codigo, versao, situacao, crt, regime_ibs_cbs`,
      [empF, `FIXTURE-CLASS-${suffix}`, f.crt, f.regime,
        `DADO-CONTADOR-NCM-${suffix}`, `DADO-CONTADOR-CFOP-${suffix}`, `DADO-CONTADOR-CST-CSOSN-${suffix}`,
        `DADO-CONTADOR-CST-IBS-CBS-${suffix}`, `DADO-CONTADOR-CCLASSTRIB-${suffix}`,
        `DADO-CONTADOR-FONTE-MATRIZ-${suffix}`]))
  }
  confere(
    Object.values(classificacoes).every(c => c.id && Number(c.versao) === 1 && c.situacao === 'ativa' && c.codigo.startsWith('FIXTURE-CLASS-')),
    'classificação: versões ativas por CRT criadas com placeholders marcados como dados do contador/matriz (sem CST/cClassTrib inventados)',
    det(Object.values(classificacoes)),
  )
  const classOutra = await comoUsuario(fOutro, async () => um(
    `insert into public.fiscal_classificacao
      (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
       cst_ibs_cbs, cclass_trib, vigente_de, fonte)
     values ($1, 'FIXTURE-OUTRA-EMPRESA', 'ativa', 1, 'simples_das',
       'DADO-CONTADOR-NCM-OUTRA', 'DADO-CONTADOR-CFOP-OUTRA', 'DADO-CONTADOR-CST-OUTRA', 0,
       'DADO-CONTADOR-CST-IBS-CBS-OUTRA', 'DADO-CONTADOR-CCLASSTRIB-OUTRA', current_date - 1, 'DADO-CONTADOR-FONTE-OUTRA')
     returning id`, [empG]))
  const classVencida = await comoUsuario(fDono, async () => um(
    `insert into public.fiscal_classificacao
      (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
       cst_ibs_cbs, cclass_trib, vigente_de, vigente_ate, fonte)
     values ($1, 'FIXTURE-VENCIDA', 'ativa', 1, 'simples_das',
       'DADO-CONTADOR-NCM-VENCIDA', 'DADO-CONTADOR-CFOP-VENCIDA', 'DADO-CONTADOR-CST-VENCIDA', 0,
       'DADO-CONTADOR-CST-IBS-CBS-VENCIDA', 'DADO-CONTADOR-CCLASSTRIB-VENCIDA',
       current_date - 10, current_date - 1, 'DADO-CONTADOR-FONTE-VENCIDA')
     returning id`, [empF]))
  const classFutura = await comoUsuario(fDono, async () => um(
    `insert into public.fiscal_classificacao
      (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
       cst_ibs_cbs, cclass_trib, vigente_de, vigente_ate, fonte)
     values ($1, 'FIXTURE-FUTURA', 'ativa', 1, 'simples_das',
       'DADO-CONTADOR-NCM-FUTURA', 'DADO-CONTADOR-CFOP-FUTURA', 'DADO-CONTADOR-CST-FUTURA', 0,
       'DADO-CONTADOR-CST-IBS-CBS-FUTURA', 'DADO-CONTADOR-CCLASSTRIB-FUTURA',
       current_date + 10, null, 'DADO-CONTADOR-FONTE-FUTURA')
     returning id`, [empF]))

  // Permissões e RLS da classificação: só dono grava; versão é imutável.
  await comoUsuario(fGerente, () => esperaErro('classificação: gerente não cria classificação (só dono)', () =>
    db.query(`insert into public.fiscal_classificacao (empresa_id, codigo) values ($1, 'FIXTURE-GERENTE')`, [empF]), 'row-level security'))
  await comoUsuario(fCaixa, () => esperaErro('classificação: caixa não cria classificação', () =>
    db.query(`insert into public.fiscal_classificacao (empresa_id, codigo) values ($1, 'FIXTURE-CAIXA')`, [empF]), 'row-level security'))
  await comoUsuario(fDono, () => esperaErro('classificação: dono não cria classificação para outra empresa', () =>
    db.query(`insert into public.fiscal_classificacao (empresa_id, codigo) values ($1, 'FIXTURE-INVASAO')`, [empG]), 'row-level security'))
  await comoUsuario(fOutro, async () => {
    const n = (await um('select count(*)::int as n from public.fiscal_classificacao')).n
    confere(n === 1, 'classificação: outra empresa só vê a própria classificação (RLS multiempresa)', String(n))
  })
  await comoUsuario(fDono, async () => {
    await esperaErro('classificação: dono não altera versão já gravada', () =>
      db.query(`update public.fiscal_classificacao set fonte = 'inventada' where id = $1`, [classificacoes.crt1_simples.id]), 'permission denied')
    await esperaErro('classificação: dono não apaga versão já gravada', () =>
      db.query('delete from public.fiscal_classificacao where id = $1', [classificacoes.crt1_simples.id]), 'permission denied')
    await esperaErro('classificação: versão repetida é recusada', () =>
      db.query(`insert into public.fiscal_classificacao
        (empresa_id, codigo, versao, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
         cst_ibs_cbs, cclass_trib, vigente_de, fonte)
       values ($1, $2, 1, 'ativa', 1, 'simples_das', 'DADO-CONTADOR-NCM-X', 'DADO-CONTADOR-CFOP-X',
         'DADO-CONTADOR-CST-X', 0, 'DADO-CONTADOR-CST-IBS-CBS-X', 'DADO-CONTADOR-CCLASSTRIB-X',
         current_date, 'DADO-CONTADOR-FONTE-X')`, [empF, classificacoes.crt1_simples.codigo]), 'deve ser maior que a última versão')
    await esperaErro('classificação: vigência não pode começar antes da versão anterior', () =>
      db.query(`insert into public.fiscal_classificacao
        (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
         cst_ibs_cbs, cclass_trib, vigente_de, fonte)
       values ($1, $2, 'ativa', 1, 'simples_das', 'DADO-CONTADOR-NCM-X', 'DADO-CONTADOR-CFOP-X',
         'DADO-CONTADOR-CST-X', 0, 'DADO-CONTADOR-CST-IBS-CBS-X', 'DADO-CONTADOR-CCLASSTRIB-X',
         current_date - 5, 'DADO-CONTADOR-FONTE-X')`, [empF, classificacoes.crt1_simples.codigo]), 'não pode começar antes')
  })
  await esperaErro('classificação: histórico imutável mesmo para o administrador do banco', () =>
    db.query(`update public.fiscal_classificacao set fonte = 'x' where id = $1`, [classificacoes.crt1_simples.id]), 'versionada')
  await esperaErro('classificação: exclusão bloqueada pelo gatilho de histórico', () =>
    db.query('delete from public.fiscal_classificacao where id = $1', [classificacoes.crt1_simples.id]), 'versionada')

  // Produtos: salvar_produto (edição/cadastro) aceita só classificação válida.
  const produtos = {}
  for (const f of fixtures) {
    const c = classificacoes[f.chave]
    produtos[f.chave] = await comoUsuario(fDono, async () => (await um(
      'select public.salvar_produto($1, null, $2, $3::jsonb) as id',
      [empF, det({ nome: `Produto ${f.rotulo}`, unidade: 'un', preco_venda: 10, controla_estoque: false, classificacao_fiscal_id: c.id }), '[]'],
    )).id)
  }
  const produtosComClass = (await db.query(
    `select id, classificacao_fiscal_id from public.produtos where empresa_id = $1 and id = any($2::uuid[])`,
    [empF, Object.values(produtos)],
  )).rows
  confere(
    Object.values(produtos).every(Boolean) && produtosComClass.length === fixtures.length
      && produtosComClass.every(p => Object.values(classificacoes).some(c => c.id === p.classificacao_fiscal_id)),
    'classificação: salvar_produto grava a classificação versionada em cada fixture por CRT',
    det(produtosComClass),
  )
  const idNovo = () => crypto.randomUUID()
  await comoUsuario(fDono, async () => {
    const salvar = dados => db.query('select public.salvar_produto($1, null, $2, $3::jsonb)', [empF, det(dados), '[]'])
    await esperaErro('produto: classificação pendente é rejeitada', () =>
      salvar({ nome: 'Inválido Pendente', unidade: 'un', classificacao_fiscal_id: classPendente.id }), 'Classificação fiscal pendente')
    await esperaErro('produto: classificação vencida é rejeitada', () =>
      salvar({ nome: 'Inválido Vencido', unidade: 'un', classificacao_fiscal_id: classVencida.id }), 'Classificação fiscal vencida')
    await esperaErro('produto: classificação ainda não vigente é rejeitada', () =>
      salvar({ nome: 'Inválido Futuro', unidade: 'un', classificacao_fiscal_id: classFutura.id }), 'ainda não vigente')
    await esperaErro('produto: classificação de outra empresa é rejeitada', () =>
      salvar({ nome: 'Inválido Outra Empresa', unidade: 'un', classificacao_fiscal_id: classOutra.id }), 'não encontrada nesta empresa')
    await esperaErro('produto: classificação inexistente é rejeitada', () =>
      salvar({ nome: 'Inválido Inexistente', unidade: 'un', classificacao_fiscal_id: idNovo() }), 'não encontrada nesta empresa')
    await esperaErro('produto: identificador de classificação malformado é rejeitado', () =>
      salvar({ nome: 'Inválido Formato', unidade: 'un', classificacao_fiscal_id: 'nao-e-uuid' }), 'identificador fora do formato esperado')
    await esperaErro('produto: alíquota livre de IBS/CBS não é aceita', () =>
      salvar({ nome: 'Inválido Alíquota', unidade: 'un', ibs_aliquota: 5 }), 'Alíquota livre de IBS/CBS não é aceita')
    await esperaErro('produto: alíquota livre de CBS não é aceita', () =>
      salvar({ nome: 'Inválido Alíquota CBS', unidade: 'un', cbs_aliquota: '2.5' }), 'Alíquota livre de IBS/CBS não é aceita')
    await esperaErro('produto: insert direto com classificação vencida também é barrado', () =>
      db.query(`insert into public.produtos (empresa_id, nome, unidade, classificacao_fiscal_id) values ($1, 'Direto Vencido', 'un', $2)`,
        [empF, classVencida.id]), 'Classificação fiscal vencida')

    // Edição positiva: renomeia mantendo a classificação válida; sem a chave, preserva a classificação.
    await db.query(`select public.salvar_produto($1, $2, $3::jsonb, '[]'::jsonb)`,
      [empF, produtos.crt1_simples, det({ nome: 'Produto CRT 1 renomeado', unidade: 'un', preco_venda: 12 })])
    const preservado = (await um('select nome, classificacao_fiscal_id from public.produtos where id = $1', [produtos.crt1_simples]))
    confere(preservado.nome === 'Produto CRT 1 renomeado' && preservado.classificacao_fiscal_id === classificacoes.crt1_simples.id,
      'produto: editar sem reenviar a classificação preserva a versão válida', det(preservado))

    // Limpar classificação (null) é permitido: obrigações ficam desligadas, sem presumir nada.
    const descartavel = (await um('select public.salvar_produto($1, null, $2::jsonb, $3::jsonb) as id',
      [empF, det({ nome: 'Produto Descartável', unidade: 'un', classificacao_fiscal_id: classificacoes.crt2_sublimite.id }), '[]'])).id
    await db.query(`select public.salvar_produto($1, $2, $3::jsonb, '[]'::jsonb)`,
      [empF, descartavel, det({ nome: 'Produto Descartável', unidade: 'un', classificacao_fiscal_id: null })])
    confere((await um('select classificacao_fiscal_id from public.produtos where id = $1', [descartavel])).classificacao_fiscal_id === null,
      'produto: remover a classificação deixa o vínculo nulo (pendência explícita, nunca valor presumido)')
  })

  // Colunas livres de IBS/CBS foram removidas do modelo.
  const colunasProduto = (await db.query(`select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'produtos'
      and column_name in ('ibs_aliquota', 'cbs_aliquota', 'classificacao_fiscal_id') order by 1`)).rows.map(r => r.column_name)
  confere(colunasProduto.length === 1 && colunasProduto[0] === 'classificacao_fiscal_id',
    'produtos: ibs_aliquota/cbs_aliquota removidas; resta apenas classificacao_fiscal_id', colunasProduto.join(','))

  // Importação de catálogo: aceita classificação válida por código/id e rejeita inválida/vencida.
  await comoUsuario(fDono, async () => {
    const r = (await um('select public.importar_catalogo($1, $2, $3::jsonb) as r', [empF, lojasCrt.crt1_simples, det([
      { linha: 2, nome: 'Importado Classificação Código', codigo_interno: 'IMP-CLASS-COD', unidade: 'un', preco_venda: 5, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_codigo: classificacoes.crt3_presumido.codigo, codigos: [] },
      { linha: 3, nome: 'Importado Classificação Id', codigo_interno: 'IMP-CLASS-ID', unidade: 'un', preco_venda: 6, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_id: classificacoes.crt3_real.id, codigos: [] },
      { linha: 4, nome: 'Importado Classificação Vencida', codigo_interno: 'IMP-CLASS-VENCIDA', unidade: 'un', preco_venda: 7, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_codigo: 'FIXTURE-VENCIDA', codigos: [] },
      { linha: 5, nome: 'Importado Classificação Pendente', codigo_interno: 'IMP-CLASS-PENDENTE', unidade: 'un', preco_venda: 8, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_codigo: 'FIXTURE-PENDENTE', codigos: [] },
      { linha: 6, nome: 'Importado Classificação Inexistente', codigo_interno: 'IMP-CLASS-NENHUMA', unidade: 'un', preco_venda: 9, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_codigo: 'NAO-EXISTE', codigos: [] },
      { linha: 7, nome: 'Importado Alíquota Livre', codigo_interno: 'IMP-CLASS-LIVRE', unidade: 'un', preco_venda: 9, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', ibs_aliquota: '5', codigos: [] },
      { linha: 8, nome: 'Importado Classificação de Outra Empresa', codigo_interno: 'IMP-CLASS-OUTRA', unidade: 'un', preco_venda: 9, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_id: classOutra.id, codigos: [] },
      { linha: 9, nome: 'Importado Classificação Futura', codigo_interno: 'IMP-CLASS-FUTURA', unidade: 'un', preco_venda: 9, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_id: classFutura.id, codigos: [] },
    ])])).r
    const erros = Object.fromEntries(r.erros.map(e => [e.linha, e.mensagem]))
    confere(r.criados === 2 && r.erros.length === 6,
      'importação: só as linhas com classificação válida são criadas; as inválidas voltam como erro por linha', det(r))
    confere(
      /vencida/i.test(erros[4] ?? '') && /pendente/i.test(erros[5] ?? '') && /não encontrada/i.test(erros[6] ?? '')
      && /Alíquota livre de IBS\/CBS/i.test(erros[7] ?? '') && /não encontrada nesta empresa/i.test(erros[8] ?? '')
      && /ainda não vigente/i.test(erros[9] ?? ''),
      'importação: classificação vencida, pendente, inexistente, futura, de outra empresa e alíquota livre são rejeitadas com motivo em pt-BR',
      det(erros),
    )
    const importados = (await db.query(`select codigo_interno, classificacao_fiscal_id from public.produtos
      where empresa_id = $1 and codigo_interno in ('IMP-CLASS-COD', 'IMP-CLASS-ID') order by codigo_interno`, [empF])).rows
    confere(
      importados.length === 2
        && importados[0].classificacao_fiscal_id === classificacoes.crt3_presumido.id
        && importados[1].classificacao_fiscal_id === classificacoes.crt3_real.id,
      'importação: linhas válidas guardam a versão da classificação (por código vigente e por id)', det(importados),
    )
    const rejeitados = (await um(`select count(*)::int as n from public.produtos where empresa_id = $1
      and codigo_interno in ('IMP-CLASS-VENCIDA', 'IMP-CLASS-PENDENTE', 'IMP-CLASS-NENHUMA', 'IMP-CLASS-LIVRE', 'IMP-CLASS-OUTRA', 'IMP-CLASS-FUTURA')`, [empF])).n
    confere(rejeitados === 0, 'importação: linha rejeitada não deixa produto parcial no catálogo', String(rejeitados))
  })

  // ───────────────────────── 3) Snapshot fiscal por venda/OS ─────────────────────────
  const vender = async (lojaId, produtoId, descricao, aparelho) => {
    const caixa = await comoUsuario(fDono, async () => um(
      `insert into public.caixas (empresa_id, loja_id, nome) values ($1, $2, $3) returning id`, [empF, lojaId, `Caixa ${aparelho}`]))
    await comoUsuario(fCaixa, () => db.query('select public.pdv_assumir_caixa($1, $2)', [caixa.id, aparelho]))
    const sessao = crypto.randomUUID()
    const vendaId = crypto.randomUUID()
    const total = 10
    const eventos = [
      { id: crypto.randomUUID(), tipo: 'abrir_sessao', dados: { caixa_id: caixa.id, sessao_id: sessao, aberta_em: new Date().toISOString(), valor_abertura: 0 } },
      { id: crypto.randomUUID(), tipo: 'venda', dados: {
        caixa_id: caixa.id, sessao_id: sessao, venda_id: vendaId, numero: 1, ocorrido_em: new Date().toISOString(),
        subtotal: total, desconto: 0, total, troco: 0,
        itens: [{ id: crypto.randomUUID(), ordem: 0, produto_id: produtoId, descricao, unidade: 'un', preco_tabela: total, preco_unitario: total, desconto: 0, quantidade: 1, total }],
        pagamentos: [{ id: crypto.randomUUID(), forma: '01', valor: total }],
      } },
    ]
    const r = await comoUsuario(fCaixa, async () => (await um('select public.pdv_sincronizar(1, $1, $2) as r', [aparelho, det(eventos)])).r)
    return { vendaId, resultado: r }
  }

  const snapshotsVendas = {}
  const vendasCrt = {}
  for (const f of fixtures) {
    const v = await vender(lojasCrt[f.chave], produtos[f.chave], `Produto ${f.rotulo}`, `ap-fiscal-${f.chave}`)
    vendasCrt[f.chave] = v.vendaId
    const aplicado = v.resultado.resultados.every(x => x.status === 'aplicado')
    confere(aplicado, `snapshot ${f.rotulo}: venda da fixture sincronizada pelo PDV`, det(v.resultado.resultados))
    const criados = Number(await comoUsuario(fDono, async () =>
      (await um('select public.fiscal_snapshot_registrar($1, $2, $3, $4) as n', [empF, 'venda', v.vendaId, f.matriz])).n))
    snapshotsVendas[f.chave] = criados
    const linhas = (await db.query(
      `select * from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`, [empF, v.vendaId])).rows
    const doc = linhas.find(l => l.nivel === 'documento')
    const item = linhas.find(l => l.nivel === 'item')
    const c = classificacoes[f.chave]
    const suffix = f.chave.toUpperCase()
    confere(
      criados === 2 && linhas.length === 2 && doc && item
        && doc.obrigacoes_ativas === true && doc.pendencias.length === 0
        && Number(doc.crt) === f.crt && doc.regime_ibs_cbs === f.regime && doc.ambiente === 'homologacao'
        && doc.regra_versao === f.matriz && doc.conteudo.cadastro.cnpj === f.cnpj
        && Number(doc.conteudo.cadastro.serie) === f.serie && doc.conteudo.cadastro.certificado_ou_procuracao === f.cert
        && item.obrigacoes_ativas === true && item.pendencias.length === 0
        && item.classificacao_id === c.id && item.classificacao_codigo === c.codigo && Number(item.classificacao_versao) === 1
        && item.regra_versao === `${c.codigo}@v1`
        && item.conteudo.classificacao.ncm === `DADO-CONTADOR-NCM-${suffix}`
        && item.conteudo.classificacao.cst_ibs_cbs === `DADO-CONTADOR-CST-IBS-CBS-${suffix}`
        && item.conteudo.classificacao.cclass_trib === `DADO-CONTADOR-CCLASSTRIB-${suffix}`
        && item.conteudo.classificacao.fonte === `DADO-CONTADOR-FONTE-MATRIZ-${suffix}`
        && item.conteudo.classificacao_valida === true
        && item.loja_id === lojasCrt[f.chave] && item.descricao === `Produto ${f.rotulo}`
        && Number(item.quantidade) === 1 && Number(item.valor_total) === 10,
      `snapshot ${f.rotulo}: documento + item congelam cadastro, CRT/regime e versão da classificação (obrigações ativas, sem pendências)`,
      det({ criados, doc, item }),
    )
  }

  // OS positiva (CRT 3 Real): documento + item de estoque, registrada pelo gerente.
  const osReal = await comoUsuario(fDono, async () => um(
    `insert into public.ordens_servico (empresa_id, loja_id, cliente_nome, cliente_documento)
     values ($1, $2, 'Cliente Fixture CRT3 Real', 'DADO-TESTE-DOC') returning id, numero`, [empF, lojasCrt.crt3_real]))
  await comoUsuario(fDono, () => db.query('select public.os_definir_itens($1, $2)', [osReal.id,
    det([{ origem: 'estoque', produto_id: produtos.crt3_real, descricao: 'Item OS CRT3 Real', quantidade: 2, preco_unitario: 15 }])]))
  const criadosOs = Number(await comoUsuario(fGerente, async () =>
    (await um('select public.fiscal_snapshot_registrar($1, $2, $3, $4) as n',
      [empF, 'os', osReal.id, fixtures.find(f => f.chave === 'crt3_real').matriz])).n))
  const linhasOs = (await db.query(
    `select * from public.fiscal_snapshot where empresa_id = $1 and os_id = $2 order by nivel`, [empF, osReal.id])).rows
  const docOs = linhasOs.find(l => l.nivel === 'documento')
  const itemOs = linhasOs.find(l => l.nivel === 'item')
  const cReal = classificacoes.crt3_real
  confere(
    criadosOs === 2 && linhasOs.length === 2 && docOs && itemOs
      && docOs.origem === 'os' && docOs.venda_id === null && itemOs.item_os_id !== null && itemOs.item_venda_id === null
      && docOs.obrigacoes_ativas === true && docOs.pendencias.length === 0
      && Number(docOs.crt) === 3 && docOs.regime_ibs_cbs === 'regime_normal'
      && docOs.regra_versao === fixtures.find(f => f.chave === 'crt3_real').matriz
      && itemOs.obrigacoes_ativas === true && itemOs.classificacao_id === cReal.id
      && itemOs.regra_versao === `${cReal.codigo}@v1` && itemOs.descricao === 'Item OS CRT3 Real'
      && Number(itemOs.quantidade) === 2 && Number(itemOs.valor_total) === 30
      && itemOs.conteudo.classificacao.cst_ibs_cbs === 'DADO-CONTADOR-CST-IBS-CBS-CRT3_REAL'
      && docOs.conteudo.itens === 1,
    'snapshot OS (CRT 3 Real): documento + item de estoque congelados com versão da classificação e obrigações ativas', det({ docOs, itemOs }),
  )

  // Snapshots com pendência explícita: nunca presumem cadastro nem classificação.
  const lojaSemCadastro = await comoUsuario(fDono, async () => (await um(
    `insert into public.lojas (empresa_id, nome) values ($1, 'Loja Nova Sem Cadastro Fiscal') returning id`, [empF])).id)
  const prodSemClass = await comoUsuario(fDono, async () => (await um(
    'select public.salvar_produto($1, null, $2::jsonb, $3::jsonb) as id',
    [empF, det({ nome: 'Produto Sem Classificacao', unidade: 'un', preco_venda: 10, controla_estoque: false }), '[]'])).id)

  const vSemCadastro = await vender(lojaSemCadastro, produtos.crt1_simples, 'Produto em loja sem cadastro', 'ap-fiscal-sem-cadastro')
  const nSemCadastro = Number(await comoUsuario(fDono, async () =>
    (await um('select public.fiscal_snapshot_registrar($1, $2, $3) as n', [empF, 'venda', vSemCadastro.vendaId])).n))
  const snapSemCadastro = (await db.query(
    `select * from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`, [empF, vSemCadastro.vendaId])).rows
  const docSemCadastro = snapSemCadastro.find(s => s.nivel === 'documento')
  const itemSemCadastro = snapSemCadastro.find(s => s.nivel === 'item')
  confere(
    nSemCadastro === 2 && snapSemCadastro.length === 2
      && snapSemCadastro.every(s => s.obrigacoes_ativas === false && s.crt === null)
      && docSemCadastro.regra_versao === 'pendente'
      && docSemCadastro.pendencias.some(p => p.includes('CNPJ'))
      && itemSemCadastro.pendencias.some(p => p.includes('regime tributário (CRT)'))
      && snapSemCadastro.every(s => s.conteudo.cadastro.obrigacoes_ativas === false),
    'snapshot em loja sem cadastro: obrigações desligadas, CRT nulo, documento com regra pendente e pendências explícitas (defaults bloqueantes)',
    det(snapSemCadastro),
  )

  const vSemClass = await vender(lojasCrt.crt1_simples, prodSemClass, 'Produto sem classificação', 'ap-fiscal-sem-class')
  const nSemClass = Number(await comoUsuario(fDono, async () =>
    (await um('select public.fiscal_snapshot_registrar($1, $2, $3) as n', [empF, 'venda', vSemClass.vendaId])).n))
  const snapSemClass = (await db.query(
    `select * from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`, [empF, vSemClass.vendaId])).rows
  const itemSemClass = snapSemClass.find(s => s.nivel === 'item')
  const docSemClass = snapSemClass.find(s => s.nivel === 'documento')
  confere(
    nSemClass === 2 && docSemClass.obrigacoes_ativas === false && docSemClass.regra_versao === 'pendente'
      && itemSemClass.obrigacoes_ativas === false && itemSemClass.classificacao_id === null
      && itemSemClass.regra_versao === 'pendente' && itemSemClass.conteudo.classificacao === null
      && itemSemClass.conteudo.classificacao_valida === false
      && itemSemClass.pendencias.some(p => p.includes('Produto sem classificação fiscal aprovada pelo contador/matriz'))
      && docSemClass.pendencias.some(p => p.includes('Produto sem classificação fiscal aprovada pelo contador/matriz')),
    'snapshot de produto sem classificação: registra pendência explícita e mantém obrigações desligadas (nada inventado)',
    det({ docSemClass, itemSemClass }),
  )

  const vMismatch = await vender(lojasCrt.crt3_presumido, produtos.crt1_simples, 'Produto CRT1 em loja CRT3', 'ap-fiscal-mismatch')
  await comoUsuario(fDono, async () =>
    db.query('select public.fiscal_snapshot_registrar($1, $2, $3)', [empF, 'venda', vMismatch.vendaId]))
  const snapMismatch = (await db.query(
    `select * from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`, [empF, vMismatch.vendaId])).rows
  const itemMismatch = snapMismatch.find(s => s.nivel === 'item')
  confere(
    snapMismatch.length === 2 && snapMismatch.every(s => s.obrigacoes_ativas === false && s.regra_versao === 'pendente')
      && itemMismatch.classificacao_id === classificacoes.crt1_simples.id
      && itemMismatch.conteudo.classificacao.crt === 1 && itemMismatch.conteudo.classificacao_valida === false
      && itemMismatch.pendencias.some(p => p.includes('CRT da loja'))
      && itemMismatch.pendencias.some(p => p.includes('regime de IBS/CBS da loja')),
    'snapshot com classificação de outro regime: congela o que estava vinculado, mas marca CRT/regime divergentes como pendência',
    det(itemMismatch),
  )

  // OS com item avulso (sem produto) e OS sem itens: pendência explícita.
  const osAvulsa = await comoUsuario(fDono, async () => um(
    `insert into public.ordens_servico (empresa_id, loja_id, cliente_nome) values ($1, $2, 'Cliente Avulso') returning id`, [empF, lojasCrt.crt1_simples]))
  await comoUsuario(fDono, () => db.query('select public.os_definir_itens($1, $2)', [osAvulsa.id,
    det([{ origem: 'avulsa', descricao: 'Mão de obra avulsa', quantidade: 1, preco_unitario: 50 }])]))
  await comoUsuario(fDono, async () =>
    db.query('select public.fiscal_snapshot_registrar($1, $2, $3)', [empF, 'os', osAvulsa.id]))
  const itemAvulso = (await um(
    `select nivel, produto_id, classificacao_id, obrigacoes_ativas, pendencias, regra_versao, item_os_id
       from public.fiscal_snapshot where empresa_id = $1 and os_id = $2 and nivel = 'item'`, [empF, osAvulsa.id]))
  confere(
    itemAvulso && itemAvulso.produto_id === null && itemAvulso.classificacao_id === null
      && itemAvulso.obrigacoes_ativas === false && itemAvulso.regra_versao === 'pendente' && itemAvulso.item_os_id !== null
      && itemAvulso.pendencias.some(p => p.includes('Produto sem classificação fiscal aprovada pelo contador/matriz')),
    'snapshot OS com item avulso: sem produto/classificação vira pendência explícita (obrigações desligadas)', det(itemAvulso),
  )
  const osVazia = await comoUsuario(fDono, async () => um(
    `insert into public.ordens_servico (empresa_id, loja_id, cliente_nome) values ($1, $2, 'Cliente Sem Itens') returning id`, [empF, lojasCrt.crt3_presumido]))
  const nOsVazia = Number(await comoUsuario(fDono, async () =>
    (await um('select public.fiscal_snapshot_registrar($1, $2, $3) as n', [empF, 'os', osVazia.id])).n))
  const snapOsVazia = (await db.query(
    'select nivel, obrigacoes_ativas, pendencias, regra_versao from public.fiscal_snapshot where empresa_id = $1 and os_id = $2', [empF, osVazia.id])).rows
  confere(
    nOsVazia === 1 && snapOsVazia.length === 1 && snapOsVazia[0].nivel === 'documento'
      && snapOsVazia[0].obrigacoes_ativas === false && snapOsVazia[0].regra_versao === 'pendente'
      && snapOsVazia[0].pendencias.includes('Sem itens para o snapshot fiscal.'),
    'snapshot OS sem itens: só documento, pendência "Sem itens" e obrigações desligadas', det(snapOsVazia),
  )

  // Idempotência: repetir não duplica nem sobrescreve a versão congelada.
  const repetido = Number(await comoUsuario(fDono, async () =>
    (await um('select public.fiscal_snapshot_registrar($1, $2, $3, $4) as n',
      [empF, 'venda', vendasCrt.crt1_simples, 'DADO-TESTE-NAO-SOBRESCREVE'])).n))
  const linhasCrt1 = (await db.query(
    `select nivel, regra_versao, classificacao_id from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`,
    [empF, vendasCrt.crt1_simples])).rows
  confere(
    repetido === 0 && linhasCrt1.length === 2
      && linhasCrt1.find(l => l.nivel === 'documento').regra_versao === fixtures[0].matriz
      && linhasCrt1.find(l => l.nivel === 'item').regra_versao === `${classificacoes.crt1_simples.codigo}@v1`,
    'snapshot idempotente: repetir devolve 0, não duplica e não sobrescreve a versão da regra já congelada', det(linhasCrt1),
  )

  // Permissões e RLS do snapshot.
  await comoUsuario(fDono, async () => {
    await esperaErro('snapshot: origem inválida é recusada', () =>
      db.query(`select public.fiscal_snapshot_registrar($1, 'inventada', $2)`, [empF, vendasCrt.crt1_simples]), 'Origem inválida')
    await esperaErro('snapshot: venda inexistente é recusada', () =>
      db.query(`select public.fiscal_snapshot_registrar($1, 'venda', $2)`, [empF, idNovo()]), 'Venda não encontrada')
    await esperaErro('snapshot: dono não altera histórico direto', () =>
      db.query(`update public.fiscal_snapshot set regra_versao = 'x' where empresa_id = $1`, [empF]), 'permission denied')
    await esperaErro('snapshot: dono não apaga histórico direto', () =>
      db.query('delete from public.fiscal_snapshot where empresa_id = $1', [empF]), 'permission denied')
    await esperaErro('snapshot: dono não insere histórico direto', () =>
      db.query(`insert into public.fiscal_snapshot (empresa_id, origem, nivel, venda_id, loja_id, regra_versao)
        values ($1, 'venda', 'documento', $2, $3, 'x')`, [empF, vendasCrt.crt1_simples, lojasCrt.crt1_simples]), 'permission denied')
  })
  await comoUsuario(fCaixa, () => esperaErro('snapshot: caixa não registra snapshot', () =>
    db.query(`select public.fiscal_snapshot_registrar($1, 'venda', $2)`, [empF, vendasCrt.crt1_simples]), 'Somente dono ou gerente'))
  await comoUsuario(fEstoquista, () => esperaErro('snapshot: estoquista não registra snapshot', () =>
    db.query(`select public.fiscal_snapshot_registrar($1, 'venda', $2)`, [empF, vendasCrt.crt1_simples]), 'Somente dono ou gerente'))
  await comoUsuario(fOutro, () => esperaErro('snapshot: dono de outra empresa não registra snapshot alheio', () =>
    db.query(`select public.fiscal_snapshot_registrar($1, 'venda', $2)`, [empF, vendasCrt.crt1_simples]), 'Somente dono ou gerente'))
  await comoUsuario(fEstoquista, async () => {
    const visiveis = (await db.query('select loja_id from public.fiscal_snapshot')).rows
    confere(visiveis.length > 0 && visiveis.every(v => v.loja_id === lojaPendente),
      'snapshot: membro restrito à loja 1 só vê snapshots da loja 1 (RLS por loja)', det(visiveis))
  })
  await comoUsuario(fOutro, async () => {
    const n = (await um('select count(*)::int as n from public.fiscal_snapshot')).n
    confere(n === 0, 'snapshot: outra empresa não vê nenhum snapshot (RLS multiempresa)', String(n))
  })
  await esperaErro('snapshot: histórico imutável mesmo para o administrador do banco', () =>
    db.query(`update public.fiscal_snapshot set regra_versao = 'x' where empresa_id = $1`, [empF]), 'histórico imutável')
  await esperaErro('snapshot: exclusão bloqueada pelo gatilho de histórico', () =>
    db.query('delete from public.fiscal_snapshot where empresa_id = $1', [empF]), 'histórico imutável')
  await esperaErro('snapshot: TRUNCATE bloqueado', () =>
    db.query('truncate table public.fiscal_snapshot'), 'não pode ser apagado')
  await comoUsuario(null, async () => {
    await esperaErro('fiscal: visitante não lê o cadastro fiscal', () => db.query('select * from public.fiscal_cadastro_loja'), 'permission denied')
    await esperaErro('fiscal: visitante não lê classificações', () => db.query('select * from public.fiscal_classificacao'), 'permission denied')
    await esperaErro('fiscal: visitante não lê snapshots', () => db.query('select * from public.fiscal_snapshot'), 'permission denied')
    await esperaErro('fiscal: visitante não registra snapshot', () =>
      db.query(`select public.fiscal_snapshot_registrar($1, 'venda', $2)`, [empF, vendasCrt.crt1_simples]), 'permission denied')
  })

  // ───────────── Versão 2 da classificação: histórico antigo não muda ─────────────
  const classCrt1V2 = await comoUsuario(fDono, async () => um(
    `insert into public.fiscal_classificacao
      (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
       cst_ibs_cbs, cclass_trib, vigente_de, vigente_ate, fonte)
     values ($1, $2, 'ativa', 1, 'simples_das', 'DADO-CONTADOR-NCM-CRT1-V2', 'DADO-CONTADOR-CFOP-CRT1-V2',
       'DADO-CONTADOR-CST-CSOSN-CRT1-V2', 0, 'DADO-CONTADOR-CST-IBS-CBS-CRT1-V2',
       'DADO-CONTADOR-CCLASSTRIB-CRT1-V2', current_date, null, 'DADO-CONTADOR-FONTE-MATRIZ-CRT1-V2')
     returning id, codigo, versao, situacao`, [empF, classificacoes.crt1_simples.codigo]))
  confere(
    Number(classCrt1V2.versao) === 2 && classCrt1V2.situacao === 'ativa' && classCrt1V2.codigo === classificacoes.crt1_simples.codigo,
    'classificação: nova versão do mesmo código é numerada automaticamente (v2)', det(classCrt1V2),
  )
  await comoUsuario(fDono, async () => {
    await esperaErro('produto: edição com classificação substituída pela v2 é rejeitada', () =>
      db.query(`select public.salvar_produto($1, $2, $3::jsonb, '[]'::jsonb)`, [empF, produtos.crt1_simples,
        det({ nome: 'Produto CRT 1 v1', unidade: 'un', classificacao_fiscal_id: classificacoes.crt1_simples.id })]), 'substituída pela versão 2')
    await db.query(`select public.salvar_produto($1, $2, $3::jsonb, '[]'::jsonb)`, [empF, produtos.crt1_simples,
      det({ nome: 'Produto CRT 1 v2', unidade: 'un', preco_venda: 10, classificacao_fiscal_id: classCrt1V2.id })])
    const atual = (await um('select classificacao_fiscal_id from public.produtos where id = $1', [produtos.crt1_simples]))
    confere(atual.classificacao_fiscal_id === classCrt1V2.id, 'produto: edição aceita a versão vigente (v2) da classificação')

    const linhasV1 = det([
      { linha: 2, nome: 'Importado v1 substituída', codigo_interno: 'IMP-CLASS-V1', unidade: 'un', preco_venda: 5, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_id: classificacoes.crt1_simples.id, codigos: [] },
    ])
    const rV1 = (await um('select public.importar_catalogo($1, $2, $3::jsonb) as r', [empF, lojasCrt.crt1_simples, linhasV1])).r
    confere(rV1.criados === 0 && rV1.erros.length === 1 && /substituída pela versão 2/.test(rV1.erros[0].mensagem),
      'importação: id da versão substituída (v1) é rejeitado como erro de linha', det(rV1))
    const linhasCodigo = det([
      { linha: 2, nome: 'Importado código resolve v2', codigo_interno: 'IMP-CLASS-COD-V2', unidade: 'un', preco_venda: 5, controla_estoque: false, quantidade: 0, rastreio: 'nenhum', classificacao_fiscal_codigo: classificacoes.crt1_simples.codigo, codigos: [] },
    ])
    const rCodigo = (await um('select public.importar_catalogo($1, $2, $3::jsonb) as r', [empF, lojasCrt.crt1_simples, linhasCodigo])).r
    const importadoV2 = (await um(`select classificacao_fiscal_id from public.produtos where empresa_id = $1 and codigo_interno = 'IMP-CLASS-COD-V2'`, [empF]))
    confere(rCodigo.criados === 1 && rCodigo.erros.length === 0 && importadoV2?.classificacao_fiscal_id === classCrt1V2.id,
      'importação: código da classificação resolve a versão vigente (v2), enquanto o id vencido/substituído é rejeitado', det(rCodigo))
    confere((await um(`select count(*)::int as n from public.produtos where empresa_id = $1 and codigo_interno = 'IMP-CLASS-V1'`, [empF])).n === 0,
      'importação: linha com versão substituída não cria produto')

    // Muda o cadastro da loja depois do snapshot: o histórico não é reescrito.
    await db.query(`update public.lojas set serie_fiscal = 12 where id = $1`, [lojasCrt.crt1_simples])
  })
  const snapAntigo = (await db.query(
    `select nivel, classificacao_id, classificacao_versao, regra_versao, conteudo
       from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`, [empF, vendasCrt.crt1_simples])).rows
  const itemAntigo = snapAntigo.find(l => l.nivel === 'item')
  const docAntigo = snapAntigo.find(l => l.nivel === 'documento')
  confere(
    snapAntigo.length === 2
      && itemAntigo.classificacao_id === classificacoes.crt1_simples.id && Number(itemAntigo.classificacao_versao) === 1
      && itemAntigo.regra_versao === `${classificacoes.crt1_simples.codigo}@v1`
      && itemAntigo.conteudo.classificacao.ncm === 'DADO-CONTADOR-NCM-CRT1_SIMPLES'
      && itemAntigo.conteudo.classificacao.fonte === 'DADO-CONTADOR-FONTE-MATRIZ-CRT1_SIMPLES'
      && docAntigo.regra_versao === fixtures[0].matriz
      && Number(docAntigo.conteudo.cadastro.serie) === 11
      && docAntigo.conteudo.cadastro.cnpj === fixtures[0].cnpj,
    'snapshot v1 permanece intacto depois da classificação v2 e da edição do cadastro da loja (histórico imutável)', det({ itemAntigo, docAntigo }),
  )

  // Nova venda após a v2: snapshot novo usa v2 e deriva a versão do documento.
  const vPosV2 = await vender(lojasCrt.crt1_simples, produtos.crt1_simples, 'Produto CRT 1 v2', 'ap-fiscal-v2')
  await comoUsuario(fDono, async () =>
    db.query('select public.fiscal_snapshot_registrar($1, $2, $3)', [empF, 'venda', vPosV2.vendaId]))
  const snapV2 = (await db.query(
    `select nivel, classificacao_id, classificacao_versao, regra_versao, obrigacoes_ativas, conteudo
       from public.fiscal_snapshot where empresa_id = $1 and venda_id = $2 order by nivel`, [empF, vPosV2.vendaId])).rows
  const itemV2 = snapV2.find(l => l.nivel === 'item')
  const docV2 = snapV2.find(l => l.nivel === 'documento')
  confere(
    snapV2.length === 2 && snapV2.every(l => l.obrigacoes_ativas === true)
      && itemV2.classificacao_id === classCrt1V2.id && Number(itemV2.classificacao_versao) === 2
      && itemV2.regra_versao === `${classCrt1V2.codigo}@v2`
      && itemV2.conteudo.classificacao.ncm === 'DADO-CONTADOR-NCM-CRT1-V2'
      && Number(docV2.conteudo.cadastro.serie) === 12
      && docV2.regra_versao === `classificacoes:${classCrt1V2.codigo}@v2`,
    'snapshot novo após a v2: usa a classificação vigente (v2), cadastro atual da loja e deriva a versão do documento', det({ itemV2, docV2 }),
  )

  // Conferência estática dos padrões obrigatórios (SECURITY DEFINER + search_path fixo).
  const funcoesFiscais = (await db.query(
    `select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and p.proname in (
        'fiscal_cadastro_pendencias', 'lojas_fiscal_validar', 'fiscal_classificacao_pendencias',
        'fiscal_classificacao_validar', 'fiscal_classificacao_antes', 'fiscal_classificacao_proteger',
        'produtos_validar_classificacao', 'fiscal_snapshot_proteger', 'fiscal_snapshot_registrar'
      )`)).rows
  confere(
    funcoesFiscais.length === 9
      && funcoesFiscais.every(f => f.prosecdef && (f.proconfig ?? []).some(c => String(c).startsWith('search_path='))),
    'padrões: as 9 funções novas do modelo fiscal são SECURITY DEFINER com search_path fixo', det(funcoesFiscais),
  )
  const opcoesView = (await um(`select reloptions from pg_class where relname = 'fiscal_cadastro_loja'`)).reloptions
  confere((opcoesView ?? []).includes('security_invoker=true'),
    'padrões: view fiscal_cadastro_loja usa security_invoker (respeita a RLS de lojas)', det(opcoesView))
  const rlsFiscal = (await db.query(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('fiscal_classificacao', 'fiscal_snapshot') order by 1`)).rows
  confere(rlsFiscal.length === 2 && rlsFiscal.every(t => t.relrowsecurity),
    'padrões: fiscal_classificacao e fiscal_snapshot nascem com RLS ligado', det(rlsFiscal))

  // Chamada server-side (service_role, sem usuário logado) para a integração P3/P4.
  const osServidor = await comoUsuario(fDono, async () => um(
    `insert into public.ordens_servico (empresa_id, loja_id, cliente_nome) values ($1, $2, 'Cliente Servidor') returning id`,
    [empF, lojasCrt.crt1_simples]))
  await db.exec(`reset role`)
  await db.query(`select set_config('request.jwt.claim.role', 'service_role', false),
    set_config('request.jwt.claim.sub', '', false),
    set_config('request.jwt.claims', '{"role":"service_role"}', false)`)
  const nServidor = Number((await um('select public.fiscal_snapshot_registrar($1, $2, $3) as n', [empF, 'os', osServidor.id])).n)
  await db.query(`select set_config('request.jwt.claim.role', '', false),
    set_config('request.jwt.claim.sub', '', false),
    set_config('request.jwt.claims', '', false)`)
  confere(nServidor === 1, 'snapshot: chamada server-side (service_role, sem usuário logado) registra o snapshot para o emissor', String(nServidor))

  // ───────────────────────── 4) Emissor server-side P3/P4: cofre, tentativas e webhook ─────────────────────────
  const comoServidor = async fn => {
    await db.exec('reset role')
    await db.query(`select set_config('request.jwt.claim.role', 'service_role', false),
      set_config('request.jwt.claim.sub', '', false),
      set_config('request.jwt.claims', '{"role":"service_role"}', false)`)
    try { return await fn() } finally {
      await db.query(`select set_config('request.jwt.claim.role', '', false),
        set_config('request.jwt.claim.sub', '', false),
        set_config('request.jwt.claims', '', false)`)
    }
  }
  const registrarEvento = async (id, tipo, invoice, payload = {}) => (await comoServidor(() => um(
    'select public.fiscal_evento_registrar($1, $2, $3, $4::jsonb) as r', [id, tipo, invoice, JSON.stringify(payload)]))).r
  const registrarResultado = async args => (await comoServidor(() => um(
    'select public.fiscal_resultado_registrar($1, $2, $3, $4, $5, $6, $7) as r', args))).r
  const CHAVE_SQL_1 = '35261219131243000197650010000000011000000010'
  const CHAVE_SQL_2 = '35261219131243000197650010000000011000000011'
  const KEY_SQL_1 = 'erp:venda:teste-sql-001'
  const KEY_SQL_2 = 'erp:venda:teste-sql-002'
  const KEY_SQL_3 = 'erp:venda:teste-sql-003'
  const KEY_SQL_4 = 'erp:venda:teste-sql-004'
  const PAYLOAD_SQL = { modelo: 65, serie: 11 }
  const lojaBase = lojasCrt.crt1_simples
  const vendaBase = vendasCrt.crt1_simples
  const loja2 = lojasCrt.crt2_sublimite
  const loja3 = lojasCrt.crt3_presumido
  const loja4 = lojasCrt.crt3_real

  // Negativas do cofre e das RPCs server-side por papel (dono/gerente/caixa/estoquista/outra empresa/visitante).
  const papéisEmissor = [['dono', fDono], ['gerente', fGerente], ['caixa', fCaixa], ['estoquista', fEstoquista], ['outra empresa', fOutro]]
  for (const [papel, uid] of papéisEmissor) {
    await comoUsuario(uid, async () => {
      for (const tabela of ['fiscal_credenciais', 'fiscal_emissao', 'fiscal_eventos']) {
        await esperaErro(`emissor: ${papel} não lê ${tabela}`, () => db.query(`select * from public.${tabela}`), 'permission denied')
      }
      await esperaErro(`emissor: ${papel} não insere em fiscal_credenciais`, () => db.query(
        `insert into public.fiscal_credenciais (empresa_id, loja_id, api_key) values ($1, $2, 'ntaas_direto_nao_pode_0001')`,
        [empF, lojaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não altera fiscal_credenciais`, () => db.query('update public.fiscal_credenciais set ativo = false'), 'permission denied')
      await esperaErro(`emissor: ${papel} não apaga fiscal_credenciais`, () => db.query('delete from public.fiscal_credenciais'), 'permission denied')
      await esperaErro(`emissor: ${papel} não insere evento direto`, () => db.query(
        `insert into public.fiscal_eventos (evento_id, tipo, payload) values ('evt_direto', 'nfce.issued', '{}'::jsonb)`), 'permission denied')
      await esperaErro(`emissor: ${papel} não altera evento direto`, () => db.query(`update public.fiscal_eventos set resultado = 'x'`), 'permission denied')
      await esperaErro(`emissor: ${papel} não insere tentativa direto`, () => db.query(
        `insert into public.fiscal_emissao (empresa_id, loja_id, origem, origem_id, idempotency_key, payload_hash, payload)
         values ($1, $2, 'venda', $3, 'chave-direta-001', 'hash', '{}'::jsonb)`, [empF, lojaBase, vendaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não executa salvamento de credencial`, () => db.query(
        `select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'loja', 'proj_x', 'ntaas_chave_projeto_teste_0001')`, [empF, lojaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não obtém credencial`, () => db.query(
        `select public.fiscal_credencial_obter($1, $2, 'homologacao', 'loja')`, [empF, lojaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não remove credencial`, () => db.query(
        `select public.fiscal_credencial_remover($1, $2, 'homologacao', 'loja')`, [empF, lojaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não inicia tentativa`, () => db.query(
        `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'chave-teste-001', 'hash', '{}'::jsonb, 'homologacao')`, [empF, lojaBase, vendaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não guarda invoice`, () => db.query(
        `select public.fiscal_emissao_guardar_invoice($1, $2, 'chave-teste-001', 'inv_x')`, [empF, lojaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não marca tentativa`, () => db.query(
        `select public.fiscal_emissao_marcar($1, $2, 'chave-teste-001', 'erro', 'motivo')`, [empF, lojaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não lê snapshot de emissão`, () => db.query(
        `select public.fiscal_emissao_snapshot($1, 'venda', $2)`, [empF, vendaBase]), 'permission denied')
      await esperaErro(`emissor: ${papel} não registra evento`, () => db.query(
        `select public.fiscal_evento_registrar('evt_neg', 'nfce.issued', 'inv_neg', '{}'::jsonb)`), 'permission denied')
      await esperaErro(`emissor: ${papel} não registra resultado fiscal`, () => db.query(
        `select public.fiscal_resultado_registrar(null, 'inv_neg', 'emitida', $1, 'prot', 'qr')`, [CHAVE_SQL_1]), 'permission denied')
    })
  }
  await comoUsuario(null, async () => {
    await esperaErro('emissor: visitante não lê fiscal_credenciais', () => db.query('select * from public.fiscal_credenciais'), 'permission denied')
    await esperaErro('emissor: visitante não lê fiscal_emissao', () => db.query('select * from public.fiscal_emissao'), 'permission denied')
    await esperaErro('emissor: visitante não lê fiscal_eventos', () => db.query('select * from public.fiscal_eventos'), 'permission denied')
    await esperaErro('emissor: visitante não chama RPC de resultado', () => db.query(
      `select public.fiscal_resultado_registrar(null, 'inv_neg', 'emitida', $1, 'prot', 'qr')`, [CHAVE_SQL_1]), 'permission denied')
    await esperaErro('emissor: visitante não consulta contexto de loja', () => db.query(
      'select public.fiscal_emissao_contexto_loja($1)', [lojaBase]), 'permission denied')
  })
  const privEmissor = await um(`select
    has_table_privilege('authenticated', 'public.fiscal_credenciais', 'select') as cred,
    has_table_privilege('authenticated', 'public.fiscal_emissao', 'select') as emi,
    has_table_privilege('authenticated', 'public.fiscal_eventos', 'select') as eve,
    has_function_privilege('authenticated', 'public.fiscal_resultado_registrar(text,text,text,text,text,text,text)', 'execute') as res,
    has_function_privilege('authenticated', 'public.fiscal_credencial_obter(uuid,uuid,text,text)', 'execute') as obt,
    has_function_privilege('anon', 'public.fiscal_emissao_iniciar(uuid,uuid,text,uuid,text,text,jsonb,text)', 'execute') as ini`)
  confere(!privEmissor.cred && !privEmissor.emi && !privEmissor.eve && !privEmissor.res && !privEmissor.obt && !privEmissor.ini,
    'emissor: authenticated/anon não têm grant direto nas tabelas nem nas RPCs server-side', JSON.stringify(privEmissor))

  // Contexto autorizado (JWT do usuário) e padrões SECURITY DEFINER.
  await comoUsuario(fDono, async () => {
    const c = (await um(`select public.fiscal_emissao_contexto('venda', $1) as c`, [vendaBase])).c
    confere(c.empresa_id === empF && c.loja_id === lojaBase && c.origem === 'venda'
      && c.cadastro.situacao === 'completo' && c.cadastro.obrigacoes_ativas === true && c.ja_emitida === false
      && c.loja_cep === fixtures[0].cep && c.loja_endereco === fixtures[0].endereco,
      'emissão: dono consulta contexto da venda com cadastro fiscal completo e loja_cep da coluna nova (fatia 1b)', det(c))
    const cl = (await um('select public.fiscal_emissao_contexto_loja($1) as c', [lojaBase])).c
    confere(cl.empresa_id === empF && cl.loja_id === lojaBase && cl.cadastro_pendente === false
      && cl.loja_cep === fixtures[0].cep && cl.loja_uf === fixtures[0].uf,
      'emissão: dono consulta contexto da loja para dryRun com loja_cep da coluna nova (fatia 1b)', det(cl))
    await esperaErro('emissão: origem inválida é recusada no contexto', () =>
      db.query(`select public.fiscal_emissao_contexto('inventada', $1)`, [vendaBase]), 'Origem inválida')
  })
  await comoUsuario(fGerente, async () => {
    const c = (await um(`select public.fiscal_emissao_contexto('venda', $1) as c`, [vendaBase])).c
    confere(c.empresa_id === empF, 'emissão: gerente consulta contexto da própria loja')
  })
  await comoUsuario(fCaixa, () => esperaErro('emissão: caixa não consulta contexto de emissão', () =>
    db.query(`select public.fiscal_emissao_contexto('venda', $1)`, [vendaBase]), 'Sem permissão para emitir'))
  await comoUsuario(fEstoquista, () => esperaErro('emissão: estoquista não consulta contexto de emissão', () =>
    db.query(`select public.fiscal_emissao_contexto_loja($1)`, [lojaBase]), 'Sem permissão para acessar'))
  await comoUsuario(fOutro, () => esperaErro('emissão: outra empresa não consulta contexto alheio', () =>
    db.query(`select public.fiscal_emissao_contexto('venda', $1)`, [vendaBase]), 'Sem permissão para emitir'))
  const ctxServidor = (await comoServidor(() => um(`select public.fiscal_emissao_contexto('venda', $1) as c`, [vendaBase]))).c
  confere(ctxServidor.empresa_id === empF && ctxServidor.cadastro.situacao === 'completo',
    'emissão: service_role consulta contexto sem usuário logado')

  // Cofre: validações, separação loja x fixture, obtenção e remoção.
  await comoServidor(async () => {
    await esperaErro('cofre: token de organização não é aceito como chave de projeto', () => db.query(
      `select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'loja', 'proj_x', 'ntaas_org_nao_pode_0001')`, [empF, lojaBase]),
      'nunca o token da organização')
    await esperaErro('cofre: prefixo inválido é recusado', () => db.query(
      `select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'loja', 'proj_x', 'chave_sem_prefixo_0001')`, [empF, lojaBase]),
      'Credencial NotaaS inválida')
    await esperaErro('cofre: loja de outra empresa é recusada', () => db.query(
      `select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'loja', 'proj_x', 'ntaas_chave_projeto_teste_0001')`, [empF, lojaOutra]),
      'Loja não encontrada')
    await esperaErro('cofre: finalidade inválida é recusada', () => db.query(
      `select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'outra', 'proj_x', 'ntaas_chave_projeto_teste_0001')`, [empF, lojaBase]),
      'Finalidade da credencial fiscal inválida')

    await db.query(`select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'loja', 'proj_fixture_001', 'ntaas_chave_projeto_teste_0001')`, [empF, lojaBase])
    await db.query(`select public.fiscal_credencial_salvar($1, $2, 'homologacao', 'fixture_homologacao', 'proj_fixture_001', 'ntaas_chave_fixture_teste_0001')`, [empF, lojaBase])
    const credLoja = (await um(`select public.fiscal_credencial_obter($1, $2, 'homologacao', 'loja') as c`, [empF, lojaBase])).c
    const credFix = (await um(`select public.fiscal_credencial_obter($1, $2, 'homologacao', 'fixture_homologacao') as c`, [empF, lojaBase])).c
    confere(credLoja.projeto_externo_id === 'proj_fixture_001' && credLoja.api_key === 'ntaas_chave_projeto_teste_0001'
      && credFix.api_key === 'ntaas_chave_fixture_teste_0001' && credFix.finalidade === 'fixture_homologacao',
      'cofre: credencial da loja e credencial de fixture ficam separadas por finalidade', det({ credLoja, credFix }))
    const removeu = (await um(`select public.fiscal_credencial_remover($1, $2, 'homologacao', 'fixture_homologacao') as ok`, [empF, lojaBase])).ok
    const semFixture = (await um(`select public.fiscal_credencial_obter($1, $2, 'homologacao', 'fixture_homologacao') as c`, [empF, lojaBase])).c
    const lojaAinda = (await um(`select public.fiscal_credencial_obter($1, $2, 'homologacao', 'loja') as c`, [empF, lojaBase])).c
    confere(removeu === true && semFixture === null && lojaAinda?.api_key === 'ntaas_chave_projeto_teste_0001',
      'cofre: remover fixture não afeta a credencial da loja', det({ removeu, semFixture, lojaAinda }))
  })

  // Snapshot de emissão: cadastro/item com unidade/pagamentos congelados.
  const snapEmissao = (await comoServidor(() => um(`select public.fiscal_emissao_snapshot($1, 'venda', $2) as s`, [empF, vendaBase]))).s
  confere(snapEmissao && snapEmissao.obrigacoes_ativas === true && snapEmissao.pendencias.length === 0
    && snapEmissao.itens.length === 1 && snapEmissao.itens[0].unidade === 'un'
    && snapEmissao.pagamentos.length === 1 && snapEmissao.pagamentos[0].forma === '01'
    && snapEmissao.cadastro.cnpj === fixtures[0].cnpj,
    'emissor: snapshot de emissão traz cadastro, item com unidade e pagamento congelados', det(snapEmissao))
  const snapAusente = (await comoServidor(() => um(`select public.fiscal_emissao_snapshot($1, 'venda', $2) as s`, [empF, '99999999-9999-4999-8999-999999999999']))).s
  confere(snapAusente === null, 'emissor: snapshot de documento inexistente devolve null')

  // Tentativas: iniciar/idempotência/conflito/guardar invoice/marcar.
  await comoServidor(async () => {
    await esperaErro('emissão: Idempotency-Key curta é recusada no banco', () => db.query(
      `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'curta', 'hash', '{}'::jsonb, 'homologacao')`, [empF, lojaBase, vendaBase]),
      'Idempotency-Key inválida')
    await esperaErro('emissão: origem inválida é recusada no iniciar', () => db.query(
      `select public.fiscal_emissao_iniciar($1, $2, 'inventada', $3, 'chave-valida-001', 'hash', '{}'::jsonb, 'homologacao')`, [empF, lojaBase, vendaBase]),
      'Origem inválida')
    await esperaErro('emissão: hash vazio é recusado', () => db.query(
      `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'chave-valida-001', ' ', '{}'::jsonb, 'homologacao')`, [empF, lojaBase, vendaBase]),
      'Informe o hash do payload')
    await esperaErro('emissão: payload não-objeto é recusado', () => db.query(
      `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'chave-valida-001', 'hash', '[]'::jsonb, 'homologacao')`, [empF, lojaBase, vendaBase]),
      'Payload da emissão inválido')
  })
  const iniciada = (await comoServidor(() => um(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, $4, 'hash-sql-1', $5::jsonb, 'homologacao') as r`,
    [empF, lojaBase, vendaBase, KEY_SQL_1, JSON.stringify(PAYLOAD_SQL)]))).r
  const iniciadaRepeat = (await comoServidor(() => um(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, $4, 'hash-sql-1', $5::jsonb, 'homologacao') as r`,
    [empF, lojaBase, vendaBase, KEY_SQL_1, JSON.stringify(PAYLOAD_SQL)]))).r
  const iniciadaConflito = (await comoServidor(() => um(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, $4, 'hash-sql-diferente', $5::jsonb, 'homologacao') as r`,
    [empF, lojaBase, vendaBase, KEY_SQL_1, JSON.stringify(PAYLOAD_SQL)]))).r
  confere(iniciada.acao === 'nova' && iniciada.situacao === 'enviando' && !!iniciada.id
    && iniciadaRepeat.acao === 'existente' && iniciadaRepeat.invoice_id === null
    && iniciadaConflito.acao === 'conflito' && /Idempotency-Key/.test(iniciadaConflito.mensagem),
    'emissão: iniciar é idempotente pela chave e acusa conflito quando o payload muda', det({ iniciada, iniciadaRepeat, iniciadaConflito }))

  const guardou = (await comoServidor(() => um(
    `select public.fiscal_emissao_guardar_invoice($1, $2, $3, 'inv_sql_001') as r`, [empF, lojaBase, KEY_SQL_1]))).r
  const guardouDeNovo = (await comoServidor(() => um(
    `select public.fiscal_emissao_guardar_invoice($1, $2, $3, 'inv_sql_001') as r`, [empF, lojaBase, KEY_SQL_1]))).r
  confere(guardou.situacao === 'pendente' && guardou.invoice_id === 'inv_sql_001'
    && guardouDeNovo.invoice_id === 'inv_sql_001', 'emissão: guardar invoiceId é idempotente para o mesmo invoiceId', det({ guardou, guardouDeNovo }))
  await comoServidor(async () => {
    await esperaErro('emissão: tentativa não troca de invoiceId', () => db.query(
      `select public.fiscal_emissao_guardar_invoice($1, $2, $3, 'inv_sql_outro')`, [empF, lojaBase, KEY_SQL_1]),
      'já está vinculada a outra nota')
    await esperaErro('emissão: tentativa com invoiceId não é marcada por fora', () => db.query(
      `select public.fiscal_emissao_marcar($1, $2, $3, 'erro', 'motivo')`, [empF, lojaBase, KEY_SQL_1]),
      'já tem invoiceId')
  })

  // Segunda tentativa: invoiceId repetido é bloqueado; marcação de erro síncrono atualiza a venda.
  await comoServidor(() => db.query(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, $4, 'hash-sql-2', $5::jsonb, 'homologacao')`,
    [empF, loja2, vendasCrt.crt2_sublimite, KEY_SQL_2, JSON.stringify(PAYLOAD_SQL)]))
  await comoServidor(() => esperaErro('emissão: invoiceId não pode ser vinculado a duas tentativas', () => db.query(
    `select public.fiscal_emissao_guardar_invoice($1, $2, $3, 'inv_sql_001')`, [empF, loja2, KEY_SQL_2]),
    'já vinculado a outra emissão'))
  const marcadaErro = (await comoServidor(() => um(
    `select public.fiscal_emissao_marcar($1, $2, $3, 'erro', 'Rejeição 539: Duplicidade de NF-e') as r`, [empF, loja2, KEY_SQL_2]))).r
  const vendaErro = await um('select nfce_status, nfce_erro, nfce_chave, nfce_qrcode from public.vendas where id = $1', [vendasCrt.crt2_sublimite])
  confere(marcadaErro.situacao === 'erro' && vendaErro.nfce_status === 'erro' && vendaErro.nfce_erro === 'Rejeição 539: Duplicidade de NF-e'
    && vendaErro.nfce_chave === null && vendaErro.nfce_qrcode === null,
    'emissão: rejeição síncrona antes do invoiceId marca a venda como erro com motivo', det({ marcadaErro, vendaErro }))
  await comoServidor(() => esperaErro('emissão: marcar erro exige motivo', () => db.query(
    `select public.fiscal_emissao_marcar($1, $2, $3, 'erro', '  ')`, [empF, loja2, KEY_SQL_2]), 'Informe o motivo do erro'))

  // Eventos/resultado: dedup, emissão, duplicidade idempotente, erro, cancelamento e invoice desconhecido.
  const eventoNovo = await registrarEvento('evt_sql_emit_1', 'nfce.issued', 'inv_sql_001', { event: 'nfce.issued' })
  const eventoAntesDeProcessar = await registrarEvento('evt_sql_emit_1', 'nfce.issued', 'inv_sql_001', { event: 'nfce.issued' })
  confere(eventoNovo.novo === true && eventoNovo.processado === false
    && eventoAntesDeProcessar.novo === false && eventoAntesDeProcessar.processado === false,
    'eventos: dedup registra uma vez e informa que ainda não processou', det({ eventoNovo, eventoAntesDeProcessar }))
  const emitida = await registrarResultado(['evt_sql_emit_1', 'inv_sql_001', 'emitida', CHAVE_SQL_1, 'prot-sql-001', 'https://qr.teste/1', null])
  const vendaEmitida = await um('select nfce_status, nfce_chave, nfce_qrcode, nfce_erro from public.vendas where id = $1', [vendaBase])
  const tentativaEmitida = await um(`select situacao, chave_acesso, protocolo, qrcode, mensagem, resolvido_em is not null as resolvido from public.fiscal_emissao where empresa_id = $1 and idempotency_key = $2`, [empF, KEY_SQL_1])
  const eventoEmitido = await um(`select resultado, empresa_id, processado_em is not null as processado from public.fiscal_eventos where evento_id = 'evt_sql_emit_1'`)
  confere(emitida.resultado === 'emitida' && vendaEmitida.nfce_status === 'emitida' && vendaEmitida.nfce_chave === CHAVE_SQL_1
    && vendaEmitida.nfce_qrcode === 'https://qr.teste/1' && vendaEmitida.nfce_erro === null
    && tentativaEmitida.situacao === 'emitida' && tentativaEmitida.chave_acesso === CHAVE_SQL_1 && tentativaEmitida.protocolo === 'prot-sql-001'
    && tentativaEmitida.resolvido === true && eventoEmitido.resultado === 'emitida' && eventoEmitido.empresa_id === empF && eventoEmitido.processado === true,
    'resultado: emissão grava chave/QR/protocolo na venda, na tentativa e no evento (via RPC server-side)', det({ emitida, vendaEmitida, tentativaEmitida, eventoEmitido }))
  const eventoRepetido = await registrarEvento('evt_sql_emit_1', 'nfce.issued', 'inv_sql_001', { event: 'nfce.issued' })
  const resultadoEventoRepetido = await registrarResultado(['evt_sql_emit_1', 'inv_sql_001', 'emitida', CHAVE_SQL_1, 'prot-sql-001', 'https://qr.teste/1', null])
  const resultadoDuplicado = await registrarResultado([null, 'inv_sql_001', 'emitida', CHAVE_SQL_1, 'prot-sql-001', 'https://qr.teste/1', null])
  const resultadoConflitoChave = await registrarResultado([null, 'inv_sql_001', 'emitida', CHAVE_SQL_2, 'prot-sql-001', 'https://qr.teste/1', null])
  const resultadoErroPosEmitida = await registrarResultado([null, 'inv_sql_001', 'erro', null, null, null, 'Rejeição tardia'])
  const vendaDepoisRepeticao = await um('select nfce_status, nfce_chave, nfce_qrcode, nfce_erro from public.vendas where id = $1', [vendaBase])
  confere(eventoRepetido.novo === false && eventoRepetido.processado === true
    && resultadoEventoRepetido.resultado === 'evento_ja_processado' && resultadoDuplicado.resultado === 'ja_aplicado'
    && resultadoConflitoChave.resultado === 'ignorado_estado' && resultadoErroPosEmitida.resultado === 'ignorado_estado'
    && vendaDepoisRepeticao.nfce_status === 'emitida' && vendaDepoisRepeticao.nfce_chave === CHAVE_SQL_1 && vendaDepoisRepeticao.nfce_qrcode === 'https://qr.teste/1',
    'resultado: evento repetido não duplica; mesma chave é idempotente; erro/chave divergente nunca sobrescrevem nota autorizada', det({ eventoRepetido, resultadoEventoRepetido, resultadoDuplicado, resultadoConflitoChave, resultadoErroPosEmitida, vendaDepoisRepeticao }))
  const iniciarDepoisEmitida = (await comoServidor(() => um(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'erp:venda:teste-sql-001-b', 'hash', '{}'::jsonb, 'homologacao') as r`, [empF, lojaBase, vendaBase]))).r
  confere(iniciarDepoisEmitida.acao === 'ja_emitida', 'emissão: venda já emitida não inicia nova tentativa', det(iniciarDepoisEmitida))

  // Erro via webhook (evento nfce.error) numa terceira venda.
  await comoServidor(() => db.query(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, $4, 'hash-sql-3', $5::jsonb, 'homologacao')`,
    [empF, loja3, vendasCrt.crt3_presumido, KEY_SQL_3, JSON.stringify(PAYLOAD_SQL)]))
  await comoServidor(() => db.query(
    `select public.fiscal_emissao_guardar_invoice($1, $2, $3, 'inv_sql_002')`, [empF, loja3, KEY_SQL_3]))
  await registrarEvento('evt_sql_err_1', 'nfce.error', 'inv_sql_002', { event: 'nfce.error' })
  const resultadoErro = await registrarResultado(['evt_sql_err_1', 'inv_sql_002', 'erro', null, null, null, 'Rejeição 539: Duplicidade de NF-e'])
  const venda3Erro = await um('select nfce_status, nfce_erro, nfce_chave from public.vendas where id = $1', [vendasCrt.crt3_presumido])
  const eventoErro = await um(`select resultado, processado_em is not null as processado from public.fiscal_eventos where evento_id = 'evt_sql_err_1'`)
  const erroRepetido = await registrarResultado([null, 'inv_sql_002', 'erro', null, null, null, 'Rejeição 539: Duplicidade de NF-e'])
  confere(resultadoErro.resultado === 'erro' && venda3Erro.nfce_status === 'erro' && venda3Erro.nfce_erro === 'Rejeição 539: Duplicidade de NF-e'
    && venda3Erro.nfce_chave === null && eventoErro.resultado === 'erro' && eventoErro.processado === true && erroRepetido.resultado === 'ja_aplicado',
    'resultado: rejeição via webhook marca erro/motivo na venda e é idempotente', det({ resultadoErro, venda3Erro, eventoErro, erroRepetido }))

  // Cancelamento via webhook numa quarta venda já emitida.
  await comoServidor(() => db.query(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, $4, 'hash-sql-4', $5::jsonb, 'homologacao')`,
    [empF, loja4, vendasCrt.crt3_real, KEY_SQL_4, JSON.stringify(PAYLOAD_SQL)]))
  await comoServidor(() => db.query(
    `select public.fiscal_emissao_guardar_invoice($1, $2, $3, 'inv_sql_003')`, [empF, loja4, KEY_SQL_4]))
  await registrarEvento('evt_sql_emit_4', 'nfce.issued', 'inv_sql_003', { event: 'nfce.issued' })
  const emitida4 = await registrarResultado(['evt_sql_emit_4', 'inv_sql_003', 'emitida', CHAVE_SQL_2, 'prot-sql-004', 'https://qr.teste/4', null])
  await registrarEvento('evt_sql_cancel_4', 'nfce.cancelled', 'inv_sql_003', { event: 'nfce.cancelled' })
  const cancelada4 = await registrarResultado(['evt_sql_cancel_4', 'inv_sql_003', 'cancelada', CHAVE_SQL_2, 'cancel-prot-4', null, 'Cancelamento de teste em homologacao'])
  const venda4Cancelada = await um('select nfce_status, nfce_chave, nfce_erro from public.vendas where id = $1', [vendasCrt.crt3_real])
  const tentativa4 = await um(`select situacao, protocolo, mensagem from public.fiscal_emissao where empresa_id = $1 and idempotency_key = $2`, [empF, KEY_SQL_4])
  const canceladaRepetida = await registrarResultado([null, 'inv_sql_003', 'cancelada', CHAVE_SQL_2, 'cancel-prot-4', null, 'Cancelamento de teste em homologacao'])
  const iniciarDepoisCancelada = (await comoServidor(() => um(
    `select public.fiscal_emissao_iniciar($1, $2, 'venda', $3, 'erp:venda:teste-sql-004-b', 'hash', '{}'::jsonb, 'homologacao') as r`, [empF, loja4, vendasCrt.crt3_real]))).r
  confere(emitida4.resultado === 'emitida' && cancelada4.resultado === 'cancelada'
    && venda4Cancelada.nfce_status === 'cancelada' && venda4Cancelada.nfce_chave === CHAVE_SQL_2 && venda4Cancelada.nfce_erro === null
    && tentativa4.situacao === 'cancelada' && tentativa4.protocolo === 'cancel-prot-4' && tentativa4.mensagem === 'Cancelamento de teste em homologacao'
    && canceladaRepetida.resultado === 'ja_aplicado'
    && (iniciarDepoisCancelada.acao === 'ja_emitida' || iniciarDepoisCancelada.acao === 'documento_cancelado'),
    'resultado: cancelamento via webhook preserva chave, grava protocolo/motivo e é idempotente', det({ emitida4, cancelada4, venda4Cancelada, tentativa4, canceladaRepetida, iniciarDepoisCancelada }))

  // Invoice desconhecido e validações de payload/evento.
  const evento404 = await registrarEvento('evt_sql_404', 'nfce.issued', 'inv_sql_nao_existe', { event: 'nfce.issued' })
  const resultado404 = await registrarResultado(['evt_sql_404', 'inv_sql_nao_existe', 'emitida', CHAVE_SQL_1, 'prot', 'https://qr.teste/1', null])
  const evento404Depois = await um(`select resultado, processado_em is not null as processado, empresa_id from public.fiscal_eventos where evento_id = 'evt_sql_404'`)
  confere(evento404.novo === true && resultado404.resultado === 'invoice_nao_encontrada'
    && evento404Depois.resultado === 'invoice_nao_encontrada' && evento404Depois.processado === true && evento404Depois.empresa_id === null,
    'resultado: invoice desconhecido é ignorado e o evento fica marcado sem empresa', det({ evento404, resultado404, evento404Depois }))
  await comoServidor(async () => {
    await esperaErro('resultado: status inválido é recusado', () => db.query(
      `select public.fiscal_resultado_registrar(null, 'inv_sql_001', 'bogus')`), 'Status do resultado fiscal inválido')
    await esperaErro('resultado: invoiceId vazio é recusado', () => db.query(
      `select public.fiscal_resultado_registrar(null, ' ', 'emitida')`), 'Informe o invoiceId')
    await esperaErro('resultado: evento inexistente é recusado', () => db.query(
      `select public.fiscal_resultado_registrar('evt_inexistente', 'inv_sql_001', 'emitida', $1, 'prot', 'qr')`, [CHAVE_SQL_1]), 'Evento não encontrado')
    await esperaErro('resultado: chave de acesso inválida é recusada', () => db.query(
      `select public.fiscal_resultado_registrar(null, 'inv_sql_001', 'emitida', '123', 'prot', 'qr')`), 'sem chave de acesso válida')
    await esperaErro('resultado: evento sem chave é recusado', () => db.query(
      `select public.fiscal_evento_registrar('  ', 'nfce.issued')`), 'Informe o id do evento')
    await esperaErro('resultado: evento sem tipo é recusado', () => db.query(
      `select public.fiscal_evento_registrar('evt_x', ' ')`), 'Informe o tipo do evento')
    await esperaErro('resultado: payload de evento não-objeto é recusado', () => db.query(
      `select public.fiscal_evento_registrar('evt_x', 'nfce.issued', 'inv', '[]'::jsonb)`), 'Payload do evento inválido')
  })

  // Padrões SECURITY DEFINER com search_path fixo nas funções novas do emissor.
  const funcoesEmissor = (await db.query(
    `select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (
        'fiscal_credencial_salvar', 'fiscal_credencial_obter', 'fiscal_credencial_remover',
        'fiscal_emissao_contexto', 'fiscal_emissao_contexto_loja', 'fiscal_emissao_snapshot',
        'fiscal_emissao_iniciar', 'fiscal_emissao_guardar_invoice', 'fiscal_emissao_marcar',
        'fiscal_evento_registrar', 'fiscal_resultado_registrar'
      )`)).rows
  confere(funcoesEmissor.length === 11
    && funcoesEmissor.every(f => f.prosecdef && (f.proconfig ?? []).some(c => String(c).startsWith('search_path='))),
    'emissor: as 11 funções novas são SECURITY DEFINER com search_path fixo', det(funcoesEmissor))
  const rlsEmissor = (await db.query(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('fiscal_credenciais', 'fiscal_emissao', 'fiscal_eventos') order by 1`)).rows
  confere(rlsEmissor.length === 3 && rlsEmissor.every(t => t.relrowsecurity),
    'emissor: as 3 tabelas novas nascem com RLS ligado', det(rlsEmissor))

  // Expurgo da plataforma continua funcionando com o histórico fiscal (gatilhos respeitam app.expurgo).
  const antesExpurgo = await um(`select (select count(*)::int from public.fiscal_snapshot where empresa_id = $1) as snaps,
    (select count(*)::int from public.fiscal_classificacao where empresa_id = $1) as classes`, [empF])
  await db.query('select app.expurgar_empresa($1)', [empF])
  const restosFiscais = await um(`select (select count(*)::int from public.fiscal_snapshot where empresa_id = $1)
    + (select count(*)::int from public.fiscal_classificacao where empresa_id = $1)
    + (select count(*)::int from public.lojas where empresa_id = $1) as n`, [empF])
  confere(Number(antesExpurgo.snaps) > 0 && Number(antesExpurgo.classes) > 0 && Number(restosFiscais.n) === 0,
    'expurgo da plataforma remove também classificações e snapshots fiscais da empresa (sem bloquear no histórico)', det(restosFiscais))
}

// ----------------------------------------------------------------------
secao('Modelo fiscal — upgrade do schema anterior (com dados) e reversibilidade:')
{
  const dbAntigo = new PGlite()
  const NOSSAS = ['20261216140000_fiscal_cadastro_loja.sql', '20261216150000_fiscal_classificacao.sql', '20261216160000_fiscal_snapshot.sql']
  const NOSSA_EMISSAO = '20261216180000_fiscal_emissor_credenciais.sql'
  const NOSSA_CEP = '20261230120000_fiscal_cadastro_endereco_cep.sql'
  try {
    await dbAntigo.exec(AMBIENTE_SUPABASE)
    for (const m of migracoes.filter(m => !NOSSAS.includes(m) && m !== NOSSA_EMISSAO && m !== NOSSA_CEP)) {
      await dbAntigo.exec(readFileSync(new URL(m, PASTA), 'utf8'))
    }
    passou('upgrade: schema anterior aplicado do zero (todas as migrações antes do P2)')

    const uAntigo = (await dbAntigo.query(
      `insert into auth.users (email, raw_user_meta_data) values ('fiscal.legado@galpao.test', '{"nome":"Lúcia Legado"}') returning id`)).rows[0].id
    emails.set(uAntigo, 'fiscal.legado@galpao.test')
    const empLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query(`select public.criar_empresa('Empresa Legada', 'galpao') as id`)).rows[0].id)
    const lojaLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select id from public.lojas')).rows[0].id)
    const prodLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select public.salvar_produto($1, null, $2, $3::jsonb) as id',
        [empLegado, JSON.stringify({ nome: 'Produto Legado', unidade: 'un', preco_venda: 9.9, ibs_aliquota: 0.5, cbs_aliquota: 1.2 }), '[]'])).rows[0].id)
    const osLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query(`insert into public.ordens_servico (empresa_id, loja_id, cliente_nome) values ($1, $2, 'Cliente Legado') returning id`, [empLegado, lojaLegado])).rows[0].id)
    await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      dbAntigo.query('select public.os_definir_itens($1, $2)', [osLegado,
        JSON.stringify([{ origem: 'estoque', produto_id: prodLegado, descricao: 'Item Legado', quantidade: 1, preco_unitario: 9.9 }])]))
    const antesColunas = (await dbAntigo.query(`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'produtos' and column_name in ('ibs_aliquota', 'cbs_aliquota') order by 1`)).rows.map(r => r.column_name)
    confere(antesColunas.join(',') === 'cbs_aliquota,ibs_aliquota',
      'upgrade: schema anterior tinha os números livres ibs_aliquota/cbs_aliquota preenchidos no produto legado', antesColunas.join(','))

    for (const m of NOSSAS) {
      await dbAntigo.exec(readFileSync(new URL(m, PASTA), 'utf8'))
      passou(`upgrade: ${m} aplicada sobre o schema anterior com dados`)
    }
    const prodDepois = (await dbAntigo.query(
      `select id, nome, preco_venda::float as preco, classificacao_fiscal_id,
         (select count(*)::int from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'produtos'
            and c.column_name in ('ibs_aliquota', 'cbs_aliquota')) as colunas_livres
       from public.produtos where id = $1`, [prodLegado])).rows[0]
    confere(
      prodDepois && prodDepois.nome === 'Produto Legado' && prodDepois.preco === 9.9
        && prodDepois.classificacao_fiscal_id === null && prodDepois.colunas_livres === 0,
      'upgrade: produto legado preservado; classificação fica nula (pendente) e alíquotas livres saem do modelo', JSON.stringify(prodDepois),
    )
    const vistaLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select * from public.fiscal_cadastro_loja')).rows[0])
    confere(
      vistaLegado && vistaLegado.situacao === 'pendente' && vistaLegado.obrigacoes_ativas === false
        && vistaLegado.pendencias.length === 7 && vistaLegado.crt === null && vistaLegado.cnpj === null
        && vistaLegado.ambiente === 'homologacao',
      'upgrade: loja legada aparece pendente na visão nova (sem CRT/CNPJ presumidos)', JSON.stringify(vistaLegado),
    )
    const nSnapLegado = Number(await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select public.fiscal_snapshot_registrar($1, $2, $3) as n', [empLegado, 'os', osLegado])).rows[0].n))
    const snapLegado = (await dbAntigo.query(
      `select nivel, regra_versao, obrigacoes_ativas, pendencias from public.fiscal_snapshot where empresa_id = $1 and os_id = $2 order by nivel`,
      [empLegado, osLegado])).rows
    const docLegado = snapLegado.find(s => s.nivel === 'documento')
    const itemLegado = snapLegado.find(s => s.nivel === 'item')
    confere(
      nSnapLegado === 2 && snapLegado.length === 2
        && docLegado.obrigacoes_ativas === false && docLegado.regra_versao === 'pendente'
        && itemLegado.obrigacoes_ativas === false && itemLegado.regra_versao === 'pendente'
        && itemLegado.pendencias.some(p => p.includes('Produto sem classificação fiscal aprovada pelo contador/matriz'))
        && docLegado.pendencias.some(p => p.includes('CNPJ')),
      'upgrade: OS legada gera snapshot com pendências explícitas e obrigações desligadas (nada presumido)', JSON.stringify(snapLegado),
    )
    const classLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query(
        `insert into public.fiscal_classificacao
          (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
           cst_ibs_cbs, cclass_trib, vigente_de, fonte)
         values ($1, 'FIXTURE-LEGADO', 'ativa', 1, 'simples_das',
           'DADO-CONTADOR-NCM-LEGADO', 'DADO-CONTADOR-CFOP-LEGADO', 'DADO-CONTADOR-CST-LEGADO', 0,
           'DADO-CONTADOR-CST-IBS-CBS-LEGADO', 'DADO-CONTADOR-CCLASSTRIB-LEGADO',
           current_date - 1, 'DADO-CONTADOR-FONTE-LEGADO')
         returning id`, [empLegado])).rows[0].id)
    await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      dbAntigo.query('select public.salvar_produto($1, $2, $3::jsonb, $4::jsonb)',
        [empLegado, prodLegado, JSON.stringify({ nome: 'Produto Legado', unidade: 'un', preco_venda: 9.9, classificacao_fiscal_id: classLegado }), '[]']))
    const prodClassificado = (await dbAntigo.query('select classificacao_fiscal_id from public.produtos where id = $1', [prodLegado])).rows[0]
    confere(prodClassificado.classificacao_fiscal_id === classLegado,
      'upgrade: produto legado aceita classificação nova válida pela edição (sem precisar de alíquota livre)')

    // P3/P4 sobre o schema anterior (com dados): aplica a migration do emissor e confere que nada legado foi alterado.
    const lojasAntesEmissao = (await dbAntigo.query('select count(*)::int as n from public.lojas')).rows[0].n
    const vendasAntesEmissao = (await dbAntigo.query('select count(*)::int as n from public.vendas')).rows[0].n
    await dbAntigo.exec(readFileSync(new URL(NOSSA_EMISSAO, PASTA), 'utf8'))
    passou(`upgrade: ${NOSSA_EMISSAO} aplicada sobre o schema anterior com dados (P2 incluso)`)
    const emissorLegado = (await dbAntigo.query(
      `select to_regclass('public.fiscal_credenciais') is not null as cred,
              to_regclass('public.fiscal_emissao') is not null as emi,
              to_regclass('public.fiscal_eventos') is not null as eve,
              to_regprocedure('public.salvar_nfce(uuid,text,text,text,text)') is null as salvar_removida,
              (select count(*)::int from public.lojas) as lojas,
              (select count(*)::int from public.vendas) as vendas`)).rows[0]
    confere(emissorLegado.cred && emissorLegado.emi && emissorLegado.eve && emissorLegado.salvar_removida
      && emissorLegado.lojas === lojasAntesEmissao && emissorLegado.vendas === vendasAntesEmissao,
      'upgrade: P3/P4 cria cofre/tentativas/eventos e remove salvar_nfce sem alterar lojas ou vendas legadas', JSON.stringify(emissorLegado))

    // Reversibilidade: desfaz os objetos das três migrations do P2 + a migration do emissor e restaura o modelo anterior.
    // T-064 sobre o schema anterior (com dados): nova migration do CEP/endereço.
    await dbAntigo.exec(readFileSync(new URL(NOSSA_CEP, PASTA), 'utf8'))
    passou(`upgrade: ${NOSSA_CEP} aplicada sobre o schema anterior com dados`)
    const vistaLegadoCep = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select * from public.fiscal_cadastro_loja')).rows[0])
    confere(
      vistaLegadoCep && vistaLegadoCep.situacao === 'pendente' && vistaLegadoCep.obrigacoes_ativas === false
        && vistaLegadoCep.pendencias.length === 11
        && vistaLegadoCep.pendencias.includes('Informe o endereço da loja (rua, número, bairro, cidade).')
        && vistaLegadoCep.pendencias.includes('Informe a UF da loja.')
        && vistaLegadoCep.pendencias.includes('Informe o código IBGE do município da loja.')
        && vistaLegadoCep.pendencias.includes('Informe o CEP da loja.')
        && vistaLegadoCep.endereco === null && vistaLegadoCep.uf === null
        && vistaLegadoCep.cod_municipio_ibge === null && vistaLegadoCep.cep === null,
      'upgrade T-064: loja legada continua pendente e passa a cobrar endereço/UF/IBGE/CEP (11 pendências, nada presumido)',
      JSON.stringify(vistaLegadoCep),
    )
    await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      dbAntigo.query(`update public.lojas set endereco = 'Rua Legada, 1, Centro, Cidade - BA', uf = 'BA',
        cod_municipio_ibge = '2918357', cep = '44750-000' where id = $1`, [lojaLegado]))
    const ctxLojaLegado = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select public.fiscal_emissao_contexto_loja($1) as c', [lojaLegado])).rows[0].c)
    confere(ctxLojaLegado && ctxLojaLegado.loja_cep === '44750000' && ctxLojaLegado.cadastro_pendente === true
      && ctxLojaLegado.pendencias.some(p => p.includes('CNPJ')),
      'upgrade T-064: contexto do emissor lê lojas.cep normalizado (loja_cep) e mantém cadastro_pendente', JSON.stringify(ctxLojaLegado))
    // Reversibilidade: desfaz os objetos das três migrations do P2 + as migrations do emissor e do T-064.
    const REVERSAO = `
      drop function if exists public.fiscal_resultado_registrar(text, text, text, text, text, text, text);
      drop function if exists public.fiscal_evento_registrar(text, text, text, jsonb);
      drop function if exists public.fiscal_emissao_marcar(uuid, uuid, text, text, text);
      drop function if exists public.fiscal_emissao_guardar_invoice(uuid, uuid, text, text);
      drop function if exists public.fiscal_emissao_iniciar(uuid, uuid, text, uuid, text, text, jsonb, text);
      drop function if exists public.fiscal_emissao_snapshot(uuid, text, uuid);
      drop function if exists public.fiscal_emissao_contexto_loja(uuid);
      drop function if exists public.fiscal_emissao_contexto(text, uuid);
      drop function if exists public.fiscal_credencial_remover(uuid, uuid, text, text);
      drop function if exists public.fiscal_credencial_obter(uuid, uuid, text, text);
      drop function if exists public.fiscal_credencial_salvar(uuid, uuid, text, text, text, text);
      drop table if exists public.fiscal_eventos;
      drop table if exists public.fiscal_emissao;
      drop table if exists public.fiscal_credenciais;
      drop function if exists public.fiscal_snapshot_registrar(uuid, text, uuid, text);
      drop trigger if exists fiscal_snapshot_sem_truncate on public.fiscal_snapshot;
      drop trigger if exists fiscal_snapshot_imutavel on public.fiscal_snapshot;
      drop function if exists app.fiscal_snapshot_proteger();
      drop table if exists public.fiscal_snapshot;
      drop trigger if exists produtos_validar_classificacao on public.produtos;
      drop function if exists app.produtos_validar_classificacao();
      drop function if exists app.fiscal_classificacao_validar(uuid, uuid);
      drop function if exists app.fiscal_classificacao_pendencias(uuid, uuid, smallint, text);
      drop trigger if exists fiscal_classificacao_sem_truncate on public.fiscal_classificacao;
      drop trigger if exists fiscal_classificacao_imutavel on public.fiscal_classificacao;
      drop trigger if exists fiscal_classificacao_antes on public.fiscal_classificacao;
      drop function if exists app.fiscal_classificacao_proteger();
      drop function if exists app.fiscal_classificacao_antes();
      alter table public.produtos drop constraint if exists produtos_classificacao_fiscal_fk;
      drop index if exists public.produtos_classificacao_fiscal_idx;
      alter table public.produtos drop column if exists classificacao_fiscal_id;
      alter table public.produtos
        add column ibs_aliquota numeric(6, 2) check (ibs_aliquota is null or (ibs_aliquota >= 0 and ibs_aliquota <= 100)),
        add column cbs_aliquota numeric(6, 2) check (cbs_aliquota is null or (cbs_aliquota >= 0 and cbs_aliquota <= 100));
      grant update (estoque_minimo, ibs_aliquota, cbs_aliquota) on public.produtos to authenticated;
      drop table if exists public.fiscal_classificacao;
      drop trigger if exists lojas_fiscal_validar on public.lojas;
      drop function if exists app.lojas_fiscal_validar();
      drop view if exists public.fiscal_cadastro_loja;
      drop function if exists app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text, text, text, text, text);
      drop function if exists app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text);
      alter table public.lojas
        drop constraint if exists lojas_cep_check,
        drop constraint if exists lojas_serie_fiscal_check,
        drop constraint if exists lojas_certificado_ou_procuracao_check,
        drop constraint if exists lojas_regime_ibs_cbs_check,
        drop column if exists cep,
        drop column if exists regime_ibs_cbs,
        drop column if exists certificado_ou_procuracao,
        drop column if exists serie_fiscal,
        drop column if exists im;
    `
    await dbAntigo.exec(REVERSAO)
    await dbAntigo.exec(readFileSync(new URL('20261027090000_importacao_catalogo.sql', PASTA), 'utf8'))
    await dbAntigo.exec(readFileSync(new URL('20261115080000_garantia_produto.sql', PASTA), 'utf8'))
    const aposReverter = (await dbAntigo.query(
      `select to_regclass('public.fiscal_snapshot') is null as snap_ok,
              to_regclass('public.fiscal_classificacao') is null as class_ok,
              to_regclass('public.fiscal_cadastro_loja') is null as view_ok,
              to_regclass('public.fiscal_credenciais') is null as cred_ok,
              to_regclass('public.fiscal_emissao') is null as emi_ok,
              to_regclass('public.fiscal_eventos') is null as eve_ok,
              (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'produtos'
                 and column_name in ('ibs_aliquota', 'cbs_aliquota')) as colunas_antigas`)).rows[0]
    confere(
      aposReverter.snap_ok && aposReverter.class_ok && aposReverter.view_ok && aposReverter.cred_ok && aposReverter.emi_ok
        && aposReverter.eve_ok && aposReverter.colunas_antigas === 2,
      'reversibilidade: rollback remove as estruturas novas (P2 e P3/P4) e devolve ibs_aliquota/cbs_aliquota ao modelo anterior', JSON.stringify(aposReverter),
    )
    const prodRevertido = await comoUsuarioEm(dbAntigo, uAntigo, async () =>
      (await dbAntigo.query('select public.salvar_produto($1, null, $2, $3::jsonb) as id',
        [empLegado, JSON.stringify({ nome: 'Produto Pós-Rollback', unidade: 'un', preco_venda: 3, ibs_aliquota: 0.5 }), '[]'])).rows[0].id)
    confere(!!prodRevertido && (await dbAntigo.query('select count(*)::int as n from public.produtos where id = $1', [prodRevertido])).rows[0].n === 1,
      'reversibilidade: modelo anterior de salvar_produto volta a funcionar após o rollback')
  } finally {
    await dbAntigo.close()
  }
}

// ----------------------------------------------------------------------
secao('Expurgo de empresa cancelada (somente plataforma):')
await comoUsuario(donoB, () => esperaErro('usuário não consegue chamar o expurgo', () => db.query('select app.expurgar_empresa($1)', [empB]), 'permission denied'))
{
  const totalA = (await um('select count(*)::int as n from public.movimentacoes where empresa_id = $1', [empA])).n
  await db.query('select app.expurgar_empresa($1)', [empB])
  const restoB = (await um(`select (select count(*) from public.empresas where id = $1) + (select count(*) from public.produtos where empresa_id = $1)
    + (select count(*) from public.movimentacoes where empresa_id = $1) + (select count(*) from public.membros where empresa_id = $1) as n`, [empB])).n
  confere(Number(restoB) === 0, 'expurgo remove todos os dados da empresa B, inclusive o histórico')
  confere((await um('select count(*)::int as n from public.movimentacoes where empresa_id = $1', [empA])).n === totalA, '…sem tocar na empresa A')
  await esperaErro('fora do expurgo, o histórico continua imutável', () => db.query('delete from public.movimentacoes where empresa_id = $1', [empA]), 'não pode ser alterado')
}

// ----------------------------------------------------------------------
secao('Visitante sem login:')
await comoUsuario(null, async () => {
  await esperaErro('não lê produtos', () => db.query('select * from public.produtos'), 'permission denied')
  await esperaErro('não cria empresa', () => db.query(`select public.criar_empresa('X', 'outro')`), 'permission denied')
  await esperaErro('não aceita convite', () => db.query(`select public.aceitar_convite('x')`), 'permission denied')
})

console.log(`\n${ok} verificações OK, ${falhas} falha(s).`)
process.exit(falhas ? 1 : 0)
