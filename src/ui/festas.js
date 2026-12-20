// Holiday parties and the New Year theme (natal.js owns the season up to Dec 25 and the "Enfeites" switch).
// Dec 24 and 25: a full-screen Christmas party, once a day (click the countdown to see it again).
// From Dec 26 to Jan 6: the whole app changes to New Year. Dec 31 23:59:50: live countdown. Jan 1-2: fireworks party.
(() => {
  "use strict";
  const N = window.lontraxNatal;
  if (!N) return;
  const $ = (id) => document.getElementById(id);
  const { el, get, put, agora, relogio, desligado, temporada } = N;
  const M = () => window.lontraxMascote;
  const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const parado = () => document.hidden || document.body.classList.contains("paused");
  const visto = (T, k) => "lontrax.natal." + T.ano + "." + k;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const nome = () => (M() && M().login()) || "";
  const digitos = (n) => `<span class="fs-digitos" role="img" aria-label="${n}">` + String(n).split("").map((c, i) => `<i style="--n:${c};--i:${i}"></i>`).join("") + "</span>";

  // ---------- fireworks on a canvas (30 fps, stops by itself when there is nothing to draw) ----------
  const CORES = ["#ffe9a8", "#e2ba50", "#b086f4", "#ff8fb0", "#8fd0ff", "#ffffff"];
  function fogos(cv, forca) {
    const ps = [], foguetes = [];
    let timer = null, ultimo = 0;
    function solta(x, y) {
      const W = cv.clientWidth, H = cv.clientHeight;
      if (!W || !H) return;
      foguetes.push({ x: x ?? rnd(0.1, 0.9) * W, y: H + 5, alvo: y ?? rnd(0.12, 0.45) * H, cor: CORES[Math.floor(Math.random() * CORES.length)] });
      if (!timer) { ultimo = performance.now(); timer = setInterval(quadro, 33); }
    }
    function explode(f) {
      const n = Math.round(46 * forca), v = rnd(90, 170) * (0.6 + forca * 0.4), anel = Math.random() < 0.3;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.1, r = anel ? v : v * Math.sqrt(Math.random());
        ps.push({ x: f.x, y: f.y, vx: Math.cos(a) * r, vy: Math.sin(a) * r, t: 0, dur: rnd(0.9, 1.7), cor: Math.random() < 0.2 ? "#fff" : f.cor });
      }
    }
    function quadro() {
      if (!cv.isConnected) { clearInterval(timer); timer = null; return; }
      if (parado()) { ultimo = performance.now(); return; }
      const now = performance.now(), dt = Math.min(0.08, (now - ultimo) / 1000);
      ultimo = now;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext("2d");
      g.globalAlpha = 1;
      g.clearRect(0, 0, W, H);
      for (let i = foguetes.length - 1; i >= 0; i--) {
        const f = foguetes[i];
        f.y -= Math.max(160, (f.y - f.alvo) * 2.4) * dt;
        g.globalAlpha = 0.9;
        g.fillStyle = "#ffe9a8";
        g.fillRect(f.x - 1.5, f.y, 3, 14);
        if (f.y <= f.alvo) { foguetes.splice(i, 1); explode(f); }
      }
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.t += dt;
        if (p.t >= p.dur) { ps.splice(i, 1); continue; }
        const freio = Math.pow(0.28, dt);
        p.vx *= freio;
        p.vy = p.vy * freio + 70 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = 1 - p.t / p.dur;
        g.fillStyle = p.cor;
        g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
      }
      if (!ps.length && !foguetes.length) { g.clearRect(0, 0, W, H); clearInterval(timer); timer = null; }
    }
    return { solta };
  }

  function chuva(pai, n, cls) {
    for (let i = 0; i < n; i++) {
      const b = el("b", cls);
      b.style.left = rnd(0, 100).toFixed(1) + "%";
      b.style.setProperty("--x", rnd(-60, 60).toFixed(0) + "px");
      b.style.setProperty("--t", rnd(5, 11).toFixed(1) + "s");
      b.style.setProperty("--d", (-rnd(0, 11)).toFixed(1) + "s");
      b.style.setProperty("--c", CORES[i % CORES.length]);
      b.style.setProperty("--s", rnd(3, 8).toFixed(0) + "px");
      pai.appendChild(b);
    }
  }

  // ---------- full-screen scene (both parties) ----------
  let cena = null;
  function abreCena(cls, html, botao, rotulo) {
    if (cena) cena.fecha();
    const foco = document.activeElement;
    const ov = el("div", "fs-ov " + cls, html + `<button type="button" class="btn gold fs-ok">${botao}</button>`);
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", rotulo);
    document.body.appendChild(ov);
    const ok = ov.querySelector(".fs-ok");
    const timers = [];
    const tecla = (e) => {
      if (e.key === "Escape") fecha();
      else if (e.key === "Tab") {
        const f = [...ov.querySelectorAll("button:not([disabled])")];
        const i = f.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1);
        e.preventDefault();
        f[(i + f.length) % f.length].focus();
      }
    };
    function fecha() {
      if (!cena || cena.ov !== ov) return;
      cena = null;
      document.removeEventListener("keydown", tecla);
      timers.forEach(clearInterval);
      ov.classList.add("sai");
      setTimeout(() => ov.remove(), 500);
      if (foco && foco.isConnected && foco.focus) foco.focus({ preventScroll: true });
    }
    document.addEventListener("keydown", tecla);
    ok.addEventListener("click", fecha);
    setTimeout(() => ok.focus({ preventScroll: true }), 300);
    cena = { ov, fecha, cada: (ms, f) => timers.push(setInterval(() => { if (!parado()) f(); }, ms)) };
    return cena;
  }

  // ---------- Dec 24 / 25 ----------
  const LOOT = [
    ["Abraço da Lontrinha", "epico", "Aquece até no inverno de Dun Morogh."],
    ["Rabanada Lendária", "lendario", "+100 de Vigor. Não divide com ninguém."],
    ["Meia do Murloc", "raro", "Só veio um pé. Mrglglgl!"],
    ["Pernil da Guilda", "epico", "Alimenta uma raide de 40."],
    ["Sorte no Próximo Loot", "lendario", "Desta vez o dado rola 100!"],
  ];
  function natal() {
    const vespera = agora().getDate() === 24;
    const quem = nome();
    const c = abreCena("fs-natal",
      `<div class="fs-ceu"><div class="fs-lua"></div><div class="fs-estrelas"></div><div class="fs-treno"></div></div>
       <div class="fs-neve"></div>
       <div class="fs-texto">
         <div class="fs-sobre">${vespera ? "Hoje é noite de Natal" : "Hoje é Natal"}</div>
         <h2 class="fs-tit">Feliz Natal${quem ? "," : "!"}${quem ? ` <span>${esc(quem)}!</span>` : ""}</h2>
         <p class="fs-msg">${vespera
           ? "Que a sua ceia seja farta, a família esteja por perto e o seu saque seja lendário."
           : "Obrigado por jogar com a gente este ano. Muita paz, saúde e aventuras em Azeroth!"}</p>
         <p class="fs-dica">Tem 5 presentes na neve. Clique para abrir!</p>
       </div>
       <div class="fs-chao">
         <div class="fs-boneco"></div>
         <div class="fs-roda esq"><i class="fs-lontra natal"></i><i class="fs-lontra natal"></i></div>
         <div class="fs-arvore"><div class="fs-topo"></div><div class="fs-bolas"></div></div>
         <div class="fs-roda dir"><i class="fs-lontra natal"></i><i class="fs-lontra natal"></i></div>
         <div class="fs-presentes"></div>
       </div>`, "Feliz Natal!", "Festa de Natal");
    const ov = c.ov;
    chuva(ov.querySelector(".fs-neve"), 70, "");
    const est = ov.querySelector(".fs-estrelas");
    for (let i = 0; i < 46; i++) { const s = el("i"); s.style.cssText = `left:${rnd(0, 100).toFixed(1)}%;top:${rnd(0, 62).toFixed(1)}%;--d:${(-rnd(0, 4)).toFixed(1)}s`; est.appendChild(s); }
    // bulbs light up one by one, then the star
    const bolas = ov.querySelector(".fs-bolas");
    [[50, 24], [42, 34], [57, 37], [35, 48], [50, 46], [64, 50], [30, 63], [45, 60], [58, 63], [71, 65], [38, 74], [53, 75], [66, 77]].forEach(([x, y], i) => {
      const b = el("i");
      b.style.cssText = `left:${x}%;top:${y}%;--c:${["#ff5a5f", "#ffd75e", "#5f9cf0", "#d77bff"][i % 4]};--i:${i}`;
      bolas.appendChild(b);
    });
    const pres = ov.querySelector(".fs-presentes"), dica = ov.querySelector(".fs-dica");
    let faltam = LOOT.length;
    LOOT.forEach(([item, cor, frase], i) => {
      const b = el("button", "fs-presente", '<span class="corpo"></span><span class="tampa"></span>');
      b.type = "button";
      b.setAttribute("aria-label", "Abrir presente " + (i + 1));
      b.style.setProperty("--i", i);
      b.addEventListener("click", () => {
        if (b.disabled) return;
        b.disabled = true;
        b.classList.add("aberto");
        const r = b.getBoundingClientRect();
        N.faiscas(r.left + r.width / 2, r.top + 10, 16, 1.3);
        ov.querySelectorAll(".fs-loot").forEach((x) => x.remove());
        const l = el("div", "fs-loot " + cor, `<small>Você recebeu:</small><b>[${item}]</b><span>${frase}</span>`);
        l.setAttribute("role", "status");
        ov.querySelector(".fs-texto").appendChild(l);
        dica.textContent = --faltam > 0 ? (faltam === 1 ? "Falta 1 presente!" : `Faltam ${faltam} presentes!`) : "Você abriu todos! Boas festas da Lontrax.";
        if (document.activeElement === b || document.activeElement === document.body) ov.querySelector(".fs-ok").focus({ preventScroll: true });
      });
      pres.appendChild(b);
    });
    return c;
  }

  // ---------- New Year party ----------
  function virada() {
    const T = temporada(agora()), quem = nome();
    const c = abreCena("fs-ano",
      `<canvas class="fs-fogos"></canvas><div class="fs-confete"></div>
       <div class="fs-texto">
         <div class="fs-sobre">Feliz Ano Novo${quem ? ", " + esc(quem) : ""}!</div>
         ${digitos(T.ano + 1)}
         <p class="fs-msg">Que venha um ano cheio de amigos, masmorras limpas e saques dourados. Pela Aliança!</p>
         <p class="fs-dica">Clique no céu para soltar fogos!</p>
       </div>
       <div class="fs-chao"><div class="fs-roda meio"><i class="fs-garrafa"></i><i class="fs-lontra ano"></i><i class="fs-lontra ano"></i><i class="fs-tacas"></i><i class="fs-lontra ano"></i><i class="fs-lontra ano"></i><i class="fs-garrafa"></i></div></div>`,
      `Que venha ${T.ano + 1}!`, "Festa de Ano Novo");
    chuva(c.ov.querySelector(".fs-confete"), 60, "");
    if (!calmo()) {
      const f = fogos(c.ov.querySelector("canvas"), 1.25);
      for (let i = 0; i < 4; i++) setTimeout(() => f.solta(), 200 + i * 320);
      c.cada(900, () => f.solta());
      c.ov.addEventListener("click", (e) => { if (!e.target.closest("button")) f.solta(e.clientX, e.clientY); });
    } else c.ov.querySelector(".fs-dica").remove();
    return c;
  }

  // ---------- Dec 31, last ten seconds ----------
  function contagem(T) {
    const falta = Math.ceil((T.anoNovo - agora()) / 1000);
    let w = document.querySelector(".fs-dez");
    if (falta < 1 || falta > 10 || parado()) { if (w) w.remove(); return; }
    if (!w) { w = el("div", "fs-dez"); w.setAttribute("aria-hidden", "true"); document.body.appendChild(w); }
    if (w.dataset.n !== String(falta)) { w.dataset.n = falta; w.innerHTML = digitos(falta); }
  }

  // ---------- the New Year theme ----------
  let montado = false, ceu = null, proximoFogo = 0;
  function conta(T) {
    const d = agora();
    let c = $("ano-conta");
    if (!c) {
      c = el("button", "ano-conta ano-el", '<span class="ac-ic"></span><span class="ac-txt"><span class="ac-tit"></span><span class="ac-num"></span></span>');
      c.id = "ano-conta";
      c.type = "button";
      const brand = document.querySelector("#view-main .brand");
      brand.parentNode.insertBefore(c, brand.nextSibling);
      c.addEventListener("click", () => {
        const X = temporada(agora()), m = M();
        if (agora() >= X.anoNovo) return void virada();
        if (!m) return;
        const n = N.diasPara(agora(), X.anoNovo);
        m.segura(2600);
        m.fala("comemorando", n === 1 ? "É hoje à noite! Já separei as 12 uvas!" : `Faltam ${n} dias para ${X.ano + 1}!`, 2600);
        setTimeout(() => m.solta(), 2700);
        if (ceu && !calmo()) ceu.solta();
      });
    }
    const antes = d < T.anoNovo;
    c.title = antes ? "Contagem para o Ano Novo" : "Ver a festa de novo";
    c.querySelector(".ac-tit").textContent = antes ? `${T.ano + 1} chega em` : "Boas festas";
    const num = antes ? relogio(T.anoNovo - d) : `Feliz ${T.ano + 1}!`;
    const n = c.querySelector(".ac-num");
    if (n.innerHTML !== num) n.innerHTML = num;
  }
  function monta(T) {
    document.body.classList.add("ano");
    const põe = (pai, cls, html, antes) => { if (!pai || pai.querySelector("." + cls.split(" ")[0])) return; const w = el("div", cls + " ano-el", html); pai.insertBefore(w, antes || null); return w; };
    const sky = document.querySelector(".sky");
    const cv = el("canvas", "ano-fogos ano-el");
    sky.appendChild(cv);
    ceu = fogos(cv, 0.8);
    proximoFogo = Date.now() + 1500;
    põe(document.querySelector("#view-main .top"), "ano-bandeiras", "<i></i>".repeat(40));
    const brasao = document.querySelector("#view-main .crest-wrap.sm");
    põe(brasao, "ano-relogio", "", brasao.firstChild);
    // only on Addons: in the other tabs it would cover the numbers of the tables
    põe($("tab-addons"), "ano-canto", `<div class="ano-baloes">${digitos(T.ano + 1)}</div><div class="ano-garrafa"></div><div class="ano-tacas"></div>`);
    conta(T);
    montado = true;
  }
  function desmonta() {
    document.querySelectorAll(".ano-el, .ano-cortina, .fs-dez").forEach((x) => x.remove());
    document.body.classList.remove("ano");
    if (cena && cena.ov.classList.contains("fs-ano")) cena.fecha();
    ceu = null;
    montado = false;
  }
  // The Mercado bar exists only after the Mercado opens.
  function uvas() {
    const bar = document.querySelector("#ah-main .ah-bar");
    if (bar && !bar.querySelector(".ano-uvas")) { const u = el("span", "ano-uvas ano-el"); u.title = "12 uvas para dar sorte"; bar.insertBefore(u, bar.firstChild); }
  }
  // First open after Christmas: the otter runs across the window and the new decoration shows up behind her.
  let trocando = false;
  function troca(T) {
    trocando = true;
    put(visto(T, "troca"), "1");
    const m = M();
    const fim = () => {
      trocando = false;
      m.segura(4600);
      m.fala("comemorando", `Guardei o Natal e enfeitei tudo para ${T.ano + 1}! Gostou?`, 4600);
      setTimeout(() => m.solta(), 4700);
    };
    if (calmo()) { monta(T); fim(); return; }
    const w = el("div", "ano-cortina", '<div class="faixa"></div><i class="fs-lontra ano corre"></i>');
    document.body.appendChild(w);
    setTimeout(() => { if (!desligado()) monta(T); }, 1150);
    setTimeout(() => { w.remove(); fim(); }, 2400);
  }

  function tick() {
    const d = agora(), T = temporada(d), main = $("view-main");
    const dias = !desligado() && main && !main.hidden;
    const vale = dias && d >= T.posNatal && d < T.fim;
    if (cena && cena.ov.classList.contains("fs-natal") && (!dias || d >= T.posNatal)) cena.fecha();
    if (!vale) { if (montado) desmonta(); return; }
    if (trocando) return;
    if (!montado) {
      if (get(visto(T, "troca")) === "1") monta(T);
      else if (N.pronto() && !cena) return troca(T);
      else return;
    }
    conta(T);
    uvas();
    contagem(T);
    if (!parado() && !cena && !calmo() && Date.now() > proximoFogo) {
      proximoFogo = Date.now() + rnd(7000, 15000);
      ceu.solta();
      if (Math.random() < 0.5) setTimeout(() => ceu && ceu.solta(), 450);
    }
    // the party: at once for whoever watched the countdown, otherwise when the person shows up
    if (d >= T.anoNovo && N.diasPara(d, T.anoNovo) > -2 && get(visto(T, "anonovo")) !== "1" && !cena) {
      const naHora = d - T.anoNovo < 3000 && !parado() && N.livre();
      if (naHora || N.pronto()) { put(visto(T, "anonovo"), "1"); virada(); }
    }
  }
  setInterval(tick, 1000);
  tick();

  window.lontraxFestas = { natal, virada, aberta: () => !!cena || trocando };
})();
