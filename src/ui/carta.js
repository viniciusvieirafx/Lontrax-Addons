// New Year letter: each person sees it once, when the app is in front (until ATE). The footer link opens it again.
(() => {
  "use strict";
  const KEY = "lontrax.carta.2027", ATE = new Date(2027, 1, 1);
  const calmo = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const vista = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
  const marca = () => { try { localStorage.setItem(KEY, "1"); } catch { } };
  const HTML = `<button class="fecha" type="button" aria-label="Fechar a carta" title="Fechar">×</button>
<canvas class="ct-ceu" aria-hidden="true"></canvas>
<div class="cena">
  <button class="env" type="button" aria-label="Abrir a carta">
    <i class="fundo"></i><i class="folha"></i><i class="bolso"></i><i class="aba"></i>
    <span class="lacre"><img src="brasao.png" alt=""></span>
  </button>
  <p class="dica">Toque para abrir a carta</p>
</div>
<main>
  <div class="lontra" aria-hidden="true"><span></span></div>
  <div class="papel">
    <h1 aria-label="Feliz Ano Novo, Lontrax!"></h1>
    <div class="msg">
      <p>Galera, 2027 chegou!</p>
      <p>Que este ano traga saúde, muita risada no Discord, drop bom e grupo que não some no meio da dungeon. E que venham <b>muitas atualizações</b>!</p>
      <p>Obrigado por jogar, testar e avisar quando algo quebra. Olha só o que já chegou:</p>
    </div>
    <h2>Notas da atualização</h2>
    <p class="versao">As últimas novidades do Lontrax Addons</p>
    <ul class="notas">
      <li><span class="ic">🔎</span><div><h3>Busca que acha tudo</h3>Procure qualquer material no Mercado, como o Runecloth, e veja preço, gráfico e as receitas que usam.</div></li>
      <li><span class="ic">💰</span><div><h3>Hora certa de comprar</h3>O app avisa se o material está caro, barato ou no preço normal.</div></li>
      <li><span class="ic">⭐</span><div><h3>Lista de desejos</h3>Escolha até 10 itens e o seu preço. Quando chegar lá, você recebe um aviso.</div></li>
      <li><span class="ic">🎒</span><div><h3>Itens como no jogo</h3>Ícones com a cor da qualidade e os detalhes do item ao passar o mouse.</div></li>
      <li><span class="ic">🔨</span><div><h3>Aba Profissões</h3>Mostra quem chegou no limite e copia o caminho até o treinador.</div></li>
      <li><span class="ic">🛡️</span><div><h3>Tanque, Curador ou Dano</h3>Marque a função de cada personagem na aba Amigos e monte o grupo mais rápido.</div></li>
      <li><span class="ic">⚔️</span><div><h3>Kills durante o jogo</h3>A aba se atualiza sozinha a cada 5 minutos, sem /reload.</div></li>
      <li><span class="ic">🔒</span><div><h3>Mais segurança</h3>O app confere melhor cada addon antes de instalar.</div></li>
    </ul>
    <p class="fim">E isso foi só o aquecimento. Nos vemos em Azeroth!</p>
    <p class="ass">Feliz 2027! Pela Aliança!</p>
    <div class="botoes"><button class="volta" type="button">Voltar para o app</button><button class="fogo" type="button">Soltar fogos</button></div>
  </div>
</main>`;

  function mostra() {
    if (document.querySelector(".carta-ov")) return;
    const ov = document.createElement("div");
    ov.className = "carta-ov fechada";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Carta de Ano Novo");
    ov.innerHTML = HTML;
    document.body.appendChild(ov);
    const q = (s) => ov.querySelector(s);
    requestAnimationFrame(() => ov.classList.add("on"));
    let n = 0;
    "Feliz Ano Novo, Lontrax!".split(" ").forEach((p, k) => {
      if (k) q("h1").append(" ");
      const w = document.createElement("span"); w.style.whiteSpace = "nowrap"; w.ariaHidden = "true";
      for (const c of p) { const b = document.createElement("b"); b.textContent = c; b.style.setProperty("--i", n++); w.append(b); }
      q("h1").append(w);
    });
    // fireworks, stars and confetti
    const cv = q(".ct-ceu"), g = cv.getContext("2d"), cores = ["#f4dc98", "#ff6f7d", "#7fc4ff", "#b78cff", "#8fe6a2", "#fff"];
    let W, H, fog = [], ps = [], conf = [], prox = 0, aberta = false, ant = performance.now();
    const r = (a, b) => a + Math.random() * (b - a), cor = () => cores[Math.random() * cores.length | 0];
    const est = Array.from({ length: 90 }, () => [Math.random(), Math.random() * .8, r(.6, 1.8), r(0, 6)]);
    const mede = () => { const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); };
    mede(); addEventListener("resize", mede);
    const solta = (x) => fog.push({ x: x ?? r(.06, .94) * W, y: H, alvo: r(.08, .42) * H, c: cor() });
    const explode = (f) => { const q = 70, anel = Math.random() < .35; for (let i = 0; i < q; i++) { const a = i / q * 6.283, v = r(130, 230) * (anel ? 1 : Math.sqrt(Math.random())); ps.push({ x: f.x, y: f.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, d: r(.9, 1.7), c: Math.random() < .2 ? "#fff" : f.c }); } };
    const confete = () => { for (let i = 0; i < 130; i++) conf.push({ x: W / 2, y: H * .45, vx: r(-520, 520), vy: r(-780, -160), a: r(0, 6), va: r(-9, 9), c: cor(), s: r(6, 12) }); };
    function quadro(t) {
      const dt = Math.min(.05, (t - ant) / 1000); ant = t;
      g.clearRect(0, 0, W, H);
      for (const e of est) { g.globalAlpha = .35 + .35 * Math.sin(t / 700 + e[3]); g.fillStyle = "#fff"; g.fillRect(e[0] * W, e[1] * H, e[2], e[2]); }
      if (aberta && t > prox) { solta(); if (Math.random() < .5) solta(); prox = t + r(700, 1700); }
      fog = fog.filter((f) => { f.y -= Math.max(170, (f.y - f.alvo) * 2.6) * dt; g.globalAlpha = 1; g.fillStyle = f.c; g.fillRect(f.x - 1.5, f.y, 3, 16); if (f.y > f.alvo) return true; explode(f); return false; });
      ps = ps.filter((p) => { p.t += dt; if (p.t > p.d) return false; const k = Math.pow(.3, dt); p.vx *= k; p.vy = p.vy * k + 70 * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = 1 - p.t / p.d; g.fillStyle = p.c; g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); return true; });
      conf = conf.filter((p) => { p.vy += 620 * dt; p.vx *= Math.pow(.5, dt); p.vy = Math.min(p.vy, 210); p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt; if (p.y > H + 20) return false; g.save(); g.globalAlpha = 1; g.translate(p.x, p.y); g.rotate(p.a); g.scale(1, Math.cos(p.a * 1.7)); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); return true; });
      g.globalAlpha = 1;
      if (!calmo && ov.isConnected) requestAnimationFrame(quadro);
    }
    requestAnimationFrame(quadro);
    const abre = () => {
      if (aberta) return;
      aberta = true; marca(); ov.classList.replace("fechada", "aberta");
      if (!calmo) setTimeout(confete, 950);
      const o = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("v"); o.unobserve(e.target); } }), { threshold: .25 });
      setTimeout(() => ov.querySelectorAll(".notas li").forEach((x) => o.observe(x)), 1500);
    };
    q(".env").addEventListener("click", abre);
    q(".fogo").addEventListener("click", () => { if (calmo) return; for (let i = 0; i < 7; i++) setTimeout(solta, i * 130); confete(); });
    const fecha = () => {
      marca();
      removeEventListener("resize", mede);
      document.removeEventListener("keydown", tecla);
      ov.classList.remove("on");
      setTimeout(() => ov.remove(), 350);
    };
    const tecla = (e) => { if (e.key === "Escape") fecha(); };
    document.addEventListener("keydown", tecla);
    q(".fecha").addEventListener("click", fecha);
    q(".volta").addEventListener("click", fecha);
    q(".env").focus({ preventScroll: true });
  }

  function link() {
    if (document.getElementById("ct-link")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "ct-link"; b.className = "ct-link"; b.textContent = "Carta de Ano Novo";
    b.addEventListener("click", mostra);
    document.querySelector(".foot .opts").prepend(b);
  }

  // Waits for the main screen, in front, with no other announcement open.
  const t = setInterval(() => {
    if (new Date() >= ATE) { clearInterval(t); const b = document.getElementById("ct-link"); if (b) b.remove(); return; }
    const main = document.getElementById("view-main"), m = window.lontraxMascote;
    if (!main || main.hidden) return;
    link();
    if (vista() || document.hidden || !document.hasFocus() || document.querySelector(".ch-ov, .carta-ov") || (m && m.ocupada())) return;
    mostra();
  }, 1500);
})();
