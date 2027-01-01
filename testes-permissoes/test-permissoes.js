// Testes das permissões por papel (lógica pura de shared/permissions.js).
// Rodar: node testes-permissoes/test-permissoes.js
'use strict';
const assert = require('assert');
const P = require('../shared/permissions.js');

let passed = 0;
function eq(actual, expected, label) {
  assert.strictEqual(actual, expected,
    label + ' — esperado ' + expected + ', veio ' + actual);
  passed++;
}

// ---------- matriz canFor: 5 papéis × área sensível/normal/automações ----------
const AREAS = { sensivel: 'financas', normal: 'estoque', automacoes: 'automacoes' };
// esperado[ Papel ][ tipoDeArea ] = [read, write, delete, export, execute, managePeople]
const T = true, F = false;
const EXPECTED = {
  supremo:   { sensivel: [T,T,T,T,T,T], normal: [T,T,T,T,T,T], automacoes: [T,T,T,T,T,T] },
  admin:     { sensivel: [T,T,T,T,T,T], normal: [T,T,T,T,T,T], automacoes: [T,T,T,T,T,T] },
  moderador: { sensivel: [T,T,T,T,T,T], normal: [T,T,T,T,T,T], automacoes: [T,T,T,T,T,T] },
  usuario:   { sensivel: [T,T,F,T,T,F], normal: [T,T,F,T,T,F], automacoes: [T,T,F,T,T,F] },
  convidado: { sensivel: [F,F,F,F,F,F], normal: [T,F,F,F,F,F], automacoes: [T,F,F,F,F,F] }
};
for (const role of Object.keys(EXPECTED)) {
  for (const kind of Object.keys(AREAS)) {
    P.ACTIONS.forEach((action, i) => {
      eq(P.canFor(role, AREAS[kind], action), EXPECTED[role][kind][i],
        `canFor(${role}, ${AREAS[kind]}, ${action})`);
    });
  }
}
// Todas as áreas sensíveis bloqueiam leitura do convidado; as demais não.
for (const area of ['financas', 'documentos', 'saude', 'arquivos']) {
  eq(P.canFor('convidado', area, 'read'), false, 'convidado read ' + area);
  eq(P.isSensitiveArea(area), true, 'sensível ' + area);
}
for (const area of ['estoque', 'automacoes', 'cabelo', 'cronograma',
  'saude-casa', 'prestadores', 'listas', 'casa', 'vida', 'playlist',
  'acervo', 'mais', 'hub']) {
  eq(P.canFor('convidado', area, 'read'), true, 'convidado read ' + area);
  eq(P.isSensitiveArea(area), false, 'não sensível ' + area);
}
// Usuario apaga só o próprio (data-own); convidado nem o próprio.
eq(P.canFor('usuario', 'estoque', 'delete', { own: true }), true, 'usuario delete own');
eq(P.canFor('usuario', 'estoque', 'delete', { own: false }), false, 'usuario delete alheio');
eq(P.canFor('convidado', 'estoque', 'delete', { own: true }), false, 'convidado delete own');
// Papel desconhecido: fail-open em tudo (offline/sem SQL/erro).
for (const role of [null, undefined, '', 'desconhecido', 42]) {
  for (const action of P.ACTIONS) {
    eq(P.canFor(role, 'financas', action), true,
      `fail-open canFor(${String(role)}, financas, ${action})`);
  }
}
// Ranks e normalização.
eq(P.rankOf('supremo'), 5, 'rank supremo');
eq(P.rankOf('admin'), 4, 'rank admin');
eq(P.rankOf('moderador'), 3, 'rank moderador');
eq(P.rankOf('usuario'), 2, 'rank usuario');
eq(P.rankOf('convidado'), 1, 'rank convidado');
eq(P.rankOf(null), 0, 'rank desconhecido');
eq(P.normalizeRole(' Convidado '), 'convidado', 'normaliza papel');
eq(P.normalizeRole('root'), null, 'papel inválido vira desconhecido');

// ---------- rótulos mutantes / de apagar ----------
const MUTATING = ['Adicionar item', '+ Novo', 'Nova lista', 'Editar',
  'Excluir', 'Apagar tudo', 'Remover', 'Salvar', 'Importar backup',
  'Exportar JSON', 'Zerar estoque', 'Limpar filtros e dados', 'Arquivar',
  'Registrar compra', 'Lançar despesa', 'Criar cena', 'Enviar',
  'Upload de foto', 'Anexar arquivo', 'Executar comando', 'Ligar o ar',
  'Desligar', 'Esvaziar lixeira', 'add-item', 'delete', 'save'];
