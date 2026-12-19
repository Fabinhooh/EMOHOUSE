// ==UserScript==
// @name         EMOHOUSE — Copiar cupom NFC-e
// @namespace    https://fabinhooh.github.io/Estoque_EMOHOUSE/
// @version      1.1.0
// @description  Lê a página de consulta da NFC-e na SEFAZ e copia o cupom no formato do "Colar cupom inteiro" — o mesmo bloco serve para as Finanças (Soberania Financeira) e para a Despensa (Estoque EMOHOUSE).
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
 * EMOHOUSE — Copiar cupom NFC-e (parte 4 do plano)
 *
 * Como funciona: você abre a consulta da NFC-e na SEFAZ, passa a verificação
 * de segurança e, com a nota aberta na tela, toca no botão flutuante
 * "🏠 Copiar cupom EMOHOUSE". O script lê a página já aberta (não faz
 * nenhuma requisição, não resolve captcha, não envia nada para lugar
 * nenhum), monta o bloco do "Colar cupom inteiro" e copia para a área de
 * transferência. Aí é colar no "Colar cupom inteiro" das Finanças
 * (Soberania Financeira) OU da Despensa (Estoque EMOHOUSE) — o bloco é o
 * mesmo nos dois apps; no destino você escolhe Só Finanças, Só Despensa
 * ou Ambos. Confira e salve.
 *
 * Contrato do bloco (v3.6 do app — não reordenar campos):
 *   estabelecimento=...
 *   data=DD/MM/AAAA
 *   hora=HH:MM:SS
 *   total=81,38
 *   chave=44 dígitos
 *   observacoes=...            (só quando houver algo a avisar)
 *   nome;código;qtd;preço;;unidade   (categoria vazia = Automática no app)
 *
 * Regra de ouro: nunca inventar dado. Campo não encontrado na página fica
 * fora do bloco e o painel avisa o que faltou. Código de item só entra se
 * tiver cara de código de barras (8/12/13/14 dígitos); código interno curto
 * da loja é omitido para não poluir a associação por código de barras.
 */
