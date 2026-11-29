// "Chegou addon novo!": when the catalog has an addon with "lancado" (yyyy-mm-dd) in the last DIAS days,
// each person sees, once, a big announcement with the addon's banner. Seen ids stay in localStorage.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const host = window.chrome && window.chrome.webview;
  const send = (cmd, extra = {}) => host && host.postMessage({ cmd, ...extra });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const DIAS = 14;
  const KEY = "lontrax.chegou";
  const seen = new Set(read());
  let fila = [];       // ids waiting to be shown
  let aberto = null;   // id on screen
  let items = [];
  let espera = null;

  function read() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } }
  function marca(id) { seen.add(id); try { localStorage.setItem(KEY, JSON.stringify([...seen])); } catch { } }

  function recente(it) {
    if (!it.lancado) return false;
    const d = new Date(it.lancado + "T12:00:00");
    if (isNaN(d)) return false;
    const dias = (Date.now() - d.getTime()) / 86400000;
    return dias >= -1 && dias <= DIAS;
  }

  // Called by app.js with every new list of addons.
  window.lontraxChegou = (list) => {
    items = list || [];
    items.filter((it) => recente(it) && !seen.has(it.id) && it.status !== "erro")
      .sort((a, b) => String(b.lancado).localeCompare(String(a.lancado)))
      .forEach((it) => { if (!fila.includes(it.id) && aberto !== it.id) fila.push(it.id); });
    tenta();
  };

  function tenta() {
    if (aberto) return;
    if (!fila.length) return tentaBanners();
    const main = $("view-main");
    const m = window.lontraxMascote;
    if (!main || main.hidden || (m && m.ocupada())) { clearTimeout(espera); espera = setTimeout(tenta, 4000); return; }
    const it = items.find((x) => x.id === fila[0]);
    if (!it) { fila.shift(); return tenta(); }
    // The banner comes a moment after the list: wait for it (up to 15 s), then show anyway.
    if (it.temBanner && !it.banner && !it._esperou) {
      it._esperou = true;
      clearTimeout(espera);
      espera = setTimeout(() => { const x = items.find((y) => y.id === it.id); if (x) x._esperou = true; tenta(); }, 15000);
      return;
    }
    fila.shift();
    abre(it);
  }

  function abre(it) {
    aberto = it.id;
    const total = fila.length + 1;
    const ov = document.createElement("div");
    ov.className = "ch-ov";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Addon novo: " + (it.nome || ""));
    const faiscas = Array.from({ length: 34 }, (_, i) => {
      const a = (i / 34) * Math.PI * 2 + Math.random() * 0.3, r = 220 + Math.random() * 260;
      return `<i style="--x:${Math.cos(a) * r}px;--y:${Math.sin(a) * r * 0.7}px;--d:${(Math.random() * 0.5).toFixed(2)}s;--s:${(3 + Math.random() * 5).toFixed(1)}px"></i>`;
    }).join("");
    const instalado = it.status && it.status !== "nao_instalado";
    ov.innerHTML = `
      <div class="ch-raios"></div>
      <div class="ch-faiscas">${faiscas}</div>
      <div class="ch-box">
        <div class="ch-fita">Chegou addon novo!</div>
        <div class="ch-banner${it.banner ? "" : " sem"}">
          <div class="ch-aura"></div>
          ${it.banner ? `<img alt="" src="${esc(it.banner)}">` : `<div class="ch-semimg"><img alt="" src="brasao.png"></div>`}
          <div class="ch-brilho"></div>
        </div>
        <h2 class="ch-nome">${esc(it.nome)}</h2>
        <p class="ch-desc">${esc(it.descricao)}</p>
        <div class="ch-botoes">
          ${instalado
            ? `<button type="button" class="btn gold ch-ok" data-a="ver">Já está instalado ✓</button>`
            : `<button type="button" class="btn gold ch-ok" data-a="instalar">Instalar agora</button>`}
          <button type="button" class="link ch-depois" data-a="depois">${instalado ? "Fechar" : "Depois"}</button>
        </div>
        ${total > 1 ? `<div class="ch-conta">mais ${total - 1} ${total - 1 === 1 ? "novidade" : "novidades"} depois deste</div>` : ""}
      </div>`;
    const img = ov.querySelector(".ch-banner > img");
    if (img) img.onerror = () => { img.remove(); ov.querySelector(".ch-banner").classList.add("sem"); };
    document.body.appendChild(ov);
    requestAnimationFrame(() => ov.classList.add("on"));
    const m = window.lontraxMascote;
    if (m) { m.segura(4000); m.fala("comemorando", "Olha o que chegou: " + (it.nome || "addon novo") + "!", 3800); }
    const fecha = (acao) => {
      marca(it.id);
      document.removeEventListener("keydown", tecla);
      ov.classList.add("sai");
      setTimeout(() => {
        ov.remove();
        aberto = null;
        if (acao === "instalar") send("install", { id: it.id });
        if (acao === "instalar" || acao === "ver") {
          const c = document.querySelector(`.card[data-id="${CSS.escape(it.id)}"]`);
          if (c) { c.scrollIntoView({ behavior: "smooth", block: "center" }); c.classList.add("ch-pisca"); setTimeout(() => c.classList.remove("ch-pisca"), 2600); }
        }
        if (m) m.solta();
        setTimeout(tenta, 900);
      }, 350);
    };
    const tecla = (e) => { if (e.key === "Escape") fecha("depois"); };
    document.addEventListener("keydown", tecla);
    ov.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]");
      if (b) fecha(b.dataset.a);
    });
    setTimeout(() => { const b = ov.querySelector(".ch-ok"); if (b) b.focus(); }, 900);
  }

  // ---------- "Banners novos!": a banner of an existing addon changed in the last DIAS days ----------
  // All of them come in one show: the banners are dealt like cards, then pass one by one in front.
  // Seen = "id@commit of the banner" in localStorage, so a banner changed again shows again.
  const KEY_B = "lontrax.bannersVistos";
  const seenB = new Set(readB());
  function readB() { try { return JSON.parse(localStorage.getItem(KEY_B) || "[]"); } catch { return []; } }
  function marcaB(list) {
    list.forEach((it) => seenB.add(it.id + "@" + it.bannerVer));
    try { localStorage.setItem(KEY_B, JSON.stringify([...seenB])); } catch { }
  }
  function bannerNovo(it) {
    if (!it.banner || !it.bannerVer || !it.bannerData || it.status === "erro") return false;
    if (recente(it)) return false; // a brand-new addon already gets "Chegou addon novo!"
    if (seenB.has(it.id + "@" + it.bannerVer)) return false;
    const dias = (Date.now() - new Date(it.bannerData + "T12:00:00").getTime()) / 86400000;
    return dias >= -1 && dias <= DIAS;
  }
  function tentaBanners() {
    const pend = items.filter(bannerNovo);
    if (!pend.length) return;
    const main = $("view-main");
    const m = window.lontraxMascote;
    if (!main || main.hidden || (m && m.ocupada())) { clearTimeout(espera); espera = setTimeout(tenta, 4000); return; }
    abreBanners(pend.sort((a, b) => String(b.bannerData).localeCompare(String(a.bannerData))));
  }

  function abreBanners(list) {
    aberto = "banners";
    const n = list.length;
    let cur = 0, auto = null, parado = false;
    const ov = document.createElement("div");
    ov.className = "ch-ov bn-ov";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", n > 1 ? "Banners novos" : "Banner novo");
    const faiscas = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2 + Math.random() * 0.3, r = 200 + Math.random() * 260;
      return `<i style="--x:${Math.cos(a) * r}px;--y:${Math.sin(a) * r * 0.7}px;--d:${(0.6 + Math.random() * 0.6).toFixed(2)}s;--s:${(3 + Math.random() * 5).toFixed(1)}px"></i>`;
    }).join("");
    const data = (s) => { const d = new Date(s + "T12:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); };
    ov.innerHTML = `
      <div class="ch-raios"></div>
      <div class="ch-faiscas">${faiscas}</div>
      <div class="ch-box bn-box">
        <div class="ch-fita">${n > 1 ? "Banners novos!" : "Banner novo!"}</div>
        <div class="bn-palco">
          ${list.map((it, i) => `<button type="button" class="bn-slide" data-i="${i}" style="--i:${i};--r:${(Math.random() * 16 - 8).toFixed(1)}deg" aria-label="${esc(it.nome)}">
            <div class="ch-aura"></div><img alt="" src="${esc(it.banner)}"><div class="ch-brilho"></div></button>`).join("")}
          ${n > 1 ? `<button type="button" class="bn-seta esq" data-a="ant" aria-label="Anterior">‹</button><button type="button" class="bn-seta dir" data-a="prox" aria-label="Próximo">›</button>` : ""}
        </div>
        <h2 class="ch-nome bn-nome"></h2>
        <p class="ch-desc bn-desc"></p>
        ${n > 1 ? `<div class="bn-pontos">${list.map((_, i) => `<button type="button" data-i="${i}" aria-label="Banner ${i + 1}"></button>`).join("")}</div>` : ""}
        <div class="ch-botoes"><button type="button" class="btn gold ch-ok" data-a="ok">Que lindo!</button></div>
      </div>`;
    const slides = [...ov.querySelectorAll(".bn-slide")];
    slides.forEach((s) => { const img = s.querySelector("img"); img.onerror = () => { s.classList.add("sem"); }; });
    function mostra(i) {
      cur = (i + n) % n;
      slides.forEach((s, j) => {
        let k = (j - cur + n) % n;
        if (k > n / 2) k -= n; // -1 = left of the front one, 1 = right
        s.dataset.k = Math.max(-2, Math.min(2, k));
        s.classList.toggle("frente", k === 0);
      });
      const it = list[cur];
      const nome = ov.querySelector(".bn-nome"), desc = ov.querySelector(".bn-desc");
      nome.classList.remove("troca"); void nome.offsetWidth; nome.classList.add("troca");
      nome.textContent = it.nome || "";
      desc.textContent = "Banner novo" + (data(it.bannerData) ? " de " + data(it.bannerData) : "") + (n > 1 ? `  ·  ${cur + 1} de ${n}` : "");
      ov.querySelectorAll(".bn-pontos button").forEach((b, j) => b.classList.toggle("on", j === cur));
    }
    function relogio() {
      clearInterval(auto);
      if (n > 1) auto = setInterval(() => { if (!parado && !document.hidden) mostra(cur + 1); }, 4200);
    }
    document.body.appendChild(ov);
    mostra(0);
    requestAnimationFrame(() => ov.classList.add("on"));
    // the cards land one after the other, then the show starts
    setTimeout(() => { ov.classList.add("dado"); relogio(); }, 700 + n * 140);
    const m = window.lontraxMascote;
    if (m) { m.segura(4000); m.fala("comemorando", n > 1 ? "Banners novinhos! Olha que lindos!" : "Banner novinho! Olha que lindo!", 3800); }
    const fecha = () => {
      marcaB(list);
      clearInterval(auto);
      document.removeEventListener("keydown", tecla);
      ov.classList.add("sai");
      setTimeout(() => { ov.remove(); aberto = null; if (m) m.solta(); setTimeout(tenta, 900); }, 350);
    };
    const tecla = (e) => {
      if (e.key === "Escape") fecha();
      else if (e.key === "ArrowRight") { mostra(cur + 1); relogio(); }
      else if (e.key === "ArrowLeft") { mostra(cur - 1); relogio(); }
    };
    document.addEventListener("keydown", tecla);
    const palco = ov.querySelector(".bn-palco");
    palco.addEventListener("mouseenter", () => (parado = true));
    palco.addEventListener("mouseleave", () => (parado = false));
    ov.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]");
      if (a) {
        if (a.dataset.a === "ok") return fecha();
        mostra(cur + (a.dataset.a === "prox" ? 1 : -1));
        return relogio();
      }
      const s = e.target.closest(".bn-slide, .bn-pontos button");
      if (s && Number(s.dataset.i) !== cur) { mostra(Number(s.dataset.i)); relogio(); }
    });
    setTimeout(() => { const b = ov.querySelector(".ch-ok"); if (b) b.focus(); }, 900);
  }

  // Preview in a normal browser: ?chegou shows the announcement again.
  if (!host && /[?&]chegou/.test(location.search)) seen.clear();
  window.lontraxBannersTeste = () => { seenB.clear(); try { localStorage.removeItem(KEY_B); } catch { } tenta(); };
  window.lontraxChegouTeste = (id) => { if (id) { seen.delete(id); } else { seen.clear(); } try { localStorage.removeItem(KEY); } catch { } window.lontraxChegou(items); };
})();
