// Limpa tudo que o app manda para a tela, antes de qualquer aba usar. Parte desses textos foi escrita por outros
// jogadores (nomes, notas, guildas): o que deveria ser número vira número de verdade, e somem os caracteres invisíveis
// que escondem ou invertem texto. (O "<" e o ">" continuam sendo tratados em cada aba, na hora de desenhar.)
window.lontraxLimpa = (() => {
  "use strict";
  const NUM = new Set(("inicio nivel max maximo maxNivel kills mortes assists multi melhorMulti melhorSequencia primeira ultima t visto " +
    "ultimoLogin ganhou7 ganhou30 ilvl aVenda anuncios qtd qtdFeita preco custo venda vendaMercado vendaAgora lucro margem ontem " +
    "media ganho npcUnidade ahUnidade craftLucro qualidade dinheiro agora apartir nivelPersonagem grau").split(" "));
  const RUIM = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
  const texto = (s) => s.slice(0, 200000).replace(RUIM, "");
  function limpa(v, nome, fundo) {
    if (typeof v === "string") {
      if (nome === "json") return v; // a lista de nomes em inglês do próprio app: é grande, não pode ser cortada
      if (!NUM.has(nome)) return texto(v);
      const n = Number(v);
      return v.trim() && Number.isFinite(n) ? n : null;
    }
    if (!v || typeof v !== "object") return v;
    if (fundo > 60) return null;
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = limpa(v[i], "", fundo + 1); return v; }
    for (const k of Object.keys(v)) v[k] = limpa(v[k], k, fundo + 1);
    return v;
  }
  return (m) => limpa(m, "", 0);
})();
