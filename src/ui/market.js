// Aba "Mercado": preços da Casa de Leilões (API da Blizzard) e lucro de cada receita.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const host = window.chrome && window.chrome.webview;
  const send = (cmd, extra = {}) => host && host.postMessage({ cmd, ...extra });

  let st = {};          // ahState from the app
  let known = null;     // Set of recipe ids the chosen character knows
  let charsAsked = false;
  let craftQty = 1;     // "Para fazer N×" in the detail panel

  // ---------- PT | EN item names ----------
  let EN = null;        // {profissoes, categorias, receitas, itens} from src/data/nomes-en.json
  let lang = null;
  const nameEn = (r) => EN && (EN.itens[r.item] || EN.receitas[r.receita]);
  const tName = (r) => (lang === "en" && nameEn(r)) || r.nome;
  const tMat = (m) => (lang === "en" && EN && EN.itens[m.id]) || m.nome;
  const tCat = (r) => (lang === "en" && EN && EN.categorias[r.receita]) || r.categoria;
  const tProfId = (id, pt) => (lang === "en" && EN && EN.profissoes[id]) || pt;
  const tProf = (pt) => {
    if (lang !== "en" || !EN) return pt;
    const p = (st.profissoes || []).find((x) => x.nome === pt);
    return (p && EN.profissoes[p.id]) || pt;
  };
  // ---------- item icons ----------
  // icones.json (tools/make_icones.py) only says which icon each item uses; the pictures come from the web
  // (Blizzard's icon server; the newest Forever ones from Wowhead). Offline or unknown item: a neutral square.
  let IC = null;
  function icon(id, big) {
    const v = IC && IC.itens[id];
    if (v == null) return `<span class="it-ic${big ? " big" : ""}" aria-hidden="true"></span>`;
    const i = Math.floor(v / 10);
    const url = (i < IC.wowhead ? "https://render.worldofwarcraft.com/us/icons/56/" : "https://wow.zamimg.com/images/wow/icons/large/") + IC.nomes[i] + ".jpg";
    return `<span class="it-ic b${v % 10}${big ? " big" : ""}" aria-hidden="true"><img src="${url}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
  }
  document.addEventListener("error", (e) => { if (e.target.matches && e.target.matches(".it-ic img")) e.target.remove(); }, true);
  // ---------- item tooltip (mouse over, like in the game) ----------
  // Anything with data-tip="<item id>" shows it. The text comes from Wowhead's tooltip service (WoW Forever, PT or EN).
  const tipCache = new Map();
  let tipBox = null, tipFor = null, tipTimer = 0, tipXY = [0, 0];
  const TIP_TAGS = new Set(["TABLE", "TBODY", "TR", "TD", "TH", "BR", "B", "SPAN", "DIV"]);
  const TIP_CLASS = /^(q\d?|c\d+|money(gold|silver|copper)|toycolor|indent|whtt-(sellprice|ilvl|maxstack|droppedby))$/;
  // The page can talk to the app, so nothing from outside goes in as it came: only plain layout tags, no attributes but known classes.
  function cleanTip(html) {
    const out = document.createDocumentFragment();
    (function copy(from, to) {
      from.childNodes.forEach((n) => {
        if (n.nodeType === 3) { to.append(n.data); return; }
        if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|IFRAME)$/.test(n.tagName)) return;
        const el = document.createElement(TIP_TAGS.has(n.tagName) ? n.tagName : "SPAN");
        el.className = [...n.classList].filter((c) => TIP_CLASS.test(c)).join(" ");
        copy(n, el);
        to.append(el);
      });
    })(new DOMParser().parseFromString(String(html), "text/html").body, out);
    return out;
  }
  function loadTip(id) {
    const key = lang + id;
    if (!tipCache.has(key)) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
      tipCache.set(key, fetch(`https://nether.wowhead.com/forever/tooltip/item/${id}?locale=${lang === "en" ? 0 : 8}`, { signal: ctl.signal, referrerPolicy: "no-referrer", credentials: "omit" })
        .then((r) => (r.ok ? r.json() : r.status === 404 ? { nada: true } : Promise.reject(r.status)))
        .catch(() => { tipCache.delete(key); return { erro: true }; }) // no internet: try again next time
        .finally(() => clearTimeout(t)));
    }
    return tipCache.get(key);
  }
  function placeTip() {
    const [x, y] = tipXY, w = tipBox.offsetWidth, h = tipBox.offsetHeight;
    tipBox.style.left = Math.max(6, x + 18 + w + 6 <= innerWidth ? x + 18 : x - w - 14) + "px";
    tipBox.style.top = Math.max(6, Math.min(innerHeight - h - 6, y + 14)) + "px";
  }
  function hideTip() { clearTimeout(tipTimer); tipFor = null; if (tipBox) tipBox.hidden = true; }
  async function showTip(el) {
    const id = +el.dataset.tip;
    if (!tipBox) { tipBox = document.createElement("div"); tipBox.className = "item-tip"; tipBox.hidden = true; document.body.appendChild(tipBox); }
    const wait = setTimeout(() => { if (tipFor === el) { tipBox.innerHTML = '<span class="flat">Buscando…</span>'; tipBox.hidden = false; placeTip(); } }, 250);
    const d = await loadTip(id);
    clearTimeout(wait);
    if (tipFor !== el || !el.isConnected) { if (tipFor === el) hideTip(); return; }
    tipBox.innerHTML = "";
    if (d.tooltip) tipBox.append(cleanTip(d.tooltip));
    else {
      const v = IC && IC.itens[id];
      tipBox.innerHTML = `<b class="q${v == null ? 1 : v % 10}">${esc(el.dataset.nome)}</b><div class="flat">${d.erro ? "Não consegui buscar os detalhes agora." : "Ainda não há detalhes deste item."}</div>`;
    }
    const ah = currentPrice(id);
    if (ah != null) tipBox.insertAdjacentHTML("beforeend", `<div class="tip-ah">Mais barato na AH: ${money(ah, { full: true })}</div>`);
    if (d.tooltip) tipBox.insertAdjacentHTML("beforeend", '<div class="tip-src">dados: Wowhead</div>');
    tipBox.hidden = false;
    placeTip();
  }
  const tipAttr = (id, nome) => ` data-tip="${+id}" data-nome="${esc(nome)}"`;
  document.addEventListener("mouseover", (e) => {
    const el = e.target.closest ? e.target.closest("[data-tip]") : null;
    if (el === tipFor) return;
    hideTip();
    if (!el || !+el.dataset.tip) return;
    tipFor = el;
    tipTimer = setTimeout(() => showTip(el), 120);
  });
  document.addEventListener("mousemove", (e) => { tipXY = [e.clientX, e.clientY]; if (tipBox && !tipBox.hidden) placeTip(); });
  document.addEventListener("mousedown", hideTip);
  document.addEventListener("scroll", hideTip, true);
  document.documentElement.addEventListener("mouseleave", hideTip);
  let rawRows = [];     // rows exactly as the app computed them
  let rows = [];        // every recipe of the chosen professions (after the "ignore material cost" toggle)
  // "Ignorar custo do material": materials count as free (already farmed), so profit = sale − AH cut.
  const noCost = () => $("ah-no-cost").checked;
  function deriveRows() {
    if (!noCost()) { rows = rawRows; return; }
    const cut = 1 - (st.taxa || 0.05);
    rows = rawRows.map((r) => ({ ...r, custo: 0, completo: true, margem: null, lucro: r.venda == null ? null : Math.round(r.venda * cut) }));
  }
  let itens = [];       // every item the search knows, with its price: [{id, nome, preco, media, aVenda, anuncios, npc, usos}]
  let soltar = false;   // "Mostrar todas": this search ignores the filters
  const setRows = (list) => { rawRows = list || []; deriveRows(); };
  let sortKey = "lucro", sortDir = -1;
  let selected = null;  // recipe id shown on the right
  let matSel = null;    // or a material (item id): same panel, with its price, chart and the recipes that use it
  let matVolta = null;  // recipe to go back to, when the material was opened from inside a recipe
  let matQty = 1;       // "Quantos você precisa"
  const openRecipe = (id) => { selected = id; matSel = matVolta = null; renderRows(); renderDetail(); $("ah-detail").scrollTop = 0; };
  const openMat = (id, volta) => { matSel = id; matVolta = volta || null; matQty = 1; selected = null; renderRows(); renderDetail(); $("ah-detail").scrollTop = 0; };
  const closeDetail = () => { selected = matSel = matVolta = null; renderRows(); renderDetail(); };
  let started = false;
  let compareOpen = false;
  let lastCompare = null;

  const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };

  function toast(kind, text) {
    const t = document.createElement("div");
    t.className = "toast " + (kind || "");
    t.textContent = text;
    $("toasts").appendChild(t);
    setTimeout(() => t.remove(), kind === "erro" ? 9000 : 5000);
  }

  // ---------- money ----------
  function money(c, opts = {}) {
    if (c === null || c === undefined) return '<span class="flat">—</span>';
    const neg = c < 0; c = Math.abs(Math.round(c));
    const g = Math.floor(c / 10000), s = Math.floor(c / 100) % 100, k = c % 100;
    let h = "";
    if (g) h += `<span class="g">${g.toLocaleString("pt-BR")}</span>`;
    if (g || s) h += `<span class="s">${s}</span>`;
    if (!g || opts.full) h += `<span class="c">${k}</span>`;
    return `<span class="money${neg ? " neg" : ""}">${neg ? "−" : ""}${h}</span>`;
  }
  const pct = (m) => (m === null || m === undefined ? "—" : Math.round(m * 100) + "%");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

  // ---------- tabs ----------
  function showTab(name) {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll(".tab-pane").forEach((p) => (p.hidden = p.id !== "tab-" + name));
    document.dispatchEvent(new CustomEvent("lontrax-tab", { detail: name }));
    LS("lontrax.tab", name);
    if (name === "mercado" && !started) { started = true; send("ahInit"); send("ahVigia"); }
  }
  document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

  // ---------- state ----------
  function renderState() {
    $("ah-loading").hidden = true;
    $("ah-setup").hidden = !!st.hasKeys;
    $("ah-main").hidden = !st.hasKeys;
    if (!st.hasKeys) return;

    const sel = $("ah-house");
    const casas = st.casas || [];
    sel.innerHTML = "";
    if (st.casa == null) sel.add(new Option("Escolha a sua…", ""));
    const groups = {};
    casas.forEach((c) => { (groups[c.faccao] = groups[c.faccao] || []).push(c); });
    Object.entries(groups).forEach(([fac, list]) => {
      const og = document.createElement("optgroup");
      og.label = fac;
      list.forEach((c, i) => og.appendChild(new Option(`${fac} ${i + 1}  (casa ${c.id})`, c.id)));
      sel.appendChild(og);
    });
    sel.value = st.casa == null ? "" : String(st.casa);

    // Prices inside the game (tooltips of the Lontrax Mercado addon): installed? sent when?
    function gameStatus(j) {
      if (!j || st.casa == null) return "";
      if (!j.instalado) return ` · <span title="Instale o addon Lontrax Mercado na aba Addons para ver o preço da Casa de Leilões ao passar o mouse nos itens dentro do jogo.">no jogo: instale o <b>Lontrax Mercado</b></span>`;
      if (!j.enviado) return ` · no jogo: <b>enviando…</b>`;
      return ` · <span title="O app grava os preços na pasta do Lontrax Mercado. O jogo lê quando você entra no personagem ou digita /reload.">no jogo: preços de <b>${esc(j.precosDe)}</b>${j.jogoAberto ? " (dê <b>/reload</b> para ver)" : ""}</span>`;
    }
    const fonte = st.doJogo ? "escaneado no jogo" : st.chavePropria ? "sua chave" : "preços da galera";
    $("ah-status").innerHTML = (st.atualizado
      ? `Preços de <b>${esc(st.atualizado)}</b> · ${fonte}`
      : st.casa == null ? "Escolha a sua Casa de Leilões." : "") +
      gameStatus(st.jogo) +
      ` · <button class="link small" id="ah-key-toggle" type="button">${st.chavePropria ? "usar preços da galera" : "usar minha chave"}</button>`;
    $("ah-key-toggle").addEventListener("click", () => {
      if (st.chavePropria) { if (confirm("Parar de usar a sua chave da Blizzard e usar os preços da galera?")) send("ahForgetKeys"); }
      else { $("ah-main").hidden = true; $("ah-setup").hidden = false; $("ah-setup-back").hidden = false; }
    });

    // Character: level per profession and the recipes it knows.
    const pj = st.personagem;
    if (document.activeElement !== $("ah-char")) $("ah-char").value = pj ? pj.nome : "";
    const levels = {};
    (pj ? pj.profissoes : []).forEach((p) => (levels[p.id] = p));
    $("ah-charinfo").innerHTML = pj
      ? pj.profissoes.filter((p) => p.max > 0).map((p) => `<span class="lvl">${esc(tProfId(p.id, p.nome))} <b>${p.nivel}</b>/${p.max}</span>`).join("") +
        `<span class="flat" title="A Blizzard atualiza a ficha quando você desloga">· ficha de ${esc(pj.lido)}</span>`
      : "Escolha seu personagem para ver só o que você sabe fazer.";
    known = pj ? new Set(pj.conhecidas || []) : null;
    $("ah-only-known").checked = !!pj && st.soConhecidas !== false;
    $("ah-only-known").disabled = !pj;
    $("ah-only-known-wrap").classList.toggle("disabled", !pj);

    const chips = $("ah-profs");
    chips.innerHTML = "";
    const chosen = new Set(st.escolhidas || []);
    const all = document.createElement("button");
    all.type = "button";
    all.className = "chip" + (chosen.size === 0 ? " on" : "");
    all.textContent = "Todas";
    all.addEventListener("click", () => setProfs([]));
    chips.appendChild(all);
    (st.profissoes || []).slice().sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).forEach((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (chosen.has(p.id) ? " on" : "");
      b.innerHTML = `${esc(tProfId(p.id, p.nome))}` + (levels[p.id] ? `<span class="lv" title="Seu nível">${levels[p.id].nivel}</span>` : `<span class="n">${esc(p.receitas)}</span>`);
      b.addEventListener("click", () => {
        const s = new Set(st.escolhidas || []);
        s.has(p.id) ? s.delete(p.id) : s.add(p.id);
        setProfs([...s]);
      });
      chips.appendChild(b);
    });
    if (document.activeElement !== $("ah-alert")) $("ah-alert").value = st.alerta || "";
  }

  function setProfs(ids) {
    st.escolhidas = ids;
    renderState();
    send("ahSetProfs", { ids });
  }

  // ---------- table ----------
  function trend(r) {
    if (r.ontem == null || r.vendaMercado == null || !r.ontem) return null;
    return (r.vendaMercado - r.ontem) / r.ontem;
  }

  const semAcento = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const query = () => semAcento($("ah-search").value.trim());
  const bate = (q, pt, en) => semAcento(pt).includes(q) || (!!en && semAcento(en).includes(q));

  function visibleRows(livre) {
    const q = query();
    livre = livre || (soltar && q);
    const onlyComplete = $("ah-only-complete").checked;
    const onlyProfit = $("ah-only-profit").checked;
    const minQty = +$("ah-min-qty").value;
    const onlyKnown = known && $("ah-only-known").checked;
    const list = rows.filter((r) => {
      if (!livre && onlyKnown && !known.has(r.receita)) return false;
      if (r.venda == null) return false; // nobody sells it: no price to compare
      if (!livre && onlyComplete && !r.completo) return false;
      if (!livre && onlyProfit && !(r.lucro > 0)) return false;
      if (!livre && r.aVenda < minQty) return false;
      if (q && !(bate(q, r.nome, nameEn(r)) || r.materiais.some((m) => bate(q, m.nome, EN && EN.itens[m.id])))) return false;
      return true;
    });
    const val = (r) => (sortKey === "tendencia" ? trend(r) : sortKey === "nome" ? tName(r) : sortKey === "profissao" ? tProf(r.profissao) : r[sortKey]);
    list.sort((a, b) => {
      let x = val(a), y = val(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === "string") return sortDir * x.localeCompare(y, "pt-BR");
      return sortDir * (x - y);
    });
    return list;
  }

  // ---------- "Melhor do dia": one gold medal per player ----------
  // Not just the biggest profit: what will really SELL today. Score = profit per craft
  // × little competition (few on sale) × selling (stock went down in the last 24 h) × price not falling.
  const sold24 = (r) => (r.estoquePico && r.estoquePico > r.aVenda ? (r.estoquePico - r.aVenda) / r.estoquePico : 0);
  function bestScore(r) {
    if (!(r.lucro > 0) || !r.completo || r.aVenda < 3) return 0; // < 3 on sale: the price can't be trusted
    const competition = 1 / (1 + r.aVenda / 50);
    const selling = 0.5 + sold24(r);
    const t = trend(r);
    const price = t == null ? 1 : t < -0.15 ? 0.6 : t < -0.05 ? 0.85 : t > 0.05 ? 1.1 : 1;
    return r.lucro * competition * selling * price;
  }
  function pickBest(list) {
    let best = null, bs = 0;
    for (const r of list) { const s = bestScore(r); if (s > bs) { bs = s; best = r; } }
    return best;
  }
  function renderBest(best) {
    const box = $("ah-best");
    if (!best) { box.hidden = true; return; }
    const why = [];
    why.push(`dá <b>${money(best.lucro)}</b> por craft`);
    why.push(best.aVenda <= 60 ? `pouca concorrência (<b>${best.aVenda}</b> à venda)` : `${best.aVenda} à venda`);
    const s = sold24(best);
    if (s >= 0.15) why.push(`está vendendo: o estoque caiu <b>${Math.round(s * 100)}%</b> em 24 h`);
    const t = trend(best);
    if (t != null && t > 0.05) why.push(`preço subindo (▲ ${Math.round(t * 100)}%)`);
    const pj = st.personagem;
    box.innerHTML = `<span class="medal big" aria-hidden="true"><span>1</span></span>
      <span class="tip-on"${tipAttr(best.item, tName(best))}>${icon(best.item, true)}</span><div class="best-txt"><div class="best-k">Melhor do dia${pj ? " para " + esc(pj.nome.split(" ")[0]) : ""}</div>
      <div class="best-n"><span class="tip-on"${tipAttr(best.item, tName(best))}>${esc(tName(best))}</span> <span class="flat">· ${esc(tProf(best.profissao))}</span></div>
      <div class="best-why">${why.join(" · ")}</div></div>
      <button class="best-go" type="button">Ver receita</button>`;
    box.querySelector(".best-go").addEventListener("click", () => openRecipe(best.receita));
    box.hidden = false;
  }

  // ---------- searched item ----------
  // The table only lists what can be crafted. A material or drop found by name gets its own line here, with its price.
  let maisAchados = false; // "Ver mais"
  function renderAchado(list) {
    const box = $("ah-achado"), q = query();
    box.hidden = true;
    if (q.length < 2 || !itens.length) return;
    const naTabela = new Set(list.map((r) => r.item));
    const nota = (i) => {
      const nomes = [semAcento(i.nome), semAcento(EN && EN.itens[i.id])];
      return nomes.includes(q) ? 0 : nomes.some((x) => x.startsWith(q)) ? 1 : 2;
    };
    const hits = itens.filter((i) => !naTabela.has(i.id) && bate(q, i.nome, EN && EN.itens[i.id])).map((i) => [nota(i), i])
      .sort((a, b) => a[0] - b[0] || (b[1].preco != null) - (a[1].preco != null) || b[1].aVenda - a[1].aVenda).map((x) => x[1]);
    const escondidas = soltar ? 0 : visibleRows(true).length - list.length;
    if (!hits.length && !escondidas) return;
    const n = maisAchados ? 12 : hits.length && nota(hits[0]) === 0 ? 1 : 2; // exact name: only that item
    let h = hits.slice(0, n).map((i, k) => {
      const nome = tMat(i), v = versusAvg(i.preco, i.media), t = [];
      if (i.preco != null) t.push(`<b>${esc((i.aVenda || 0).toLocaleString("pt-BR"))}</b> à venda`);
      if (v) t.push(v.cls === "normal" ? "preço normal" : `<span class="${v.cls === "caro" ? "neg" : "pos"}">${v.p}% ${v.lado} da média</span>`);
      if (i.npc) t.push(`NPC vende por ${money(i.npc, { full: true })}`);
      const usos = (i.usos || []).map((u) => `${esc(tProf(u.prof))} (${esc(u.n)})`).join(", ");
      return `<div class="ac-item${i.id === matSel ? " sel" : ""}" data-abre="${k}" title="Ver preços, gráfico e receitas"><span class="tip-on"${tipAttr(i.id, nome)}>${icon(i.id)}</span>
        <div class="ac-txt"><div class="ac-nome tip-on"${tipAttr(i.id, nome)}>${esc(nome)}</div>
          <div class="ac-info">${t.join(" · ")}${usos ? `${t.length ? "<br>" : ""}Usado em: ${usos}` : ""}</div></div>
        <div class="ac-preco">${i.preco != null ? `<small>mais barato</small>${money(i.preco, { full: true })}` : '<span class="flat">ninguém vende agora</span>'}</div>
        <button type="button" class="btn ghost sm" data-k="${k}" title="Avisar quando chegar no preço que eu quero">⭐ Vigiar</button></div>`;
    }).join("");
    const mais = hits.length - n, notas = [];
    if (mais > 0) notas.push(`mais ${mais} ${mais === 1 ? "item" : "itens"} com esse nome${maisAchados ? "" : ' <button type="button" class="ac-link ac-ver">Ver mais</button>'}`);
    if (escondidas > 0) notas.push(`os filtros escondem ${escondidas} ${escondidas === 1 ? "receita" : "receitas"} <button type="button" class="ac-link ac-todas">Mostrar todas</button>`);
    if (notas.length) h += `<p class="ac-mais">${notas.join(" · ")}</p>`;
    box.innerHTML = h;
    box.querySelectorAll("[data-abre]").forEach((l) => l.addEventListener("click", () => openMat(hits[+l.dataset.abre].id)));
    box.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const i = hits[+b.dataset.k];
      openVigia({ id: i.id, nome: i.nome, tipo: "comprar", preco: i.preco || 0 });
    }));
    const ver = box.querySelector(".ac-ver");
    if (ver) ver.addEventListener("click", () => { maisAchados = true; renderRows(); });
    const todas = box.querySelector(".ac-todas");
    if (todas) todas.addEventListener("click", () => { soltar = true; renderRows(); });
    box.hidden = false;
  }

  function renderRows() {
    const list = visibleRows();
    renderAchado(list);
    const best = soltar ? null : pickBest(list); // without the filters it could pick a craft the character can't do
    renderBest(best);
    const body = $("ah-rows");
    body.innerHTML = "";
    const frag = document.createDocumentFragment();
    // Top 3 among what the filters show: most gold per craft, and best margin (needs a real cost).
    const top3 = (key) => new Map(list.filter((r) => r[key] != null && r[key] > 0)
      .sort((a, b) => b[key] - a[key]).slice(0, 3).map((r, i) => [r.receita, i + 1]));
    const topL = top3("lucro"), topM = noCost() ? new Map() : top3("margem");
    list.slice(0, 400).forEach((r) => {
      const tr = document.createElement("tr");
      const l = topL.get(r.receita), mg = topM.get(r.receita);
      const isBest = best && r.receita === best.receita;
      tr.className = [r.receita === selected && "sel", isBest && "best", l && "top-lucro", mg && "top-margem", (l === 1 || (!l && mg === 1)) && "r1"].filter(Boolean).join(" ");
      const tags = (isBest ? `<span class="medal" title="Melhor do dia: lucro, pouca concorrência e vendendo bem"><span>1</span></span>` : "") + (l ?`<span class="top-tag lucro" title="${l}º que mais dá ouro">${l}º lucro</span>` : "") +
        (mg ? `<span class="top-tag margem" title="${mg}º melhor margem (lucro ÷ custo)">${mg}º margem</span>` : "");
      const t = trend(r);
      const tCls = t == null ? "flat" : t > 0.02 ? "up" : t < -0.02 ? "down" : "flat";
      const tTxt = t == null ? "—" : (t > 0 ? "▲ " : t < 0 ? "▼ " : "") + Math.abs(Math.round(t * 100)) + "%";
      const qtd = r.qtdFeita > 1 ? ` <span class="flat">x${r.qtdFeita}</span>` : "";
      tr.innerHTML =
        `<td class="item"${tipAttr(r.item, tName(r))}>${icon(r.item)}${tags}${esc(tName(r))}${qtd}</td>` +
        `<td class="prof">${esc(tProf(r.profissao))}</td>` +
        `<td class="num">${noCost() ? '<span class="flat">ignorado</span>' : r.completo ? money(r.custo) + costArrow(r) : '<span class="neg">falta material</span>'}</td>` +
        `<td class="num">${money(r.venda)}</td>` +
        `<td class="num ${r.lucro > 0 ? "pos" : "neg"}">${money(r.lucro)}</td>` +
        `<td class="num">${pct(r.margem)}</td>` +
        `<td class="num">${r.aVenda}${r.aVenda < 3 ? '<span class="thin" title="Pouca gente vendendo: o preço pode enganar">pouco</span>' : ""}</td>` +
        `<td class="num ${tCls}">${tTxt}</td>`;
      tr.addEventListener("click", () => openRecipe(r.receita));
      frag.appendChild(tr);
    });
    body.appendChild(frag);
    const empty = $("ah-empty");
    if (!list.length) {
      empty.hidden = false;
      empty.textContent = st.casa == null ? "Escolha a sua Casa de Leilões lá em cima."
        : !rows.length ? "Carregando receitas e preços…"
        : known && $("ah-only-known").checked
          ? "Nenhuma receita que seu personagem sabe passa nesses filtros. Tente desmarcar \"Só com lucro\", baixar o mínimo à venda, ou desmarcar \"Só o que meu personagem sabe fazer\" para ver o que vale a pena aprender."
          : "Nenhuma receita com esses filtros. Tente desmarcar \"Só com lucro\" ou baixar o mínimo à venda.";
    } else empty.hidden = true;
    document.querySelectorAll(".ah-table th").forEach((th) => {
      th.classList.toggle("sorted", th.dataset.sort === sortKey);
      th.classList.toggle("desc", th.dataset.sort === sortKey && sortDir < 0);
      th.classList.toggle("asc", th.dataset.sort === sortKey && sortDir > 0);
    });
  }

  document.querySelectorAll(".ah-table th").forEach((th) =>
    th.addEventListener("click", () => {
      const k = th.dataset.sort;
      if (sortKey === k) sortDir = -sortDir;
      else { sortKey = k; sortDir = k === "nome" || k === "profissao" ? 1 : -1; }
      renderRows();
    }));

  // ---------- detail ----------
  let history = { item: null, pontos: [] };

  // Now vs. average of the last days. Up to 10% away counts as normal (prices always wobble a little).
  function versusAvg(now, avg) {
    if (now == null || !avg) return null;
    const dif = now / avg - 1, p = Math.round(Math.abs(dif) * 100);
    return { cls: dif > 0.1 ? "caro" : dif < -0.1 ? "barato" : "normal", p, lado: dif > 0 ? "acima" : "abaixo" };
  }
  function matTag(m) {
    const v = versusAvg(m.preco, m.media);
    if (!v) return "";
    const txt = v.cls === "normal" ? "na média" : `${v.cls === "caro" ? "▲" : "▼"} ${v.p}% ${v.lado} da média`;
    return ` <span class="vs ${v.cls}">${txt}</span>${v.cls === "normal" ? "" : ` <span class="flat">(média ${money(m.media)})</span>`}`;
  }
  function costAlert(r, n) {
    const v = noCost() || !r.completo ? null : versusAvg(r.custo, r.custoMedio);
    if (!v) return "";
    const t = v.cls === "caro" ? `<b>▲ Materiais caros agora:</b> ${v.p}% acima da média.`
      : v.cls === "barato" ? `<b>▼ Materiais baratos agora:</b> ${v.p}% abaixo da média.`
      : "<b>Materiais no preço normal,</b> perto da média.";
    return `<div class="cost-alert ${v.cls}">${t} <span class="flat">Normalmente custa ${money(r.custoMedio * n)}.</span></div>`;
  }
  function costArrow(r) {
    const v = versusAvg(r.custo, r.custoMedio);
    if (!v || v.cls === "normal") return "";
    return ` <span class="vs ${v.cls}" title="Materiais ${v.p}% ${v.lado} da média dos últimos dias">${v.cls === "caro" ? "▲" : "▼"}</span>`;
  }

  function renderDetail() {
    const d = $("ah-detail");
    const r = rows.find((x) => x.receita === selected);
    const mat = !r && matSel != null && itens.find((x) => x.id === matSel);
    if (mat) { renderMat(d, mat); return; }
    if (!r) { d.hidden = true; return; }
    d.hidden = false;
    const fee = r.venda == null ? null : Math.round(r.venda * (st.taxa || 0.05));
    let h = `<button class="ah-close" id="ah-close" type="button" title="Fechar">×</button><h4${tipAttr(r.item, tName(r))}>${icon(r.item, true)}${esc(tName(r))}</h4><div class="sub">${esc(tProf(r.profissao))} · ${esc(tCat(r))}${r.qtdFeita > 1 ? ` · faz ${r.qtdFeita} por vez` : ""}</div>`;
    // "To craft N× item you need": the shopping list, multiplied by how many you want to craft.
    const n = craftQty;
    const sabe = known ? (known.has(r.receita) ? '<span class="know yes">✓ Você já sabe essa receita</span>' : '<span class="know no">Você ainda não aprendeu essa receita</span>') : "";
    // Plain sentence: "Para fazer 5 X você precisa de 50 A, 5 B e 5 C."
    const parts = r.materiais.map((m) => `<b>${m.qtd * n} ${esc(tMat(m))}</b>`);
    const joined = parts.length > 1 ? parts.slice(0, -1).join(", ") + " e " + parts[parts.length - 1] : parts.join("");
    const made = n * r.qtdFeita;
    h += `<div class="need">
      <p class="need-s">Para fazer <b>${made} ${esc(tName(r))}</b> você precisa de ${joined}.</p>
      <div class="need-h">Quantas vezes craftar: <input type="number" id="ah-qty" class="ah-qty" min="1" max="999" value="${n}"></div>
      <ul class="need-list">`;
    r.materiais.forEach((m) => {
      const where = m.fonte === "npc" ? '<span class="src npc">NPC</span>' : m.fonte === "ah" ? '<span class="src ah">AH</span>' : '<span class="src falta">SEM OFERTA</span>';
      const each = m.preco == null ? "" : ` <span class="flat">(${money(m.preco)} cada${m.fonte === "ah" ? ` · ${m.aVenda} à venda` : ""})</span>`;
      const short = m.fonte === "ah" && m.aVenda < m.qtd * n ? ' <span class="thin">não tem tudo na AH</span>' : "";
      h += `<li><b class="q">${m.qtd * n}×</b> <button type="button" class="ac-link mat-abre tip-on" data-mat="${+m.id}"${tipAttr(m.id, tMat(m))}>${icon(m.id)}${esc(tMat(m))}</button> ${where}${each}${matTag(m)}${short}<span class="tot">${m.preco == null ? "—" : money(m.preco * m.qtd * n)}</span></li>`;
    });
    h += `</ul>
      <div class="need-f"><span>Total dos materiais</span><b>${noCost() ? '<span class="flat">ignorado</span>' : r.completo ? money(r.custo * n) : "incompleto"}</b></div>
      ${costAlert(r, n)}
      ${r.lucro != null ? `<div class="need-f"><span>Lucro vendendo ${n * r.qtdFeita}</span><b class="${r.lucro > 0 ? "pos" : "neg"}">${money(r.lucro * n)}</b></div>` : ""}
      ${sabe ? `<div class="need-a">${sabe}</div>` : ""}
    </div>`;
    h += `<h5>Conta</h5><div class="kv">
      <span class="k">Custo dos materiais</span><span>${noCost() ? '<span class="flat">ignorado (já tenho)</span>' : r.completo ? money(r.custo) : "incompleto"}</span>
      <span class="k">Mais barato na AH agora</span><span>${money(r.vendaAgora ?? r.venda)}</span>
      <span class="k" title="1 cobre abaixo do mais barato, e nunca acima do dobro do mais barato normal dos últimos 7 dias">Você vende por (realista)</span><span>${money(r.venda)}</span>
      <span class="k">Taxa da AH (5%)</span><span>${money(fee == null ? null : -fee)}</span>
      <span class="k total">Lucro por craft</span><span class="total ${r.lucro > 0 ? "pos" : "neg"}">${money(r.lucro)}</span>
    </div>`;
    const spike = r.vendaAgora != null && r.venda != null && r.venda < r.vendaAgora * 0.9;
    h += `<div class="row"><button class="btn ghost sm" id="ah-vigiar" type="button" title="Pôr na lista de desejos: eu aviso quando o preço chegar no que você quer">⭐ Vigiar este item</button></div>`;
    h += `<p class="note">${r.aVenda} à venda em ${r.anuncios} anúncio(s).${spike ? " O preço de agora está muito acima do normal dos últimos dias (mais que o dobro), então a conta usa um preço mais seguro." : ""}${r.aVenda < 3 ? " Pouca oferta: o preço pode ser de uma pessoa só, venda com cuidado." : ""}</p>`;
    h += histBlock(r.item);
    d.innerHTML = h;
    wireChart();
    $("ah-close").addEventListener("click", () => closeDetail());
    $("ah-vigiar").addEventListener("click", () => openVigia({ id: r.item, nome: r.nome, tipo: "vender", preco: r.vendaAgora ?? r.venda ?? 0 }));
    $("ah-qty").addEventListener("change", (e) => {
      craftQty = Math.min(999, Math.max(1, parseInt(e.target.value, 10) || 1));
      renderDetail();
      $("ah-qty").focus();
    });
    d.querySelectorAll("[data-mat]").forEach((b) => b.addEventListener("click", () => openMat(+b.dataset.mat, r.receita)));
    askHistory(r.item);
  }

  // Chart of one item + summary under it.
  const histBlock = (id) => `<h5>Preço nos últimos dias</h5><div id="ah-chart">${chart(history.item === id ? history.pontos : null)}</div>${history.item === id ? chartInfo(history) : ""}
    <p class="note">"Mercado" é a média dos 15% mais baratos (ignora um anúncio isolado muito barato). Materiais de NPC usam o preço do vendedor.</p>`;
  function askHistory(id) {
    if (history.item !== id) send("ahHistory", { item: id });
    // Browser preview only: a made-up price line so the chart can be seen.
    if (!host && history.item !== id) setTimeout(() => { history = { item: id, pontos: Array.from({ length: 60 }, (_, i) => [489000 + i * 3, 9000 + i * 40, 10000 + Math.round(Math.sin(i / 4) * 2500 + (i === 30 ? 9000 : 0)), 40 + (i % 7)]) }; renderDetail(); }, 0);
  }

  // ---------- detail of a material / drop ----------
  const USOS_MAX = 8;
  function renderMat(d, i) {
    d.hidden = false;
    const nome = tMat(i), n = matQty, tem = i.preco != null;
    // Vendor price wins only when it really is cheaper than the auction house.
    const npcMelhor = i.npc && (!tem || i.npc <= i.preco), cada = npcMelhor ? i.npc : i.preco;
    const usam = rows.filter((r) => r.materiais.some((m) => m.id === i.id))
      .sort((a, b) => (b.lucro ?? -Infinity) - (a.lucro ?? -Infinity));
    const faz = rows.find((r) => r.item === i.id);
    const de = matVolta != null && rows.find((r) => r.receita === matVolta);
    const total = (i.usos || []).reduce((t, u) => t + (Number(u.n) || 0), 0);
    let h = `<button class="ah-close" id="ah-close" type="button" title="Fechar">×</button>
      ${de ? `<button type="button" class="ac-link mat-volta" id="mat-volta">← Voltar para ${esc(tName(de))}</button>` : ""}
      <h4${tipAttr(i.id, nome)}>${icon(i.id, true)}${esc(nome)}</h4>
      <div class="sub">${total ? `Material · usado em ${total} ${total === 1 ? "receita" : "receitas"}` : "Item da Casa de Leilões"}</div>`;
    h += `<div class="need"><div class="need-h">Quantos você precisa: <input type="number" id="mat-qty" class="ah-qty" min="1" max="9999" value="${+n}"></div>
      <div class="need-f"><span>Comprar ${n} ${npcMelhor ? "no NPC" : "na AH"}</span><b>${cada == null ? "ninguém vende agora" : money(cada * n)}</b></div>
      ${!npcMelhor && tem && i.aVenda < n ? '<p class="note thin">Não tem tudo isso à venda agora.</p>' : ""}
      ${!npcMelhor && tem && n > 1 ? '<p class="note">Conta pelo anúncio mais barato. Comprando muito, os próximos podem custar mais.</p>' : ""}</div>`;
    h += `<h5>Conta</h5><div class="kv">
      <span class="k">Mais barato na AH agora</span><span>${tem ? money(i.preco) : "—"}</span>
      ${i.media ? `<span class="k">Média dos últimos dias</span><span>${money(i.media)}</span>` : ""}
      ${i.npc ? `<span class="k">Preço no vendedor (NPC)</span><span>${money(i.npc)}</span>` : ""}
      ${tem ? `<span class="k">Você recebe se vender 1 (já sem os 5%)</span><span>${money(Math.round(Math.max(1, i.preco - 1) * (1 - (st.taxa || 0.05))))}</span>` : ""}
    </div>`;
    const v = versusAvg(i.preco, i.media);
    if (v) h += `<div class="cost-alert ${v.cls}">${v.cls === "caro" ? `<b>▲ Caro agora:</b> ${v.p}% acima da média.` : v.cls === "barato" ? `<b>▼ Barato agora:</b> ${v.p}% abaixo da média. Boa hora para comprar.` : "<b>Preço normal,</b> perto da média."}</div>`;
    h += `<div class="row"><button class="btn ghost sm" id="ah-vigiar" type="button" title="Pôr na lista de desejos: eu aviso quando o preço chegar no que você quer">⭐ Vigiar este item</button></div>`;
    if (tem) h += `<p class="note">${esc(i.aVenda.toLocaleString("pt-BR"))} à venda em ${esc(i.anuncios)} anúncio(s).</p>`;
    h += histBlock(i.id);
    if (faz) h += `<h5>Dá para fazer</h5><ul class="need-list">${usoLinha(faz, null)}</ul>`;
    if (usam.length) {
      h += `<h5>Receitas que usam</h5><ul class="need-list">${usam.slice(0, USOS_MAX).map((r) => usoLinha(r, i.id)).join("")}</ul>
        <p class="note">${usam.length > USOS_MAX ? `As ${USOS_MAX} que dão mais lucro, de ${usam.length}.` : "Da que dá mais lucro para a que dá menos."} Clique para abrir a receita.</p>`;
    } else if (total) h += `<h5>Receitas que usam</h5><p class="note">Nenhuma nas profissões escolhidas lá em cima. Clique em <b>Todas</b> para ver.</p>`;
    d.innerHTML = h;
    wireChart();
    $("ah-close").addEventListener("click", closeDetail);
    if (de) $("mat-volta").addEventListener("click", () => openRecipe(de.receita));
    $("ah-vigiar").addEventListener("click", () => openVigia({ id: i.id, nome: i.nome, tipo: "comprar", preco: i.preco || 0 }));
    $("mat-qty").addEventListener("change", (e) => { matQty = Math.min(9999, Math.max(1, parseInt(e.target.value, 10) || 1)); renderDetail(); $("mat-qty").focus(); });
    d.querySelectorAll("[data-rec]").forEach((b) => b.addEventListener("click", () => openRecipe(+b.dataset.rec)));
    askHistory(i.id);
  }
  function usoLinha(r, mat) {
    const m = mat == null ? null : r.materiais.find((x) => x.id === mat);
    return `<li>${m ? `<b class="q">${esc(m.qtd)}×</b> ` : ""}<button type="button" class="ac-link mat-abre tip-on" data-rec="${+r.receita}"${tipAttr(r.item, tName(r))}>${icon(r.item)}${esc(tName(r))}</button>
      <span class="flat">${esc(tProf(r.profissao))}</span><span class="tot ${r.lucro == null ? "flat" : r.lucro > 0 ? "pos" : "neg"}">${r.lucro == null ? "sem preço" : money(r.lucro)}</span></li>`;
  }

  // Under the chart: cheapest / average / highest of the period, and why the line may start late.
  function chartInfo({ pontos: pts, inicio }) {
    if (!pts || !pts.length) return "";
    const ys = pts.map((p) => p[2]).filter((y) => y > 0), avg = fairAvg(ys);
    if (!ys.length) return "";
    const quando = (x) => { const d = new Date(x * 3600 * 1000); return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " às " + d.getHours() + "h"; };
    const tarde = inicio != null && pts[0][0] > inicio + 24;
    const pico = Math.max(...pts.map((p) => p[3] || 0));
    return `<div class="ch-res"><div><span>Menor</span>${money(Math.min(...ys))}</div><div><span>Média</span>${money(avg)}</div><div><span>Maior</span>${money(Math.max(...ys))}</div><div><span>Máx. à venda</span><b>${esc(pico.toLocaleString("pt-BR"))}</b></div></div>` +
      (tarde ? `<p class="note ch-tarde">Este item começou a aparecer na AH em <b>${esc(quando(pts[0][0]))}</b>. Antes disso ninguém estava vendendo (olhamos desde ${esc(quando(inicio))}), por isso o gráfico é mais curto que o dos outros.</p>` : "");
  }
  // Leaves out absurd points (over double / under half of the middle price), same rule as AveragePrice in Market.cs.
  function fairAvg(ys) {
    const sorted = ys.filter((y) => y > 0).sort((a, b) => a - b), mid = sorted[Math.floor(sorted.length / 2)] || 0;
    const fair = sorted.filter((y) => y <= mid * 2 && y * 2 >= mid);
    return fair.length ? Math.round(fair.reduce((a, b) => a + b, 0) / fair.length) : 0;
  }

  function chart(pts) {
    if (pts == null) return '<p class="note">Carregando…</p>';
    if (pts.length < 2) return '<p class="note">Ainda sem histórico deste item. A Lontrax guarda o preço de 3 em 3 horas (mesmo com o seu app fechado); o gráfico vai enchendo com os dias.</p>';
    const W = 320, H = 130, P = 6;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[2]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys), y1 = Math.max(...ys);
    // At least 20% of the price from bottom to top: otherwise a 2% change looks like a crash.
    const falta = y1 * 0.2 - (y1 - y0);
    if (falta > 0) { y0 = Math.max(0, y0 - falta / 2); y1 += falta / 2; }
    const X = (x) => P + ((x - x0) / Math.max(1, x1 - x0)) * (W - 2 * P);
    const Y = (y) => H - 18 - ((y - y0) / Math.max(1, y1 - y0)) * (H - 34);
    const line = pts.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[2]).toFixed(1)).join(" ");
    const area = line + ` L${X(x1).toFixed(1)} ${H - 18} L${X(x0).toFixed(1)} ${H - 18} Z`;
    const day = (x) => { const d = new Date(x * 3600 * 1000); return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + d.getHours() + "h"; };
    const fmt = (c) => (c >= 10000 ? (c / 10000).toFixed(1) + "g" : c >= 100 ? Math.floor(c / 100) + "s" + (Math.round(c) % 100 ? " " + (Math.round(c) % 100) + "c" : "") : Math.round(c) + "c");
    // Average market price of the whole period (dashed line + in the tooltip).
    const avg = fairAvg(ys);
    chartData = { pts, X, Y, W, H, avg };
    return `<div class="chart-wrap"><svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <line class="ax" x1="0" x2="${W}" y1="${H - 18}" y2="${H - 18}"/>
      <path class="ar" d="${area}"/><path class="ln" d="${line}"/>
      <line class="avg" x1="${P}" x2="${W - P}" y1="${Y(avg).toFixed(1)}" y2="${Y(avg).toFixed(1)}"/>
      <text class="lbl avgt" x="${P}" y="${(Y(avg) - 3).toFixed(1)}">média ${fmt(avg)}</text>
      <line class="hv" id="chart-hv" x1="0" x2="0" y1="4" y2="${H - 18}" visibility="hidden"/>
      <text x="${P}" y="${H - 4}">${day(x0)}</text><text x="${W - P}" y="${H - 4}" text-anchor="end">${day(x1)}</text>
      <text class="lbl" x="${W - P}" y="11" text-anchor="end">${fmt(y1)}</text><text class="lbl" x="${W - P}" y="${H - 22}" text-anchor="end">${fmt(y0)}</text>
    </svg><span class="chart-dot" id="chart-dot" hidden></span></div>`;
  }

  // Mouse over the chart: the closest point shows its day, hour, prices and how many were for sale.
  let chartData = null;
  function wireChart() {
    const wrap = document.querySelector("#ah-chart .chart-wrap");
    if (!wrap || !chartData) return;
    // The tooltip lives on <body>: the side panel has a blur effect that would trap and cut a box inside it.
    let tip = $("chart-tip");
    if (!tip) { tip = document.createElement("div"); tip.id = "chart-tip"; tip.className = "chart-tip"; tip.hidden = true; document.body.appendChild(tip); }
    tip.hidden = true;
    const svg = wrap.querySelector("svg"), hv = $("chart-hv"), dot = $("chart-dot");
    const hide = () => { hv.setAttribute("visibility", "hidden"); dot.hidden = true; tip.hidden = true; };
    wrap.addEventListener("mouseleave", hide);
    wrap.addEventListener("mousemove", (e) => {
      const { pts, X, Y, W, H, avg } = chartData;
      const r = svg.getBoundingClientRect();
      const vx = ((e.clientX - r.left) / r.width) * W;
      let best = pts[0];
      for (const p of pts) if (Math.abs(X(p[0]) - vx) < Math.abs(X(best[0]) - vx)) best = p;
      const px = X(best[0]), py = Y(best[2]);
      hv.setAttribute("x1", px); hv.setAttribute("x2", px); hv.setAttribute("visibility", "visible");
      const sx = (px / W) * r.width, sy = (py / H) * r.height;
      dot.style.left = sx + "px"; dot.style.top = sy + "px"; dot.hidden = false;
      const d = new Date(best[0] * 3600 * 1000);
      const quando = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) + " às " + String(d.getHours()).padStart(2, "0") + "h";
      tip.innerHTML = `<b>${esc(quando.charAt(0).toUpperCase() + quando.slice(1))}</b>
        <div><span>Preço de mercado</span>${money(best[2], { full: true })}</div>
        <div><span>Mais barato</span>${best[1] > 0 ? money(best[1], { full: true }) : "—"}</div>
        <div><span>À venda</span>${(best[3] ?? 0).toLocaleString("pt-BR")}</div>
        <div class="avgrow"><span>Média do período</span>${money(avg, { full: true })}</div>
        <div class="cmp ${best[2] > avg ? "up" : "down"}">${best[2] === avg ? "igual à média" : `${Math.round(Math.abs(best[2] / avg - 1) * 100)}% ${best[2] > avg ? "▲ acima" : "▼ abaixo"} da média`}</div>`;
      tip.hidden = false;
      // Fixed to the window so the side panel never cuts it; above the point, or below when there is no room.
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      const ax = r.left + sx, ay = r.top + sy;
      tip.style.left = Math.max(6, Math.min(innerWidth - tw - 6, ax - tw / 2)) + "px";
      tip.style.top = (ay - th - 12 >= 6 ? ay - th - 12 : Math.min(innerHeight - th - 6, ay + 14)) + "px";
    });
  }

  // ---------- compare houses ----------
  function renderCompare(m) {
    const casas = m.casas || [];
    if (!casas.length) { $("ah-compare-body").innerHTML = '<p class="note">Não consegui baixar os preços agora.</p>'; return; }
    lastCompare = m;
    const names = casas[0].itens.map((i) => (lang === "en" && EN && EN.itens[i.id]) || i.nome);
    let h = `<table class="cmp"><thead><tr><th>Casa</th>${names.map((n, i) => `<th${tipAttr(casas[0].itens[i].id, n)}>${icon(casas[0].itens[i].id)}${esc(n)}</th>`).join("")}<th>Anúncios</th><th></th></tr></thead><tbody>`;
    casas.forEach((c, i) => {
      h += `<tr class="${c.id === st.casa ? "mine" : ""}"><td>${esc(m.faction)} ${i + 1} (casa ${esc(c.id)})</td>` +
        c.itens.map((it) => `<td>${money(it.preco)}</td>`).join("") +
        `<td>${c.anuncios.toLocaleString("pt-BR")}</td>` +
        `<td><button class="btn ${c.id === st.casa ? "ghost" : "gold"} sm" data-id="${esc(c.id)}" type="button">${c.id === st.casa ? "É a minha" : "Usar esta"}</button></td></tr>`;
    });
    h += `</tbody></table><p class="note">Os preços mudam o tempo todo; compare o mais barato de cada item. Itens vazios: ninguém vendendo naquela casa.</p>`;
    $("ah-compare-body").innerHTML = h;
    $("ah-compare-body").querySelectorAll("button[data-id]").forEach((b) =>
      b.addEventListener("click", () => { pickHouse(+b.dataset.id); closeCompare(); }));
  }
  function openCompare() {
    compareOpen = true;
    $("ah-compare").hidden = false;
    $("ah-compare-body").innerHTML = '<p class="waiting"><span class="spinner"></span> Baixando os preços de cada casa… (leva uns 20 segundos)</p>';
    send("ahCompare", { faction: "Aliança" });
  }
  function closeCompare() { compareOpen = false; $("ah-compare").hidden = true; }

  function pickHouse(id) {
    st.casa = id;
    setRows([]);
    itens = [];
    selected = matSel = matVolta = null;
    renderState(); renderRows(); renderDetail();
    send("ahSetHouse", { id });
  }

  // ---------- my bags: what is worth selling ----------
  let bags = null, bagsChar = 0, bagsTab = "bolsas", bagsOpen = false;
  let bagsSort = "ganho", bagsDir = -1, bagsShow = "todos";   // sorting and "show only" filter in the backpack window
  const WHERE = { __proto__: null, ah: "Vender na AH", npc: "Vender no NPC", sem: "Ninguém vende na AH", nada: "Sem valor" };

  function openBags() {
    bagsOpen = true;
    $("ah-bags").hidden = false;
    $("ah-bags-body").innerHTML = '<p class="waiting"><span class="spinner"></span> Lendo suas bolsas…</p>';
    send("ahBags");
    // Browser preview: sample made by --selftest-bags.
    if (!host) fetch("ah-bags.json").then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { bags = d; renderBags(); } }).catch(() => {});
  }
  function closeBags() { bagsOpen = false; $("ah-bags").hidden = true; }

  function renderBags() {
    const body = $("ah-bags-body");
    if (!bags) return;
    if (bags.semPrecos) { body.innerHTML = '<p class="note">Escolha a sua Casa de Leilões no Mercado primeiro (precisa dos preços).</p>'; return; }
    if (!bags.personagens || !bags.personagens.length) {
      body.innerHTML = `<p>${bags.achou ? "O addon ainda não anotou nenhuma bolsa." : "Ainda não achei as suas bolsas."}</p>
        <ol class="steps">
          <li>Na aba <b>Addons</b>, instale o <b>Lontrax Mercado</b>.</li>
          <li>Entre no jogo com o personagem.</li>
          <li>Digite <b>/reload</b> (ou deslogue). Para incluir o banco, abra o banco uma vez antes.</li>
          <li>Volte aqui e clique em <b>Minha mochila</b> de novo.</li>
        </ol>`;
      return;
    }
    const c = bags.personagens[Math.min(bagsChar, bags.personagens.length - 1)];
    const list = (bagsTab === "banco" ? c.banco : c.bolsas) || [];
    const sum = (w) => list.filter((a) => a.onde === w).reduce((s, a) => s + a.ganho, 0);
    let h = `<div class="bags-top">`;
    if (bags.personagens.length > 1) {
      h += `<select id="bags-char">${bags.personagens.map((p, i) => `<option value="${i}"${i === bagsChar ? " selected" : ""}>${esc(p.nome)} (nível ${p.nivel})</option>`).join("")}</select>`;
    } else h += `<b>${esc(c.nome)}</b>`;
    h += `<div class="tabs-mini"><button type="button" data-t="bolsas" class="${bagsTab === "bolsas" ? "on" : ""}">Bolsas</button><button type="button" data-t="banco" class="${bagsTab === "banco" ? "on" : ""}">Banco</button></div>`;
    h += `<span class="flat">${bagsTab === "banco"
      ? (c.bancoAtualizado ? `banco anotado em ${esc(c.bancoAtualizado)}` : "abra o banco no jogo uma vez e dê /reload")
      : (c.atualizado ? `bolsas anotadas em ${esc(c.atualizado)} (atualiza no /reload ou ao deslogar)` : "")}</span></div>`;
    h += `<div class="bags-sum">
      <div>Vender na AH<b>${money(sum("ah"))}</b></div>
      <div>Vender no NPC<b>${money(sum("npc"))}</b></div>
      <div>Ouro no personagem<b>${money(c.dinheiro)}</b></div>
    </div>`;
    // Filters: sort by value / name / quantity, show only one kind of sale.
    const itemName = (a) => (lang === "en" && EN && EN.itens[a.id]) || a.nome;
    const counts = { todos: list.length, ah: 0, npc: 0, outros: 0 };
    list.forEach((a) => (a.onde === "ah" ? counts.ah++ : a.onde === "npc" ? counts.npc++ : counts.outros++));
    const shown = list
      .filter((a) => bagsShow === "todos" || (bagsShow === "outros" ? a.onde !== "ah" && a.onde !== "npc" : a.onde === bagsShow))
      .slice()
      .sort((x, y) => {
        if (bagsSort === "nome") return bagsDir * itemName(x).localeCompare(itemName(y), "pt-BR");
        const ORDER = { ah: 0, npc: 1, sem: 2, nada: 3 };
        if (bagsSort === "onde") return bagsDir * ((ORDER[x.onde] ?? 9) - (ORDER[y.onde] ?? 9)) || y.ganho - x.ganho;
        const v = (a) => (bagsSort === "qtd" ? a.qtd : bagsSort === "ah" ? a.ahUnidade ?? -1 : bagsSort === "npc" ? a.npcUnidade : bagsSort === "aVenda" ? a.aVenda : a.ganho);
        return bagsDir * (v(x) - v(y));
      });
    if (list.length) {
      const chip = (k, label) => `<button type="button" class="chip${bagsShow === k ? " on" : ""}" data-show="${k}">${label}<span class="n">${counts[k]}</span></button>`;
      h += `<div class="bags-filters">
        <label class="opt">Ordenar por
          <select id="bags-sort">
            <option value="ganho"${bagsSort === "ganho" ? " selected" : ""}>Mais ouro primeiro</option>
            <option value="nome"${bagsSort === "nome" ? " selected" : ""}>Nome (A a Z)</option>
            <option value="qtd"${bagsSort === "qtd" ? " selected" : ""}>Quantidade</option>
            <option value="onde"${bagsSort === "onde" ? " selected" : ""}>Tipo de venda (AH, depois NPC)</option>
          </select></label>
        <span class="chips-inline"><span class="opt">Mostrar:</span>${chip("todos", "Todos")}${chip("ah", "Vender na AH")}${chip("npc", "Vender no NPC")}${chip("outros", "Sem valor / ninguém vende")}</span>
      </div>`;
    }
    const th = (key, label, num) => `<th data-sort="${key}" class="${num ? "num " : ""}${bagsSort === key ? "sorted " + (bagsDir < 0 ? "desc" : "asc") : ""}">${label}</th>`;
    if (!list.length) {
      h += `<p class="note">${bagsTab === "banco" ? "Nada anotado do banco ainda." : "Bolsas vazias."}</p>`;
    } else if (!shown.length) {
      h += `<p class="note">Nenhum item nesse filtro.</p>`;
    } else {
      h += `<div class="bags-wrap"><table class="bags-table"><thead><tr>
        ${th("nome", "Item")}${th("qtd", "Qtd", 1)}${th("onde", "O que fazer")}${th("ganho", "Você ganha", 1)}
        ${th("ah", "AH (cada)", 1)}${th("npc", "NPC (cada)", 1)}${th("aVenda", "À venda", 1)}<th>Dica</th></tr></thead><tbody>`;
      shown.forEach((a) => {
        const nome = itemName(a);
        const dica = a.craft
          ? `<span class="tip${a.craftConhecida ? " known" : ""}">Serve para ${esc((lang === "en" && EN && a.craftItem && EN.itens[a.craftItem]) || a.craft)} (+${money(a.craftLucro)} por craft)${a.craftConhecida ? " · você sabe" : ""}</span>`
          : a.vinculado ? '<span class="flat">vinculado: só NPC</span>'
          : a.onde === "sem" ? '<span class="flat">ninguém vendendo: você escolhe o preço</span>'
          : a.onde === "ah" && a.aVenda > 200 ? '<span class="flat">muita gente vendendo: venda um pouco abaixo</span>' : "";
        const uni = a.unico ? ' <span class="unique-tag" title="Item Único: confira antes de vender">ÚNICO</span>' : "";
        h += `<tr class="${a.unico ? "is-unique" : ""}"><td${tipAttr(a.id, nome)}>${icon(a.id)}<span class="q${a.qualidade}">${esc(nome)}</span>${uni}</td><td class="num">${a.qtd}</td><td><span class="where ${esc(a.onde)}">${esc(WHERE[a.onde] || a.onde)}</span></td>
          <td class="num">${money(a.ganho)}</td><td class="num">${a.ahUnidade == null ? "—" : money(a.ahUnidade)}</td>
          <td class="num">${a.npcUnidade ? money(a.npcUnidade) : "—"}</td><td class="num">${a.ahUnidade == null ? "—" : a.aVenda}</td><td>${dica}</td></tr>`;
      });
      h += `</tbody></table></div>`;
      h += `<p class="note">"Você ganha" na AH já tira os 5% da taxa e usa o anúncio mais barato de agora. Itens vinculados só dá para vender no NPC.</p>`;
    }
    body.innerHTML = h;
    const sel = $("bags-char");
    if (sel) sel.addEventListener("change", (e) => { bagsChar = +e.target.value; renderBags(); });
    body.querySelectorAll(".tabs-mini button").forEach((b) => b.addEventListener("click", () => { bagsTab = b.dataset.t; renderBags(); }));
    const so = $("bags-sort");
    if (so) so.addEventListener("change", (e) => { bagsSort = e.target.value; bagsDir = bagsSort === "nome" || bagsSort === "onde" ? 1 : -1; renderBags(); });
    body.querySelectorAll("[data-show]").forEach((b) => b.addEventListener("click", () => { bagsShow = b.dataset.show; renderBags(); }));
    body.querySelectorAll(".bags-table th[data-sort]").forEach((t) => t.addEventListener("click", () => {
      const k = t.dataset.sort;
      if (bagsSort === k) bagsDir = -bagsDir; else { bagsSort = k; bagsDir = k === "nome" || k === "onde" ? 1 : -1; }
      renderBags();
    }));
  }

  // ---------- lista de desejos (até 10 itens com preço alvo) ----------
  let vigia = { lista: [], max: 10 }, vigiaNomes = [], vigiaOpen = false, vigiaPick = null;
  const vName = (v) => (lang === "en" && EN && EN.itens[v.item ?? v.id]) || v.nome;
  const toCopper = (g, s, c) => (parseInt(g || "0", 10) || 0) * 10000 + Math.min(99, parseInt(s || "0", 10) || 0) * 100 + Math.min(99, parseInt(c || "0", 10) || 0);

  // Cheapest price we know for an item (wish list, recipe table or materials).
  function currentPrice(id) {
    const w = vigia.lista.find((v) => v.item === id && v.agora != null);
    if (w) return w.agora;
    const it = itens.find((x) => x.id === id);
    if (it) return it.preco;
    for (const r of rawRows) {
      if (r.item === id && r.vendaAgora != null) return r.vendaAgora;
      const m = (r.materiais || []).find((x) => x.id === id && x.fonte === "ah" && x.preco);
      if (m) return m.preco;
    }
    return null;
  }

  function openVigia(add) {
    vigiaOpen = true;
    $("ah-vigia").hidden = false;
    send("ahVigia");
    if (add) pickVigia(add);
    renderVigia();
    setTimeout(() => $("vigia-search").focus(), 50);
  }
  function closeVigia() { vigiaOpen = false; $("ah-vigia").hidden = true; $("vigia-results").hidden = true; }

  function saveVigia(list) {
    vigia.lista = list;
    send("ahVigiaSet", { lista: list.map((v) => ({ item: v.item, nome: v.nome, tipo: v.tipo, preco: v.preco })) });
    renderVigia();
  }

  function pickVigia(it) {
    vigiaPick = { id: it.id, nome: it.nome };
    $("vigia-search").value = vName({ id: it.id, nome: it.nome });
    $("vigia-results").hidden = true;
    if (it.tipo) $("vigia-tipo").value = it.tipo;
    const atual = currentPrice(it.id);
    $("vigia-agora").innerHTML = atual ? `(mais barato agora: ${money(atual, { full: true })})` : "";
    if (!it.preco && atual && !$("vigia-g").value && !$("vigia-s").value && !$("vigia-c").value) it = { ...it, preco: atual };
    if (it.preco) {
      $("vigia-g").value = Math.floor(it.preco / 10000) || "";
      $("vigia-s").value = Math.floor(it.preco / 100) % 100 || "";
      $("vigia-c").value = it.preco % 100 || "";
    }
    updateAddBtn();
  }
  function updateAddBtn() {
    const price = toCopper($("vigia-g").value, $("vigia-s").value, $("vigia-c").value);
    const full = vigia.lista.length >= (vigia.max || 10);
    $("vigia-add").disabled = !vigiaPick || price <= 0 || full;
    const hint = $("vigia-hint");
    if (!hint) return;
    hint.innerHTML = full ? "Sua lista está cheia (10 itens). Tire um item com o <b>×</b> para pôr outro."
      : !vigiaPick ? "Comece digitando o nome do item no campo <b>1</b> e clique nele na lista que aparece."
      : price <= 0 ? "Agora escreva o preço no campo <b>3</b> (ouro, prata e cobre)."
      : `Pronto: clique em <b>Adicionar à lista</b>. Eu aviso quando o mais barato da AH ${$("vigia-tipo").value === "vender" ? "chegar em <b>" + money(price, { full: true }) + " ou mais</b>" : "baixar para <b>" + money(price, { full: true }) + " ou menos</b>"}.`;
  }

  function searchVigia() {
    const q = $("vigia-search").value.trim().toLowerCase();
    vigiaPick = null; updateAddBtn();
    const box = $("vigia-results");
    if (q.length < 2) { box.hidden = true; return; }
    const hits = [];
    for (const n of vigiaNomes) {
      const pt = n.nome.toLowerCase(), en = EN && EN.itens[n.id] ? EN.itens[n.id].toLowerCase() : "";
      if (pt.includes(q) || en.includes(q)) hits.push(n);
      if (hits.length >= 12) break;
    }
    box.innerHTML = hits.length ? hits.map((n, i) => `<button type="button" data-i="${i}"${tipAttr(n.id, vName({ id: n.id, nome: n.nome }))}>${icon(n.id)}${esc(vName({ id: n.id, nome: n.nome }))}</button>`).join("")
      : '<p class="flat">Nenhum item com esse nome. Dica: itens que você tem na mochila também aparecem (depois do /reload no jogo).</p>';
    box.hidden = false;
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => pickVigia(hits[+b.dataset.i])));
  }

  function renderVigia() {
    const n = vigia.lista.length, max = vigia.max || 10;
    const badge = $("ah-vigia-n");
    const hit = vigia.lista.filter((v) => v.bateu).length;
    badge.hidden = n === 0;
    badge.textContent = hit ? `${hit} ✓` : n;
    badge.classList.toggle("hit", hit > 0);
    if (!vigiaOpen) return;
    updateAddBtn();
    const body = $("ah-vigia-body");
    if (!n) { body.innerHTML = `<p class="note">Sua lista está vazia. Procure um item acima, escolha o preço e clique em <b>Adicionar</b>. Também dá para clicar em <b>⭐ Vigiar</b> no painel de um item da tabela.</p>`; return; }
    let h = `<div class="bags-wrap"><table class="bags-table vigia-table"><thead><tr><th>Item</th><th>Quero</th><th class="num">Meu preço</th><th class="num">Mais barato agora</th><th>Situação</th><th></th></tr></thead><tbody>`;
    vigia.lista.forEach((v, i) => {
      const quer = v.tipo === "vender" ? "vender por ≥" : "comprar por ≤";
      const sit = v.agora == null ? '<span class="flat">ninguém vendendo agora</span>'
        : v.bateu ? `<span class="vigia-ok">✓ Chegou no seu preço!</span>`
        : `<span class="flat">falta ${money(Math.abs(v.agora - v.preco))}</span>`;
      h += `<tr class="${v.bateu ? "vigia-hit" : ""}"><td${tipAttr(v.item, vName(v))}>${icon(v.item)}${esc(vName(v))}</td><td>${quer}</td><td class="num">${money(v.preco, { full: true })}</td>
        <td class="num">${v.agora == null ? "—" : money(v.agora, { full: true })}${v.agora != null ? ` <span class="flat">(${v.aVenda} à venda)</span>` : ""}</td>
        <td>${sit}</td><td class="num"><button class="link small" type="button" data-edit="${i}">Mudar</button> <button class="vigia-x" type="button" data-del="${i}" title="Tirar da lista">×</button></td></tr>`;
    });
    h += `</tbody></table></div><p class="note">${n} de ${max} itens${vigia.atualizado ? ` · preços de ${esc(vigia.atualizado)}` : ""}. No jogo o aviso chega quando você entra ou dá <b>/reload</b> (o jogo não acessa a internet); digite <b>/vigiar</b> para ver a lista lá dentro.</p>`;
    body.innerHTML = h;
    body.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => saveVigia(vigia.lista.filter((_, i) => i !== +b.dataset.del))));
    body.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => {
      const v = vigia.lista[+b.dataset.edit];
      vigia.lista = vigia.lista.filter((_, i) => i !== +b.dataset.edit);
      pickVigia({ id: v.item, nome: v.nome, tipo: v.tipo, preco: v.preco });
      saveVigia(vigia.lista);
    }));
  }

  $("ah-vigia-open").addEventListener("click", () => openVigia());
  $("ah-vigia-close").addEventListener("click", closeVigia);
  $("vigia-search").addEventListener("input", () => { $("vigia-agora").innerHTML = ""; searchVigia(); });
  $("vigia-tipo").addEventListener("change", updateAddBtn);
  ["vigia-g", "vigia-s", "vigia-c"].forEach((id) => $(id).addEventListener("input", updateAddBtn));
  $("vigia-add").addEventListener("click", () => {
    if (!vigiaPick) return;
    const v = { item: vigiaPick.id, nome: vigiaPick.nome, tipo: $("vigia-tipo").value, preco: toCopper($("vigia-g").value, $("vigia-s").value, $("vigia-c").value) };
    if (v.preco <= 0) return;
    const list = vigia.lista.filter((x) => !(x.item === v.item && x.tipo === v.tipo));
    list.push(v);
    vigiaPick = null;
    ["vigia-search", "vigia-g", "vigia-s", "vigia-c"].forEach((id) => ($(id).value = ""));
    saveVigia(list.slice(0, vigia.max || 10));
  });

  // ---------- events ----------
  $("ah-bags-open").addEventListener("click", openBags);
  $("ah-bags-close").addEventListener("click", closeBags);
  $("ah-open-bnet").addEventListener("click", () => send("openUrl", { url: "https://develop.battle.net/access/clients" }));
  $("ah-save-keys").addEventListener("click", () => {
    const id = $("ah-id").value.trim(), secret = $("ah-secret").value.trim();
    if (!id || !secret) return toast("erro", "Cole o Client ID e o Client Secret.");
    $("ah-save-keys").disabled = true;
    send("ahSaveKeys", { id, secret });
  });
  // PT | EN: only item, material and profession names change; the rest of the screen stays in Portuguese.
  function setLang(l) {
    lang = l === "en" ? "en" : "pt";
    LS("lontrax.lang", lang);
    document.querySelectorAll(".lang button").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
    if (st.hasKeys !== undefined) { renderState(); renderRows(); renderDetail(); }
    if (compareOpen && lastCompare) renderCompare(lastCompare);
    if (bagsOpen) renderBags();
  }
  document.querySelectorAll(".lang button").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
  setLang(LS("lontrax.lang"));

  // Character picker: the guild list fills the suggestions the first time the box is used.
  $("ah-char").addEventListener("focus", () => { if (!charsAsked) { charsAsked = true; send("ahChars"); } });
  const loadChar = () => send("ahSetChar", { nome: $("ah-char").value.trim() });
  $("ah-char-go").addEventListener("click", loadChar);
  $("ah-char").addEventListener("keydown", (e) => { if (e.key === "Enter") loadChar(); });
  $("ah-only-known").addEventListener("change", (e) => { st.soConhecidas = e.target.checked; send("ahSetOnlyKnown", { on: e.target.checked }); renderRows(); });
  $("ah-setup-back").addEventListener("click", () => { $("ah-setup-back").hidden = true; renderState(); });
  $("ah-house").addEventListener("change", (e) => { if (e.target.value) pickHouse(+e.target.value); });
  $("ah-which").addEventListener("click", openCompare);
  $("ah-compare-close").addEventListener("click", closeCompare);
  $("ah-refresh").addEventListener("click", () => send("ahRefresh"));
  ["ah-search", "ah-only-complete", "ah-only-profit", "ah-min-qty"].forEach((id) =>
    $(id).addEventListener(id === "ah-search" ? "input" : "change", () => {
      soltar = maisAchados = false;
      if (id !== "ah-search") LS("lontrax." + id, $(id).type === "checkbox" ? $(id).checked : $(id).value);
      renderRows();
    }));
  $("ah-alert").addEventListener("change", (e) => send("ahSetAlert", { gold: Math.max(0, parseInt(e.target.value || "0", 10) || 0) }));
  // Ignore material cost: changes profit itself, so rebuild rows before drawing.
  $("ah-no-cost").addEventListener("change", (e) => {
    LS("lontrax.ah-no-cost", e.target.checked);
    $("ah-only-complete").disabled = e.target.checked; // every recipe counts as complete
    deriveRows(); renderRows(); renderDetail();
  });
  ["ah-only-complete", "ah-only-profit", "ah-min-qty", "ah-no-cost"].forEach((id) => {
    const v = LS("lontrax." + id);
    if (v == null) return;
    if ($(id).type === "checkbox") $(id).checked = v === "true"; else $(id).value = v;
  });
  $("ah-only-complete").disabled = noCost();

  const PROG_TEXT = { receitas: "Baixando receitas (só na primeira vez)…", precos: "Baixando preços…", comparar: "Comparando casas…" };
  host && host.addEventListener("message", (ev) => {
    const m = window.lontraxLimpa(ev.data);
    switch (m.type) {
      case "ahState": st = m; $("ah-save-keys").disabled = false; renderState(); if (!rows.length) renderRows(); break;
      case "ahRows": itens = m.itens || []; setRows(m.rows); renderRows(); renderDetail(); break;
      case "ahBags": bags = m; if (bagsOpen) renderBags(); break;
      case "ahVigia":
        vigia = { lista: m.lista || [], max: m.max || 10, atualizado: m.atualizado };
        if (m.nomes) {
          const seen = new Set();
          vigiaNomes = m.nomes.filter((n) => !seen.has(n.id) && seen.add(n.id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
        }
        renderVigia();
        break;
      case "ahNames":
        try { EN = JSON.parse(m.json); } catch (e) { EN = null; }
        if (st.hasKeys !== undefined) { renderState(); renderRows(); renderDetail(); }
        break;
      case "ahChars": {
        const dl = $("ah-char-list");
        dl.innerHTML = "";
        (m.lista || []).forEach((c) => { const o = document.createElement("option"); o.value = c.nome; dl.appendChild(o); });
        break;
      }
      case "ahHistory": history = { item: m.item, pontos: m.pontos || [], inicio: m.inicio }; renderDetail(); break;
      case "ahCompare": if (compareOpen) renderCompare(m); break;
      case "ahProgress":
        // Before the first state arrives the main area is hidden: show the progress in the middle.
        if (!$("ah-loading").hidden) {
          $("ah-loading-text").textContent = PROG_TEXT[m.what] || "Trabalhando…";
          $("ah-loading-progress").hidden = false;
          $("ah-loading-progress").querySelector(".bar").style.width = Math.max(4, Math.round(m.value * 100)) + "%";
        }
        $("ah-progress").hidden = false;
        $("ah-progress").querySelector(".bar").style.width = Math.max(4, Math.round(m.value * 100)) + "%";
        $("ah-refresh").disabled = true;
        $("ah-status").textContent = PROG_TEXT[m.what] || "Trabalhando…";
        break;
      case "ahProgressEnd": $("ah-progress").hidden = true; $("ah-refresh").disabled = false; renderState(); break;
      case "ahError":
        if (!$("ah-loading").hidden) $("ah-loading-text").textContent = "Não deu para abrir o Mercado: " + m.text;
        $("ah-save-keys").disabled = false;
        toast("erro", m.text);
        if (compareOpen) $("ah-compare-body").innerHTML = `<p class="note">${esc(m.text)}</p>`;
        break;
      case "ahInfo": toast("ok", m.text); break;
    }
  });

  fetch("icones.json").then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d) return;
    IC = d;
    if (st.hasKeys !== undefined) { renderRows(); renderDetail(); }
    if (compareOpen && lastCompare) renderCompare(lastCompare);
    if (bagsOpen) renderBags();
    renderVigia();
  }).catch(() => {});

  // The app opens on Addons; only Mercado is remembered (it opens straight away if you were there).
  // Remembering every tab made the app keep jumping to Profissões/Kills, which the owner found annoying.
  showTab(LS("lontrax.tab") === "mercado" ? "mercado" : "addons");

  // ---------- preview in a normal browser (no app host): sample data ----------
  if (!host) {
    st = {
      hasKeys: true, casa: 110, taxa: 0.05, alerta: 5, atualizado: "10/11 23:22", checado: "23:40", escolhidas: [165],
      casas: [110, 111, 112, 119, 123].map((id) => ({ id, nome: "Casa de Leilões da Aliança", faccao: "Aliança" }))
        .concat([116, 117].map((id) => ({ id, nome: "Casa de Leilões de Aguanegra", faccao: "Aguanegra" }))),
      profissoes: [[197, "Alfaiataria", 410], [171, "Alquimia", 160], [185, "Culinária", 120], [165, "Couraria", 592], [333, "Encantamento", 290], [202, "Engenharia", 300], [164, "Ferraria", 410], [186, "Mineração", 22], [129, "Primeiros Socorros", 14]].map(([id, nome, receitas]) => ({ id, nome, receitas })),
    };
    const mk = (receita, nome, custo, venda, aVenda, ontem, mats, estoquePico) => ({ estoquePico,
      receita, nome, profissao: "Couraria", categoria: "Braçadeiras", item: receita, qtdFeita: 1, custo, venda, vendaMercado: Math.round(venda * 1.08),
      lucro: Math.round(venda * 0.95) - custo, margem: (Math.round(venda * 0.95) - custo) / custo, aVenda, anuncios: aVenda, ontem, completo: true,
      materiais: mats || [{ id: 1, nome: "Couro Médio", qtd: 6, preco: 12000, fonte: "ah", aVenda: 300 }, { id: 2, nome: "Linha Fina", qtd: 2, preco: 100, fonte: "npc", aVenda: 0 }],
    });
    setRows([
      mk(1, "Braçadeiras de Camurça Azul", 15165, 105200, 5, 98000),
      mk(2, "Luvas de Camurça Azul", 13343, 80600, 5, 90000),
      mk(3, "Colete de Couro Silvestre", 10403, 200000, 1, null),
      mk(4, "Braçadeiras Barbarescas", 7025, 29600, 60, 29000, null, 140),
      mk(5, "Perneiras Escorpídeas Resistentes", 19470, 44000, 6, 40000),
    ]);
    vigia = { max: 10, atualizado: "14/12 10:26", lista: [
      { item: 2318, nome: "Couro Leve", tipo: "comprar", preco: 35, agora: 40, aVenda: 812, bateu: false },
      { item: 7371, nome: "Aljava Pesada", tipo: "vender", preco: 2500, agora: 2637, aVenda: 62, bateu: true },
      { item: 2447, nome: "Florpaz", tipo: "comprar", preco: 50, agora: null, aVenda: 0, bateu: false } ] };
    vigiaNomes = [[2318, "Couro Leve"], [2319, "Couro Médio"], [2447, "Florpaz"], [7371, "Aljava Pesada"], [2589, "Tecido de Linho"]].map(([id, nome]) => ({ id, nome }));
    renderVigia();
    showTab("mercado");
    renderState(); renderRows();
    selected = 1; renderDetail();
    history = { item: 1, pontos: Array.from({ length: 30 }, (_, i) => [489000 + i * 4, 0, 100000 + Math.round(Math.sin(i / 3) * 9000 + i * 300), 5]) };
    renderDetail();
    // Developer preview: market.js?real → loads ah-rows.json made by --selftest-market.
    fetch("ah-rows.json").then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return;
      itens = d.itens || []; setRows(d.rows); st.profissoes = d.profissoes; st.escolhidas = [165];
      if (d.personagem) st.personagem = d.personagem;
      fetch("nomes-en.json").then((r) => (r.ok ? r.json() : null)).then((n) => { if (n) { EN = n; renderState(); renderRows(); renderDetail(); } }).catch(() => {});
      selected = null; renderState(); renderRows(); renderDetail();
    }).catch(() => {});
  }
})();
