// Aba Profissões: o que o addon LontraxJob salvou no jogo. Um cartão por personagem, com uma barra por profissão,
// o aviso "precisa treinar" (com quem e onde) e a linha /way pronta para copiar.
// O formato dos dados é o contrato do CONTRATO-LontraxJob.md (pasta Insta addon). Campos que não conhecemos são ignorados.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const host = window.chrome && window.chrome.webview;
  const send = (cmd, extra = {}) => host && host.postMessage({ cmd, ...extra });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const LS = (k, v) => {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch (e) {}
    return null;
  };
  const CLASS_COLOR = { __proto__: null,
    WARRIOR: "#c69b6d", PALADIN: "#f48cba", HUNTER: "#aad372", ROGUE: "#fff468", PRIEST: "#ffffff",
    DEATHKNIGHT: "#c41e3a", SHAMAN: "#0070dd", MAGE: "#3fc7eb", WARLOCK: "#8788ee", MONK: "#00ff98",
    DRUID: "#ff7c0a", DEMONHUNTER: "#a330c9", EVOKER: "#33937f",
  };
  const CLASS_PT = { __proto__: null,
    WARRIOR: "Guerreiro", PALADIN: "Paladino", HUNTER: "Caçador", ROGUE: "Ladino", PRIEST: "Sacerdote",
    DEATHKNIGHT: "Cavaleiro da Morte", SHAMAN: "Xamã", MAGE: "Mago", WARLOCK: "Bruxo", MONK: "Monge",
    DRUID: "Druida", DEMONHUNTER: "Caçador de Demônios", EVOKER: "Conjurante",
  };
  // ids de profissão do contrato → nome em pt-BR e um símbolo
  const PROF = { __proto__: null,
    171: ["Alquimia", "⚗"], 164: ["Ferraria", "⚒"], 333: ["Encantamento", "✦"], 202: ["Engenharia", "⚙"],
    165: ["Couraria", "◈"], 197: ["Alfaiataria", "✂"], 182: ["Herborismo", "❀"], 186: ["Mineração", "⛏"],
    393: ["Esfolamento", "✕"], 185: ["Culinária", "♨"], 129: ["Primeiros Socorros", "✚"],
    773: ["Escrivania", "✎"], 755: ["Joalheria", "◆"], 794: ["Arqueologia", "⌛"],
  };
  const GRAU = { __proto__: null, 1: "Aprendiz", 2: "Oficial", 3: "Perito", 4: "Artesão", 5: "Mestre", 6: "Grão-mestre" };
  const COMO = { __proto__: null, livro: "ler o livro", missao: "fazer a missão", outro: "ver no guia do jogo" };
  // nomes das zonas clássicas (uiMapID); o nome que o addon aprendeu no jogo vem primeiro
  const ZONA = { __proto__: null,
    1411: "Durotar", 1412: "Mulgore", 1413: "Sertões", 1416: "Montanhas de Alterac", 1417: "Planalto Arathi",
    1418: "Ermos", 1419: "Barreira do Inferno", 1420: "Clareiras de Tirisfal", 1421: "Floresta de Pinhaprata",
    1422: "Terras Pestilentas Ocidentais", 1423: "Terras Pestilentas Orientais", 1424: "Contraforte de Eira dos Montes",
    1425: "Terras Agrestes", 1426: "Dun Morogh", 1427: "Garganta Abrasadora", 1428: "Estepes Ardentes",
    1429: "Floresta de Elwynn", 1430: "Trilha do Vento Morto", 1431: "Floresta do Crepúsculo", 1432: "Loch Modan",
    1433: "Montanhas Cristarrubra", 1434: "Selva do Espinhaço", 1435: "Pântano das Mágoas", 1436: "Cerro Oeste",
    1437: "Pantanal", 1438: "Teldrassil", 1439: "Costa Negra", 1440: "Vale Gris", 1441: "Mil Agulhas",
    1442: "Cordilheira das Torres de Pedra", 1443: "Desolação", 1444: "Feralas", 1445: "Pântano Vadeoso",
    1446: "Tanaris", 1447: "Azshara", 1448: "Selva Maleva", 1449: "Cratera Un'Goro", 1450: "Clareira da Lua",
    1451: "Silithus", 1452: "Hibérnia", 1453: "Ventobravo", 1454: "Orgrimmar", 1455: "Altaforja",
    1456: "Penhasco do Trovão", 1457: "Darnassus", 1458: "Cidade Baixa",
  };

  let data = null;
  let timer = null;
  let filter = LS("lontrax.pf.filter") || "todos";

  const arr = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const n = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  const fmt = (v) => String(Math.round(n(v) * 10) / 10).replace(".", ",");
  const dot = (v) => String(Math.round(n(v) * 10) / 10);
  const zona = (id) => (id ? obj(data && data.zonas)[id] || ZONA[id] || "zona #" + id : "");
  const profName = (p) => (PROF[p.id] ? PROF[p.id][0] : p.nome || "Profissão " + p.id);
  const profIcon = (p) => (PROF[p.id] ? PROF[p.id][1] : "•");
  const fullName = (c) => [c.nome, c.sobrenome].filter(Boolean).join(" ") || c.chave || "?";
  const precisa = (p) => !!(p.noLimite && p.proximoTreino);

  function when(unix) {
    if (!unix) return "";
    const d = new Date(unix * 1000), now = new Date();
    const hm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const day = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
    if (day === 0) return "hoje " + hm;
    if (day === 1) return "ontem " + hm;
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + hm;
  }

  // a linha que o Lontrax Map entende ("#1429" = id da zona, funciona em qualquer idioma do jogo)
  const wayLine = (t) => `/way #${t.zona} ${dot(t.x)} ${dot(t.y)} ${t.treinador || ""}`.trim();

  function treino(p, c) {
    const t = p.proximoTreino;
    if (!t) return p.noLimite ? `<div class="pf-note ok">Já está no último nível. Parabéns!</div>` : "";
    const grau = t.nomeGrau || GRAU[t.grau] || "o próximo nível";
    const falta = [];
    if (n(t.apartir) > n(p.nivel)) falta.push(`${n(t.apartir) - n(p.nivel)} pontos (precisa de ${n(t.apartir)})`);
    if (n(t.nivelPersonagem) > n(c.nivel)) falta.push(`chegar no nível ${n(t.nivelPersonagem)} de personagem`);
    let quem = "";
    if (t.como === "treinador" || (!t.como && t.treinador)) {
      quem = t.treinador ? ` com <b>${esc(t.treinador)}</b>` : " com um treinador";
      if (t.zona) quem += ` <span class="pf-where">(${esc(zona(t.zona))}${t.x || t.y ? `, ${fmt(t.x)} ${fmt(t.y)}` : ""})</span>`;
    } else if (COMO[t.como]) quem = ` — ${COMO[t.como]}`;
    const way = t.zona && (t.x || t.y)
      ? `<button type="button" class="btn ghost pf-way" data-way="${esc(wayLine(t))}" title="${esc(wayLine(t))}">Copiar /way</button>` : "";
    if (precisa(p) && t.pode !== false)
      return `<div class="pf-note go"><span class="pf-badge">no limite</span> Aprender <b>${esc(grau)}</b>${quem} ${way}</div>`;
    if (precisa(p))
      return `<div class="pf-note wait"><span class="pf-badge">no limite</span> Próximo: <b>${esc(grau)}</b>${quem}. Falta: ${esc(falta.join(" e ") || "um pouco mais")} ${way}</div>`;
    return `<div class="pf-note">Próximo: ${esc(grau)}${falta.length ? " · falta " + esc(falta.join(" e ")) : ""}</div>`;
  }

  function profRow(p, c) {
    const max = Math.max(1, n(p.maximo));
    const pct = Math.min(100, Math.round((n(p.nivel) / max) * 100));
    const grau = GRAU[p.grau] || "";
    return `<li class="pf-prof${precisa(p) ? " cap" : ""}${p.principal === false ? " sec" : ""}">
      <div class="pf-prof-head">
        <span class="pf-ic" aria-hidden="true">${profIcon(p)}</span>
        <span class="pf-name">${esc(profName(p))}</span>
        <span class="pf-grau">${esc(grau)}</span>
        <span class="pf-num">${n(p.nivel)} / ${n(p.maximo)}</span>
      </div>
      <div class="pf-bar"><div style="width:${pct}%"></div></div>
      ${treino(p, c)}
    </li>`;
  }

  function card(c) {
    const profs = arr(c.profissoes).slice().sort((a, b) =>
      (b.principal !== false) - (a.principal !== false) || precisa(b) - precisa(a) || n(b.nivel) - n(a.nivel));
    const principais = profs.filter((p) => p.principal !== false).length;
    const cls = CLASS_COLOR[c.classe] ? c.classe : "";
    const fac = c.faccao === "A" ? "Aliança" : c.faccao === "H" ? "Horda" : "";
    const sub = [c.nivel ? "nível " + c.nivel : "", CLASS_PT[cls] || "", fac].filter(Boolean).join(" · ");
    return `<article class="pf-card" style="--cls:${CLASS_COLOR[cls] || "#d9b45a"}">
      <header class="pf-head">
        ${cls ? `<img class="kl-cls" alt="${esc(CLASS_PT[cls])}" src="classe-${cls}.png">` : ""}
        <div><div class="pf-char">${esc(fullName(c))}</div><div class="pf-sub">${esc(sub)}</div></div>
        ${profs.some(precisa) ? `<span class="pf-alert" title="Tem profissão no limite">!</span>` : ""}
      </header>
      ${profs.length ? `<ul class="pf-list">${profs.map((p) => profRow(p, c)).join("")}</ul>` : `<p class="pf-note">Nenhuma profissão aprendida ainda.</p>`}
      ${principais < 2 ? `<div class="pf-note more">Pode aprender mais ${principais === 0 ? "duas profissões principais" : "uma profissão principal"}.</div>` : ""}
      <footer class="pf-age">Dados de ${esc(when(c.atualizado) || "?")}</footer>
    </article>`;
  }

  function render() {
    if (!data) return;
    const empty = $("pf-empty");
    let chars = arr(data.chars).slice().sort((a, b) => n(b.atualizado) - n(a.atualizado));
    const total = chars.length, capped = chars.filter((c) => arr(c.profissoes).some(precisa)).length;
    if (filter === "limite") chars = chars.filter((c) => arr(c.profissoes).some(precisa));
    $("pf-summary").innerHTML = total
      ? `${total} ${total === 1 ? "personagem" : "personagens"}${capped ? ` · <b class="pf-red">${capped} ${capped === 1 ? "precisa" : "precisam"} treinar</b>` : " · tudo em dia"}`
      : "";
    $("pf-when").textContent = data.atualizado ? `O jogo salvou estes dados em ${data.atualizado}. Eles mudam quando você sai do jogo ou dá /reload.` : "";
    if (!total) {
      empty.hidden = false;
      empty.innerHTML = data.addon !== "ok"
        ? `Esta aba mostra as profissões dos seus personagens.<br>Instale o <b>Lontrax Job</b> na aba Addons e entre no jogo.`
        : `O Lontrax Job está instalado, mas o jogo ainda não salvou nada.<br>Entre com um personagem e dê <b>/reload</b> (ou saia do jogo).`;
      $("pf-grid").innerHTML = "";
      return;
    }
    empty.hidden = !!chars.length;
    if (!chars.length) empty.innerHTML = "Nenhum personagem precisa treinar agora.";
    $("pf-grid").innerHTML = chars.map(card).join("");
  }

  $("pf-grid").addEventListener("click", (e) => {
    const b = e.target.closest(".pf-way");
    if (!b) return;
    if (host) send("copy", { text: b.dataset.way });
    else navigator.clipboard && navigator.clipboard.writeText(b.dataset.way).catch(() => {});
    b.textContent = "Copiado! Cole no chat do jogo";
    b.classList.add("done");
    setTimeout(() => { b.textContent = "Copiar /way"; b.classList.remove("done"); }, 2500);
  });
  function setFilter(f) {
    filter = f;
    LS("lontrax.pf.filter", f);
    document.querySelectorAll("#pf-filter button").forEach((b) => b.classList.toggle("on", b.dataset.f === f));
    render();
  }
  document.querySelectorAll("#pf-filter button").forEach((b) => b.addEventListener("click", () => setFilter(b.dataset.f)));
  setFilter(filter);

  function onTab(name) {
    clearInterval(timer);
    if (name !== "profs") return;
    send("profs");
    timer = setInterval(() => { if (!document.hidden) send("profs"); }, 60000);
  }
  document.addEventListener("lontrax-tab", (e) => onTab(e.detail));
  if (!$("tab-profs").hidden) onTab("profs");

  host && host.addEventListener("message", (ev) => {
    const m = window.lontraxLimpa(ev.data);
    if (!m || m.type !== "profs") return;
    data = m;
    render();
  });

  // Prévia no navegador (sem o app): dados de exemplo no formato do contrato
  if (!host) {
    const now = Math.floor(Date.now() / 1000);
    data = {
      addon: "ok", achou: true, atualizado: "29/11 21:40", zonas: {},
      chars: [
        { chave: "Miranajanela-Lontrax", nome: "Miranajanela", sobrenome: "Lontrax", classe: "ROGUE", faccao: "A", nivel: 23, atualizado: now - 600,
          profissoes: [
            { id: 171, nome: "Alchemy", nivel: 75, maximo: 75, principal: true, grau: 1, noLimite: true,
              proximoTreino: { grau: 2, nomeGrau: "Oficial", apartir: 50, nivelPersonagem: 10, pode: true, como: "treinador", npc: 1215, treinador: "Alchemist Mallory", zona: 1429, x: 39.8, y: 48.3, item: 0 } },
            { id: 182, nome: "Herbalism", nivel: 61, maximo: 150, principal: true, grau: 2, noLimite: false,
              proximoTreino: { grau: 3, nomeGrau: "Perito", apartir: 125, nivelPersonagem: 20, pode: false, como: "treinador", npc: 5566, treinador: "Tannysa", zona: 1453, x: 44.8, y: 77, item: 0 } },
            { id: 185, nome: "Cooking", nivel: 150, maximo: 150, principal: false, grau: 2, noLimite: true,
              proximoTreino: { grau: 3, nomeGrau: "Perito", apartir: 125, nivelPersonagem: 0, pode: true, como: "livro", npc: 0, treinador: "", zona: 0, x: 0, y: 0, item: 16072 } },
          ] },
        { chave: "Brasa-Lontrax", nome: "Brasa", sobrenome: "Lontrax", classe: "MAGE", faccao: "A", nivel: 8, atualizado: now - 86400 * 3,
          profissoes: [{ id: 197, nome: "Tailoring", nivel: 40, maximo: 75, principal: true, grau: 1, noLimite: false,
            proximoTreino: { grau: 2, nomeGrau: "Oficial", apartir: 50, nivelPersonagem: 10, pode: false, como: "treinador", treinador: "Sellandus", zona: 1453, x: 43.2, y: 73.6 } }] },
      ],
    };
    document.addEventListener("lontrax-tab", () => render());
    render();
  }
})();
