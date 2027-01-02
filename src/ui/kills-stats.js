// Aba Kills > Estatísticas: gráficos feitos do histórico (feed) do personagem. kills.js chama lontraxKillStats(c, periodo)
// e põe o HTML na tela. Tudo que vem do jogo passa por esc().
(() => {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const arr = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
  const DIA = 86400000;
  const PERIODOS = [["hoje", "Hoje", 1], ["7", "7 dias", 7], ["30", "30 dias", 30], ["tudo", "Tudo", 0]];
  const CLASSE = { __proto__: null, WARRIOR: "Guerreiro", PALADIN: "Paladino", HUNTER: "Caçador", ROGUE: "Ladino", PRIEST: "Sacerdote", DEATHKNIGHT: "Cavaleiro da Morte",
    SHAMAN: "Xamã", MAGE: "Mago", WARLOCK: "Bruxo", MONK: "Monge", DRUID: "Druida", DEMONHUNTER: "Caçador de Demônios", EVOKER: "Conjurante" };
  const RACA = { __proto__: null, Undead: "Morto-vivo", Orc: "Orc", Tauren: "Tauren", Troll: "Troll", "Blood Elf": "Elfo Sangrento", Goblin: "Goblin",
    Human: "Humano", Dwarf: "Anão", Gnome: "Gnomo", "Night Elf": "Elfo Noturno", Draenei: "Draenei", Worgen: "Worgen" };
  const GOLPE = { __proto__: null, Melee: "Ataque básico" };
  const MULTI = ["Double kill", "Triple kill", "Quadra kill", "Penta kill ou mais"];
  const SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const SEMANA_L = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
  const n1 = (x) => x.toFixed(1).replace(".", ",");
  const pl = (n, um, varios) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
  const kills = (n) => pl(n, "kill", "kills"), mortes = (n) => pl(n, "morte", "mortes");
  const nome = (e) => [e.nome, e.sobrenome].filter(Boolean).join(" ");
  const meia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dm = (d) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

  // {chave → {k, m, e}}: kills, deaths and one event (for the icon)
  function conta(list, chave) {
    const map = new Map();
    for (const e of list) {
      const c = chave(e);
      if (c == null || c === "") continue;
      if (!map.has(c)) map.set(c, { nome: c, k: 0, m: 0, e });
      map.get(c)[e.tipo === "morte" ? "m" : "k"]++;
    }
    return [...map.values()].sort((a, b) => b.k - a.k || a.m - b.m || String(a.nome).localeCompare(String(b.nome)));
  }

  function barras(titulo, list, { max = 6, icone, comMortes = true, rotulo = (x) => x.nome } = {}) {
    const rows = list.filter((x) => x.k > 0);
    if (!rows.length) return "";
    const top = Math.max(...rows.map((x) => x.k)), resto = rows.slice(max);
    return `<section class="ks-box"><div class="ks-tit"><h4>${esc(titulo)}</h4><span class="ks-leg">${comMortes ? "kills · ☠ suas mortes" : ""}</span></div><ol class="ks-bars">${rows.slice(0, max).map((x) => {
      const dica = `${rotulo(x)}: ${kills(x.k)}` + (comMortes ? `, ${mortes(x.m)}` : "");
      return `<li data-dica="${esc(dica)}"><span class="ks-nome">${icone ? icone(x) : ""}${esc(rotulo(x))}</span>
        <span class="ks-trilho"><i style="width:${(x.k / top * 100).toFixed(1)}%"></i></span>
        <b>${x.k}</b>${comMortes ? `<span class="ks-m">${x.m ? "☠ " + x.m : ""}</span>` : ""}</li>`;
    }).join("")}</ol>${resto.length ? `<p class="ks-nota">e mais ${resto.length} com ${kills(resto.reduce((t, x) => t + x.k, 0))}</p>` : ""}</section>`;
  }

  // kills above the line, deaths below it, same scale. Over 62 days, one column per week.
  function porDia(list, de, ate) {
    const dias = Math.round((ate - de) / DIA) + 1, passo = dias > 62 ? 7 : 1, cols = [];
    for (let i = 0; i < dias; i += passo) cols.push({ d: new Date(de.getFullYear(), de.getMonth(), de.getDate() + i), k: 0, m: 0 });
    for (const e of list) {
      const c = cols[Math.floor(Math.round((meia(new Date(e.t * 1000)) - de) / DIA) / passo)];
      if (c) c[e.tipo === "morte" ? "m" : "k"]++;
    }
    const mk = Math.max(1, ...cols.map((c) => c.k)), mm = Math.max(1, ...cols.map((c) => c.m)), px = 150 / (mk + mm);
    const cada = Math.max(1, Math.ceil(cols.length / 10)), melhor = cols.findIndex((c) => c.k === mk);
    const quando = (c) => (passo === 7 ? "semana de " : "") + dm(c.d);
    return `<section class="ks-box ks-larga"><div class="ks-tit"><h4>${passo === 7 ? "Por semana" : "Por dia"}</h4><span class="ks-leg"><i class="k"></i>Kills<i class="m"></i>Mortes</span></div>
      <div class="ks-dias" style="--up:${(mk * px).toFixed(1)}px;--down:${(mm * px).toFixed(1)}px">${cols.map((c, i) => `
        <div class="ks-dia" data-dica="${esc(`${quando(c)}: ${kills(c.k)}, ${mortes(c.m)}`)}"><span class="up">${i === melhor && c.k ? `<em>${c.k}</em>` : ""}<i style="height:${(c.k * px).toFixed(1)}px"></i></span>
          <span class="down"><i style="height:${(c.m * px).toFixed(1)}px"></i></span><small>${i % cada === 0 ? dm(c.d) : ""}</small></div>`).join("")}</div>
      <details><summary>Ver em tabela</summary><table class="ks-tab"><thead><tr><th>${passo === 7 ? "Semana de" : "Dia"}</th><th>Kills</th><th>Mortes</th></tr></thead><tbody>${cols.filter((c) => c.k || c.m).reverse().map((c) => `<tr><td>${dm(c.d)}</td><td>${c.k}</td><td>${c.m}</td></tr>`).join("")}</tbody></table></details></section>`;
  }

  function horarios(ks) {
    const g = Array.from({ length: 7 }, () => Array(24).fill(0));
    ks.forEach((e) => { const d = new Date(e.t * 1000); g[(d.getDay() + 6) % 7][d.getHours()]++; });
    const top = Math.max(1, ...g.flat()), nivel = (n) => (n ? Math.max(1, Math.ceil(n / top * 5)) : 0);
    return `<section class="ks-box ks-larga"><div class="ks-tit"><h4>Quando você mais mata</h4><span class="ks-leg">menos${[0, 1, 2, 3, 4, 5].map((n) => `<i class="c${n}"></i>`).join("")}mais</span></div>
      <div class="ks-mapa"><span></span>${Array.from({ length: 24 }, (_, h) => `<small>${h % 3 === 0 ? h + "h" : ""}</small>`).join("")}
        ${g.map((l, s) => `<b>${SEMANA[s]}</b>${l.map((n, h) => `<i class="c${nivel(n)}" data-dica="${SEMANA_L[s]}, das ${h}h às ${(h + 1) % 24}h: ${kills(n)}"></i>`).join("")}`).join("")}</div></section>`;
  }

  // a chain of 3 is saved as 2 and then 3: only where it stopped counts
  function multis(ks) {
    const q = [0, 0, 0, 0];
    ks.forEach((e, i) => { const n = Number(e.multi) || 0, p = ks[i + 1]; if (n >= 2 && !(p && Number(p.multi) === n + 1)) q[Math.min(n, 5) - 2]++; });
    return q.map((k, i) => ({ nome: MULTI[i], k, m: 0 }));
  }

  function destaques(c, list, ks, ms) {
    const cards = [], card = (v, t, d) => cards.push(`<div class="ks-card"><span>${esc(t)}</span><b>${esc(v)}</b><small>${esc(d)}</small></div>`);
    const dias = conta(ks, (e) => +meia(new Date(e.t * 1000))), horas = conta(ks, (e) => new Date(e.t * 1000).getHours());
    if (dias[0]) card(dm(new Date(dias[0].nome)), "Melhor dia", kills(dias[0].k));
    if (horas[0]) card(`${horas[0].nome}h às ${(horas[0].nome + 1) % 24}h`, "Hora da caça", `${kills(horas[0].k)} nesse horário`);
    if (dias.length) card(n1(ks.length / dias.length), "Kills por dia de PvP", `em ${pl(dias.length, "dia", "dias")} com kill`);
    const vit = conta(ks, (e) => nome(e))[0];
    if (vit && vit.k > 1) card(vit.nome, "Freguês", `você matou ${vit.k} vezes`);
    const nem = conta(ms, (e) => nome(e)).sort((a, b) => b.m - a.m)[0];
    if (nem && nem.m > 1) card(nem.nome, "Seu carrasco", `te matou ${nem.m} vezes`);
    if (Number(c.sequenciaAtual) > 1) card(Number(c.sequenciaAtual), "Sequência agora", "kills sem morrer");
    return `<div class="ks-cards">${cards.join("")}</div>`;
  }

  window.lontraxKillStats = (c, periodo) => {
    const p = PERIODOS.find((x) => x[0] === periodo) || PERIODOS[3], hoje = meia(new Date());
    const todos = arr(c.feed).filter((e) => e && Number(e.t) > 0);
    const de = p[2] ? new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - p[2] + 1) : null;
    const list = de ? todos.filter((e) => e.t * 1000 >= de) : todos;
    const ks = list.filter((e) => e.tipo !== "morte"), ms = list.filter((e) => e.tipo === "morte");
    const antigas = (Number((c.totais || {}).kills) || 0) - ks.length;
    let h = `<div class="ks-topo"><div class="tabs-mini" role="group" aria-label="Período">${PERIODOS.map((x) => `<button type="button" data-periodo="${x[0]}"${x === p ? ' class="on" aria-pressed="true"' : ""}>${x[1]}</button>`).join("")}</div>
      <span>${kills(ks.length)} e ${mortes(ms.length)}${todos.length ? `, com histórico desde ${new Date(todos[0].t * 1000).toLocaleDateString("pt-BR")}` : ""}${antigas > 0 && !de ? `. Outras ${kills(antigas)} mais antigas já tinham saído do histórico do addon.` : ""}</span></div>`;
    if (!list.length) return h + `<div class="fr-none">${todos.length ? "Nenhuma kill nesse período. Escolha um período maior." : "Nenhuma kill ainda. Vá caçar!"}</div>`;
    const icone = (x) => (CLASSE[x.nome] ? `<img class="kl-cls" alt="" src="classe-${x.nome}.png">` : "");
    const faixa = (e) => { const n = Number(e.nivel) || 0; return n >= 60 ? "60" : n ? `${Math.floor(n / 10) * 10 || 1} a ${Math.floor(n / 10) * 10 + 9}` : null; };
    h += destaques(c, list, ks, ms);
    h += `<div class="ks-grade">`;
    if (p[2] !== 1) h += porDia(list, de || meia(new Date(todos[0].t * 1000)), hoje);
    h += horarios(ks);
    h += barras("Regiões", conta(list, (e) => e.zona));
    h += barras("Classes", conta(list, (e) => e.classeEn), { max: 9, icone, rotulo: (x) => CLASSE[x.nome] || x.nome });
    h += barras("Raças", conta(list, (e) => e.raca), { rotulo: (x) => RACA[x.nome] || x.nome });
    h += barras("Nível do inimigo", conta(list, faixa).sort((a, b) => parseInt(b.nome, 10) - parseInt(a.nome, 10)), { max: 7 });
    h += barras("Golpes", conta(ks, (e) => e.habilidade), { comMortes: false, rotulo: (x) => GOLPE[x.nome] || x.nome });
    h += barras("Kills múltiplos", multis(ks), { comMortes: false });
    return h + `</div>`;
  };

  // one tooltip for every mark with data-dica
  let tip = null;
  document.addEventListener("mousemove", (e) => {
    const el = e.target.closest ? e.target.closest("#kl-body [data-dica]") : null;
    if (!el) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement("div"); tip.className = "ks-tip"; document.body.appendChild(tip); }
    tip.textContent = el.dataset.dica;
    tip.hidden = false;
    tip.style.left = Math.max(6, Math.min(innerWidth - tip.offsetWidth - 6, e.clientX + 14)) + "px";
    tip.style.top = Math.max(6, e.clientY - tip.offsetHeight - 12) + "px";
  });
  document.addEventListener("scroll", () => { if (tip) tip.hidden = true; }, true);
})();