for (const label of MUTATING) {
  eq(P.isMutatingLabel(label), true, 'mutante: ' + label);
}
const SAFE = ['Buscar', 'Pesquisar na casa', 'Voltar', 'Voltar ao hub',
  'Fechar', 'Cancelar', 'Ver detalhes', 'Abrir', 'Favoritar Finanças',
  'Fixar no topo', 'Início', 'Áreas', 'Ver lançamento', 'Histórico',
  'Entrar', 'Sair', ''];
for (const label of SAFE) {
  eq(P.isMutatingLabel(label), false, 'seguro: ' + JSON.stringify(label));
}
const DELETE = ['Excluir', 'Apagar', 'Remover item', 'Zerar', 'Esvaziar',
  'delete-item', 'remove'];
for (const label of DELETE) {
  eq(P.isDeleteLabel(label), true, 'apagar: ' + label);
}
const NOT_DELETE = ['Editar', 'Adicionar', 'Salvar', 'Arquivar', 'Buscar',
  'Ver lixeira', ''];
for (const label of NOT_DELETE) {
  eq(P.isDeleteLabel(label), false, 'não apagar: ' + JSON.stringify(label));
}
// "Cancelar exclusão" continua sendo apagar (seguro não vence delete).
eq(P.isMutatingLabel('Excluir lançamento'), true, 'excluir lançamento');

// ---------- campos de busca / PIN-login ----------
eq(P.isSearchField({ type: 'search' }), true, 'type=search');
eq(P.isSearchField({ type: 'text', placeholder: 'Buscar item…' }), true, 'placeholder buscar');
eq(P.isSearchField({ type: 'text', ariaLabel: 'Pesquisar' }), true, 'aria pesquisar');
eq(P.isSearchField({ type: 'text', placeholder: 'Nome do item' }), false, 'campo comum');
eq(P.isPinOrLoginField({ type: 'password' }), true, 'password');
eq(P.isPinOrLoginField({ type: 'text', placeholder: 'PIN' }), true, 'pin');
eq(P.isPinOrLoginField({ type: 'email', placeholder: 'Seu e-mail' }), true, 'e-mail');
eq(P.isPinOrLoginField({ type: 'text', placeholder: 'Quantidade' }), false, 'quantidade');

// ---------- decisão pura da guarda de fetch ----------
const REST = 'https://x.supabase.co/rest/v1/house_state?id=eq.1';
const STORAGE = 'https://x.supabase.co/storage/v1/object/emohouse-documentos/a/b';
const FN = 'https://x.supabase.co/functions/v1/emohouse-automacoes';
const AUTH = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
function blocks(role, method, url, guest) {
  return P.fetchGuardDecision(role, method, url, guest).block;
}
// Convidado autenticado: leitura passa, escrita não (rest/storage/functions).
eq(blocks('convidado', 'GET', REST), false, 'convidado GET rest');
eq(blocks('convidado', 'POST', REST), true, 'convidado POST rest');
eq(blocks('convidado', 'PATCH', REST), true, 'convidado PATCH rest');
eq(blocks('convidado', 'PUT', REST), true, 'convidado PUT rest');
eq(blocks('convidado', 'DELETE', REST), true, 'convidado DELETE rest');
eq(blocks('convidado', 'POST', STORAGE), true, 'convidado POST storage');
eq(blocks('convidado', 'DELETE', STORAGE), true, 'convidado DELETE storage');
eq(blocks('convidado', 'POST', FN), true, 'convidado POST functions (executar)');
eq(blocks('convidado', 'POST', AUTH), false, 'convidado POST auth (refresh)');
eq(blocks('convidado', 'POST', 'https://example.com/api'), false, 'convidado fora do Supabase');
// Usuario: escreve e executa; DELETE em rest/storage bloqueado.
eq(blocks('usuario', 'POST', REST), false, 'usuario POST rest');
eq(blocks('usuario', 'PATCH', REST), false, 'usuario PATCH rest');
eq(blocks('usuario', 'DELETE', REST), true, 'usuario DELETE rest');
eq(blocks('usuario', 'DELETE', STORAGE), true, 'usuario DELETE storage');
eq(blocks('usuario', 'POST', FN), false, 'usuario POST functions (executar)');
eq(blocks('usuario', 'GET', REST), false, 'usuario GET rest');
// Moderador+/desconhecido/guest-sem-login: passa tudo.
for (const role of ['moderador', 'admin', 'supremo', null, '']) {
  eq(blocks(role, 'DELETE', REST), false, 'passa DELETE ' + String(role));
  eq(blocks(role, 'POST', FN), false, 'passa functions ' + String(role));
}
eq(blocks('convidado', 'POST', REST, true), false, 'guest sem login não restringe');
eq(blocks('convidado', 'DELETE', REST, true), false, 'guest sem login DELETE local');

console.log('OK — ' + passed + ' verificações de permissões passaram.');