(function () {
  'use strict';

  /* ---------------- utilidades puras (testáveis fora do navegador) ---------------- */

  function limpa(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  // "1.234,56" -> 1234.56 ; "6,68" -> 6.68 ; "6.68" -> 6.68 ; inválido -> NaN
  function parseNumeroBR(s) {
    if (s == null) return NaN;
    var t = String(s).replace(/R\$\s*/gi, '').trim();
    if (!t) return NaN;
    if (t.indexOf(',') >= 0) {
      t = t.replace(/\./g, '').replace(',', '.');
    }
    var n = parseFloat(t);
    return isFinite(n) ? n : NaN;
  }

  // 1234.5 -> "1.234,50"
  function fmtPreco(n) {
    if (!isFinite(n)) return '';
    var partes = n.toFixed(2).split('.');
    partes[0] = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return partes.join(',');
  }

  // 2 -> "2" ; 0.5 -> "0,5" ; 1.250 -> "1,25"
  function fmtQtd(n) {
    if (!isFinite(n)) return '';
    var t = n.toFixed(3).replace(/\.?0+$/, '');
    return t.replace('.', ',');
  }

  function soDigitos(s) {
    return String(s == null ? '' : s).replace(/\D/g, '');
  }

  // Código só entra se tiver cara de código de barras (EAN/GTIN).
  function codigoValido(s) {
    var d = soDigitos(s);
    return (d.length === 8 || d.length === 12 || d.length === 13 || d.length === 14) ? d : '';
  }

  function normalizaUnidade(u) {
    var t = limpa(u).toLowerCase().replace(/\.$/, '');
    var mapa = {
      un: 'un', und: 'un', unidade: 'un', pc: 'un', 'peça': 'un', peca: 'un',
      kg: 'kg', kgs: 'kg', g: 'g', gr: 'g', l: 'L', lt: 'L', litro: 'L',
      ml: 'ml', pct: 'pct', pacote: 'pct', cx: 'cx', caixa: 'cx', dz: 'dz'
    };
    return mapa[t] || t;
  }

  function sanitizaCampo(s) {
    return limpa(s).replace(/[;=]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /* ---------------- extração do cabeçalho a partir do texto ---------------- */

  function extraiChave(texto, url) {
    // 1) parâmetro p= da URL do QR Code (primeiro campo é a chave)
    if (url) {
      var mUrl = String(url).match(/[?&](?:p|chave|chNFe)=([0-9]{44})/i);
      if (mUrl) return mUrl[1];
    }
    // 2) chave agrupada em 11 blocos de 4 dígitos
    var mGrupo = texto.match(/(?:\d{4}[\s.]){10}\d{4}/);
    if (mGrupo) return soDigitos(mGrupo[0]);
    // 3) 44 dígitos seguidos
    var m44 = texto.match(/\b\d{44}\b/);
    if (m44) return m44[0];
    return '';
  }

  function extraiCnpj(texto) {
    var m = texto.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
    return m ? m[0] : '';
  }

  function extraiDataHora(texto) {
    // Preferência: data/hora rotulada como emissão.
    var rotulos = [
      /emiss[ãa]o[^0-9]{0,40}(\d{2})\/(\d{2})\/(\d{4})(?:[^\d]{0,10}(\d{2}):(\d{2})(?::(\d{2}))?)?/i,
      /data[^0-9]{0,20}(\d{2})\/(\d{2})\/(\d{4})(?:[^\d]{0,10}(\d{2}):(\d{2})(?::(\d{2}))?)?/i
    ];
    for (var i = 0; i < rotulos.length; i++) {
      var m = texto.match(rotulos[i]);
      if (m) return montaDataHora(m);
    }
    // Qualquer data com hora na página.
    var m2 = texto.match(/(\d{2})\/(\d{2})\/(\d{4})[^\d]{0,10}(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (m2) return montaDataHora(m2);
    var m3 = texto.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (m3) return montaDataHora(m3);
    return { data: '', hora: '' };
  }

  function montaDataHora(m) {
    var data = m[1] + '/' + m[2] + '/' + m[3];
    var hora = '';
    if (m[4] != null) {
      hora = m[4] + ':' + m[5] + (m[6] != null ? ':' + m[6] : '');
    }
    return { data: data, hora: hora };
  }

  function extraiTotal(texto) {
    var padroes = [
      /valor\s+total\s+a\s+pagar[^0-9]{0,20}([\d.]+,\d{2})/i,
      /total\s+a\s+pagar[^0-9]{0,20}([\d.]+,\d{2})/i,
      /valor\s+total\s+da\s+nota[^0-9]{0,20}([\d.]+,\d{2})/i,
      /valor\s+total[^0-9]{0,20}([\d.]+,\d{2})/i,
      /total\s+r\$[^0-9]{0,10}([\d.]+,\d{2})/i
    ];
    for (var i = 0; i < padroes.length; i++) {
      var m = texto.match(padroes[i]);
      if (m) {
        var n = parseNumeroBR(m[1]);
        if (isFinite(n) && n > 0) return n;
      }
    }
    return NaN;
  }

  function extraiEstabelecimento(texto, cnpj) {
    var rotulos = [
      /raz[ãa]o\s+social\s*[:\-]?\s*([^\n\r]{3,80})/i,
      /nome\s+do\s+emitente\s*[:\-]?\s*([^\n\r]{3,80})/i,
      /emitente\s*[:\-]\s*([^\n\r]{3,80})/i,
      /nome\s+fantasia\s*[:\-]?\s*([^\n\r]{3,80})/i
    ];
    for (var i = 0; i < rotulos.length; i++) {
      var m = texto.match(rotulos[i]);
      if (m && limpa(m[1])) return limpa(m[1]);
    }
    // Linha imediatamente anterior ao CNPJ (layout DANFE/ENCAT: nome, depois CNPJ).
    if (cnpj) {
      var linhas = texto.split(/\n+/).map(limpa).filter(Boolean);
      for (var j = 0; j < linhas.length; j++) {
        if (linhas[j].indexOf(cnpj) >= 0) {
          // O nome pode estar na mesma linha, antes do CNPJ.
          var antes = limpa(linhas[j].split(cnpj)[0].replace(/cnpj\s*[:\-]?\s*$/i, ''));
          if (antes && !/cnpj/i.test(antes)) return antes;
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

  /* ---------------- extração dos itens ---------------- */

  // Estratégia A: blocos de texto no padrão ENCAT/DANFE resumido:
  //   NOME DO PRODUTO
  //   (Código: 07898432070707)
  //   Qtde.: 2   UN: UN   Vl. Unit.: 11,98   Vl. Total: 23,96
  function itensDoTexto(texto) {
    var itens = [];
    var re = /([^\n\r]{2,90}?)\s*\(?\s*C[óo]digo\s*:\s*([0-9A-Za-z.\-\/]+)\s*\)?\s*Qtde\.?\s*:\s*([\d.,]+)\s*UN\s*:\s*([A-Za-zÀ-ÿ]{1,6})\s*Vl\.?\s*Unit\.?\s*:\s*(?:R\$\s*)?([\d.,]+)/gi;
    var m;
    while ((m = re.exec(texto)) !== null) {
      var nome = limpa(m[1]).replace(/^.*?(?:itens|produtos|descri[çc][ãa]o)\s*[:\-]?\s*/i, '');
      var qtd = parseNumeroBR(m[3]);
      var preco = parseNumeroBR(m[5]);
      if (!nome || !isFinite(qtd) || !isFinite(preco)) continue;
      itens.push({
        nome: nome,
        codigoBruto: m[2],
        codigo: codigoValido(m[2]),
        qtd: qtd,
        preco: preco,
        unidade: normalizaUnidade(m[4])
      });
    }
    return itens;
  }

  // Estratégia B: tabela de itens (linhas já extraídas do DOM como arrays de células).
  // Mapeia colunas pelo cabeçalho: código/descrição/qtde/un/valor unitário.
  function itensDasTabelas(tabelas) {
    var melhor = [];
    (tabelas || []).forEach(function (linhas) {
      if (!linhas || linhas.length < 2) return;
      var idxCab = -1;
      var col = {};
      for (var i = 0; i < Math.min(linhas.length, 4); i++) {
        var cels = linhas[i].map(function (c) { return limpa(c).toLowerCase(); });
        var temDesc = cels.some(function (c) { return /descri|produto|item/.test(c); });
        var temQtd = cels.some(function (c) { return /qtde|quant/.test(c); });
        var temValor = cels.some(function (c) { return /valor|pre[çc]o|unit/.test(c); });
        if (temDesc && temQtd && temValor) {
          idxCab = i;
          cels.forEach(function (c, j) {
            if (/c[óo]digo|ean|gtin/.test(c) && col.codigo == null) col.codigo = j;
            else if (/descri|produto|item/.test(c) && col.nome == null) col.nome = j;
            else if (/qtde|quant/.test(c) && col.qtd == null) col.qtd = j;
            else if (/^un\.?$|unidade/.test(c) && col.unidade == null) col.unidade = j;
            else if (/unit/.test(c) && col.preco == null) col.preco = j;
            else if (/valor|pre[çc]o/.test(c) && col.preco == null) col.preco = j;
          });
          break;
        }
      }
      if (idxCab < 0 || col.nome == null || col.qtd == null || col.preco == null) return;
      var itens = [];
      for (var r = idxCab + 1; r < linhas.length; r++) {
        var linha = linhas[r];
        var nome = limpa(linha[col.nome]);
        var qtd = parseNumeroBR(linha[col.qtd]);
        var preco = parseNumeroBR(linha[col.preco]);
        if (!nome || /total/i.test(nome) || !isFinite(qtd) || !isFinite(preco)) continue;
        itens.push({
          nome: nome,
          codigoBruto: col.codigo != null ? limpa(linha[col.codigo]) : '',
          codigo: col.codigo != null ? codigoValido(linha[col.codigo]) : '',
          qtd: qtd,
          preco: preco,
          unidade: col.unidade != null ? normalizaUnidade(linha[col.unidade]) : ''
        });
      }
      if (itens.length > melhor.length) melhor = itens;
    });
    return melhor;
  }

  /* ---------------- montagem do bloco no contrato v3.6 ---------------- */

  function extraiCupom(texto, tabelas, url) {
    texto = String(texto || '');
    var avisos = [];
    var chave = extraiChave(texto, url);
    var cnpj = extraiCnpj(texto);
    var dh = extraiDataHora(texto);
    var total = extraiTotal(texto);
    var estabelecimento = extraiEstabelecimento(texto, cnpj);

    var itens = itensDoTexto(texto);
    if (!itens.length) itens = itensDasTabelas(tabelas);

    var semCodigo = itens.filter(function (it) { return it.codigoBruto && !it.codigo; }).length;

    if (!estabelecimento) avisos.push('estabelecimento não encontrado na página');
    if (!dh.data) avisos.push('data de emissão não encontrada');
    if (dh.data && !dh.hora) avisos.push('horário não encontrado');
    if (!isFinite(total)) avisos.push('valor total não encontrado');
    if (!chave) avisos.push('chave de acesso não encontrada');
    if (!itens.length) avisos.push('nenhum item encontrado — a nota está aberta na tela?');
    if (semCodigo) avisos.push(semCodigo + ' item(ns) com código interno da loja (omitido, não é código de barras)');

    var temNota = itens.length > 0 || !!chave;

    var linhas = [];
    if (estabelecimento) linhas.push('estabelecimento=' + sanitizaCampo(estabelecimento));
    if (dh.data) linhas.push('data=' + dh.data);
    if (dh.hora) linhas.push('hora=' + dh.hora);
    if (isFinite(total)) linhas.push('total=' + fmtPreco(total));
    if (chave) linhas.push('chave=' + chave);
    if (cnpj) linhas.push('observacoes=CNPJ ' + cnpj + ' · copiado da consulta SEFAZ pelo script EMOHOUSE');
    itens.forEach(function (it) {
      linhas.push([
        sanitizaCampo(it.nome),
        it.codigo || '',
        fmtQtd(it.qtd),
        fmtPreco(it.preco),
        '', // categoria vazia: o app usa Automática, o script não chuta
        it.unidade || ''
      ].join(';').replace(/;+$/, ''));
    });

    return {
      temNota: temNota,
      bloco: temNota ? linhas.join('\n') : '',
      avisos: avisos,
      dados: {
        estabelecimento: estabelecimento,
        cnpj: cnpj,
        data: dh.data,
        hora: dh.hora,
        total: total,
        chave: chave,
        itens: itens
      }
    };
  }

  /* ---------------- parte do navegador (botão + painel) ---------------- */

  function tabelasDoDOM() {
    var tabelas = [];
    document.querySelectorAll('table').forEach(function (tabela) {
      var linhas = [];
      tabela.querySelectorAll('tr').forEach(function (tr) {
        var cels = [];
        tr.querySelectorAll('th,td').forEach(function (cel) {
          cels.push(cel.innerText || cel.textContent || '');
        });
        if (cels.length) linhas.push(cels);
      });
      if (linhas.length) tabelas.push(linhas);
    });
    return tabelas;
  }

  function copiar(texto) {
    if (typeof GM_setClipboard === 'function') {
      try { GM_setClipboard(texto, 'text'); return Promise.resolve(true); } catch (e) { /* cai para o próximo */ }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(texto).then(function () { return true; }, function () { return copiarFallback(texto); });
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

  function mostraPainel(resultado, copiou) {
    var antigo = document.getElementById('emohouse-painel');
    if (antigo) antigo.remove();

    var painel = document.createElement('div');
    painel.id = 'emohouse-painel';
    painel.style.cssText = 'position:fixed;left:12px;right:12px;bottom:84px;z-index:2147483647;' +
      'background:#fff;color:#1f2430;border-radius:20px;padding:16px;' +
      'box-shadow:0 12px 40px rgba(30,27,75,.35);font-family:system-ui,-apple-system,sans-serif;' +
      'max-width:560px;margin:0 auto;';

    var titulo = document.createElement('div');
    titulo.textContent = resultado.temNota
      ? (copiou ? '🏠 Cupom copiado! Cole nas Finanças ou na Despensa' : '🏠 Cupom lido — toque em Copiar')
      : '🏠 Nenhuma nota encontrada nesta página';
    titulo.style.cssText = 'font-weight:700;font-size:17px;margin-bottom:8px;';
    painel.appendChild(titulo);

    if (!resultado.temNota) {
      var ajuda = document.createElement('div');
      ajuda.textContent = 'Abra a consulta da NFC-e, passe a verificação de segurança e espere a nota aparecer na tela. Depois toque no botão de novo.';
      ajuda.style.cssText = 'font-size:14px;line-height:1.45;';
      painel.appendChild(ajuda);
    } else {
      var resumo = document.createElement('div');
      var d = resultado.dados;
      resumo.textContent = (d.estabelecimento || 'Estabelecimento não identificado') +
        ' · ' + d.itens.length + ' item(ns)' +
        (isFinite(d.total) ? ' · total R$ ' + fmtPreco(d.total) : '');
      resumo.style.cssText = 'font-size:14px;margin-bottom:8px;';
      painel.appendChild(resumo);
      var destino = document.createElement('div');
      destino.textContent = 'Cole este bloco no “Colar cupom inteiro” das Finanças ou da Despensa — serve para os dois apps; lá você escolhe Só Finanças, Só Despensa ou Ambos.';
      destino.style.cssText = 'font-size:13px;margin-bottom:8px;opacity:.85;';
      painel.appendChild(destino);

      var area = document.createElement('textarea');
      area.value = resultado.bloco;
      area.readOnly = true;
      area.rows = Math.min(12, resultado.bloco.split('\n').length + 1);
      area.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid #d9dbe7;border-radius:12px;' +
        'padding:10px;font-size:12.5px;font-family:ui-monospace,monospace;background:#f7f7fb;color:#1f2430;';
      painel.appendChild(area);

      var btnCopiar = document.createElement('button');
      btnCopiar.textContent = 'Copiar de novo';
      btnCopiar.style.cssText = 'margin-top:10px;margin-right:8px;background:#4f46e5;color:#fff;border:0;' +
        'border-radius:999px;padding:12px 20px;font-size:15px;font-weight:600;min-height:44px;';
      btnCopiar.addEventListener('click', function () {
        copiar(resultado.bloco).then(function (ok) {
          btnCopiar.textContent = ok ? 'Copiado ✓' : 'Não consegui copiar — selecione o texto acima';
        });
      });
      painel.appendChild(btnCopiar);
    }

    if (resultado.avisos.length) {
      var avisos = document.createElement('div');
      avisos.textContent = '⚠️ ' + resultado.avisos.join(' · ');
      avisos.style.cssText = 'font-size:13px;line-height:1.45;margin-top:10px;color:#92400e;';
      painel.appendChild(avisos);
    }

    var btnFechar = document.createElement('button');
    btnFechar.textContent = 'Fechar';
    btnFechar.style.cssText = 'margin-top:10px;background:#eef0ff;color:#3730a3;border:0;' +
      'border-radius:999px;padding:12px 20px;font-size:15px;font-weight:600;min-height:44px;';
    btnFechar.addEventListener('click', function () { painel.remove(); });
    painel.appendChild(btnFechar);

    document.body.appendChild(painel);
  }

  function aoTocar() {
    var texto = (document.body && (document.body.innerText || document.body.textContent)) || '';
    var resultado = extraiCupom(texto, tabelasDoDOM(), location.href);
    if (!resultado.temNota) {
      mostraPainel(resultado, false); // não copia lixo
      return;
    }
    copiar(resultado.bloco).then(function (ok) {
      mostraPainel(resultado, ok);
    });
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
      'box-shadow:0 8px 24px rgba(79,70,229,.45);min-height:52px;';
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
  }

  // Exportação só para o harness de testes em Node; no navegador é ignorada.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      extraiCupom: extraiCupom,
      itensDoTexto: itensDoTexto,
      itensDasTabelas: itensDasTabelas,
      parseNumeroBR: parseNumeroBR,
      fmtPreco: fmtPreco,
      fmtQtd: fmtQtd,
      codigoValido: codigoValido
    };
  }
})();
