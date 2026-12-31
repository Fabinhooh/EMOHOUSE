// ==UserScript==
// @name         EMOHOUSE — Copiar cupom NFC-e
// @namespace    https://fabinhooh.github.io/Estoque_EMOHOUSE/
// @version      2.0.0
// @description  Lê a página de consulta da NFC-e na SEFAZ (texto, tabelas, cards e dados estruturados) e copia o cupom no formato do "Colar cupom inteiro" — o mesmo bloco serve para as Finanças e para a Despensa. Só copia sozinho quando o cupom está completo e conferido; se faltar algo, mostra o que faltou e um diagnóstico mascarado para ajudar a corrigir a leitura.
// @author       Dollinho para Fábio (FabiSSmart)
// @match        *://sat.sef.sc.gov.br/*
// @match        *://hom.sat.sef.sc.gov.br/*
// @match        *://sped.fazenda.pr.gov.br/*
// @match        *://www.sefaz.rs.gov.br/*
// @match        *://sefaz.rs.gov.br/*
// @match        *://dfe-portal.svrs.rs.gov.br/*
// @match        *://nfce.svrs.rs.gov.br/*
// @match        *://www.nfce.fazenda.sp.gov.br/*
// @match        *://nfce.fazenda.sp.gov.br/*
// @match        *://www.fazenda.rj.gov.br/*
// @match        *://fazenda.rj.gov.br/*
// @match        *://nfce.fazenda.mg.gov.br/*
// @match        *://www.sefaz.ba.gov.br/*
// @match        *://sefaz.ba.gov.br/*
// @match        *://www.sefaz.go.gov.br/*
// @match        *://sefaz.go.gov.br/*
// @match        *://www.fazenda.df.gov.br/*
// @match        *://fazenda.df.gov.br/*
// @match        *://www.nfe.fazenda.gov.br/*
// @match        *://nfe.fazenda.gov.br/*
// @grant        GM_setClipboard
// @run-at       document-idle
// @downloadURL  https://raw.githubusercontent.com/Fabinhooh/Estoque_EMOHOUSE/main/emohouse-nfce.user.js
// @updateURL    https://raw.githubusercontent.com/Fabinhooh/Estoque_EMOHOUSE/main/emohouse-nfce.user.js
// ==/UserScript==

/*
 * EMOHOUSE — Copiar cupom NFC-e (v2.0.0, fase 4)
 *
 * Como funciona: você abre a consulta da NFC-e na SEFAZ, passa a verificação
 * de segurança e, com a nota aberta na tela, toca no botão flutuante
 * "🏠 Copiar cupom EMOHOUSE". O script lê SOMENTE a página já aberta:
 * não faz nenhuma requisição, não resolve captcha e não envia dado nenhum
 * para lugar nenhum.
 *
 * A leitura tenta várias estratégias e escolhe a melhor (com pontuação):
 *   1. dados estruturados (JSON-LD/JSON embutido, campos ocultos, meta);
 *   2. tabelas de itens, com cabeçalhos variados e em qualquer ordem;
 *   3. cards/blocos de item (li/div/article) com rótulos em qualquer ordem;
 *   4. texto no padrão ENCAT/DANFE e variantes de rótulos.
 * O cabeçalho também é lido de pares rótulo/valor (dt/dd, th/td, label/span).
 *
 * Depois de ler, o script CONFERE: chave de 44 dígitos com dígito
 * verificador e modelo, soma bruta dos itens − desconto total × total da
 * nota, quantidade × preço unitário × total de cada item, códigos de
 * barras com dígito verificador GTIN, campos faltantes e valores estranhos.
 *
 *   - Completo e conferido  -> copia sozinho.
 *   - Incompleto            -> NÃO copia sozinho; mostra o que faltou e o
 *                              botão explícito "Copiar mesmo assim".
 *   - Sem nota/captcha      -> não copia bloco nenhum.
 * Em qualquer falha (e discretamente quando completo) há o botão
 * "Copiar diagnóstico": um resumo MASCARADO da estrutura da página (sem
 * CPF, sem chave/CNPJ completos, sem nome da loja nem dos itens) para
 * mandar para o Dollinho e corrigir a leitura daquele portal.
 *
 * Contrato do bloco (retrocompatível — campos novos só no fim):
 *   estabelecimento=...   cnpj=...   data=DD/MM/AAAA   hora=HH:MM:SS
 *   total=81,38   desconto=5,00   chave=44 dígitos   pagamento=Pix
 *   origem=tampermonkey   observacoes=... (só quando houver o que avisar)
 *   nome;códigoBarras;qtd;preçoUnitário;categoria;unidade;totalItem;
 *        descontoItem;codigoInterno;ncm;embalagemQtd;embalagemUnidade
 * Categoria sempre vazia (o app usa Automática; o script não chuta).
 * desconto= é o desconto TOTAL da nota; descontoItem é só o detalhe por
 * item, e totalItem é o valor BRUTO do item (antes do desconto dele) —
 * assim não há dupla contagem: soma dos totalItem − desconto = total.
 *
 * Regra de ouro: nunca inventar dado. Campo não encontrado fica fora do
 * bloco e o painel avisa. Código de barras só entra se for GTIN de
 * 8/12/13/14 dígitos com dígito verificador válido; código interno curto
 * da loja vai em codigoInterno, nunca vira código de barras. Se um código
 * com cara de GTIN tiver dígito verificador inválido, ele é omitido do
 * campo de barras, preservado em codigoInterno e avisado no painel.
 */
