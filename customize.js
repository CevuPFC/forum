// Glas × Dark Matter: panel "Prilagodi izgled", logo, pozadinske čestice i animacije.
// Običan (ne-modul) skript koji se učitava u <head>, da se podešavanja primene
// pre prvog iscrtavanja i da ekran ne "trepne". Logiku foruma (app.js) ne dira.
// Sva podešavanja se čuvaju samo u ovom pregledaču (localStorage, ključ "glas.dm").
(function () {
  "use strict";

  const KEY = "glas.dm";
  const root = document.documentElement;

  /* ================================================================
     Ponuđene vrednosti
     ================================================================ */

  const ACCENTS = [
    { name: "Dark Matter", rgb: "37 172 232" },
    { name: "Led", rgb: "120 220 255" },
    { name: "Ljubičasta", rgb: "124 92 255" },
    { name: "Roze", rgb: "255 79 163" },
    { name: "Zelena", rgb: "46 214 150" },
    { name: "Žuta", rgb: "250 200 60" },
    { name: "Narandžasta", rgb: "255 145 60" },
    { name: "Crvena", rgb: "240 70 90" },
  ];

  const BGS = {
    darkmatter: { name: "Dark Matter", css: 'url("https://i.imgur.com/7SbtKvw.png")' },
    nebula: {
      name: "Maglina",
      css: "radial-gradient(900px 600px at 75% 15%, rgb(90 60 200 / .55), transparent 60%), radial-gradient(700px 500px at 15% 80%, rgb(20 120 200 / .5), transparent 60%), radial-gradient(500px 400px at 55% 55%, rgb(200 60 150 / .25), transparent 65%), linear-gradient(160deg, #0b0d1a, #05060b)",
    },
    aurora: {
      name: "Aurora",
      css: "radial-gradient(1000px 380px at 30% 8%, rgb(40 220 170 / .45), transparent 60%), radial-gradient(800px 300px at 75% 18%, rgb(60 140 255 / .45), transparent 60%), radial-gradient(600px 300px at 55% 30%, rgb(150 90 255 / .3), transparent 65%), linear-gradient(180deg, #08131a, #04070b 70%)",
    },
    frost: {
      name: "Mraz",
      css: "radial-gradient(800px 500px at 50% -10%, rgb(190 240 255 / .35), transparent 60%), radial-gradient(600px 500px at 100% 100%, rgb(60 140 190 / .45), transparent 60%), linear-gradient(170deg, #1b2733, #0c1118 60%, #080b10)",
    },
    ember: {
      name: "Žar",
      css: "radial-gradient(900px 500px at 80% 110%, rgb(255 90 40 / .45), transparent 60%), radial-gradient(700px 500px at 10% -10%, rgb(170 20 60 / .45), transparent 60%), linear-gradient(170deg, #1a0d10, #0b0608)",
    },
    grid: {
      name: "Mreža",
      css: "linear-gradient(rgb(255 255 255 / .05) 1px, transparent 1px) 0 0 / 40px 40px, linear-gradient(90deg, rgb(255 255 255 / .05) 1px, transparent 1px) 0 0 / 40px 40px, radial-gradient(800px 500px at 50% 0%, rgb(37 172 232 / .3), transparent 60%), linear-gradient(#0a0d12, #06080b)",
    },
    midnight: { name: "Ponoć", css: "linear-gradient(180deg, #101218, #0c0e12)" },
    xmas: { name: "Božić", css: "", season: true }, // slika christmaswp.jpg, vidi bgCss()
    custom: { name: "Tvoja slika", css: "" },
  };

  const FONTS = [["karla", "Karla"], ["tech", "Tech"], ["rounded", "Oblo"], ["mono", "Kod"], ["original", "Glas"], ["system", "Sistem"]];
  const FX = [["snow", "❄ Sneg"], ["stars", "✦ Zvezde"], ["fireflies", "✺ Svici"], ["bubbles", "◯ Mehurići"]];

  const DEFAULTS = {
    preset: "darkmatter",
    accent: "37 172 232",
    accent2: "",            // prazno = automatski tamnija od glavne
    tint: "22 25 33",
    notify: "255 92 138",
    bg: "darkmatter",
    bgUrl: "",
    bgData: "",
    bgChosen: false,        // false = u božićnoj sezoni važi božićna pozadina; true = korisnik je sam izabrao pozadinu
    blur: 4,
    dim: 45,
    sat: 110,
    bgMove: true,
    glass: 72,
    glassBlur: 18,
    radius: 12,
    avatarShape: "circle",
    glow: 50,
    width: 1200,
    sideWidth: 232,
    avatar: 36,
    fontSize: 16,
    font: "karla",
    density: "normal",
    motion: "full",
    lite: null,             // null = automatski (slab uređaj), true/false = ručno
    speed: 100,
    fx: true,
    fxType: "snow",
    fxAmount: 100,
    tilt: true,
    cursor: true,
    reveal: true,
    customCss: "",
  };

  // Gotove teme: jednim klikom menjaju boje, pozadinu, font, uglove i čestice.
  const PRESETS = {
    darkmatter: { name: "Dark Matter", set: { accent: "37 172 232", accent2: "", tint: "22 25 33", bg: "darkmatter", font: "karla", fxType: "snow", radius: 12, avatarShape: "circle", glow: 50 } },
    neon: { name: "Neon Glas", set: { accent: "124 92 255", accent2: "255 79 163", tint: "22 20 48", bg: "nebula", font: "original", fxType: "stars", radius: 18, avatarShape: "circle", glow: 80 } },
    aurora: { name: "Aurora", set: { accent: "46 214 150", accent2: "60 140 255", tint: "12 24 28", bg: "aurora", font: "tech", fxType: "fireflies", radius: 14, avatarShape: "rounded", glow: 60 } },
    matrix: { name: "Matrica", set: { accent: "0 230 110", accent2: "0 110 55", tint: "4 14 8", bg: "grid", font: "mono", fxType: "stars", radius: 2, avatarShape: "square", glow: 70 } },
    ember: { name: "Žar", set: { accent: "255 110 60", accent2: "190 30 70", tint: "28 14 16", bg: "ember", font: "tech", fxType: "fireflies", radius: 8, avatarShape: "hex", glow: 70 } },
    sakura: { name: "Sakura", set: { accent: "255 120 180", accent2: "160 110 255", tint: "30 20 34", bg: "nebula", font: "rounded", fxType: "bubbles", radius: 26, avatarShape: "circle", glow: 60 } },
  };

  let s = load();

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
      const out = Object.assign({}, DEFAULTS, raw && typeof raw === "object" ? raw : {});
      if (out.motion === "calm") { out.motion = "full"; out.speed = 60; } // stara verzija
      return out;
    } catch (_) {
      return Object.assign({}, DEFAULTS);
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch (_) { return false; }
  }

  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const validRgb = (v) => /^\d{1,3} \d{1,3} \d{1,3}$/.test(String(v || "")) && String(v).split(" ").every((x) => +x <= 255);
  const rgbOr = (v, d) => (validRgb(v) ? v : d);
  const cssUrl = (u) => 'url("' + String(u).replace(/["\\\n\r]/g, "") + '")';
  const altOf = (rgb) => rgb.split(" ").map((x) => Math.round(+x * 0.55)).join(" ");
  const hexToRgb = (hex) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex); return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)).join(" ") : null; };
  const rgbToHex = (rgb) => "#" + rgb.split(" ").map((x) => (+x).toString(16).padStart(2, "0")).join("");
  const reducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Slab uređaj: malo RAM-a, ili 4 jezgra ili manje na ekranu osetljivom na dodir (telefon/tablet).
  const weak = () => (navigator.deviceMemory && navigator.deviceMemory <= 4) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4 && window.matchMedia("(pointer: coarse)").matches);
  const liteOn = () => (s.lite === null ? !!weak() : !!s.lite);
  const motionOn = () => s.motion !== "off" && !reducedMotion() && !liteOn();
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ================================================================
     Primena podešavanja
     ================================================================ */

  const XMAS_WP = () => 'url("' + new URL("christmaswp.jpg", document.baseURI).href + '")';
  const xmasOn = () => !!window.GLAS_XMAS;
  // Božićna pozadina je podrazumevana dok je božićna tema uključena, a korisnik nije sam izabrao pozadinu.
  const xmasWp = () => xmasOn() && !s.bgChosen;
  const bgKey = () => (xmasWp() || (s.bg === "xmas" && xmasOn()) ? "xmas" : s.bg === "xmas" ? "darkmatter" : s.bg);
  function bgCss(key) {
    if (key === "xmas") return XMAS_WP();
    if (key === "custom") return s.bgData ? cssUrl(s.bgData) : s.bgUrl ? cssUrl(s.bgUrl) : BGS.darkmatter.css;
    return (BGS[key] || BGS.darkmatter).css;
  }
  const accent = () => rgbOr(s.accent, DEFAULTS.accent);
  const accent2 = () => (validRgb(s.accent2) ? s.accent2 : altOf(accent()));

  function apply() {
    const st = root.style;
    st.setProperty("--dm-accent", accent());
    st.setProperty("--dm-accent-alt", accent2());
    st.setProperty("--dm-tint", rgbOr(s.tint, DEFAULTS.tint));
    st.setProperty("--notify", "rgb(" + rgbOr(s.notify, DEFAULTS.notify) + ")");
    st.setProperty("--dm-bg-image", bgCss(bgKey()));
    // na božićnoj slici: bez zamućenja i s blagim zatamnjenjem, osim ako je korisnik sam pomerio klizače
    const wp = bgKey() === "xmas";
    const eff = (k, d, lo, hi, xmasVal) => (wp && s[k] === DEFAULTS[k] ? xmasVal : num(s[k], lo, hi, d));
    st.setProperty("--dm-bg-blur", eff("blur", 4, 0, 30, 0) + "px");
    st.setProperty("--dm-bg-dim", String(eff("dim", 45, 0, 90, 18) / 100));
    st.setProperty("--dm-bg-sat", String(eff("sat", 110, 0, 200, 110) / 100));
    st.setProperty("--dm-glass", String(num(s.glass, 20, 100, 72) / 100));
    st.setProperty("--dm-glass-blur", num(s.glassBlur, 0, 40, 18) + "px");
    st.setProperty("--radius", num(s.radius, 0, 30, 12) + "px");
    st.setProperty("--dm-glow", String(num(s.glow, 0, 100, 50) / 50));
    st.setProperty("--layout-w", num(s.width, 960, 1800, 1200) + "px");
    st.setProperty("--side-w", num(s.sideWidth, 180, 320, 232) + "px");
    st.setProperty("--avatar-size", num(s.avatar, 24, 56, 36) + "px");
    st.setProperty("--dm-font-size", num(s.fontSize, 13, 20, 16) + "px");
    st.setProperty("--dm-speed", String(100 / num(s.speed, 40, 250, 100)));

    const d = root.dataset;
    d.dmFont = s.font;
    d.dmDensity = s.density;
    d.dmMotion = s.motion;
    d.dmLite = liteOn() ? "on" : "off";
    d.dmAvatar = s.avatarShape;
    d.dmTilt = s.tilt && motionOn() ? "on" : "off";
    d.dmBgmove = s.bgMove ? "on" : "off";

    let style = document.getElementById("dm-user-css");
    if (s.customCss) {
      if (!style) { style = document.createElement("style"); style.id = "dm-user-css"; (document.head || root).appendChild(style); }
      style.textContent = s.customCss;
    } else if (style) style.remove();

    fx.update();
    cursor.update();
    scheduleIcon();
  }

  /* ================================================================
     Logo: ikonica u kartici pregledača i boja statusne trake na telefonu
     prate logo u ćošku (boje i uglove).
     ================================================================ */

  function logoSvg(a1, a2, rx) {
    return "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>" +
      "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='rgb(" + a1.replace(/ /g, ",") + ")'/>" +
      "<stop offset='1' stop-color='rgb(" + a2.replace(/ /g, ",") + ")'/></linearGradient></defs>" +
      "<rect width='64' height='64' rx='" + rx + "' fill='url(#g)'/>" +
      "<ellipse cx='32' cy='34' rx='27' ry='9' transform='rotate(-24 32 34)' fill='none' stroke='white' stroke-opacity='.45' stroke-width='2.5'/>" +
      "<text x='31' y='46' font-size='40' font-family='Arial,sans-serif' font-weight='800' text-anchor='middle' fill='white'>g</text>" +
      "<circle cx='55' cy='22' r='4.5' fill='#e8fbff'/></svg>";
  }

  let iconTimer = 0;
  function scheduleIcon() {
    clearTimeout(iconTimer);
    iconTimer = setTimeout(updateIcon, 120);
  }
  function updateIcon() {
    const rx = Math.min(32, Math.round(num(s.radius, 0, 30, 12) * 1.35));
    const href = "data:image/svg+xml," + encodeURIComponent(logoSvg(accent(), accent2(), rx));
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = document.createElement("link"); link.rel = "icon"; (document.head || root).appendChild(link); }
    if (link.href !== href) link.href = href;
    // boja trake na telefonu = boja gornje trake sajta
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      if (root.dataset.theme === "light") meta.content = "#eef3f8";
      else {
        const t = rgbOr(s.tint, DEFAULTS.tint).split(" ").map((x) => Math.round(+x * 0.6));
        meta.content = rgbToHex(t.join(" "));
      }
    }
    // mesec na logu stoji kad su animacije isključene
    const mark = document.querySelector(".brand-mark");
    if (mark && mark.pauseAnimations) (motionOn() ? mark.unpauseAnimations() : mark.pauseAnimations());
  }

  /* ================================================================
     Čestice u pozadini: sneg, zvezde, svici, mehurići
     ================================================================ */

  const fx = (function () {
    let canvas = null, ctx = null, parts = [], raf = 0, w = 0, h = 0, mx = 0, my = 0, col = null, frame = 0;

    const wanted = () => s.fx && motionOn() && num(s.fxAmount, 0, 250, 100) > 0;

    function make(p, fresh) {
      const type = s.fxType;
      p.x = Math.random() * w;
      p.ph = Math.random() * Math.PI * 2;
      p.depth = 0.3 + Math.random() * 0.7;
      if (type === "snow") {
        p.y = fresh ? Math.random() * h : -10;
        p.r = 0.6 + Math.random() * 2.2; p.vy = 0.15 + p.r * 0.18; p.vx = -0.15 + Math.random() * 0.3;
      } else if (type === "stars") {
        p.y = Math.random() * h;
        p.r = 0.4 + Math.random() * 1.4; p.vy = 0.02 + Math.random() * 0.05; p.vx = -0.04 + Math.random() * 0.08;
      } else if (type === "fireflies") {
        p.y = Math.random() * h;
        p.r = 1 + Math.random() * 2; p.vy = -0.2 + Math.random() * 0.4; p.vx = -0.2 + Math.random() * 0.4;
      } else {
        p.y = fresh ? Math.random() * h : h + 20;
        p.r = 3 + Math.random() * 10; p.vy = -(0.2 + Math.random() * 0.5); p.vx = 0;
      }
      return p;
    }
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const base = s.fxType === "bubbles" ? 30000 : s.fxType === "fireflies" ? 22000 : 12000;
      const target = Math.min(260, Math.round(((w * h) / base) * (num(s.fxAmount, 0, 250, 100) / 100)));
      while (parts.length < target) parts.push(make({}, true));
      parts.length = target;
    }
    function color() {
      const light = root.dataset.theme === "light";
      return { base: light ? "15 40 70" : "235 248 255", acc: accent() };
    }
    function tick(t) {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (frame++ % 60 === 0) col = color();
      const sp = num(s.speed, 40, 250, 100) / 100;
      const type = s.fxType;
      ctx.clearRect(0, 0, w, h);
      const ox = (mx - w / 2) * 0.015, oy = (my - h / 2) * 0.015;
      for (const p of parts) {
        p.ph += 0.01 * sp;
        if (type === "fireflies") { p.vx += (Math.random() - 0.5) * 0.04; p.vy += (Math.random() - 0.5) * 0.04; p.vx *= 0.98; p.vy *= 0.98; }
        p.y += p.vy * sp;
        p.x += (p.vx + Math.sin(p.ph) * (type === "snow" ? 0.25 : type === "bubbles" ? 0.3 : 0.02)) * sp;
        if (p.y > h + 12 || p.y < -30) make(p, false);
        if (type === "fireflies" && (p.y > h + 12 || p.y < -12)) p.y = (p.y + h) % h;
        if (p.x < -12) p.x = w + 12;
        if (p.x > w + 12) p.x = -12;
        const x = p.x + ox * p.depth, y = p.y + oy * p.depth;
        if (type === "bubbles") {
          ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2);
          ctx.strokeStyle = "rgb(" + col.acc + " / " + (0.25 * p.depth).toFixed(3) + ")"; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.beginPath(); ctx.arc(x - p.r * 0.35, y - p.r * 0.35, p.r * 0.22, 0, Math.PI * 2);
          ctx.fillStyle = "rgb(255 255 255 / " + (0.3 * p.depth).toFixed(3) + ")"; ctx.fill();
          continue;
        }
        const tw = type === "snow" ? 0.5 + 0.5 * p.depth : 0.3 + 0.7 * Math.abs(Math.sin(p.ph * 2 + t / 900));
        const fire = type === "fireflies";
        ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgb(" + (fire || p.r > 1.9 ? col.acc : col.base) + " / " + ((fire ? 0.9 : 0.55) * tw).toFixed(3) + ")";
        ctx.fill();
        if (fire || p.r > 1.6) {
          ctx.beginPath(); ctx.arc(x, y, p.r * (fire ? 5 : 3.2), 0, Math.PI * 2);
          ctx.fillStyle = "rgb(" + col.acc + " / " + ((fire ? 0.12 : 0.07) * tw).toFixed(3) + ")";
          ctx.fill();
        }
      }
    }
    function start() {
      if (!document.body) return;
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.id = "dm-fx";
        canvas.setAttribute("aria-hidden", "true");
        ctx = canvas.getContext("2d");
        window.addEventListener("resize", () => canvas && canvas.isConnected && resize());
        window.addEventListener("pointermove", (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
      }
      if (!canvas.isConnected) { document.body.prepend(canvas); parts = []; resize(); }
      col = color();
      if (!raf) raf = requestAnimationFrame(tick);
    }
    function stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (canvas) canvas.remove();
    }
    return {
      update() { wanted() ? start() : stop(); },
      restart() { if (wanted() && canvas && canvas.isConnected) { parts = []; resize(); col = color(); } },
    };
  })();

  /* ================================================================
     Svetlo koje prati kursor (+ iskrice)
     ================================================================ */

  const cursor = (function () {
    let el = null, raf = 0, x = -500, y = -500, tx = -500, ty = -500, last = 0, bound = false;
    const fine = () => window.matchMedia && window.matchMedia("(pointer: fine)").matches;
    const wanted = () => s.cursor && motionOn() && fine();
    function loop() {
      raf = requestAnimationFrame(loop);
      x += (tx - x) * 0.14; y += (ty - y) * 0.14;
      el.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
    }
    function onMove(e) {
      if (!el || !el.isConnected) return;
      tx = e.clientX; ty = e.clientY;
      const now = performance.now();
      if (now - last > 45 && Math.abs(e.movementX) + Math.abs(e.movementY) > 6) {
        last = now;
        const sp = document.createElement("i");
        sp.className = "dm-spark";
        sp.style.left = tx + "px"; sp.style.top = ty + "px";
        sp.style.setProperty("--dx", (Math.random() - 0.5) * 30 + "px");
        sp.style.setProperty("--dy", 10 + Math.random() * 20 + "px");
        document.body.appendChild(sp);
        setTimeout(() => sp.remove(), 800);
      }
    }
    return {
      update() {
        if (!document.body) return;
        if (wanted()) {
          if (!el) { el = document.createElement("div"); el.id = "dm-cursor"; el.setAttribute("aria-hidden", "true"); }
          if (!el.isConnected) document.body.appendChild(el);
          if (!bound) { window.addEventListener("pointermove", onMove, { passive: true }); bound = true; }
          if (!raf) raf = requestAnimationFrame(loop);
        } else {
          if (raf) cancelAnimationFrame(raf);
          raf = 0;
          if (el) el.remove();
        }
      },
    };
  })();

  /* ================================================================
     Animacije na stranici
     ================================================================ */

  // Ulazak strane: samo kad se promeni stranica (ne pri svakom glasu).
  function setupMainEnter() {
    const main = document.getElementById("main");
    if (!main) return;
    let lastHash = null, hadSkeleton = true, timer = 0;
    const mark = () => {
      let i = 0;
      main.querySelectorAll(".feed > .post, .g-hub > .g-card, .c-list > li").forEach((el) => el.style.setProperty("--i", i++));
      let j = 0;
      main.querySelectorAll(".comments .comment").forEach((el) => el.style.setProperty("--i", Math.min(j++, 10)));
      main.classList.remove("dm-enter");
      void main.offsetWidth;
      main.classList.add("dm-enter");
      clearTimeout(timer);
      timer = setTimeout(() => main.classList.remove("dm-enter"), 1600);
    };
    new MutationObserver(() => {
      const hash = location.hash || "#/";
      const skeleton = !!main.querySelector(".skeleton");
      const changed = hash !== lastHash || (hadSkeleton && !skeleton);
      lastHash = hash;
      hadSkeleton = skeleton;
      if (changed && motionOn()) mark();
      reveal(changed);
    }).observe(main, { childList: true });
  }

  // Objave ispod ekrana se pojave kad do njih skroluješ.
  const seen = new Set();
  let io = null;
  function reveal(pageChanged) {
    if (pageChanged) seen.clear();
    if (!("IntersectionObserver" in window)) return;
    if (!io) {
      io = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          en.target.classList.add("dm-in");
          seen.add(en.target.dataset.dmKey);
          io.unobserve(en.target);
        });
      }, { rootMargin: "0px 0px -40px 0px" });
    }
    if (!s.reveal || !motionOn()) return;
    const vh = window.innerHeight;
    document.querySelectorAll("#main .feed > .post").forEach((p) => {
      const a = p.querySelector(".post-title a");
      const key = a ? a.getAttribute("href") : "";
      p.dataset.dmKey = key;
      if (!key || seen.has(key)) return;
      if (p.getBoundingClientRect().top < vh) { seen.add(key); return; }
      p.classList.add("dm-reveal");
      io.observe(p);
    });
  }

  function setupSpotlightAndTilt() {
    let pending = null, queued = false;
    document.addEventListener("pointermove", (e) => {
      if (!motionOn() || e.pointerType === "touch") return;
      pending = e;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const ev = pending;
        const post = ev.target && ev.target.closest && ev.target.closest(".post");
        if (!post) return;
        const r = post.getBoundingClientRect();
        const px = ev.clientX - r.left, py = ev.clientY - r.top;
        post.style.setProperty("--mx", px + "px");
        post.style.setProperty("--my", py + "px");
        if (s.tilt) {
          post.style.setProperty("--ry", ((px / r.width - 0.5) * 5).toFixed(2) + "deg");
          post.style.setProperty("--rx", ((0.5 - py / r.height) * 4).toFixed(2) + "deg");
        }
      });
    }, { passive: true });
  }

  function setupRipple() {
    document.addEventListener("pointerdown", (e) => {
      if (!motionOn()) return;
      const btn = e.target.closest && e.target.closest(".btn, .dm-choice button, .dm-tab, .pill:not(.ghost)");
      if (!btn || btn.disabled) return;
      const r = btn.getBoundingClientRect();
      const size = Math.max(r.width, r.height);
      const dot = document.createElement("span");
      dot.className = "dm-ripple";
      dot.style.width = dot.style.height = size + "px";
      dot.style.left = e.clientX - r.left - size / 2 + "px";
      dot.style.top = e.clientY - r.top - size / 2 + "px";
      if (getComputedStyle(btn).position === "static") btn.style.position = "relative";
      btn.style.overflow = "hidden";
      btn.appendChild(dot);
      setTimeout(() => dot.remove(), 900);
    });
  }

  function setupVoteBurst() {
    document.addEventListener("click", (e) => {
      if (!motionOn()) return;
      const v = e.target.closest && e.target.closest('[data-action="vote"]');
      if (!v || v.classList.contains("on")) return;
      if (!document.querySelector("#authbox .user-link")) return; // neprijavljen: aplikacija traži prijavu
      const up = v.dataset.value === "1";
      const r = v.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const c = up ? "#4fe3b4" : "#ff6b8e";
      for (let i = 0; i < 14; i++) {
        const p = document.createElement("i");
        p.className = "dm-burst";
        const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
        const dist = 18 + Math.random() * 26;
        p.style.left = cx + "px";
        p.style.top = cy + "px";
        p.style.background = i % 3 ? c : "rgb(" + accent() + ")";
        p.style.setProperty("--dx", Math.cos(ang) * dist + "px");
        p.style.setProperty("--dy", Math.sin(ang) * dist + (up ? -6 : 6) + "px");
        document.body.appendChild(p);
        setTimeout(() => p.remove(), 900);
      }
      const t = document.createElement("span");
      t.className = "dm-plus";
      t.textContent = up ? "+1" : "−1";
      t.style.color = c;
      t.style.left = cx + "px";
      t.style.top = cy + "px";
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 1000);
    }, true);
  }

  // Traka na vrhu pri promeni strane
  function setupProgress() {
    const bar = document.createElement("div");
    bar.id = "dm-progress";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
    window.addEventListener("hashchange", () => {
      if (!motionOn()) return;
      bar.classList.remove("run");
      void bar.offsetWidth;
      bar.classList.add("run");
    });
  }

  // Dugme "na vrh"
  function setupTopButton() {
    const b = document.createElement("button");
    b.id = "dm-top";
    b.type = "button";
    b.title = "Na vrh";
    b.setAttribute("aria-label", "Na vrh");
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    document.body.appendChild(b);
    b.addEventListener("click", () => window.scrollTo({ top: 0, behavior: motionOn() ? "smooth" : "auto" }));
    let on = false;
    window.addEventListener("scroll", () => {
      const want = window.scrollY > 700;
      if (want !== on) { on = want; b.classList.toggle("on", on); }
    }, { passive: true });
  }

  // Zvonce se trese kad stigne nova notifikacija
  function setupBell() {
    const box = document.getElementById("authbox");
    if (!box) return;
    let lastCount = null;
    new MutationObserver(() => {
      const badge = box.querySelector(".bell-badge");
      const n = badge ? parseInt(badge.textContent, 10) || 10 : 0;
      if (lastCount !== null && n > lastCount && motionOn()) {
        const bell = box.querySelector(".bell");
        if (bell) { bell.classList.add("dm-shake"); setTimeout(() => bell.classList.remove("dm-shake"), 900); }
      }
      lastCount = n;
    }).observe(box, { childList: true, subtree: true });
  }

  // Kružni prelaz pri promeni svetle/tamne teme
  function setupThemeTransition() {
    const btn = document.getElementById("theme-btn");
    if (!btn || !document.startViewTransition) return;
    let passing = false;
    btn.addEventListener("click", (e) => {
      if (passing || !motionOn()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      root.style.setProperty("--vt-x", e.clientX + "px");
      root.style.setProperty("--vt-y", e.clientY + "px");
      document.startViewTransition(() => { passing = true; btn.click(); passing = false; });
    }, true);
  }

  // Visina gornje trake (za odvojeno skrolovanje levog menija)
  function setupTopbarHeight() {
    const bar = document.querySelector(".topbar");
    if (!bar) return;
    const setH = () => root.style.setProperty("--dm-top", bar.offsetHeight + "px");
    setH();
    if ("ResizeObserver" in window) new ResizeObserver(setH).observe(bar);
  }

  // Levi meni ostaje na istom mestu kad se sajt ponovo iscrta
  function keepSidebarScroll() {
    const side = document.getElementById("sidebar");
    if (!side) return;
    let pos = 0;
    side.addEventListener("scroll", () => { pos = side.scrollTop; }, { passive: true });
    new MutationObserver(() => { if (side.scrollTop !== pos) side.scrollTop = pos; }).observe(side, { childList: true });
  }

  /* ================================================================
     Panel "Prilagodi izgled"
     ================================================================ */

  const ICON_SLIDERS =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>';
  const ICON_X =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  const TABS = [["tema", "Tema"], ["boje", "Boje"], ["pozadina", "Pozadina"], ["oblik", "Oblik"], ["animacije", "Animacije"], ["napredno", "Napredno"]];
  let tab = "tema";
  let drawer, scrim, opener;

  const RANGES = {
    blur: ["Zamućenje pozadine", 0, 30, 1, "px"],
    dim: ["Zatamnjenje pozadine", 0, 90, 1, "%"],
    sat: ["Zasićenost boja pozadine", 0, 200, 5, "%"],
    glass: ["Neprozirnost panela", 20, 100, 1, "%"],
    glassBlur: ["Zamućenje iza panela", 0, 40, 1, "px"],
    radius: ["Uglovi (oštri ↔ okrugli)", 0, 30, 1, "px"],
    glow: ["Sjaj", 0, 100, 1, "%"],
    width: ["Širina sajta", 960, 1800, 20, "px"],
    sideWidth: ["Širina levog menija", 180, 320, 4, "px"],
    avatar: ["Veličina avatara", 24, 56, 1, "px"],
    fontSize: ["Veličina teksta", 13, 20, 1, "px"],
    speed: ["Brzina animacija", 40, 250, 5, "%"],
    fxAmount: ["Količina čestica", 0, 250, 5, "%"],
  };

  function range(key) {
    const [label, min, max, step, unit] = RANGES[key];
    return '<label class="dm-range"><span>' + label + '</span><output data-out="' + key + '">' + s[key] + unit + "</output>" +
      '<input type="range" data-k="' + key + '" data-unit="' + unit + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + s[key] + '"></label>';
  }
  function choice(key, opts) {
    return '<div class="dm-choice" role="group">' +
      opts.map(([v, label]) => '<button type="button" data-k="' + key + '" data-v="' + v + '" aria-pressed="' + (s[key] === v) + '">' + label + "</button>").join("") +
      "</div>";
  }
  const swOn = (k) => (k === "lite" ? liteOn() : k === "xmas" ? xmasOn() : !!s[k]);
  function sw(key, label) {
    return '<div class="dm-row"><span>' + label + '</span><label class="dm-switch"><input type="checkbox" data-k="' + key + '"' + (swOn(key) ? " checked" : "") +
      ' aria-label="' + esc(label) + '"><span></span></label></div>';
  }
  function colorRow(key, label, auto) {
    const val = key === "accent2" ? accent2() : rgbOr(s[key], DEFAULTS[key]);
    return '<div class="dm-colorrow"><span>' + label + "</span><span style=\"display:flex;gap:6px;align-items:center\">" +
      (auto ? '<button class="btn dm-auto" type="button" data-dm="auto2">Automatski</button>' : "") +
      '<input type="color" data-color="' + key + '" value="' + rgbToHex(val) + '" aria-label="' + esc(label) + '"></span></div>';
  }
  const label = (t) => '<div class="dm-row"><span>' + t + "</span></div>";

  function panes() {
    let i = 0;
    const sec = (title, body) => '<section class="dm-sec" style="--i:' + i++ + '"><h3>' + title + "</h3>" + body + "</section>";
    const custom = !ACCENTS.some((a) => a.rgb === s.accent);
    const bgPreview = (k) => (k === "xmas" ? XMAS_WP() : k === "custom" ? (s.bgData || s.bgUrl ? bgCss("custom") : "linear-gradient(135deg,#1b2230,#0c0e12)") : BGS[k].css);
    const p = {};
    i = 0;
    p.tema =
      (window.GLAS_XMAS_SEASON
        ? sec("Sezonska tema",
            sw("xmas", "Božićna tema: lampice, kape i pozadina") +
            '<p class="dm-hint">Uključena je sama od 1. decembra do 1. februara. Isključi je ako više voliš svoj izgled.</p>')
        : "") +
      sec("Gotove teme",
        '<div class="dm-presets" role="group" aria-label="Gotove teme">' +
        Object.keys(PRESETS).map((k) => {
          const pr = PRESETS[k].set;
          return '<button class="dm-preset" type="button" data-preset="' + k + '" style="--pv:' + esc(BGS[pr.bg].css) + '" aria-pressed="' + (s.preset === k) + '">' +
            "<span>" + PRESETS[k].name + "</span><i><b style=\"--c:" + pr.accent + '"></b><b style="--c:' + (pr.accent2 || altOf(pr.accent)) + '"></b></i></button>';
        }).join("") + "</div>" +
        '<p class="dm-hint">Tema je samo početak: posle menjaj šta god hoćeš u ostalim karticama.</p>') +
      sec("Font", choice("font", FONTS)) +
      sec("Veličina", range("fontSize") + range("avatar") + label("Raspored") + choice("density", [["normal", "Normalan"], ["compact", "Zbijen"]]));
    i = 0;
    p.boje =
      sec("Glavna boja",
        '<div class="dm-colors" role="group" aria-label="Glavna boja">' +
          ACCENTS.map((a) => '<button class="dm-color" type="button" data-accent="' + a.rgb + '" style="--c:' + a.rgb + '" title="' + a.name + '" aria-label="' + a.name + '" aria-pressed="' + (s.accent === a.rgb) + '"></button>').join("") +
          '<label class="dm-color custom" title="Izaberi svoju boju" aria-pressed="' + custom + '"><input type="color" data-color="accent" value="' + rgbToHex(accent()) + '" aria-label="Svoja boja"></label>' +
        "</div>") +
      sec("Ostale boje",
        colorRow("accent2", "Druga boja (prelivi)", true) +
        colorRow("tint", "Boja panela") +
        colorRow("notify", "Boja obaveštenja")) +
      sec("Sjaj", range("glow"));
    i = 0;
    p.pozadina =
      sec("Slika",
        '<div class="dm-bgs" role="group" aria-label="Pozadina">' +
          Object.keys(BGS).filter((k) => !BGS[k].season || window.GLAS_XMAS_SEASON).map((k) => '<button class="dm-bg" type="button" data-bg="' + k + '" style="--bgv:' + esc(bgPreview(k)) + '" aria-pressed="' + (bgKey() === k) + '"><span>' + BGS[k].name + "</span></button>").join("") +
        "</div>" +
        '<div class="dm-url"><input type="url" data-dm="url" placeholder="Link do slike ili GIF-a" value="' + esc(s.bgUrl) + '" aria-label="Link do slike"><button class="btn" type="button" data-dm="url-apply">Postavi</button></div>' +
        '<div class="dm-url"><label class="btn wide" style="cursor:pointer">Otpremi sliku sa uređaja<input type="file" accept="image/*" data-dm="file" hidden></label></div>' +
        '<p class="dm-hint" data-dm="bg-msg">Tvoja slika ostaje samo u ovom pregledaču.</p>') +
      sec("Efekti", range("blur") + range("dim") + range("sat") + sw("bgMove", "Pozadina se polako pomera")) +
      sec("Paneli", range("glass") + range("glassBlur"));
    i = 0;
    p.oblik =
      sec("Uglovi", range("radius") +
        '<div class="dm-btnrow"><button class="btn" type="button" data-radius="0">Oštri</button><button class="btn" type="button" data-radius="12">Blagi</button><button class="btn" type="button" data-radius="30">Okrugli</button></div>') +
      sec("Avatari", choice("avatarShape", [["circle", "Krug"], ["rounded", "Obli kvadrat"], ["square", "Kvadrat"], ["hex", "Šestougao"]])) +
      sec("Raspored na računaru", range("width") + range("sideWidth"));
    i = 0;
    p.animacije =
      sec("Lagan režim", sw("lite", "Za slabije uređaje: bez stakla, sjaja, animacija i čestica") +
        '<p class="dm-hint">Ako ti aplikacija zastaje na tabletu ili starijem telefonu, uključi ovo. Na slabijim uređajima je uključeno samo od sebe.</p>') +
      sec("Animacije", choice("motion", [["full", "Uključene"], ["off", "Isključene"]]) + range("speed")) +
      sec("Čestice u pozadini", sw("fx", "Prikaži čestice") + choice("fxType", FX) + range("fxAmount")) +
      sec("Efekti", sw("tilt", "Objave se naginju za mišem") + sw("cursor", "Svetlo i iskrice za kursorom") + sw("reveal", "Objave se pojavljuju pri skrolovanju"));
    i = 0;
    p.napredno =
      sec("Podeli svoj izgled",
        '<p class="dm-hint">Kopiraj kod i pošalji drugaru. On ga nalepi ovde i dobije isti izgled.</p>' +
        '<textarea data-dm="code" rows="4" aria-label="Kod izgleda" placeholder="Ovde nalepi kod izgleda"></textarea>' +
        '<div class="dm-btnrow" style="margin-top:8px"><button class="btn" type="button" data-dm="export">Kopiraj moj kod</button><button class="btn" type="button" data-dm="import">Primeni kod</button></div>' +
        '<p class="dm-hint" data-dm="code-msg"></p>') +
      sec("Iznenadi me", '<div class="dm-btnrow"><button class="btn btn-primary" type="button" data-dm="random">🎲 Nasumičan izgled</button></div>') +
      sec("Svoj CSS",
        '<p class="dm-hint">Za one koji znaju CSS: pravila se primenjuju samo kod tebe.</p>' +
        '<textarea data-dm="css" rows="6" spellcheck="false" aria-label="Svoj CSS" placeholder=".post { border-width: 2px; }">' + esc(s.customCss) + "</textarea>" +
        '<div class="dm-btnrow" style="margin-top:8px"><button class="btn" type="button" data-dm="css-apply">Primeni CSS</button></div>');
    return p;
  }

  function drawerHtml() {
    const p = panes();
    return (
      '<header><h2 id="dm-title">' + ICON_SLIDERS + "Prilagodi izgled</h2>" +
      '<button class="icon-btn" type="button" data-dm="close" aria-label="Zatvori">' + ICON_X + "</button></header>" +
      '<div class="dm-tabs" role="tablist">' +
        TABS.map(([k, l]) => '<button class="dm-tab" type="button" role="tab" id="dm-tab-' + k + '" data-tab="' + k + '" aria-controls="dm-pane-' + k + '" aria-selected="' + (tab === k) + '">' + l + "</button>").join("") +
      "</div>" +
      '<div class="dm-body">' +
        TABS.map(([k]) => '<div class="dm-pane" role="tabpanel" id="dm-pane-' + k + '" aria-labelledby="dm-tab-' + k + '"' + (tab === k ? "" : " hidden") + ">" + p[k] + "</div>").join("") +
      "</div>" +
      '<div class="dm-foot"><button class="btn" type="button" data-dm="reset">Vrati na početno</button><button class="btn btn-primary" type="button" data-dm="close">Gotovo</button></div>'
    );
  }

  function paintRange(input) {
    const pct = ((input.value - input.min) / (input.max - input.min)) * 100;
    input.style.setProperty("--p", pct + "%");
  }

  function renderDrawer() {
    const body = drawer.querySelector(".dm-body");
    const top = body ? body.scrollTop : 0;
    drawer.innerHTML = drawerHtml();
    drawer.querySelectorAll('input[type="range"]').forEach(paintRange);
    const nb = drawer.querySelector(".dm-body");
    if (nb) nb.scrollTop = top;
  }

  function showTab(k) {
    tab = k;
    drawer.querySelectorAll(".dm-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === k)));
    drawer.querySelectorAll(".dm-pane").forEach((p) => { p.hidden = p.id !== "dm-pane-" + k; });
    const body = drawer.querySelector(".dm-body");
    if (body) body.scrollTop = 0;
  }

  function refresh() {
    // posle promene: osveži oznake bez ponovnog crtanja celog panela
    drawer.querySelectorAll("[data-accent]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.accent === s.accent)));
    const cu = drawer.querySelector(".dm-color.custom");
    if (cu) cu.setAttribute("aria-pressed", String(!ACCENTS.some((a) => a.rgb === s.accent)));
    drawer.querySelectorAll("[data-bg]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.bg === bgKey())));
    drawer.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.preset === s.preset)));
    drawer.querySelectorAll(".dm-choice button").forEach((b) => b.setAttribute("aria-pressed", String(s[b.dataset.k] === b.dataset.v)));
    drawer.querySelectorAll("[data-color]").forEach((inp) => {
      const k = inp.dataset.color;
      if (document.activeElement !== inp) inp.value = rgbToHex(k === "accent2" ? accent2() : k === "accent" ? accent() : rgbOr(s[k], DEFAULTS[k]));
    });
    drawer.querySelectorAll('input[type="range"]').forEach((r) => {
      r.value = s[r.dataset.k];
      paintRange(r);
      const out = drawer.querySelector('[data-out="' + r.dataset.k + '"]');
      if (out) out.textContent = s[r.dataset.k] + r.dataset.unit;
    });
    drawer.querySelectorAll('.dm-switch input').forEach((c) => { c.checked = swOn(c.dataset.k); });
    const cb = drawer.querySelector('.dm-bg[data-bg="custom"]');
    if (cb) cb.style.setProperty("--bgv", s.bgData || s.bgUrl ? bgCss("custom") : "linear-gradient(135deg,#1b2230,#0c0e12)");
  }

  function msg(which, t, bad) {
    const m = drawer.querySelector('[data-dm="' + which + '"]');
    if (m) { m.textContent = t; m.style.color = bad ? "var(--danger)" : ""; }
  }

  function commit() {
    apply();
    const ok = save();
    refresh();
    return ok;
  }

  function openDrawer() {
    renderDrawer();
    scrim.classList.add("on");
    drawer.classList.add("on");
    drawer.setAttribute("aria-hidden", "false");
    setTimeout(() => { const f = drawer.querySelector('.dm-tab[aria-selected="true"]'); f && f.focus(); }, 60);
  }
  function closeDrawer() {
    scrim.classList.remove("on");
    drawer.classList.remove("on");
    drawer.setAttribute("aria-hidden", "true");
    opener && opener.focus();
  }

  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1920 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let q = 0.85, data = c.toDataURL("image/jpeg", q);
        while (data.length > 2400000 && q > 0.4) { q -= 0.12; data = c.toDataURL("image/jpeg", q); }
        resolve(data);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad")); };
      img.src = url;
    });
  }

  // Kod za deljenje: sve osim slike sa uređaja (prevelika je za kod).
  function exportCode() {
    const o = Object.assign({}, s);
    delete o.bgData;
    if (o.bg === "custom" && !o.bgUrl) o.bg = "darkmatter";
    return "GLAS1:" + btoa(unescape(encodeURIComponent(JSON.stringify(o))));
  }
  function importCode(code) {
    const m = /GLAS1:([A-Za-z0-9+/=]+)/.exec(String(code || ""));
    if (!m) return false;
    try {
      const o = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
      if (!o || typeof o !== "object") return false;
      const next = Object.assign({}, DEFAULTS);
      Object.keys(DEFAULTS).forEach((k) => { if (k !== "bgData" && typeof o[k] === typeof DEFAULTS[k]) next[k] = o[k]; });
      next.bgChosen = true;
      s = next;
      return true;
    } catch (_) {
      return false;
    }
  }

  function randomize() {
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const hsl = (h, sat, l) => {
      const f = (n) => { const k = (n + h / 30) % 12; const a = sat * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
      return [f(0), f(8), f(4)].join(" ");
    };
    const h = Math.floor(Math.random() * 360);
    Object.assign(s, {
      preset: "",
      bgChosen: true,
      accent: hsl(h, 0.85, 0.6),
      accent2: hsl((h + 40 + Math.random() * 80) % 360, 0.8, 0.45),
      tint: hsl(h, 0.25, 0.08 + Math.random() * 0.05),
      bg: pick(["nebula", "aurora", "frost", "ember", "grid", "darkmatter"]),
      font: pick(FONTS)[0],
      fxType: pick(FX)[0],
      radius: Math.floor(Math.random() * 31),
      avatarShape: pick(["circle", "rounded", "square", "hex"]),
      glow: 30 + Math.floor(Math.random() * 70),
      glass: 55 + Math.floor(Math.random() * 35),
    });
  }

  function buildUi() {
    scrim = document.createElement("div");
    scrim.className = "dm-scrim";
    drawer = document.createElement("aside");
    drawer.className = "dm-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", "dm-title");
    drawer.setAttribute("aria-hidden", "true");
    document.body.append(scrim, drawer);

    opener = document.createElement("button");
    opener.className = "icon-btn dm-open-btn";
    opener.type = "button";
    opener.title = "Prilagodi izgled";
    opener.setAttribute("aria-label", "Prilagodi izgled");
    opener.innerHTML = ICON_SLIDERS;
    const actions = document.querySelector(".topbar-actions");
    if (actions) actions.prepend(opener);
    opener.addEventListener("click", openDrawer);
    scrim.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer.classList.contains("on")) closeDrawer();
    });

    drawer.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.tab) { showTab(t.dataset.tab); return; }
      if (t.dataset.preset) {
        s.preset = t.dataset.preset;
        Object.assign(s, PRESETS[t.dataset.preset].set);
        s.bgChosen = true;
        commit(); fx.restart();
        return;
      }
      if (t.dataset.accent) { s.accent = t.dataset.accent; s.preset = ""; commit(); fx.restart(); return; }
      if (t.dataset.radius) { s.radius = +t.dataset.radius; commit(); return; }
      if (t.dataset.bg) {
        if (t.dataset.bg === "custom" && !s.bgData && !s.bgUrl) {
          msg("bg-msg", "Upiši link ili otpremi sliku, pa izaberi „Tvoja slika“.");
          drawer.querySelector('[data-dm="url"]').focus();
          return;
        }
        s.bg = t.dataset.bg; s.bgChosen = true; commit();
        return;
      }
      if (t.dataset.k && t.closest(".dm-choice")) {
        s[t.dataset.k] = t.dataset.v; commit();
        if (t.dataset.k === "fxType") fx.restart();
        return;
      }
      switch (t.dataset.dm) {
        case "close": closeDrawer(); break;
        case "reset": s = Object.assign({}, DEFAULTS); commit(); renderDrawer(); fx.restart(); break;
        case "auto2": s.accent2 = ""; commit(); break;
        case "url-apply": {
          const v = drawer.querySelector('[data-dm="url"]').value.trim();
          if (!/^https?:\/\/\S+$/i.test(v)) { msg("bg-msg", "Link mora da počinje sa http:// ili https://", true); return; }
          s.bgUrl = v; s.bgData = ""; s.bg = "custom"; s.bgChosen = true;
          commit();
          msg("bg-msg", "Pozadina je postavljena. Ako se ne pojavi, sajt sa slikom ne dozvoljava deljenje.");
          break;
        }
        case "export": {
          const code = exportCode();
          const ta = drawer.querySelector('[data-dm="code"]');
          ta.value = code;
          try { await navigator.clipboard.writeText(code); msg("code-msg", "Kod je kopiran. Pošalji ga drugaru."); }
          catch (_) { ta.select(); msg("code-msg", "Kod je ispod, kopiraj ga ručno."); }
          if (s.bgData) msg("code-msg", "Kod je kopiran, ali bez slike sa uređaja (prevelika je). Za deljenje pozadine koristi link.");
          break;
        }
        case "import": {
          const ok = importCode(drawer.querySelector('[data-dm="code"]').value);
          if (!ok) { msg("code-msg", "Ovo nije ispravan kod izgleda.", true); return; }
          commit(); fx.restart(); renderDrawer(); showTab("napredno"); msg("code-msg", "Izgled je primenjen.");
          break;
        }
        case "random": randomize(); commit(); fx.restart(); break;
        case "css-apply": s.customCss = drawer.querySelector('[data-dm="css"]').value.slice(0, 20000); commit(); break;
      }
    });

    drawer.addEventListener("input", (e) => {
      const t = e.target;
      if (t.type === "range") {
        s[t.dataset.k] = Number(t.value);
        paintRange(t);
        const out = drawer.querySelector('[data-out="' + t.dataset.k + '"]');
        if (out) out.textContent = t.value + t.dataset.unit;
        apply();
      } else if (t.dataset.color) {
        const rgb = hexToRgb(t.value);
        if (rgb) { s[t.dataset.color] = rgb; if (t.dataset.color === "accent") s.preset = ""; apply(); }
      }
    });
    drawer.addEventListener("change", async (e) => {
      const t = e.target;
      if (t.type === "range" || t.dataset.color) { save(); refresh(); if (t.dataset.k === "fxAmount" || t.dataset.color) fx.restart(); return; }
      if (t.type === "checkbox" && t.dataset.k === "xmas") {
        if (window.GLAS_XMAS_SET) window.GLAS_XMAS_SET(t.checked);
        commit(); fx.restart();
        return;
      }
      if (t.type === "checkbox" && t.dataset.k) { s[t.dataset.k] = t.checked; commit(); return; }
      if (t.dataset.dm === "file" && t.files && t.files[0]) {
        msg("bg-msg", "Obrađujem sliku…");
        try {
          const prev = { bg: s.bg, bgData: s.bgData, bgChosen: s.bgChosen };
          s.bgData = await shrinkImage(t.files[0]);
          s.bg = "custom"; s.bgChosen = true;
          if (!commit()) {
            Object.assign(s, prev); commit();
            msg("bg-msg", "Slika je prevelika za pregledač. Probaj manju ili postavi link.", true);
          } else msg("bg-msg", "Tvoja slika je postavljena (čuva se samo u ovom pregledaču).");
        } catch (_) {
          msg("bg-msg", "Ovaj fajl ne mogu da otvorim kao sliku.", true);
        }
        t.value = "";
      }
    });
  }

  /* ================================================================
     Pokretanje
     ================================================================ */

  apply();

  function boot() {
    buildUi();
    setupTopbarHeight();
    keepSidebarScroll();
    setupMainEnter();
    setupSpotlightAndTilt();
    setupRipple();
    setupVoteBurst();
    setupProgress();
    setupTopButton();
    setupBell();
    setupThemeTransition();
    apply();
    setTimeout(() => root.classList.add("dm-booted"), 1200);
    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (mq.addEventListener) mq.addEventListener("change", apply);
    }
    new MutationObserver(() => { fx.restart(); scheduleIcon(); }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