(function () {
  'use strict';

  var VERSAO = '2.0.0';

  /* ---------------- utilidades puras (testáveis fora do navegador) ---------------- */

  function limpa(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function semAcento(s) {
    return limpa(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // "1.234,56" -> 1234.56 ; "6,68" -> 6.68 ; "6.68" -> 6.68 ;
  // "R$ 1.234,56" -> 1234.56 ; "(5,00)" -> -5 ; inválido -> NaN
  function parseNumeroBR(s) {
    if (typeof s === 'number') return isFinite(s) ? s : NaN;
    if (s == null) return NaN;
    var t = String(s).replace(/R\$\s*/gi, '').trim();
    if (!t) return NaN;
    var negativo = false;
    if (/^\(.*\)$/.test(t)) { negativo = true; t = t.slice(1, -1).trim(); }
    if (t.charAt(0) === '-') { negativo = true; t = t.slice(1).trim(); }
    t = t.replace(/\s/g, '');
    if (t.indexOf(',') >= 0) {
      t = t.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
      t = t.replace(/\./g, ''); // "1.234" = milhar, sem centavos
    }
    var n = parseFloat(t);
    if (!isFinite(n)) return NaN;
    return negativo ? -n : n;
  }

  function arredonda2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  // 1234.5 -> "1.234,50"
  function fmtPreco(n) {
    if (!isFinite(n)) return '';
    var sinal = n < 0 ? '-' : '';
    var partes = Math.abs(n).toFixed(2).split('.');
    partes[0] = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return sinal + partes.join(',');
  }

  // Preço unitário: 2 casas quando exato; até 4 quando derivado de
  // total ÷ quantidade (item pesado), para não perder centavo na volta.
  function fmtPrecoUnitario(n) {
    if (!isFinite(n)) return '';
    if (Math.abs(n - arredonda2(n)) < 0.000001) return fmtPreco(n);
    var t = n.toFixed(4).replace(/\.?0+$/, '');
    var partes = t.split('.');
    partes[0] = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return partes.join(',');
  }

  // 2 -> "2" ; 0.5 -> "0,5" ; 0.850 -> "0,85" ; 1.250 -> "1,25"
  function fmtQtd(n) {
    if (!isFinite(n)) return '';
    var t = n.toFixed(4).replace(/\.?0+$/, '');
    if (t === '-0') t = '0';
    return t.replace('.', ',');
  }

  function soDigitos(s) {
    return String(s == null ? '' : s).replace(/\D/g, '');
  }

  /* ---------------- dígitos verificadores ---------------- */

  // GTIN-8/12/13/14: dígito verificador módulo 10 (pesos 3,1 da direita).
  function gtinValido(s) {
    var d = soDigitos(s);
    if ([8, 12, 13, 14].indexOf(d.length) < 0) return false;
    var soma = 0;
    for (var i = d.length - 2, peso = 3; i >= 0; i--, peso = peso === 3 ? 1 : 3) {
      soma += Number(d.charAt(i)) * peso;
    }
    var dv = (10 - (soma % 10)) % 10;
    return dv === Number(d.charAt(d.length - 1));
  }

  // Código de barras só entra se for GTIN válido (tamanho E verificador).
  function codigoValido(s) {
    var d = soDigitos(s);
    return gtinValido(d) ? d : '';
  }

  // Tem cara de GTIN (8/12/13/14 dígitos) mas o verificador não confere?
  function pareceGtinInvalido(s) {
    var d = soDigitos(s);
    return [8, 12, 13, 14].indexOf(d.length) >= 0 && !gtinValido(d) &&
      soDigitos(s).length === limpa(s).replace(/[\s.\-]/g, '').length;
  }

  // Chave de acesso NF-e/NFC-e: 44 dígitos, DV módulo 11, modelo 55/65.
  function analisaChave(chave) {
    var d = soDigitos(chave);
    var r = { chave: d, tamanhoOk: d.length === 44, dvOk: false, modelo: '', modeloOk: false, cnpj: '', anoMes: '' };
    if (!r.tamanhoOk) return r;
    var soma = 0;
    for (var i = 42, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) {
      soma += Number(d.charAt(i)) * peso;
    }
    var dv = 11 - (soma % 11);
    if (dv >= 10) dv = 0;
    r.dvOk = dv === Number(d.charAt(43));
    r.modelo = d.slice(20, 22);
    r.modeloOk = r.modelo === '65' || r.modelo === '55';
    r.cnpj = d.slice(6, 20);
    r.anoMes = d.slice(2, 6); // AAMM
    return r;
  }

  function formataCnpj(digitos) {
    var d = soDigitos(digitos);
    if (d.length !== 14) return '';
    return d.slice(0, 2) + '.' + d.slice(2, 5) + '.' + d.slice(5, 8) + '/' +
      d.slice(8, 12) + '-' + d.slice(12, 14);
  }

  function cnpjValido(s) {
    var d = soDigitos(s);
    if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
    function dv(base, pesos) {
      var soma = 0;
      for (var i = 0; i < pesos.length; i++) soma += Number(base.charAt(i)) * pesos[i];
      var resto = soma % 11;
      return resto < 2 ? 0 : 11 - resto;
    }
    return dv(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d.charAt(12)) &&
      dv(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d.charAt(13));
  }

  function normalizaUnidade(u) {
    var t = semAcento(u).replace(/\.$/, '');
    var mapa = {
      un: 'un', und: 'un', unidade: 'un', unidades: 'un', pc: 'un', peca: 'un', pecas: 'un',
      kg: 'kg', kgs: 'kg', quilo: 'kg', g: 'g', gr: 'g', grama: 'g', gramas: 'g',
      l: 'L', lt: 'L', litro: 'L', litros: 'L', ml: 'ml',
      pct: 'pct', pacote: 'pct', cx: 'cx', caixa: 'cx', dz: 'dz', duzia: 'dz',
      fd: 'fd', fardo: 'fd', bd: 'bd', bandeja: 'bd', pt: 'pt', pote: 'pt',
      gf: 'gf', garrafa: 'gf', lt2: 'L', m: 'm', cm: 'cm'
    };
    return mapa[t] || t;
  }

  function sanitizaCampo(s) {
    return limpa(s).replace(/[;=]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Mascara sequências longas de dígitos (diagnóstico nunca vaza número).
  function mascaraDigitos(s) {
    return String(s == null ? '' : s)
      .replace(/\d[\d.\-\/ ]{3,}\d/g, function (m) { return '•••(' + soDigitos(m).length + ' dígitos)'; })
      .replace(/\d{4,}/g, '•••');
  }

  /* ---------------- item normalizado ----------------
   * { nome, codigo (GTIN válido ou ''), codigoBruto, codigoInterno,
   *   qtd, unidade, preco (unitário), totalItem (bruto, antes do
   *   desconto do item), descontoItem, ncm, embalagemQtd,
   *   embalagemUnidade, cancelado, qtdAssumida }
   * totalItem/preco podem vir NaN e ser derivados um do outro.        */

  function classificaCodigo(bruto, internoExplicito) {
    var brutoLimpo = limpa(bruto);
    var interno = limpa(internoExplicito);
    var codigo = codigoValido(brutoLimpo);
    var gtinInvalido = false;
    if (!codigo && brutoLimpo) {
      if (pareceGtinInvalido(brutoLimpo)) gtinInvalido = true;
      // Código que não é GTIN válido nunca vira código de barras:
      // preserva o bruto como código interno (sem perder o dado).
      if (!interno) interno = brutoLimpo;
    }
    return { codigo: codigo, codigoInterno: interno, gtinInvalido: gtinInvalido };
  }

  // Embalagem só quando explícita: rótulo "Embalagem: 500 g",
  // "pacote/caixa com 6 un" ou peso/volume no fim do nome de item
  // vendido por unidade ("ARROZ TIPO 1 5KG", "REFRI 2L").
  function extraiEmbalagem(texto, nome, unidade) {
    var t = String(texto || '');
    var m = t.match(/embalagem\s*[:\-]?\s*([\d.,]+)\s*(kg|g|ml|l|un|und|unidades?)\b/i);
    if (!m) m = t.match(/(?:pacote|caixa|fardo|embalagem)\s+com\s+([\d.,]+)\s*(unidades?|un|und|kg|g|ml|l)\b/i);
    if (m) {
      var q = parseNumeroBR(m[1]);
      if (isFinite(q) && q > 0) return { qtd: q, unidade: normalizaUnidade(m[2]) };
    }
    var u = normalizaUnidade(unidade || '');
    if (u === 'un' || u === 'pct' || u === 'cx' || u === '') {
      var mn = limpa(nome).match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\s*$/i);
      if (mn) {
        var qn = parseNumeroBR(mn[1]);
        if (isFinite(qn) && qn > 0) return { qtd: qn, unidade: normalizaUnidade(mn[2]) };
      }
    }
    return { qtd: NaN, unidade: '' };
  }

  function montaItem(bruto) {
    var cls = classificaCodigo(bruto.codigoBruto, bruto.codigoInterno);
    var qtd = bruto.qtd;
    var qtdAssumida = false;
    if (!isFinite(qtd) && bruto.assumirQtdUm) { qtd = 1; qtdAssumida = true; }
    var preco = bruto.preco;
    var totalItem = bruto.totalItem;
    var descontoItem = isFinite(bruto.descontoItem) ? Math.abs(bruto.descontoItem) : NaN;

    // Normaliza totalItem para BRUTO (antes do desconto do item):
    // se qtd × unitário ≈ totalItem + desconto, a página mostrou o
    // líquido; o bruto é qtd × unitário. Se qtd × unitário ≈ totalItem,
    // a página já mostrou o bruto e o desconto é detalhe à parte.
    if (isFinite(qtd) && isFinite(preco) && isFinite(totalItem) && isFinite(descontoItem) && descontoItem > 0) {
      var brutoCalc = qtd * preco;
      if (Math.abs(brutoCalc - (totalItem + descontoItem)) <= 0.02 &&
          Math.abs(brutoCalc - totalItem) > 0.02) {
        totalItem = arredonda2(brutoCalc);
      }
    }
    if (!isFinite(totalItem) && isFinite(qtd) && isFinite(preco)) {
      totalItem = arredonda2(qtd * preco);
    }
    if (!isFinite(preco) && isFinite(totalItem) && isFinite(qtd) && qtd > 0) {
      preco = totalItem / qtd;
    }
    var emb = { qtd: bruto.embalagemQtd, unidade: bruto.embalagemUnidade || '' };
    if (!isFinite(emb.qtd)) {
      emb = extraiEmbalagem(bruto.textoOrigem || '', bruto.nome, bruto.unidade);
    }
    return {
      nome: limpa(bruto.nome),
      codigo: cls.codigo,
      codigoBruto: limpa(bruto.codigoBruto),
      codigoInterno: cls.codigoInterno,
      gtinInvalido: cls.gtinInvalido,
      qtd: qtd,
      qtdAssumida: qtdAssumida,
      unidade: normalizaUnidade(bruto.unidade || ''),
      preco: preco,
      totalItem: totalItem,
      descontoItem: descontoItem,
      ncm: soDigitos(bruto.ncm).length === 8 ? soDigitos(bruto.ncm) : '',
      embalagemQtd: emb.qtd,
      embalagemUnidade: emb.unidade ? normalizaUnidade(emb.unidade) : '',
      cancelado: !!bruto.cancelado
    };
  }

  function itemUtil(it) {
    return !!(it && it.nome && it.nome.length >= 2 && isFinite(it.qtd) && isFinite(it.preco));
  }

  function identidadeItem(it) {
    return [semAcento(it.nome), it.codigo || it.codigoInterno || '',
      isFinite(it.qtd) ? it.qtd.toFixed(4) : '',
      isFinite(it.preco) ? it.preco.toFixed(4) : '',
      isFinite(it.totalItem) ? it.totalItem.toFixed(2) : ''].join('|');
  }

  /* ---------------- campos rotulados dentro de um trecho ----------------
   * Lê pares "Rótulo: valor" em qualquer ordem dentro do trecho de um
   * item (texto ENCAT, card, bloco). Variantes de rótulo dos portais.  */

  var RE_ROTULO_ITEM = /(c[óo]digo|ean|gtin|sku|refer[êe]ncia|qtde|qtd|quantidade|quant|unidade|un|vl|valor|pre[çc]o|unit[áa]rio|total|subtotal|desconto|ncm|embalagem)\b/i;

  function extraiCamposRotulados(trecho) {
    var t = String(trecho || '');
    var c = {};
    var m;
    // Rótulo de código exige ":"/"#" ou valor numérico logo depois —
    // senão "EAN" dentro do nome do produto viraria código falso.
    m = t.match(/(?:c[óo]d(?:igo)?\.?\s*interno|sku|refer[êe]ncia|ref\.?)\s*[:#]\s*([0-9A-Za-z][0-9A-Za-z.\-\/]*)/i) ||
      t.match(/(?:c[óo]d(?:igo)?\.?\s*interno|sku)\s+([0-9][0-9A-Za-z.\-\/]*)/i);
    if (m) c.codigoInterno = m[1];
    m = t.match(/(?:c[óo]digo(?:\s+de\s+barras)?|ean|gtin|c[óo]d\.?)\s*[:#]\s*\(?\s*([0-9A-Za-z][0-9A-Za-z.\-\/]*)/i) ||
      t.match(/\(\s*(?:c[óo]digo|ean|gtin)\s+([0-9][0-9A-Za-z.\-\/]*)\s*\)/i) ||
      t.match(/(?:c[óo]digo(?:\s+de\s+barras)?|ean|gtin)\s+([0-9]{6,14})\b/i);
    if (m && !/interno/i.test(m[0])) c.codigoBruto = m[1];
    m = t.match(/(?:qtde\.?|qtd\.?|quantidade|quant\.?)\s*[:x]?\s*([\d.,]+)(?:\s*(kg|g|ml|l|un|und|pct|cx|dz)\b(?!\s*:))?/i);
    if (m) { c.qtd = parseNumeroBR(m[1]); if (m[2]) c.unidade = m[2]; }
    if (!c.unidade) {
      m = t.match(/(?:unidade|un\.?)\s*:\s*([A-Za-zÀ-ÿ]{1,8})\b/i);
      if (m) c.unidade = m[1];
    }
    m = t.match(/(?:vl\.?\s*unit\.?|valor\s+unit[áa]rio|pre[çc]o\s+unit[áa]rio|unit[áa]rio)\s*(?:\([^)]*\))?\s*[:\-]?\s*(?:R\$\s*)?(-?[\d.,]+)/i);
    if (m) c.preco = parseNumeroBR(m[1]);
    m = t.match(/(?:vl\.?\s*total|valor\s+total(?:\s+do\s+item)?|total\s+do\s+item|subtotal)\s*[:\-]?\s*(?:R\$\s*)?(-?[\d.,]+)/i);
    if (m) c.totalItem = parseNumeroBR(m[1]);
    if (!isFinite(c.totalItem)) {
      m = t.match(/(?:^|[\s|•·\-])total\s*[:\-]\s*(?:R\$\s*)?(-?[\d.,]+)/i);
      if (m) c.totalItem = parseNumeroBR(m[1]);
    }
    if (!isFinite(c.preco)) {
      // "Preço: X" / "Valor: X" sozinho é ambíguo: guarda à parte e quem
      // chama decide (card costuma ser unitário; tabela, total da linha).
      m = t.match(/(?:pre[çc]o|valor)\s*[:\-]\s*(?:R\$\s*)?(-?[\d.,]+)/i);
      if (m) c.precoAmbiguo = parseNumeroBR(m[1]);
    }
    m = t.match(/desconto(?:\s+do\s+item)?\s*[:\-]\s*-?\s*(?:R\$\s*)?([\d.,]+)/i);
    if (m) c.descontoItem = parseNumeroBR(m[1]);
    m = t.match(/ncm\s*[:#]?\s*([\d.]{8,10})/i);
    if (m) c.ncm = m[1];
    c.cancelado = /cancelad/i.test(t);
    return c;
  }

  var NOMES_GENERICOS = /^(itens|produtos|descri[çc][ãa]o|item|produto|total|subtotal|valor|quantidade|qtde|qtd|c[óo]digo|unidade|detalhes?|resumo|nota fiscal.*|danfe.*|consulta.*)$/i;

  // Nome do item a partir das linhas do trecho: primeira linha que não é
  // só rótulos, cortando o que vier depois de "(Código:" ou de um rótulo.
  function nomeDoTrecho(trecho, titulo) {
    if (titulo && limpa(titulo).length >= 2 && !NOMES_GENERICOS.test(limpa(titulo)) &&
        !RE_ROTULO_ITEM.test(limpa(titulo).split(':')[0])) {
      return limpaNomeItem(titulo);
    }
    var linhas = String(trecho || '').split(/\n+/).map(limpa).filter(Boolean);
    for (var i = 0; i < linhas.length; i++) {
      var linha = linhas[i];
      var corte = linha.search(/\(?\s*(?:c[óo]digo|ean|gtin|qtde|qtd|quantidade|vl\.?\s*(?:unit|total)|valor\s+(?:unit|total)|pre[çc]o|desconto|ncm)\s*[:#]/i);
      var candidato = limpaNomeItem(corte > 0 ? linha.slice(0, corte) : linha);
      if (corte === 0) continue; // linha começa com rótulo: não é nome
      if (candidato.length < 2 || NOMES_GENERICOS.test(candidato)) continue;
      if (/^[\d.,\sR$%:\-]+$/.test(candidato)) continue; // só número/moeda
      if (/^(cnpj|cpf|data|hora|emiss|chave|total|desconto|pagamento|forma)/i.test(candidato)) continue;
      return candidato;
    }
    return '';
  }

  function limpaNomeItem(s) {
    return limpa(s)
      .replace(/^#?\d{1,4}\s*[-–.)]\s*/, '')          // "1 - ARROZ", "2. LEITE"
      .replace(/^item\s+\d{1,4}\s*[-–:.)]?\s*/i, '')  // "Item 3: ARROZ"
      .replace(/\s*\(\s*$/, '')
      .trim();
  }

  function itemDoTrecho(trecho, titulo, precoAmbiguoEhUnitario) {
    var c = extraiCamposRotulados(trecho);
    if (!isFinite(c.preco) && isFinite(c.precoAmbiguo)) {
      if (precoAmbiguoEhUnitario || !isFinite(c.totalItem)) c.preco = c.precoAmbiguo;
      else if (!isFinite(c.totalItem)) c.totalItem = c.precoAmbiguo;
    }
    if (!isFinite(c.preco) && !isFinite(c.totalItem)) return null;
    if (!isFinite(c.qtd) && !isFinite(c.totalItem)) return null;
    var nome = nomeDoTrecho(trecho, titulo);
    if (!nome) return null;
    return montaItem({
      nome: nome,
      codigoBruto: c.codigoBruto,
      codigoInterno: c.codigoInterno,
      qtd: c.qtd,
      assumirQtdUm: !isFinite(c.qtd),
      unidade: c.unidade,
      preco: c.preco,
      totalItem: c.totalItem,
      descontoItem: c.descontoItem,
      ncm: c.ncm,
      cancelado: c.cancelado,
      textoOrigem: trecho
    });
  }

  /* ---------------- estratégia: texto (ENCAT e variantes) ----------------
   * Varre as linhas: um item começa numa linha com nome + "(Código: …)"
   * ou seguida de linhas rotuladas (Qtde/UN/Vl. Unit/Vl. Total em
   * qualquer ordem, variantes de rótulo). Itens repetidos legítimos
   * (duas linhas iguais na página) continuam os dois.                  */

  function itensDoTexto(texto) {
    var linhas = String(texto || '').split(/\n+/).map(function (l) { return l.replace(/\t+/g, '  '); });
    var itens = [];
    var cancelados = 0;
    var i = 0;
    while (i < linhas.length) {
      var linha = limpa(linhas[i]);
      if (!linha) { i++; continue; }
      var temCodigo = /(?:c[óo]digo|ean|gtin)\s*[:#]/i.test(linha);
      var temRotuloValor = /(?:qtde|qtd|quantidade|vl\.?\s*unit|valor\s+unit|pre[çc]o\s+unit)/i.test(linha);
      // Trecho candidato: esta linha + até 3 linhas seguintes rotuladas.
      var trechoLinhas = [linhas[i]];
      var j = i + 1;
      while (j < linhas.length && trechoLinhas.length < 5) {
        var prox = limpa(linhas[j]);
        if (!prox) { j++; continue; }
        var proxEhRotulo = /^(?:\(?\s*(?:c[óo]digo|ean|gtin|qtde|qtd|quantidade|quant|unidade|un|vl|valor|pre[çc]o|unit|total|subtotal|desconto|ncm|embalagem)\b)/i.test(prox) ||
          /(?:qtde|qtd|quantidade)\s*[:x]/i.test(prox) && /(?:vl|valor|pre[çc]o|total)/i.test(prox);
        var proxEhNovoItem = /\(?\s*(?:c[óo]digo|ean|gtin)\s*[:#]/i.test(prox) && nomeDoTrecho(prox) &&
          trechoLinhas.some(function (l) { return /(?:qtde|qtd|quantidade)/i.test(l); });
        if (proxEhNovoItem) break;
        if (proxEhRotulo || /cancelad/i.test(prox)) { trechoLinhas.push(linhas[j]); j++; continue; }
        break;
      }
      var trecho = trechoLinhas.join('\n');
      var campos = extraiCamposRotulados(trecho);
      var pareceItem = (temCodigo || temRotuloValor || trechoLinhas.length > 1) &&
        (isFinite(campos.qtd) || isFinite(campos.totalItem)) &&
        (isFinite(campos.preco) || isFinite(campos.totalItem) || isFinite(campos.precoAmbiguo));
      if (pareceItem) {
        var it = itemDoTrecho(trecho, '', true);
        if (it && itemUtil(it)) {
          if (it.cancelado) cancelados++; else itens.push(it);
          i = j;
          continue;
        }
      }
      i++;
    }
    return { itens: itens, cancelados: cancelados };
  }

  /* ---------------- estratégia: tabelas ----------------
   * Mapeia colunas pelo cabeçalho (variantes e qualquer ordem), incluindo
   * total e desconto por item, NCM e embalagem. Linha de rodapé
   * (total/desconto geral) não vira item. Coluna "Valor"/"Preço" sozinha
   * é decidida comparando com o total da nota, quando conhecido.       */

  function classificaColuna(cabecalho) {
    var c = semAcento(cabecalho).replace(/[:.]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!c) return '';
    if (/cancel|status|situacao/.test(c)) return 'status';
    if (/\bncm\b/.test(c)) return 'ncm';
    if (/desconto|desc\b/.test(c)) return 'descontoItem';
    if (/interno|sku|referencia/.test(c)) return 'codigoInterno';
    if (/barras|ean|gtin/.test(c)) return 'codigoBarras';
    if (/embalagem|conteudo|peso liq/.test(c)) return 'embalagem';
    if (/unit/.test(c)) return 'preco';
    if (/total|subtotal/.test(c)) return 'totalItem';
    if (/qtde|qtd|quant/.test(c)) return 'qtd';
    if (/^(un|und|unidade|medida)$/.test(c) || /unidade/.test(c)) return 'unidade';
    if (/descricao|produto|nome|mercadoria/.test(c)) return 'nome';
    if (/codigo|cod\b/.test(c)) return 'codigoBruto';
    if (/^(item|n|num|numero|seq)$/.test(c)) return 'numero';
    if (/^item\b/.test(c)) return 'nomeFraco';
    if (/valor|preco|vl\b/.test(c)) return 'valorAmbiguo';
    return '';
  }

  function itensDeUmaTabela(linhas, totalHint, descontoHint) {
    if (!linhas || linhas.length < 2) return null;
    var idxCab = -1;
    var col = {};
    for (var i = 0; i < Math.min(linhas.length, 5); i++) {
      var mapa = {};
      linhas[i].forEach(function (cel, j) {
        var tipo = classificaColuna(cel);
        if (tipo && mapa[tipo] == null) mapa[tipo] = j;
      });
      var temNome = mapa.nome != null || mapa.nomeFraco != null;
      var temValor = mapa.preco != null || mapa.totalItem != null || mapa.valorAmbiguo != null;
      if (temNome && temValor && (mapa.qtd != null || mapa.totalItem != null || mapa.valorAmbiguo != null)) {
        idxCab = i;
        col = mapa;
        if (col.nome == null) col.nome = col.nomeFraco;
        break;
      }
    }
    if (idxCab < 0) return null;

    var brutos = [];
    var cancelados = 0;
    for (var r = idxCab + 1; r < linhas.length; r++) {
      var linha = linhas[r];
      var nome = limpaNomeItem(linha[col.nome]);
      var textoLinha = linha.map(limpa).join(' ');
      if (!nome || NOMES_GENERICOS.test(nome)) continue;
      if (/^(total|subtotal|desconto|valor total|total geral|total a pagar)\b/i.test(nome)) continue;
      if (/total\s+(geral|da nota|a pagar)/i.test(textoLinha) && !isFinite(parseNumeroBR(linha[col.qtd]))) continue;
      var cancelado = /cancelad/i.test(textoLinha) ||
        (col.status != null && /cancelad|exclu/i.test(limpa(linha[col.status])));
      var embQtd = NaN, embUn = '';
      if (col.embalagem != null) {
        var emb = extraiEmbalagem('embalagem: ' + limpa(linha[col.embalagem]), '', '');
        embQtd = emb.qtd; embUn = emb.unidade;
      }
      var bruto = {
        nome: nome,
        codigoBruto: col.codigoBarras != null ? limpa(linha[col.codigoBarras])
          : (col.codigoBruto != null ? limpa(linha[col.codigoBruto]) : ''),
        codigoInterno: col.codigoInterno != null ? limpa(linha[col.codigoInterno]) : '',
        qtd: col.qtd != null ? parseNumeroBR(linha[col.qtd]) : NaN,
        assumirQtdUm: col.qtd == null,
        unidade: col.unidade != null ? limpa(linha[col.unidade]) : '',
        preco: col.preco != null ? parseNumeroBR(linha[col.preco]) : NaN,
        totalItem: col.totalItem != null ? parseNumeroBR(linha[col.totalItem]) : NaN,
        valorAmbiguo: col.valorAmbiguo != null ? parseNumeroBR(linha[col.valorAmbiguo]) : NaN,
        descontoItem: col.descontoItem != null ? parseNumeroBR(linha[col.descontoItem]) : NaN,
        ncm: col.ncm != null ? limpa(linha[col.ncm]) : '',
        embalagemQtd: embQtd,
        embalagemUnidade: embUn,
        cancelado: cancelado,
        textoOrigem: textoLinha
      };
      // Unidade pode vir grudada na quantidade: "0,850 kg".
      if (!bruto.unidade && col.qtd != null) {
        var mq = limpa(linha[col.qtd]).match(/(kg|g|ml|l|un|und|pct|cx|dz)\s*$/i);
        if (mq) bruto.unidade = mq[1];
      }
      if (!isFinite(bruto.qtd) && !bruto.assumirQtdUm) continue;
      if (!isFinite(bruto.preco) && !isFinite(bruto.totalItem) && !isFinite(bruto.valorAmbiguo)) continue;
      if (cancelado) { cancelados++; continue; }
      brutos.push(bruto);
    }
    if (!brutos.length) return null;

    // Coluna de valor ambígua: unitário ou total da linha? Compara as
    // duas somas com o total da nota (+ desconto); sem pista, em tabela
    // "Valor" costuma ser o total da linha.
    var ambiguoEhUnitario = false;
    if (brutos.some(function (b) { return isFinite(b.valorAmbiguo); })) {
      if (isFinite(totalHint)) {
        var alvo = totalHint + (isFinite(descontoHint) ? descontoHint : 0);
        var somaUnit = 0, somaTotal = 0;
        brutos.forEach(function (b) {
          var q = isFinite(b.qtd) ? b.qtd : 1;
          somaUnit += q * (isFinite(b.valorAmbiguo) ? b.valorAmbiguo : 0);
          somaTotal += isFinite(b.valorAmbiguo) ? b.valorAmbiguo : 0;
        });
        ambiguoEhUnitario = Math.abs(somaUnit - alvo) < Math.abs(somaTotal - alvo);
      }
      brutos.forEach(function (b) {
        if (!isFinite(b.valorAmbiguo)) return;
        if (ambiguoEhUnitario && !isFinite(b.preco)) b.preco = b.valorAmbiguo;
        else if (!ambiguoEhUnitario && !isFinite(b.totalItem)) b.totalItem = b.valorAmbiguo;
        else if (!isFinite(b.preco)) b.preco = b.valorAmbiguo;
      });
    }
    var itens = brutos.map(montaItem).filter(itemUtil);
    if (!itens.length) return null;
    return { itens: itens, cancelados: cancelados };
  }

  function itensDasTabelas(tabelas, totalHint, descontoHint) {
    var resultados = [];
    (tabelas || []).forEach(function (tab) {
      var linhas = Array.isArray(tab) ? tab : (tab && tab.linhas);
      var r = itensDeUmaTabela(linhas, totalHint, descontoHint);
      if (r) resultados.push(r);
    });
    return resultados; // quem chama pontua e escolhe a melhor tabela
  }

  /* ---------------- estratégia: cards/blocos ----------------
   * Blocos já coletados do DOM (li/div/article/section pequenos, sem os
   * pais que só embrulham outros blocos — a coleta fica com os menores,
   * então card repetido legítimo continua repetido). Rótulos em
   * qualquer ordem dentro do bloco.                                    */

  function itensDosBlocos(blocos) {
    var itens = [];
    var cancelados = 0;
    (blocos || []).forEach(function (bloco) {
      var texto = typeof bloco === 'string' ? bloco : (bloco && bloco.texto) || '';
      var titulo = (bloco && bloco.titulo) || '';
      if (!texto || texto.length > 1200) return;
      var it = itemDoTrecho(texto, titulo, true);
      if (!it || !itemUtil(it)) return;
      if (it.cancelado) cancelados++; else itens.push(it);
    });
    return { itens: itens, cancelados: cancelados };
  }

  /* ---------------- estratégia: estruturado ----------------
   * JSON-LD/JSON embutido (NF-e, schema.org, genérico), campos ocultos
   * e meta. Procura recursivamente listas de itens e campos de
   * cabeçalho por sinônimos de chave. Nada é buscado na rede.          */

  var SINONIMOS_ITEM = {
    nome: ['xprod', 'descricao', 'nome', 'produto', 'name', 'title', 'itemname'],
    codigoBarras: ['cean', 'ean', 'gtin', 'codigobarras', 'barcode', 'ceantrib'],
    codigoBruto: ['cprod', 'codigo', 'code', 'cod'],
    codigoInterno: ['sku', 'codigointerno', 'referencia', 'ref'],
    qtd: ['qcom', 'quantidade', 'qtd', 'qtde', 'quantity', 'qty'],
    unidade: ['ucom', 'unidade', 'unit', 'un'],
    preco: ['vuncom', 'valorunitario', 'precounitario', 'preco', 'price', 'vunit'],
    totalItem: ['vprod', 'valortotal', 'totalitem', 'subtotal'],
    descontoItem: ['vdesc', 'desconto', 'descontoitem', 'discount'],
    ncm: ['ncm']
  };
  var CHAVES_LISTA_ITENS = ['det', 'itens', 'items', 'produtos', 'detalhes', 'ordereditem', 'orderitems', 'lineitems', 'prod'];

  function chaveNormalizada(k) {
    return semAcento(k).replace(/[^a-z0-9]/g, '');
  }

  function pegaSinonimo(obj, sinonimos) {
    var chaves = Object.keys(obj);
    for (var i = 0; i < sinonimos.length; i++) {
      for (var j = 0; j < chaves.length; j++) {
        if (chaveNormalizada(chaves[j]) === sinonimos[i]) {
          var v = obj[chaves[j]];
          if (v != null && typeof v !== 'object') return v;
          if (v != null && typeof v === 'object') {
            // schema.org: { price: { price: "10.00" } } / { "@value": ... }
            if (v.price != null) return v.price;
            if (v['@value'] != null) return v['@value'];
            if (v.name != null) return v.name;
          }
        }
      }
    }
    return undefined;
  }

  function itemDeObjeto(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    // NF-e: { prod: {...}, imposto: {...} } — desce um nível.
    var fonte = obj;
    if (obj.prod && typeof obj.prod === 'object') fonte = obj.prod;
    var nome = pegaSinonimo(fonte, SINONIMOS_ITEM.nome);
    if (nome == null) return null;
    var preco = parseNumeroBR(pegaSinonimo(fonte, SINONIMOS_ITEM.preco));
    var totalItem = parseNumeroBR(pegaSinonimo(fonte, SINONIMOS_ITEM.totalItem));
    if (!isFinite(preco) && !isFinite(totalItem)) return null;
    var cancelado = /cancelad/i.test(String(pegaSinonimo(obj, ['status', 'situacao']) || '')) ||
      obj.cancelado === true || fonte.cancelado === true;
    return montaItem({
      nome: String(nome),
      codigoBruto: String(pegaSinonimo(fonte, SINONIMOS_ITEM.codigoBarras) ||
        pegaSinonimo(fonte, SINONIMOS_ITEM.codigoBruto) || ''),
      codigoInterno: String(pegaSinonimo(fonte, SINONIMOS_ITEM.codigoInterno) || ''),
      qtd: parseNumeroBR(pegaSinonimo(fonte, SINONIMOS_ITEM.qtd)),
      assumirQtdUm: pegaSinonimo(fonte, SINONIMOS_ITEM.qtd) == null,
      unidade: String(pegaSinonimo(fonte, SINONIMOS_ITEM.unidade) || ''),
      preco: preco,
      totalItem: totalItem,
      descontoItem: parseNumeroBR(pegaSinonimo(fonte, SINONIMOS_ITEM.descontoItem)),
      ncm: String(pegaSinonimo(fonte, SINONIMOS_ITEM.ncm) || ''),
      cancelado: cancelado,
      textoOrigem: ''
    });
  }

  function exploraEstruturado(raiz, achados, profundidade) {
    if (!raiz || typeof raiz !== 'object' || profundidade > 8) return;
    if (Array.isArray(raiz)) {
      // Lista de objetos com cara de item?
      var itensLista = raiz.map(itemDeObjeto).filter(function (it) { return it && itemUtil(it); });
      if (itensLista.length && itensLista.length >= Math.ceil(raiz.length / 2)) {
        achados.listasItens.push(itensLista);
      }
      raiz.forEach(function (el) { exploraEstruturado(el, achados, profundidade + 1); });
      return;
    }
    Object.keys(raiz).forEach(function (k) {
      var v = raiz[k];
      var kn = chaveNormalizada(k);
      if (Array.isArray(v) && CHAVES_LISTA_ITENS.indexOf(kn) >= 0) {
        var itens = v.map(itemDeObjeto).filter(function (it) { return it && itemUtil(it); });
        if (itens.length) achados.listasItens.push(itens);
      }
      if (v && typeof v === 'object') exploraEstruturado(v, achados, profundidade + 1);
    });
    // Campos de cabeçalho em qualquer objeto (fora de item).
    var cab = achados.cabecalho;
    function guarda(campo, valor) {
      if (valor != null && valor !== '' && (cab[campo] == null || cab[campo] === '')) cab[campo] = valor;
    }
    guarda('chave', pegaSinonimo(raiz, ['chnfe', 'chaveacesso', 'chave']));
    guarda('cnpj', pegaSinonimo(raiz, ['cnpj']));
    guarda('estabelecimento', pegaSinonimo(raiz, ['xnome', 'razaosocial', 'nomefantasia', 'emitente', 'seller', 'loja']));
    guarda('dataHora', pegaSinonimo(raiz, ['dhemi', 'dataemissao', 'orderdate', 'datahoraemissao', 'emissao']));
    guarda('total', pegaSinonimo(raiz, ['vnf', 'valortotalnota', 'totalnota', 'valortotal', 'grandtotal', 'totalpaymentdue', 'totalapagar']));
    guarda('desconto', pegaSinonimo(raiz, ['descontototal', 'totaldesconto', 'vdesc']));
    guarda('pagamento', pegaSinonimo(raiz, ['formapagamento', 'meiodepagamento', 'pagamento', 'tpag', 'paymentmethod']));
    if (raiz.emit && typeof raiz.emit === 'object') {
      guarda('estabelecimento', pegaSinonimo(raiz.emit, ['xnome', 'razaosocial', 'nomefantasia']));
      guarda('cnpj', pegaSinonimo(raiz.emit, ['cnpj']));
    }
    if (raiz.ICMSTot && typeof raiz.ICMSTot === 'object') {
      guarda('total', pegaSinonimo(raiz.ICMSTot, ['vnf']));
      guarda('desconto', pegaSinonimo(raiz.ICMSTot, ['vdesc']));
    }
  }

  var FORMAS_PAGAMENTO_TPAG = {
    '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de crédito', '04': 'Cartão de débito',
    '05': 'Crédito loja', '10': 'Vale alimentação', '11': 'Vale refeição',
    '12': 'Vale presente', '13': 'Vale combustível', '14': 'Duplicata mercantil',
    '15': 'Boleto bancário', '16': 'Depósito bancário', '17': 'Pix',
    '18': 'Transferência bancária', '19': 'Programa de fidelidade', '90': 'Sem pagamento'
  };

  function normalizaPagamento(v) {
    var t = limpa(v);
    if (!t) return '';
    if (/^\d{2}$/.test(t) && FORMAS_PAGAMENTO_TPAG[t]) return FORMAS_PAGAMENTO_TPAG[t];
    // Corta valor colado no fim: "Pix R$ 81,38" -> "Pix"
    t = t.replace(/\s*R\$\s*[\d.,]+\s*$/, '').replace(/\s*[:\-]\s*$/, '');
    return t.length >= 2 && t.length <= 60 ? t : '';
  }

  /* ---------------- cabeçalho: texto, pares rótulo/valor, ocultos ---------------- */

  function extraiChave(texto, url) {
    if (url) {
      var mUrl = String(url).match(/[?&](?:p|chave|chNFe)=([0-9]{44})/i);
      if (mUrl) return mUrl[1];
      var mUrl2 = String(url).match(/[?&][^=]*=([0-9]{44})(?:\||&|$)/);
      if (mUrl2 && analisaChave(mUrl2[1]).dvOk) return mUrl2[1];
    }
    var mGrupo = texto.match(/(?:\d{4}[\s.]){10}\d{4}/);
    if (mGrupo) return soDigitos(mGrupo[0]);
    var m44 = texto.match(/\b\d{44}\b/);
    if (m44) return m44[0];
    return '';
  }

  function extraiCnpj(texto) {
    var m = texto.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
    if (m) return m[0];
    var m2 = texto.match(/cnpj\s*[:\-]?\s*(\d{14})\b/i);
    return m2 ? formataCnpj(m2[1]) : '';
  }

  function montaDataHora(dia, mes, ano, hora, minuto, segundo) {
    var d = Number(dia), me = Number(mes), a = Number(ano);
    if (!(d >= 1 && d <= 31 && me >= 1 && me <= 12 && a >= 2000 && a <= 2100)) {
      return { data: '', hora: '' };
    }
    var data = String(dia).padStart(2, '0') + '/' + String(mes).padStart(2, '0') + '/' + ano;
    var h = '';
    if (hora != null && hora !== '') {
      var hh = Number(hora), mm = Number(minuto), ss = segundo != null && segundo !== '' ? Number(segundo) : null;
      if (hh <= 23 && mm <= 59 && (ss == null || ss <= 59)) {
        h = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') +
          (ss != null ? ':' + String(ss).padStart(2, '0') : '');
      }
    }
    return { data: data, hora: h };
  }

  // Aceita DD/MM/AAAA [HH:MM[:SS]], ISO AAAA-MM-DD[T ]HH:MM:SS e
  // data/hora em rótulos separados. Segundos preservados quando houver.
  function interpretaDataHora(valor) {
    var t = limpa(valor);
    var m = t.match(/(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return montaDataHora(m[3], m[2], m[1], m[4], m[5], m[6]);
    m = t.match(/(\d{2})\/(\d{2})\/(\d{4})(?:[^\d]{0,12}(\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return montaDataHora(m[1], m[2], m[3], m[4], m[5], m[6]);
    return { data: '', hora: '' };
  }

  function extraiDataHoraTexto(texto) {
    var rotulos = [
      /emiss[ãa]o[^0-9]{0,40}(\d{2}\/\d{2}\/\d{4}(?:[^\d]{0,12}\d{2}:\d{2}(?::\d{2})?)?)/i,
      /(?:data\s*(?:e\s*hora)?|emitid[ao]\s+em)[^0-9]{0,30}(\d{2}\/\d{2}\/\d{4}(?:[^\d]{0,12}\d{2}:\d{2}(?::\d{2})?)?)/i
    ];
    for (var i = 0; i < rotulos.length; i++) {
      var m = texto.match(rotulos[i]);
      if (m) {
        var dh = interpretaDataHora(m[1]);
        if (dh.data) {
          if (!dh.hora) {
            var mh = texto.match(/hora(?:\s+de\s+emiss[ãa]o)?\s*[:\-]?\s*(\d{2}):(\d{2})(?::(\d{2}))?/i);
            if (mh) dh.hora = montaDataHora('01', '01', '2000', mh[1], mh[2], mh[3]).hora;
          }
          return dh;
        }
      }
    }
    var m2 = texto.match(/\d{2}\/\d{2}\/\d{4}[^\d]{0,12}\d{2}:\d{2}(?::\d{2})?/);
    if (m2) return interpretaDataHora(m2[0]);
    var m3 = texto.match(/\d{2}\/\d{2}\/\d{4}/);
    if (m3) return interpretaDataHora(m3[0]);
    return { data: '', hora: '' };
  }

  function primeiroValorRotulado(texto, padroes) {
    for (var i = 0; i < padroes.length; i++) {
      var m = texto.match(padroes[i]);
      if (m) {
        var n = parseNumeroBR(m[1]);
        if (isFinite(n) && n > 0) return n;
      }
    }
    return NaN;
  }

  function extraiTotalTexto(texto) {
    var aPagar = primeiroValorRotulado(texto, [
      /valor\s+total\s+a\s+pagar[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /total\s+a\s+pagar[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /valor\s+a\s+pagar[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /valor\s+pago[^0-9\-]{0,25}([\d.]+,\d{2})/i
    ]);
    if (isFinite(aPagar)) return { total: aPagar, aPagar: aPagar };
    var totalNota = primeiroValorRotulado(texto, [
      /valor\s+total\s+da\s+nota[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /total\s+da\s+nota[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /valor\s+total\s+dos\s+(?:produtos|itens)[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /total\s+geral[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /valor\s+total[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /(?:^|\n)\s*total\s*(?:r\$)?\s*[:\-]?\s*(?:r\$\s*)?([\d.]+,\d{2})/i
    ]);
    return { total: totalNota, aPagar: NaN };
  }

  function extraiDescontoTexto(texto) {
    // Procura primeiro no trecho final (totais), para não pegar o
    // desconto de um item como se fosse o desconto total da nota.
    var corte = Math.floor(texto.length * 0.45);
    var idxTotal = texto.toLowerCase().lastIndexOf('total');
    var inicio = idxTotal > 0 ? Math.max(0, Math.min(corte, idxTotal - 300)) : corte;
    var trechos = [texto.slice(inicio), texto];
    var padroes = [
      /desconto\s+total[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /total\s+de\s+descontos?[^0-9\-]{0,25}([\d.]+,\d{2})/i,
      /descontos?\s*[:\-]\s*(?:r\$\s*)?-?\s*([\d.]+,\d{2})/i,
      /desconto\s+(?:r\$)\s*-?\s*([\d.]+,\d{2})/i
    ];
    for (var t = 0; t < trechos.length; t++) {
      var n = primeiroValorRotulado(trechos[t], padroes);
      if (isFinite(n)) return n;
    }
    return NaN;
  }

  function extraiEstabelecimentoTexto(texto, cnpj) {
    var rotulos = [
      /raz[ãa]o\s+social\s*[:\-]?\s*([^\n\r]{3,90})/i,
      /nome\s+do\s+emitente\s*[:\-]?\s*([^\n\r]{3,90})/i,
      /emitente\s*[:\-]\s*([^\n\r]{3,90})/i,
      /nome\s+fantasia\s*[:\-]?\s*([^\n\r]{3,90})/i
    ];
    for (var i = 0; i < rotulos.length; i++) {
      var m = texto.match(rotulos[i]);
      if (m && limpa(m[1]) && !/cnpj/i.test(m[1])) return limpa(m[1]);
    }
    if (cnpj) {
      var linhas = texto.split(/\n+/).map(limpa).filter(Boolean);
      for (var j = 0; j < linhas.length; j++) {
        if (linhas[j].indexOf(cnpj) >= 0) {
          var antes = limpa(linhas[j].split(cnpj)[0].replace(/cnpj\s*[:\-]?\s*$/i, ''));
          if (antes && !/cnpj/i.test(antes) && antes.length >= 3) return antes;
          for (var k = j - 1; k >= 0 && k >= j - 3; k--) {
            var cand = linhas[k];
            if (/nota fiscal|consumidor|eletr[ôo]nica|danfe|consulta|sefaz|secretaria/i.test(cand)) continue;
            if (/^\d+$/.test(cand)) continue;
            return cand;
          }
        }
      }
    }
    return '';
  }

  function extraiPagamentoTexto(texto) {
    var m = texto.match(/(?:forma|meio)\s+de\s+pagamento\s*[:\-]?\s*([^\n\r]{2,60})/i) ||
      texto.match(/pagamento\s*[:\-]\s*([A-Za-zÀ-ÿ][^\n\r]{1,50})/i);
    return m ? normalizaPagamento(m[1]) : '';
  }

  // Pares rótulo/valor coletados do DOM (dt/dd, th/td, label/span…).
  function cabecalhoDosPares(pares) {
    var cab = {};
    var prioridades = {
      estabelecimento: [/razao social/, /nome do emitente/, /^emitente$/, /nome fantasia/, /empresa|loja/],
      cnpj: [/cnpj/],
      dataHora: [/data.*emissao|emissao|data e hora/, /^data$/],
      hora: [/^hora/],
      // "a pagar" e "desconto total" são do cabeçalho da nota; "valor
      // total"/"desconto" genéricos podem ser de um item (card), então
      // ficam em campos separados de menor precedência.
      totalAPagar: [/total a pagar|valor a pagar|valor pago/],
      total: [/total da nota/, /valor total/, /^total$/],
      descontoTotal: [/desconto total|total de desconto/],
      desconto: [/^descontos?$/],
      pagamento: [/forma de pagamento|meio de pagamento/, /^pagamento$/],
      chave: [/chave/]
    };
    Object.keys(prioridades).forEach(function (campo) {
      var padroes = prioridades[campo];
      for (var p = 0; p < padroes.length && cab[campo] == null; p++) {
        for (var i = 0; i < (pares || []).length; i++) {
          var rotulo = semAcento(pares[i].rotulo).replace(/[:\-]+$/, '').trim();
          if (padroes[p].test(rotulo) && limpa(pares[i].valor)) {
            cab[campo] = limpa(pares[i].valor);
            break;
          }
        }
      }
    });
    return cab;
  }

  // Campos ocultos e meta: nome/id conhecido -> campo do cabeçalho.
  function cabecalhoDosOcultos(ocultos, metas) {
    var cab = {};
    var mapa = [
      [/chnfe|chave/, 'chave'],
      [/cnpj/, 'cnpj'],
      [/razao|emitente|xnome|fantasia/, 'estabelecimento'],
      [/dhemi|emissao|datahora/, 'dataHora'],
      [/vnf|valortotal|totalnota|totalapagar/, 'total'],
      [/vdesc|desconto/, 'desconto'],
      [/tpag|pagamento/, 'pagamento']
    ];
    function processa(nome, valor) {
      var n = chaveNormalizada(nome || '');
      if (!n || valor == null || limpa(valor) === '') return;
      if (/token|csrf|session|viewstate|auth|senha|password/.test(n)) return;
      for (var i = 0; i < mapa.length; i++) {
        if (mapa[i][0].test(n) && cab[mapa[i][1]] == null) {
          cab[mapa[i][1]] = limpa(valor);
          return;
        }
      }
    }
    (ocultos || []).forEach(function (o) { processa(o.nome || o.id, o.valor); });
    (metas || []).forEach(function (mt) { processa(mt.nome || mt.propriedade, mt.conteudo); });
    return cab;
  }

  /* ---------------- pontuação das estratégias ---------------- */

  function somaBrutaItens(itens) {
    return itens.reduce(function (s, it) {
      return s + (isFinite(it.totalItem) ? it.totalItem : (isFinite(it.qtd) && isFinite(it.preco) ? it.qtd * it.preco : 0));
    }, 0);
  }

  function pontuaEstrategia(resultado, total, desconto) {
    var itens = resultado.itens || [];
    if (!itens.length) return -1000;
    var pontos = itens.length * 10;
    itens.forEach(function (it) {
      if (it.codigo) pontos += 2;
      else if (it.codigoInterno) pontos += 0.5;
      if (isFinite(it.totalItem)) pontos += 1;
      if (it.unidade) pontos += 0.5;
      if (it.ncm) pontos += 0.5;
      if (isFinite(it.descontoItem)) pontos += 0.5;
      if (it.qtdAssumida) pontos -= 1;
      if (!(it.qtd > 0) || it.preco < 0) pontos -= 5;
    });
    if (isFinite(total)) {
      var desc = isFinite(desconto) ? desconto
        : itens.reduce(function (s, it) { return s + (isFinite(it.descontoItem) ? it.descontoItem : 0); }, 0);
      var diferenca = Math.abs(somaBrutaItens(itens) - desc - total);
      var tolerancia = Math.max(0.02, itens.length * 0.01);
      if (diferenca <= tolerancia) pontos += 40;
      else pontos -= Math.min(40, diferenca * 2);
    }
    return Math.round(pontos * 10) / 10;
  }

  // Completa a estratégia escolhida com itens de outra estratégia SÓ se
  // isso fizer a soma fechar melhor com o total (ex.: item que só existe
  // no card). Candidatos idênticos já presentes (mesma multiplicidade)
  // nunca duplicam; item repetido legítimo da página permanece.
  function mesclaComplementos(principal, outras, total, desconto) {
    if (!isFinite(total) || !principal.itens.length) return principal;
    var desc = isFinite(desconto) ? desconto
      : principal.itens.reduce(function (s, it) { return s + (isFinite(it.descontoItem) ? it.descontoItem : 0); }, 0);
    var diferencaAtual = Math.abs(somaBrutaItens(principal.itens) - desc - total);
    var tolerancia = Math.max(0.02, principal.itens.length * 0.01);
    if (diferencaAtual <= tolerancia) return principal;
    var contagem = {};
    principal.itens.forEach(function (it) {
      var id = identidadeItem(it);
      contagem[id] = (contagem[id] || 0) + 1;
    });
    var adicionados = [];
    outras.forEach(function (outra) {
      var vistos = {};
      (outra.itens || []).forEach(function (it) {
        var id = identidadeItem(it);
        vistos[id] = (vistos[id] || 0) + 1;
        if (vistos[id] <= (contagem[id] || 0)) return; // já está, na mesma quantidade
        var tentativa = principal.itens.concat(adicionados, [it]);
        var novaDiferenca = Math.abs(somaBrutaItens(tentativa) - desc - total);
        if (novaDiferenca < diferencaAtual - 0.001) {
          adicionados.push(it);
          diferencaAtual = novaDiferenca;
        }
      });
    });
    if (adicionados.length) {
      principal = {
        itens: principal.itens.concat(adicionados),
        cancelados: principal.cancelados,
        mesclados: adicionados.length
      };
    }
    return principal;
  }

  /* ---------------- validação e bloco ---------------- */

  function validaCupom(dados) {
    var avisos = [];
    var bloqueios = [];
    var itens = dados.itens || [];
    var analiseChave = analisaChave(dados.chave || '');
    var somaBruta = somaBrutaItens(itens);
    var somaDescontoItens = itens.reduce(function (s, it) {
      return s + (isFinite(it.descontoItem) ? it.descontoItem : 0);
    }, 0);
    var desconto = isFinite(dados.desconto) ? dados.desconto
      : (somaDescontoItens > 0 ? arredonda2(somaDescontoItens) : NaN);
    var tolerancia = Math.max(0.02, itens.length * 0.01);
    var diferenca = isFinite(dados.total) && itens.length
      ? arredonda2(somaBruta - (isFinite(desconto) ? desconto : 0) - dados.total) : NaN;

    if (!dados.estabelecimento) bloqueios.push('estabelecimento não encontrado na página');
    if (!dados.cnpj) avisos.push('CNPJ não encontrado');
    else if (!cnpjValido(dados.cnpj)) avisos.push('CNPJ encontrado não confere no dígito verificador — confira');
    if (!dados.data) bloqueios.push('data de emissão não encontrada');
    if (dados.data && !dados.hora) bloqueios.push('horário de emissão não encontrado');
    if (dados.hora && !/:\d{2}:\d{2}$/.test(dados.hora)) avisos.push('horário sem segundos na página');
    if (!isFinite(dados.total)) bloqueios.push('valor total não encontrado');
    if (!dados.chave) bloqueios.push('chave de acesso não encontrada');
    else if (!analiseChave.tamanhoOk) bloqueios.push('chave de acesso não tem 44 dígitos');
    else {
      if (!analiseChave.dvOk) bloqueios.push('chave de acesso com dígito verificador inválido — confira a chave');
      if (!analiseChave.modeloOk) bloqueios.push('chave não é de NF-e/NFC-e (modelo ' + analiseChave.modelo + ')');
      else if (analiseChave.modelo === '55') avisos.push('chave é de NF-e (modelo 55), não NFC-e');
      if (dados.cnpj && soDigitos(dados.cnpj) !== analiseChave.cnpj) {
        avisos.push('CNPJ da página difere do CNPJ embutido na chave — confira');
      }
      if (dados.data) {
        var aamm = dados.data.slice(8, 10) + dados.data.slice(3, 5);
        if (aamm !== analiseChave.anoMes) avisos.push('data da página difere do ano/mês embutido na chave — confira');
      }
    }
    if (!itens.length) bloqueios.push('nenhum item encontrado — a nota está aberta na tela?');
    if (dados.cancelados > 0) {
      avisos.push(dados.cancelados + ' item(ns) cancelado(s) excluído(s) do bloco');
    }
    var gtinInvalidos = itens.filter(function (it) { return it.gtinInvalido; }).length;
    if (gtinInvalidos) {
      avisos.push(gtinInvalidos + ' item(ns) com código de barras inválido no dígito verificador ' +
        '(omitido do campo de barras e preservado como código interno)');
    }
    var internos = itens.filter(function (it) {
      return !it.codigo && it.codigoInterno && !it.gtinInvalido;
    }).length;
    if (internos) avisos.push(internos + ' item(ns) só com código interno da loja (não é código de barras)');
    var semCodigo = itens.filter(function (it) { return !it.codigo && !it.codigoInterno; }).length;
    if (semCodigo) avisos.push(semCodigo + ' item(ns) sem código nenhum na página');
    var qtdAssumidas = itens.filter(function (it) { return it.qtdAssumida; }).length;
    if (qtdAssumidas) avisos.push(qtdAssumidas + ' item(ns) sem quantidade na página (assumido 1)');

    itens.forEach(function (it, idx) {
      var rotulo = 'item ' + (idx + 1);
      if (!it.nome) bloqueios.push(rotulo + ' sem nome');
      if (!isFinite(it.qtd) || it.qtd <= 0) bloqueios.push(rotulo + ' com quantidade inválida');
      else if (it.qtd > 10000) bloqueios.push(rotulo + ' com quantidade estranha (' + fmtQtd(it.qtd) + ')');
      if (!isFinite(it.preco) || it.preco < 0) bloqueios.push(rotulo + ' com preço inválido');
      else if (it.preco > 100000) avisos.push(rotulo + ' com preço unitário muito alto — confira');
      if (isFinite(it.qtd) && isFinite(it.preco) && isFinite(it.totalItem)) {
        var esperado = it.qtd * it.preco;
        if (Math.abs(esperado - it.totalItem) > Math.max(0.02, esperado * 0.01)) {
          bloqueios.push(rotulo + ': quantidade × preço unitário (R$ ' + fmtPreco(esperado) +
            ') não bate com o total do item (R$ ' + fmtPreco(it.totalItem) + ')');
        }
      }
      if (isFinite(it.descontoItem) && isFinite(it.totalItem) && it.descontoItem > it.totalItem + 0.001) {
        bloqueios.push(rotulo + ' com desconto maior que o total do item');
      }
    });

    if (isFinite(diferenca) && Math.abs(diferenca) > tolerancia) {
      bloqueios.push('soma dos itens' + (isFinite(desconto) && desconto > 0 ? ' menos o desconto' : '') +
        ' difere do total da nota em R$ ' + fmtPreco(Math.abs(diferenca)) +
        ' (soma R$ ' + fmtPreco(somaBruta) +
        (isFinite(desconto) && desconto > 0 ? ', desconto R$ ' + fmtPreco(desconto) : '') +
        ', total R$ ' + fmtPreco(dados.total) + ')');
    }
    if (isFinite(dados.desconto) && somaDescontoItens > 0 &&
        Math.abs(dados.desconto - somaDescontoItens) > tolerancia) {
      avisos.push('desconto total da nota (R$ ' + fmtPreco(dados.desconto) +
        ') difere da soma dos descontos por item (R$ ' + fmtPreco(somaDescontoItens) +
        ') — pode haver desconto geral não rateado');
    }

    return {
      completo: bloqueios.length === 0 && itens.length > 0,
      avisos: bloqueios.concat(avisos),
      bloqueios: bloqueios,
      somaBruta: arredonda2(somaBruta),
      somaDescontoItens: arredonda2(somaDescontoItens),
      descontoEfetivo: desconto,
      diferenca: diferenca,
      tolerancia: tolerancia,
      chaveAnalise: analiseChave
    };
  }

  function montaBloco(dados, validacao) {
    var linhas = [];
    if (dados.estabelecimento) linhas.push('estabelecimento=' + sanitizaCampo(dados.estabelecimento));
    if (dados.cnpj) linhas.push('cnpj=' + dados.cnpj);
    if (dados.data) linhas.push('data=' + dados.data);
    if (dados.hora) linhas.push('hora=' + dados.hora);
    if (isFinite(dados.total)) linhas.push('total=' + fmtPreco(dados.total));
    var desconto = validacao ? validacao.descontoEfetivo : dados.desconto;
    if (isFinite(desconto) && desconto > 0) linhas.push('desconto=' + fmtPreco(desconto));
    if (dados.chave) linhas.push('chave=' + dados.chave);
    if (dados.pagamento) linhas.push('pagamento=' + sanitizaCampo(dados.pagamento));
    linhas.push('origem=tampermonkey');
    var obs = [];
    if (dados.cancelados > 0) obs.push(dados.cancelados + ' item(ns) cancelado(s) excluído(s)');
    if (obs.length) linhas.push('observacoes=' + sanitizaCampo(obs.join(' · ')));
    (dados.itens || []).forEach(function (it) {
      var campos = [
        sanitizaCampo(it.nome),
        it.codigo || '',
        fmtQtd(it.qtd),
        fmtPrecoUnitario(it.preco),
        '', // categoria vazia: o app usa Automática, o script não chuta
        it.unidade || '',
        isFinite(it.totalItem) ? fmtPreco(it.totalItem) : '',
        isFinite(it.descontoItem) && it.descontoItem > 0 ? fmtPreco(it.descontoItem) : '',
        sanitizaCampo(it.codigoInterno || ''),
        it.ncm || '',
        isFinite(it.embalagemQtd) ? fmtQtd(it.embalagemQtd) : '',
        it.embalagemUnidade || ''
      ];
      linhas.push(campos.join(';').replace(/;+$/, ''));
    });
    return linhas.join('\n');
  }

  /* ---------------- diagnóstico mascarado ----------------
   * Só estrutura e contagens: NUNCA CPF, chave/CNPJ completos, endereço,
   * nome da loja, nomes de itens ou texto livre da página. Qualquer
   * sequência longa de dígitos em rótulo/cabeçalho/classe é mascarada.  */

  function rotuloSeguro(s, maximo) {
    var t = mascaraDigitos(limpa(s)).slice(0, maximo || 60);
    return t;
  }

  function montaDiagnostico(resultado, metadados) {
    var m = metadados || resultado.metadados || {};
    var d = resultado.dados || {};
    var v = resultado.validacao || {};
    var linhas = [];
    linhas.push('EMOHOUSE NFC-e — diagnóstico de leitura (mascarado)');
    linhas.push('versao-script: ' + VERSAO);
    linhas.push('status: ' + resultado.status);
    if (m.host) linhas.push('host: ' + rotuloSeguro(m.host, 80));
    if (m.caminho) linhas.push('caminho: ' + rotuloSeguro(m.caminho, 120));
    if (m.captcha) linhas.push('captcha-detectado: sim');
    var c = m.contagens || {};
    linhas.push('contagens: tabelas=' + (c.tabelas || 0) +
      ' linhas-tabela=' + (c.linhasTabela || 0) +
      ' blocos-candidatos=' + (c.blocos || 0) +
      ' pares-rotulo-valor=' + (c.pares || 0) +
      ' campos-ocultos=' + (c.ocultos || 0) +
      ' meta=' + (c.metas || 0) +
      ' json-embutido=' + (c.jsons || 0));
    if (m.cabecalhosTabela && m.cabecalhosTabela.length) {
      linhas.push('cabecalhos-tabela: ' + m.cabecalhosTabela.slice(0, 6).map(function (cab) {
        return '[' + cab.slice(0, 10).map(function (x) { return rotuloSeguro(x, 30); }).join(' | ') + ']';
      }).join(' '));
    }
    if (m.rotulos && m.rotulos.length) {
      var vistos = {};
      var rotulos = [];
      m.rotulos.forEach(function (r) {
        var seguro = rotuloSeguro(r, 40);
        if (seguro && !vistos[seguro.toLowerCase()]) { vistos[seguro.toLowerCase()] = 1; rotulos.push(seguro); }
      });
      linhas.push('rotulos-encontrados: ' + rotulos.slice(0, 30).join(' | '));
    }
    if (m.formasBlocos && m.formasBlocos.length) {
      linhas.push('formas-blocos: ' + m.formasBlocos.slice(0, 10).map(function (f) {
        return rotuloSeguro(f, 60);
      }).join(' ; '));
    }
    if (resultado.estrategias && resultado.estrategias.length) {
      linhas.push('estrategias: ' + resultado.estrategias.map(function (e) {
        return e.nome + '(itens=' + e.itens + ', pontos=' + e.pontuacao + (e.escolhida ? ', escolhida' : '') + ')';
      }).join(' '));
    }
    function simNao(x) { return x ? 'sim' : 'nao'; }
    linhas.push('campos: estabelecimento=' + simNao(d.estabelecimento) +
      ' cnpj=' + simNao(d.cnpj) +
      ' data=' + simNao(d.data) +
      ' hora=' + simNao(d.hora) +
      ' hora-com-segundos=' + simNao(d.hora && /:\d{2}:\d{2}$/.test(d.hora)) +
      ' total=' + simNao(isFinite(d.total)) +
      ' desconto=' + simNao(isFinite(v.descontoEfetivo)) +
      ' pagamento=' + simNao(d.pagamento) +
      ' chave=' + simNao(d.chave) +
      ' chave-dv-ok=' + simNao(v.chaveAnalise && v.chaveAnalise.dvOk) +
      ' chave-modelo=' + ((v.chaveAnalise && v.chaveAnalise.modelo) || 'nao'));
    linhas.push('itens: ' + (d.itens ? d.itens.length : 0) +
      ' cancelados-excluidos: ' + (d.cancelados || 0) +
      ' com-codigo-barras: ' + (d.itens ? d.itens.filter(function (it) { return it.codigo; }).length : 0) +
      ' so-codigo-interno: ' + (d.itens ? d.itens.filter(function (it) { return !it.codigo && it.codigoInterno; }).length : 0) +
      ' sem-codigo: ' + (d.itens ? d.itens.filter(function (it) { return !it.codigo && !it.codigoInterno; }).length : 0));
    if (isFinite(v.diferenca)) {
      linhas.push('diferenca-soma-menos-desconto-vs-total: R$ ' + fmtPreco(v.diferenca));
    }
    if (resultado.bloqueios && resultado.bloqueios.length) {
      linhas.push('bloqueios: ' + resultado.bloqueios.map(function (b) {
        return rotuloSeguro(b, 140);
      }).join(' | '));
    }
    return linhas.join('\n');
  }

  /* ---------------- orquestração: extraiCupom ----------------
   * Aceita:
   *   extraiCupom(texto, tabelas, url)            (assinatura antiga)
   *   extraiCupom({ texto, tabelas, blocos, pares, ocultos, metas,
   *                 jsons, url, metadados })
   *   extraiCupom({ documento, url })             (coleta do DOM)
   * tabelas: lista de tabelas; cada tabela é lista de linhas de células
   * ou { linhas }. blocos: [{ texto, titulo, tag, classes }].
   * jsons: objetos já parseados ou strings JSON.                        */

  function normalizaEntrada(a, b, c) {
    if (a && typeof a === 'object' && !Array.isArray(a)) {
      var entrada = {
        texto: a.texto || '',
        tabelas: a.tabelas || [],
        blocos: a.blocos || [],
        pares: a.pares || [],
        ocultos: a.ocultos || [],
        metas: a.metas || [],
        jsons: a.jsons || [],
        url: a.url || '',
        metadados: a.metadados || null
      };
      if (a.documento) {
        var coletado = coletaDoDocumento(a.documento, a.url);
        Object.keys(coletado).forEach(function (k) {
          if (entrada[k] == null || entrada[k] === '' ||
              (Array.isArray(entrada[k]) && !entrada[k].length)) entrada[k] = coletado[k];
        });
      }
      return entrada;
    }
    return {
      texto: a || '', tabelas: b || [], blocos: [], pares: [],
      ocultos: [], metas: [], jsons: [], url: c || '', metadados: null
    };
  }

  function extraiCupom(a, b, c) {
    var entrada = normalizaEntrada(a, b, c);
    var texto = String(entrada.texto || '');
    var url = entrada.url || '';

    // Texto com colunas separadas por tabulação vira tabela também.
    var tabelas = entrada.tabelas.slice();
    if (texto.indexOf('\t') >= 0) {
      var linhasTab = texto.split(/\n+/).filter(function (l) { return l.indexOf('\t') >= 0; })
        .map(function (l) { return l.split('\t').map(limpa); });
      if (linhasTab.length >= 2) tabelas.push(linhasTab);
    }

    /* ----- cabeçalho: estruturado > pares > ocultos/meta > texto ----- */
    var achados = { listasItens: [], cabecalho: {} };
    (entrada.jsons || []).forEach(function (j) {
      var obj = j;
      if (typeof j === 'string') {
        try { obj = JSON.parse(j); } catch (e) { return; }
      }
      exploraEstruturado(obj, achados, 0);
    });
    var cabEstruturado = achados.cabecalho;
    var cabPares = cabecalhoDosPares(entrada.pares);
    var cabOcultos = cabecalhoDosOcultos(entrada.ocultos, entrada.metas);

    function escolhe(campo, doTexto) {
      var fontes = [cabEstruturado[campo], cabPares[campo], cabOcultos[campo]];
      for (var i = 0; i < fontes.length; i++) {
        if (fontes[i] != null && limpa(fontes[i]) !== '') return fontes[i];
      }
      return doTexto;
    }

    var chave = soDigitos(escolhe('chave', '')) || extraiChave(texto, url);
    if (chave.length !== 44) chave = extraiChave(texto, url) || chave;
    var cnpjBruto = escolhe('cnpj', '');
    var cnpj = formataCnpj(cnpjBruto) || extraiCnpj(texto) || extraiCnpj(String(cnpjBruto));
    var estabelecimento = limpa(escolhe('estabelecimento', '')) ||
      extraiEstabelecimentoTexto(texto, cnpj);
    if (/^\d{14}$/.test(soDigitos(estabelecimento)) && estabelecimento.length <= 18) estabelecimento = '';

    var dh = { data: '', hora: '' };
    var dhFontes = [cabEstruturado.dataHora, cabPares.dataHora, cabOcultos.dataHora];
    for (var i = 0; i < dhFontes.length && !dh.data; i++) {
      if (dhFontes[i]) dh = interpretaDataHora(dhFontes[i]);
    }
    if (!dh.data) dh = extraiDataHoraTexto(texto);
    if (dh.data && !dh.hora) {
      var horaPar = cabPares.hora || '';
      var mh = String(horaPar).match(/(\d{2}):(\d{2})(?::(\d{2}))?/);
      if (mh) dh.hora = montaDataHora('01', '01', '2000', mh[1], mh[2], mh[3]).hora;
    }

    var totalTexto = extraiTotalTexto(texto);
    // Precedência do total: estruturado (vNF) > par "a pagar" > oculto >
    // "a pagar" no texto > par genérico "valor total" (pode ser de item)
    // > demais rótulos de total no texto.
    function primeiroNumero() {
      for (var k = 0; k < arguments.length; k++) {
        var n = parseNumeroBR(arguments[k]);
        if (isFinite(n) && n > 0) return n;
      }
      return NaN;
    }
    var total = primeiroNumero(cabEstruturado.total, cabPares.totalAPagar,
      cabOcultos.total, totalTexto.aPagar, cabPares.total, totalTexto.total);
    var desconto = primeiroNumero(cabEstruturado.desconto, cabPares.descontoTotal,
      cabOcultos.desconto, extraiDescontoTexto(texto), cabPares.desconto);
    if (isFinite(desconto)) desconto = Math.abs(desconto);
    var pagamento = normalizaPagamento(escolhe('pagamento', '')) || extraiPagamentoTexto(texto);

    // CNPJ embutido na chave completa o cabeçalho quando a página não
    // mostra o CNPJ (é dado da própria nota, não invenção).
    if (!cnpj && chave.length === 44) cnpj = formataCnpj(analisaChave(chave).cnpj);

    /* ----- itens: estratégias com pontuação ----- */
    var candidatas = [];
    achados.listasItens.forEach(function (lista, idx) {
      var ativos = lista.filter(function (it) { return !it.cancelado; });
      candidatas.push({
        nome: 'estruturado' + (achados.listasItens.length > 1 ? '-' + (idx + 1) : ''),
        itens: ativos,
        cancelados: lista.length - ativos.length
      });
    });
    itensDasTabelas(tabelas, total, desconto).forEach(function (r, idx, todas) {
      candidatas.push({
        nome: 'tabela' + (todas.length > 1 ? '-' + (idx + 1) : ''),
        itens: r.itens, cancelados: r.cancelados
      });
    });
    var dosBlocos = itensDosBlocos(entrada.blocos);
    if (dosBlocos.itens.length || dosBlocos.cancelados) {
      candidatas.push({ nome: 'cards', itens: dosBlocos.itens, cancelados: dosBlocos.cancelados });
    }
    var doTexto = itensDoTexto(texto);
    if (doTexto.itens.length || doTexto.cancelados) {
      candidatas.push({ nome: 'texto', itens: doTexto.itens, cancelados: doTexto.cancelados });
    }

    var estrategias = candidatas.map(function (cand) {
      return {
        nome: cand.nome,
        itens: cand.itens.length,
        cancelados: cand.cancelados,
        pontuacao: pontuaEstrategia(cand, total, desconto),
        escolhida: false,
        _cand: cand
      };
    }).sort(function (x, y) { return y.pontuacao - x.pontuacao; });

    var escolhida = estrategias.length && estrategias[0].pontuacao > -1000
      ? estrategias[0]._cand : { itens: [], cancelados: 0 };
    if (estrategias.length && escolhida.itens.length) estrategias[0].escolhida = true;

    var outras = estrategias.slice(1).map(function (e) { return e._cand; });
    var mesclada = mesclaComplementos(
      { itens: escolhida.itens, cancelados: escolhida.cancelados }, outras, total, desconto);
    var itens = mesclada.itens;
    var cancelados = mesclada.cancelados || 0;
    if (mesclada.mesclados && estrategias.length) {
      estrategias[0].itens = itens.length;
      estrategias[0].mesclados = mesclada.mesclados;
    }
    estrategias.forEach(function (e) { delete e._cand; });

    var dados = {
      estabelecimento: estabelecimento,
      cnpj: cnpj,
      data: dh.data,
      hora: dh.hora,
      total: total,
      desconto: desconto,
      chave: chave,
      pagamento: pagamento,
      itens: itens,
      cancelados: cancelados
    };

    var temNota = itens.length > 0 || chave.length === 44;
    var captcha = !temNota && /captcha|recaptcha|hcaptcha|n[ãa]o sou um rob[ôo]|verifica[çc][ãa]o de seguran[çc]a|digite os caracteres|imagem de seguran[çc]a/i.test(texto);
    var validacao = validaCupom(dados);
    var status = !temNota ? 'sem-nota' : (validacao.completo ? 'completo' : 'incompleto');

    var metadados = entrada.metadados || montaMetadados(entrada, url, captcha);
    metadados.captcha = captcha;

    var resultado = {
      temNota: temNota,
      completo: status === 'completo',
      status: status,
      captcha: captcha,
      bloco: temNota ? montaBloco(dados, validacao) : '',
      avisos: validacao.avisos,
      bloqueios: validacao.bloqueios,
      dados: dados,
      validacao: validacao,
      estrategias: estrategias,
      metadados: metadados,
      versao: VERSAO
    };
    resultado.diagnostico = montaDiagnostico(resultado, metadados);
    return resultado;
  }

  function montaMetadados(entrada, url, captcha) {
    var host = '', caminho = '';
    try {
      var u = new URL(url);
      host = u.host;
      caminho = u.pathname;
    } catch (e) { /* url vazia/inválida: diagnóstico sem host */ }
    var cabecalhos = [];
    (entrada.tabelas || []).forEach(function (tab) {
      var linhas = Array.isArray(tab) ? tab : (tab && tab.linhas) || [];
      if (linhas.length) cabecalhos.push(linhas[0].map(limpa));
    });
    return {
      host: host,
      caminho: caminho,
      captcha: !!captcha,
      contagens: {
        tabelas: (entrada.tabelas || []).length,
        linhasTabela: (entrada.tabelas || []).reduce(function (s, tab) {
          return s + (Array.isArray(tab) ? tab.length : ((tab && tab.linhas) || []).length);
        }, 0),
        blocos: (entrada.blocos || []).length,
        pares: (entrada.pares || []).length,
        ocultos: (entrada.ocultos || []).length,
        metas: (entrada.metas || []).length,
        jsons: (entrada.jsons || []).length
      },
      cabecalhosTabela: cabecalhos,
      rotulos: (entrada.pares || []).map(function (p) { return p.rotulo; }),
      formasBlocos: (entrada.blocos || []).slice(0, 30).map(function (bl) {
        return typeof bl === 'string' ? 'texto' : ((bl.tag || 'div') + (bl.classes ? '.' + bl.classes : ''));
      })
    };
  }

  /* ---------------- coleta do DOM (navegador) ----------------
   * Lê só a página já aberta. Não faz requisição nenhuma.            */

  function textoDoElemento(el) {
    return (el && (el.innerText || el.textContent) || '').trim();
  }

  function coletaDoDocumento(doc, url) {
    var texto = doc.body ? (doc.body.innerText || doc.body.textContent || '') : '';

    var tabelas = [];
    doc.querySelectorAll('table').forEach(function (tabela) {
      var linhas = [];
      tabela.querySelectorAll('tr').forEach(function (tr) {
        var cels = [];
        tr.querySelectorAll('th,td').forEach(function (cel) {
          cels.push(textoDoElemento(cel));
        });
        if (cels.length) linhas.push(cels);
      });
      if (linhas.length) tabelas.push(linhas);
    });

    // Pares rótulo/valor: dt/dd, th/td, td/td com "Rótulo:", label/irmão.
    var pares = [];
    doc.querySelectorAll('dt').forEach(function (dt) {
      var dd = dt.nextElementSibling;
      if (dd && /^(DD|DT)$/.test(dd.tagName)) {
        pares.push({ rotulo: textoDoElemento(dt), valor: textoDoElemento(dd) });
      }
    });
    doc.querySelectorAll('tr').forEach(function (tr) {
      var cels = tr.querySelectorAll('th,td');
      if (cels.length === 2) {
        var rotulo = textoDoElemento(cels[0]);
        if (rotulo.length <= 60 && !/^\d/.test(rotulo)) {
          pares.push({ rotulo: rotulo, valor: textoDoElemento(cels[1]) });
        }
      }
    });
    doc.querySelectorAll('label').forEach(function (label) {
      var rotulo = textoDoElemento(label);
      if (!rotulo || rotulo.length > 60) return;
      var alvo = null;
      if (label.htmlFor) alvo = doc.getElementById(label.htmlFor);
      if (!alvo) alvo = label.nextElementSibling;
      if (!alvo) return;
      var valor = ('value' in alvo && alvo.value) ? String(alvo.value) : textoDoElemento(alvo);
      if (valor) pares.push({ rotulo: rotulo, valor: valor });
    });
    // Linhas de texto "Rótulo: valor" também viram pares.
    texto.split(/\n+/).forEach(function (linha) {
      var m = limpa(linha).match(/^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .\/]{2,45})\s*:\s*(.{1,120})$/);
      if (m) pares.push({ rotulo: m[1], valor: m[2] });
    });

    // Cards/blocos candidatos: elementos pequenos com rótulos de item.
    // Fica só com os menores (pai que só embrulha card não duplica);
    // cards distintos com o mesmo conteúdo continuam os dois.
    var candidatos = [];
    doc.querySelectorAll('li, article, div, section').forEach(function (el) {
      if (el.id === 'emohouse-painel' || el.id === 'emohouse-botao') return;
      var t = textoDoElemento(el);
      if (t.length < 15 || t.length > 900) return;
      var temQtd = /(?:qtde|qtd|quantidade|quant)\b/i.test(t);
      var temValor = /(?:vl\.?\s*(?:unit|total)|valor|pre[çc]o|total)\b/i.test(t);
      var temCodigo = /(?:c[óo]digo|ean|gtin)\b/i.test(t);
      if (!((temQtd && temValor) || (temCodigo && temValor))) return;
      candidatos.push({ el: el, texto: t });
    });
    var blocos = candidatos.filter(function (cand) {
      return !candidatos.some(function (outro) {
        return outro !== cand && cand.el.contains(outro.el) &&
          outro.texto.length >= cand.texto.length * 0.55;
      });
    }).slice(0, 300).map(function (cand) {
      var tituloEl = cand.el.querySelector('h1,h2,h3,h4,h5,strong,b');
      return {
        tag: cand.el.tagName.toLowerCase(),
        classes: limpa(String(cand.el.className || '')).split(' ').slice(0, 4).join('.'),
        texto: cand.texto,
        titulo: tituloEl ? textoDoElemento(tituloEl) : ''
      };
    });

    // Campos ocultos (sem token/sessão) e meta.
    var ocultos = [];
    doc.querySelectorAll('input[type="hidden"]').forEach(function (input) {
      var nome = input.name || input.id || '';
      if (/token|csrf|session|viewstate|auth|senha|password/i.test(nome)) {
        ocultos.push({ nome: nome, valor: '' }); // conta, mas não lê o valor
        return;
      }
      ocultos.push({ nome: nome, valor: String(input.value || '').slice(0, 20000) });
    });
    var metas = [];
    doc.querySelectorAll('meta[name], meta[property]').forEach(function (meta) {
      metas.push({
        nome: meta.getAttribute('name') || meta.getAttribute('property') || '',
        conteudo: meta.getAttribute('content') || ''
      });
    });

    // JSON embutido: JSON-LD, application/json e scripts de dados.
    var jsons = [];
    doc.querySelectorAll('script[type="application/ld+json"], script[type="application/json"]').forEach(function (s) {
      var conteudo = (s.textContent || '').trim();
      if (conteudo && conteudo.length <= 300000) jsons.push(conteudo);
    });
    // JSON guardado em campo oculto também entra como estruturado.
    ocultos.forEach(function (o) {
      var v = limpa(o.valor);
      if ((v.charAt(0) === '{' || v.charAt(0) === '[') && v.length > 20) jsons.push(o.valor);
    });

    var entrada = {
      texto: texto, tabelas: tabelas, blocos: blocos, pares: pares,
      ocultos: ocultos, metas: metas, jsons: jsons, url: url || ''
    };
    entrada.metadados = montaMetadados(entrada, url || '', false);
    return entrada;
  }

  /* ---------------- painel (navegador) ---------------- */

  function copiar(texto) {
    if (typeof GM_setClipboard === 'function') {
      try { GM_setClipboard(texto, 'text'); return Promise.resolve(true); } catch (e) { /* cai para o próximo */ }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(texto).then(
        function () { return true; },
        function () { return copiarFallback(texto); });
    }
    return Promise.resolve(copiarFallback(texto));
  }

  function copiarFallback(texto) {
    try {
      var ta = document.createElement('textarea');
      ta.value = texto;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  var ESTILO_BOTAO = 'border:0;border-radius:999px;padding:12px 20px;font-size:15px;' +
    'font-weight:600;min-height:48px;margin-top:10px;margin-right:8px;cursor:pointer;';

  function mostraPainel(resultado, copiouAutomaticamente) {
    var antigo = document.getElementById('emohouse-painel');
    if (antigo) antigo.remove();

    var painel = document.createElement('div');
    painel.id = 'emohouse-painel';
    painel.dataset.status = resultado.status;
    painel.style.cssText = 'position:fixed;left:12px;right:12px;bottom:84px;z-index:2147483647;' +
      'background:#fff;color:#1f2430;border-radius:20px;padding:16px;' +
      'box-shadow:0 12px 40px rgba(30,27,75,.35);font-family:system-ui,-apple-system,sans-serif;' +
      'max-width:560px;margin:0 auto;max-height:78vh;overflow:auto;box-sizing:border-box;';

    var titulo = document.createElement('div');
    titulo.id = 'emohouse-titulo';
    if (resultado.status === 'completo') {
      titulo.textContent = copiouAutomaticamente
        ? '🏠 Cupom completo e copiado! Cole nas Finanças ou na Despensa'
        : '🏠 Cupom completo — toque em Copiar';
    } else if (resultado.status === 'incompleto') {
      titulo.textContent = '🏠 Cupom incompleto — confira antes de copiar';
    } else {
      titulo.textContent = resultado.captcha
        ? '🏠 Parece que ainda falta passar a verificação de segurança'
        : '🏠 Nenhuma nota encontrada nesta página';
    }
    titulo.style.cssText = 'font-weight:700;font-size:17px;margin-bottom:8px;';
    painel.appendChild(titulo);

    if (!resultado.temNota) {
      var ajuda = document.createElement('div');
      ajuda.textContent = 'Abra a consulta da NFC-e, passe a verificação de segurança e espere a nota aparecer na tela. ' +
        'Depois toque no botão de novo. Se a nota estiver aberta e mesmo assim não ler, toque em “Copiar diagnóstico” e mande para o Dollinho.';
      ajuda.style.cssText = 'font-size:14px;line-height:1.45;';
      painel.appendChild(ajuda);
    } else {
      var d = resultado.dados;
      var resumo = document.createElement('div');
      resumo.id = 'emohouse-resumo';
      resumo.textContent = (d.estabelecimento || 'Estabelecimento não identificado') +
        ' · ' + d.itens.length + ' item(ns)' +
        (d.cancelados ? ' · ' + d.cancelados + ' cancelado(s) fora' : '') +
        (isFinite(d.total) ? ' · total R$ ' + fmtPreco(d.total) : ' · total não encontrado') +
        (resultado.status === 'completo' ? ' · soma conferida ✓' : '');
      resumo.style.cssText = 'font-size:14px;margin-bottom:8px;';
      painel.appendChild(resumo);

      if (resultado.status === 'incompleto') {
        var avisoNaoCopiou = document.createElement('div');
        avisoNaoCopiou.textContent = 'Não copiei automaticamente porque falta conferir o que está abaixo. ' +
          'Se estiver tudo certo para você, toque em “Copiar mesmo assim”.';
        avisoNaoCopiou.style.cssText = 'font-size:13.5px;line-height:1.45;margin-bottom:8px;';
        painel.appendChild(avisoNaoCopiou);
      }

      var destino = document.createElement('div');
      destino.textContent = 'Cole este bloco no “Colar cupom inteiro” das Finanças ou da Despensa — serve para os dois apps; lá você escolhe Só Finanças, Só Despensa ou Ambos.';
      destino.style.cssText = 'font-size:13px;margin-bottom:8px;opacity:.85;';
      painel.appendChild(destino);

      var area = document.createElement('textarea');
      area.id = 'emohouse-bloco';
      area.value = resultado.bloco;
      area.readOnly = true;
      area.rows = Math.min(12, resultado.bloco.split('\n').length + 1);
      area.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid #d9dbe7;border-radius:12px;' +
        'padding:10px;font-size:12.5px;font-family:ui-monospace,monospace;background:#f7f7fb;color:#1f2430;';
      painel.appendChild(area);

      var btnCopiar = document.createElement('button');
      btnCopiar.id = 'emohouse-copiar';
      btnCopiar.type = 'button';
      btnCopiar.textContent = resultado.status === 'incompleto'
        ? 'Copiar mesmo assim'
        : (copiouAutomaticamente ? 'Copiar de novo' : 'Copiar cupom');
      btnCopiar.style.cssText = ESTILO_BOTAO + 'background:#4f46e5;color:#fff;';
      btnCopiar.addEventListener('click', function () {
        copiar(resultado.bloco).then(function (ok) {
          btnCopiar.textContent = ok ? 'Copiado ✓' : 'Não consegui copiar — selecione o texto acima';
        });
      });
      painel.appendChild(btnCopiar);
    }

    if (resultado.avisos.length) {
      var lista = document.createElement('ul');
      lista.id = 'emohouse-avisos';
      lista.style.cssText = 'font-size:13px;line-height:1.45;margin:10px 0 0;padding-left:18px;color:#92400e;';
      resultado.avisos.forEach(function (aviso) {
        var li = document.createElement('li');
        li.textContent = aviso;
        lista.appendChild(li);
      });
      painel.appendChild(lista);
    }

    // Diagnóstico mascarado: sempre quando falha/incompleto; discreto
    // (botão secundário pequeno) quando o cupom está completo.
    var btnDiag = document.createElement('button');
    btnDiag.id = 'emohouse-diagnostico';
    btnDiag.type = 'button';
    btnDiag.textContent = 'Copiar diagnóstico';
    btnDiag.style.cssText = resultado.status === 'completo'
      ? 'border:0;border-radius:999px;padding:8px 14px;font-size:12.5px;font-weight:600;' +
        'min-height:36px;margin-top:10px;margin-right:8px;cursor:pointer;background:#f1f2f8;color:#555a6e;'
      : ESTILO_BOTAO + 'background:#eef0ff;color:#3730a3;';
    btnDiag.addEventListener('click', function () {
      copiar(resultado.diagnostico).then(function (ok) {
        btnDiag.textContent = ok ? 'Diagnóstico copiado ✓' : 'Não consegui copiar o diagnóstico';
      });
    });
    painel.appendChild(btnDiag);

    var btnFechar = document.createElement('button');
    btnFechar.id = 'emohouse-fechar';
    btnFechar.type = 'button';
    btnFechar.textContent = 'Fechar';
    btnFechar.style.cssText = ESTILO_BOTAO + 'background:#eef0ff;color:#3730a3;';
    btnFechar.addEventListener('click', function () { painel.remove(); });
    painel.appendChild(btnFechar);

    document.body.appendChild(painel);
    return painel;
  }

  function aoTocar() {
    var entrada = coletaDoDocumento(document, location.href);
    var resultado = extraiCupom(entrada);
    if (typeof window !== 'undefined') window.__emohouseUltimoResultado = resultado;
    if (resultado.status === 'completo') {
      // Só copia sozinho quando está completo e conferido.
      copiar(resultado.bloco).then(function (ok) { mostraPainel(resultado, ok); });
    } else {
      // Incompleto ou sem nota: não copia nada sem o toque explícito.
      mostraPainel(resultado, false);
    }
  }

  function instalaBotao() {
    if (!document.body || document.getElementById('emohouse-botao')) return;
    var btn = document.createElement('button');
    btn.id = 'emohouse-botao';
    btn.type = 'button';
    btn.textContent = '🏠 Copiar cupom EMOHOUSE';
    btn.style.cssText = 'position:fixed;right:14px;bottom:18px;z-index:2147483647;' +
      'background:#4f46e5;color:#fff;border:0;border-radius:999px;padding:14px 20px;' +
      'font-size:16px;font-weight:700;font-family:system-ui,-apple-system,sans-serif;' +
      'box-shadow:0 8px 24px rgba(79,70,229,.45);min-height:52px;cursor:pointer;';
    btn.addEventListener('click', aoTocar);
    document.body.appendChild(btn);
  }

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', instalaBotao);
    } else {
      instalaBotao();
    }
    // Portais que montam a nota depois (SPA): garante o botão presente.
    setTimeout(instalaBotao, 1500);
    window.EMOHOUSE_NFCE = {
      versao: VERSAO,
      extraiCupom: extraiCupom,
      coletaDoDocumento: coletaDoDocumento,
      validaCupom: validaCupom,
      montaDiagnostico: montaDiagnostico
    };
  }

  // Exportação só para o harness de testes em Node; no navegador é ignorada.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      versao: VERSAO,
      extraiCupom: extraiCupom,
      coletaDoDocumento: coletaDoDocumento,
      validaCupom: validaCupom,
      montaBloco: montaBloco,
      montaDiagnostico: montaDiagnostico,
      itensDoTexto: itensDoTexto,
      itensDasTabelas: itensDasTabelas,
      itensDosBlocos: itensDosBlocos,
      parseNumeroBR: parseNumeroBR,
      fmtPreco: fmtPreco,
      fmtQtd: fmtQtd,
      codigoValido: codigoValido,
      gtinValido: gtinValido,
      analisaChave: analisaChave,
      cnpjValido: cnpjValido,
      mascaraDigitos: mascaraDigitos
    };
  }
})();
