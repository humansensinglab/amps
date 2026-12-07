/* AMPS project page: interactions. No dependencies besides KaTeX (optional). */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const IMG = "./static/images";

  /* ------------------------------------------------------------ data (from the paper) */

  // Per-scene test PSNR. Beta-Splatting, 3DGS-MCMC and AMPS: supplementary Table 9.
  // ImprovedGS: per-scene results supplied by the authors (averages match Table 1).
  // The keys also set which scenes appear in the comparison tabs.
  const PSNR = {
    garden: { beta: 28.086, mcmc: 28.210, improved: 28.493, ours: 28.631 },
    bonsai: { beta: 34.015, mcmc: 32.842, improved: 33.120, ours: 34.573 },
    counter: { beta: 30.277, mcmc: 29.508, improved: 29.897, ours: 31.031 },
    bicycle: { beta: 25.723, mcmc: 26.166, improved: 26.345, ours: 26.300 },
    room: { beta: 32.728, mcmc: 32.435, improved: 32.921, ours: 33.188 },
  };

  const DATASET = {
    bicycle: "Mip-NeRF 360", bonsai: "Mip-NeRF 360", counter: "Mip-NeRF 360", garden: "Mip-NeRF 360",
    kitchen: "Mip-NeRF 360", room: "Mip-NeRF 360", flowers: "Mip-NeRF 360", stump: "Mip-NeRF 360",
    treehill: "Mip-NeRF 360", drjohnson: "Deep Blending", playroom: "Deep Blending",
    train: "Tanks & Temples", truck: "Tanks & Temples",
  };
  const DS_SHORT = { "Mip-NeRF 360": "360", "Deep Blending": "DB", "Tanks & Temples": "T&T" };

  const METHOD_NAME = { gt: "Ground truth", beta: "Beta-Splatting", mcmc: "3DGS-MCMC", improved: "ImprovedGS", ours: "AMPS (ours)" };

  // Supplementary Table 11: final composition (G, B, T %) and primitive count (M).
  const COMPOSITION = {
    garden: [68, 29, 3, 3.78], bonsai: [38, 62, 0, 1.43], room: [38, 61, 0, 1.43], stump: [63, 32, 5, 2.00],
    treehill: [71, 22, 7, 1.50], flowers: [67, 28, 5, 1.50], truck: [57, 38, 5, 1.50],
    drjohnson: [46, 54, 0, 1.43], playroom: [45, 54, 1, 0.96],
  };

  /* ------------------------------------------------------------ comparison slider */

  function makeCompare(el) {
    el.innerHTML = `
      <img class="base" alt="">
      <div class="top"><img alt=""></div>
      <div class="bar"></div>
      <div class="knob" role="slider" tabindex="0" aria-label="Comparison divider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50">
        <svg viewBox="0 0 24 24"><use href="#i-lr"/></svg>
      </div>
      <span class="tag l"></span><span class="tag r"></span>`;
    const base = $(".base", el), top = $(".top img", el), knob = $(".knob", el);
    const tagL = $(".tag.l", el), tagR = $(".tag.r", el);
    let pos = 50, dragging = false;

    const set = (p) => {
      pos = Math.max(0, Math.min(100, p));
      el.style.setProperty("--pos", pos + "%");
      knob.setAttribute("aria-valuenow", Math.round(pos));
    };
    const fromEvent = (e) => {
      const r = el.getBoundingClientRect();
      set(((e.clientX - r.left) / r.width) * 100);
    };
    el.addEventListener("pointerdown", (e) => { dragging = true; el.setPointerCapture(e.pointerId); fromEvent(e); });
    el.addEventListener("pointermove", (e) => { if (dragging) fromEvent(e); });
    el.addEventListener("pointerup", () => { dragging = false; });
    el.addEventListener("pointercancel", () => { dragging = false; });
    knob.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 10 : 2;
      if (e.key === "ArrowLeft") { set(pos - step); e.preventDefault(); }
      if (e.key === "ArrowRight") { set(pos + step); e.preventDefault(); }
      if (e.key === "Home") { set(0); e.preventDefault(); }
      if (e.key === "End") { set(100); e.preventDefault(); }
    });
    set(50);

    return {
      show({ left, right, leftLabel, rightLabel, leftMeta = "", rightMeta = "", alt = "" }) {
        el.classList.add("loading");
        const pre = new Image();
        pre.onload = () => el.classList.remove("loading");
        pre.src = right;
        base.src = left; base.alt = `${leftLabel}${alt ? ", " + alt : ""}`;
        top.src = right; top.alt = `${rightLabel}${alt ? ", " + alt : ""}`;
        tagL.innerHTML = `${leftLabel}${leftMeta ? `<span class="m">${leftMeta}</span>` : ""}`;
        tagR.innerHTML = `${rightLabel}${rightMeta ? `<span class="m">${rightMeta}</span>` : ""}`;
      },
    };
  }

  function makeTabs(container, ids, onSelect, initial) {
    container.innerHTML = ids.map((id) => {
      const ds = DATASET[id] ? `<span class="ds">${DS_SHORT[DATASET[id]]}</span>` : "";
      return `<button class="tab" role="tab" aria-selected="false" data-id="${id}">${id[0].toUpperCase() + id.slice(1)}${ds}</button>`;
    }).join("");
    const select = (id) => {
      $$(".tab", container).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.id === id)));
      onSelect(id);
    };
    container.addEventListener("click", (e) => {
      const b = e.target.closest(".tab");
      if (b) select(b.dataset.id);
    });
    select(initial || ids[0]);
  }

  function segmented(group, attr, onChange) {
    group.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$("button", group).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      onChange(b.dataset[attr]);
    });
    const cur = $('button[aria-pressed="true"]', group);
    return cur ? cur.dataset[attr] : null;
  }

  /* ------------------------------------------------------------ split video (hero + decomposition) */

  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // One composite video holds every layer; the canvas draws the left layer, then the right
  // layer from the divider onward. One decoder, so the two sides can never drift apart.
  function makeSplitVideo(el, { rect, left, right, eager = false }) {
    const canvas = $("canvas", el), ctx = canvas.getContext("2d", { alpha: false });
    const W = canvas.width, H = canvas.height;
    const knob = $(".knob", el), toggle = $(".playtoggle", el);
    const video = document.createElement("video");
    video.muted = true; video.loop = true; video.playsInline = true;
    video.setAttribute("playsinline", ""); video.setAttribute("muted", "");
    video.preload = eager ? "auto" : "none";
    const poster = new Image();
    let pos = 0.5, visible = false, userPaused = REDUCED_MOTION, raf = 0, pendingSrc = null, dragging = false;

    function draw() {
      const s = video.readyState >= 2 ? video : (poster.complete && poster.naturalWidth ? poster : null);
      if (!s) return;
      const [lx, ly] = rect(left), [rx, ry] = rect(right);
      ctx.drawImage(s, lx, ly, W, H, 0, 0, W, H);
      const x = Math.round(pos * W);
      if (x < W) ctx.drawImage(s, rx + x, ry, W - x, H, x, 0, W - x, H);
    }
    // Redraw on every display refresh. requestVideoFrameCallback would do less work,
    // but its callback timing is jittery in some browsers and made playback stutter.
    function loop() {
      draw();
      raf = video.paused ? 0 : requestAnimationFrame(loop);
    }
    function stopLoop() {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    function sync() {
      const shouldPlay = visible && !userPaused;
      if (shouldPlay && pendingSrc) { video.src = pendingSrc; pendingSrc = null; }
      if (shouldPlay && video.paused) video.play().then(() => { if (!raf) loop(); }).catch(() => { userPaused = true; sync(); });
      if (!shouldPlay && !video.paused) video.pause();
      el.classList.toggle("paused", !shouldPlay);
      toggle.setAttribute("aria-label", shouldPlay ? "Pause video" : "Play video");
    }
    function setPos(p) {
      pos = Math.max(0, Math.min(1, p));
      el.style.setProperty("--pos", pos * 100 + "%");
      knob.setAttribute("aria-valuenow", Math.round(pos * 100));
      if (!raf) draw();
    }

    video.addEventListener("loadeddata", draw);
    video.addEventListener("seeked", draw);
    poster.addEventListener("load", draw);

    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".playtoggle")) return;
      dragging = true; el.setPointerCapture(e.pointerId);
      const r = el.getBoundingClientRect(); setPos((e.clientX - r.left) / r.width);
    });
    el.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const r = el.getBoundingClientRect(); setPos((e.clientX - r.left) / r.width);
    });
    el.addEventListener("pointerup", () => { dragging = false; });
    el.addEventListener("pointercancel", () => { dragging = false; });
    knob.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      const keys = { ArrowLeft: pos - step, ArrowRight: pos + step, Home: 0, End: 1 };
      if (e.key in keys) { setPos(keys[e.key]); e.preventDefault(); }
    });
    toggle.addEventListener("click", () => { userPaused = !userPaused; sync(); });

    new IntersectionObserver(([en]) => { visible = en.isIntersecting; sync(); }, { threshold: 0.25 }).observe(el);
    setPos(0.5);

    return {
      load(src, posterSrc) {
        poster.src = posterSrc;
        if (visible && !userPaused) { video.src = src; pendingSrc = null; }
        else { pendingSrc = src; if (eager) { video.src = src; pendingSrc = null; } }
        stopLoop();
        sync();
      },
      setLayers(l, r) { left = l; right = r; if (!raf) draw(); },
    };
  }

  (function heroSplit() {
    const el = $("#hero-split");
    if (!el) return;
    // Stacked 1280x1440: AMPS render on top, type-colored render below.
    const player = makeSplitVideo(el, {
      rect: (k) => (k === "types" ? [0, 720] : [0, 0]),
      left: "render", right: "types", eager: true,
    });
    const show = (scene) => player.load(`./static/videos/hero/${scene}.mp4`, `./static/videos/hero/${scene}.jpg`);
    show(segmented($("#hero-scene"), "scene", show));
  })();

  (function decompSplit() {
    const el = $("#decomp-split");
    if (!el) return;
    // 2x2 grid, 960x540 cells: [full | gaussians] / [betas | triangles].
    const CELLS = { full: [0, 0], gaussians: [960, 0], betas: [0, 540], triangles: [960, 540] };
    const NAMES = { gaussians: "Gaussians only", betas: "Betas only", triangles: "Triangles only" };
    const NO_TRI = { bonsai: true, counter: true }; // 0% Triangles in the final model (suppl. Table 11)
    const player = makeSplitVideo(el, { rect: (k) => CELLS[k], left: "full", right: "betas" });
    const tagR = $(".tag.r", el), cap = $("#decomp-cap"), layerGroup = $("#decomp-layer");
    const triBtn = $('[data-layer="triangles"]', layerGroup);
    let scene = "bicycle", layer = "betas";

    function render() {
      tagR.textContent = NAMES[layer];
      player.setLayers("full", layer);
      cap.textContent = NO_TRI[scene]
        ? `Each layer renders the same camera path with only one primitive type switched on. ${scene[0].toUpperCase() + scene.slice(1)} ends with essentially no Triangles, so that layer is empty here.`
        : "Each layer renders the same camera path with only one primitive type switched on.";
    }
    function pickLayer(l) {
      layer = l;
      $$("button", layerGroup).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.layer === l)));
      render();
    }
    layer = segmented(layerGroup, "layer", pickLayer);
    segmented($("#decomp-scene"), "scene", (s) => {
      scene = s;
      triBtn.disabled = !!NO_TRI[s];
      triBtn.title = NO_TRI[s] ? "No Triangles in this scene" : "";
      if (NO_TRI[s] && layer === "triangles") pickLayer("betas");
      player.load(`./static/videos/decomp/${s}.mp4`, `./static/videos/decomp/${s}.jpg`);
      render();
    });
    player.load("./static/videos/decomp/bicycle.mp4", "./static/videos/decomp/bicycle.jpg");
    render();
  })();

  /* ------------------------------------------------------------ per-type viewer */

  (function typesViewer() {
    const el = $("#types-cmp");
    if (!el) return;
    const cmp = makeCompare(el);
    const bar = $("#types-bar"), legend = $("#types-legend");
    const layerName = { gaussians: "Gaussians", betas: "Betas", triangles: "Triangles" };
    let scene = "garden";
    let layer = segmented($("#types-layer"), "layer", (l) => { layer = l; render(); });

    function render() {
      cmp.show({
        left: `${IMG}/types/${scene}/render.webp`,
        right: `${IMG}/types/${scene}/${layer}.webp`,
        leftLabel: "Render",
        rightLabel: `${layerName[layer]} only`,
        rightMeta: "contribution",
        alt: scene,
      });
      const [g, b, t, n] = COMPOSITION[scene];
      bar.innerHTML = [[g, "var(--gauss)"], [b, "var(--beta)"], [t, "var(--tri)"]]
        .filter(([v]) => v > 0)
        .map(([v, c]) => `<span style="flex-grow:${v};--c:${c}"></span>`).join("");
      legend.innerHTML =
        `<span><i class="swatch sw-g"></i>Gaussians <b>${g}%</b></span>` +
        `<span><i class="swatch sw-b"></i>Betas <b>${b}%</b></span>` +
        `<span><i class="swatch sw-t"></i>Triangles <b>${t}%</b></span>` +
        `<span style="color:var(--muted)">${n.toFixed(2)}M primitives in the final ${scene} model</span>`;
    }
    makeTabs($("#types-tabs"), Object.keys(COMPOSITION), (id) => { scene = id; render(); }, "garden");
  })();

  /* ------------------------------------------------------------ baseline comparison */

  (function baselineViewer() {
    const el = $("#cmp-main");
    if (!el) return;
    const cmp = makeCompare(el);
    let scene = "garden";
    let method = segmented($("#cmp-method"), "m", (m) => { method = m; render(); });
    const meta = (s, m) => (PSNR[s] && PSNR[s][m] ? `${PSNR[s][m].toFixed(2)} dB` : "");

    function render() {
      cmp.show({
        left: `${IMG}/compare/${scene}/${method}.webp`,
        right: `${IMG}/compare/${scene}/ours.webp`,
        leftLabel: METHOD_NAME[method],
        rightLabel: "AMPS (ours)",
        leftMeta: meta(scene, method),
        rightMeta: meta(scene, "ours"),
        alt: scene,
      });
    }
    makeTabs($("#cmp-tabs"), Object.keys(PSNR), (id) => { scene = id; render(); }, "garden");
  })();

  /* ------------------------------------------------------------ routing playground */

  (function routing() {
    const root = $("#routing-play");
    if (!root) return;
    const TAU = 4;
    // Supplementary Eq. 15: rows G, B, T; columns f_far, f_spec, f_close, f_edge, f_vis, bias.
    const PAPER = {
      gauss: [0.0, -2.0, 0.0, 0.6, 0.1, 3.0],
      beta: [-1.0, 3.0, 1.5, 0.2, 0.6, 0.0],
      tri: [2.0, -1.0, 0.0, 0.0, 0.0, 1.0],
      triIndoor: [1.0, -0.5, 0.0, 0.0, 0.0, 0.0],
    };
    const FEATS = [
      ["far", "Mean depth beyond the scene's far threshold"],
      ["spec", "Specular residual over its footprint"],
      ["close", "Very close to some camera"],
      ["edge", "Edge-map response over its footprint"],
      ["vis", "Visible in many training views"],
    ];
    const COLS = ["far", "spec", "close", "edge", "vis", "bias"];
    const TYPES = [["gauss", "Gaussian", "var(--gauss)", "#i-gauss"], ["beta", "Beta", "var(--beta)", "#i-beta"], ["tri", "Triangle", "var(--tri)", "#i-tri"]];

    const indoor = $("#indoor"), tauIn = $("#tau"), wmat = $("#wmat"), wstate = $("#wstate");
    const paperRow = (k) => (k === "tri" && indoor.checked ? PAPER.triIndoor : PAPER[k]).slice();
    let W = { gauss: paperRow("gauss"), beta: paperRow("beta"), tri: paperRow("tri") };

    $("#feat-sliders").innerHTML = FEATS.map(([id, desc]) => `
      <div class="feat">
        <label for="f-${id}">f<sub>${id}</sub></label>
        <input type="range" id="f-${id}" min="0" max="1" step="0.01" value="0">
        <output id="o-${id}">0.00</output>
        <div class="desc">${desc}</div>
      </div>`).join("");

    $("#probs").innerHTML = TYPES.map(([k, name, c, icon]) => `
      <div class="prob" style="--c:${c}">
        <div class="name"><svg class="glyph" style="width:20px;height:20px"><use href="${icon}"/></svg>${name}</div>
        <div class="track"><div class="fill" id="p-${k}"></div></div>
        <div class="v" id="v-${k}">0%</div>
      </div>`).join("");

    function buildMatrix() {
      wmat.innerHTML =
        `<tr><th></th>${COLS.map((h) => `<th>${h}</th>`).join("")}</tr>` +
        TYPES.map(([k, name, c]) => `<tr><td class="rowh"><span class="swatch" style="--c:${c}"></span> ${name[0]}</td>` +
          W[k].map((v, ci) => `<td><input type="number" step="0.1" value="${v.toFixed(1)}" data-k="${k}" data-c="${ci}" aria-label="W ${name} ${COLS[ci]}"></td>`).join("") +
          `</tr>`).join("");
      markEdits();
    }

    function markEdits() {
      let edited = 0;
      $$("input", wmat).forEach((inp) => {
        const diff = Math.abs(W[inp.dataset.k][+inp.dataset.c] - paperRow(inp.dataset.k)[+inp.dataset.c]) > 1e-9;
        inp.parentElement.classList.toggle("edited", diff);
        edited += diff;
      });
      const tauEdited = Math.abs(parseFloat(tauIn.value) - TAU) > 1e-9;
      tauIn.classList.toggle("edited", tauEdited);
      wstate.textContent = edited || tauEdited ? "Edited, no longer the paper's values" : "";
    }

    function update() {
      const f = FEATS.map(([id]) => parseFloat($(`#f-${id}`).value));
      FEATS.forEach(([id], i) => { $(`#o-${id}`).textContent = f[i].toFixed(2); });
      const fv = [...f, 1];
      const tau = isFinite(parseFloat(tauIn.value)) ? parseFloat(tauIn.value) : TAU;
      const logits = TYPES.map(([k]) => tau * W[k].reduce((acc, w, i) => acc + w * fv[i], 0));
      const m = Math.max(...logits);
      const ex = logits.map((l) => Math.exp(l - m));
      const z = ex.reduce((a, b) => a + b, 0);
      const p = ex.map((e) => e / z);
      TYPES.forEach(([k], i) => {
        $(`#p-${k}`).style.width = (p[i] * 100).toFixed(1) + "%";
        $(`#v-${k}`).textContent = (p[i] * 100).toFixed(0) + "%";
      });
      const best = p.indexOf(Math.max(...p));
      const note = p[best] < 0.7
        ? "Close call: the target type is sampled from these probabilities, so later conversion steps can still change it."
        : "A confident assignment.";
      $("#verdict").innerHTML = `Most likely type: <b>${TYPES[best][1]}</b> (${(p[best] * 100).toFixed(0)}%). ${note}`;
    }

    $("#feat-sliders").addEventListener("input", update);
    wmat.addEventListener("input", (e) => {
      const inp = e.target.closest("input");
      if (!inp) return;
      const v = parseFloat(inp.value);
      if (!isFinite(v)) return; // keep the last valid value while the cell is mid-edit
      W[inp.dataset.k][+inp.dataset.c] = v;
      markEdits();
      update();
    });
    wmat.addEventListener("change", (e) => {
      const inp = e.target.closest("input");
      if (inp) inp.value = W[inp.dataset.k][+inp.dataset.c]; // snap an emptied cell back
    });
    tauIn.addEventListener("input", () => { markEdits(); update(); });
    tauIn.addEventListener("change", () => {
      if (!isFinite(parseFloat(tauIn.value))) tauIn.value = TAU;
      markEdits();
      update();
    });
    indoor.addEventListener("change", () => { W.tri = paperRow("tri"); buildMatrix(); update(); });
    $("#w-reset").addEventListener("click", () => {
      W = { gauss: paperRow("gauss"), beta: paperRow("beta"), tri: paperRow("tri") };
      tauIn.value = TAU;
      buildMatrix();
      update();
    });
    $("#presets").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      b.dataset.p.split(",").forEach((v, i) => { $(`#f-${FEATS[i][0]}`).value = v; });
      update();
    });

    buildMatrix();
    update();
  })();

  /* ------------------------------------------------------------ quality vs storage chart */

  (function chart() {
    const host = $("#chart");
    if (!host) return;
    // Table 1 (PSNR) + Table 2 (storage, render, #prim). Label offsets keep labels clear of each other.
    const DATA = {
      mip: {
        x: [150, 1050], y: [27.25, 29.0], yStep: 0.25, xStep: 200,
        pts: [
          { n: "Beta-Splatting", s: 356, p: 28.443, prim: "3.1M", ms: 23.9, dx: -12, dy: 4, a: "end" },
          { n: "3DGS-MCMC", s: 845, p: 28.332, prim: "3.6M", ms: 19.0, dx: 12, dy: 4, a: "start" },
          { n: "Triangle-Splatting", s: 998, p: 27.41, prim: "3.4M", ms: 22.4, dx: -12, dy: 4, a: "end" },
          { n: "ImprovedGS", s: 420, p: 28.513, prim: "1.8M", ms: 7.8, dx: 12, dy: 14, a: "start" },
          { n: "AMPS (1M)", s: 185, p: 28.77, prim: "0.98M", ms: 12.7, dx: 12, dy: 4, a: "start", ours: true },
          { n: "AMPS", s: 400, p: 28.913, prim: "2.1M", ms: 15.4, dx: 12, dy: 4, a: "start", ours: true },
        ],
      },
      tt: {
        x: [150, 650], y: [23.0, 24.8], yStep: 0.25, xStep: 100,
        pts: [
          { n: "Beta-Splatting", s: 200, p: 24.557, prim: "1.8M", ms: 12.1, dx: 4, dy: 22, a: "start" },
          { n: "3DGS-MCMC", s: 438, p: 24.665, prim: "1.9M", ms: 10.3, dx: 12, dy: 4, a: "start" },
          { n: "Triangle-Splatting", s: 601, p: 23.101, prim: "2.1M", ms: 15.8, dx: -12, dy: 4, a: "end" },
          { n: "ImprovedGS", s: 296, p: 24.54, prim: "1.3M", ms: 5.5, dx: 10, dy: 20, a: "start" },
          { n: "AMPS (1M)", s: 190, p: 24.583, prim: "0.98M", ms: 9.2, dx: -4, dy: -14, a: "middle", ours: true },
          { n: "AMPS", s: 254, p: 24.595, prim: "1.4M", ms: 10.1, dx: 8, dy: -14, a: "start", ours: true },
        ],
      },
    };
    const W = 1000, H = 400, M = { l: 64, r: 30, t: 20, b: 52 };
    const tip = document.createElement("div");
    tip.className = "tip";
    host.appendChild(tip);

    function draw(key) {
      const d = DATA[key];
      const sx = (v) => M.l + ((v - d.x[0]) / (d.x[1] - d.x[0])) * (W - M.l - M.r);
      const sy = (v) => H - M.b - ((v - d.y[0]) / (d.y[1] - d.y[0])) * (H - M.t - M.b);
      let g = "";
      for (let v = d.y[0]; v <= d.y[1] + 1e-9; v += d.yStep) {
        g += `<line class="gridl" x1="${M.l}" x2="${W - M.r}" y1="${sy(v)}" y2="${sy(v)}"/>`;
        g += `<text x="${M.l - 10}" y="${sy(v) + 4}" text-anchor="end">${v.toFixed(2)}</text>`;
      }
      for (let v = Math.ceil(d.x[0] / d.xStep) * d.xStep; v <= d.x[1]; v += d.xStep) {
        g += `<text x="${sx(v)}" y="${H - M.b + 20}" text-anchor="middle">${v}</text>`;
      }
      const titles =
        `<text class="axis-title" x="${(M.l + W - M.r) / 2}" y="${H - 8}" text-anchor="middle">Storage (MB), lower is better</text>` +
        `<text class="axis-title" transform="translate(16 ${(M.t + H - M.b) / 2}) rotate(-90)" text-anchor="middle">PSNR (dB)</text>`;
      const order = [...d.pts].sort((a, b) => (a.ours === b.ours ? 0 : a.ours ? 1 : -1));
      const pts = order.map((p, i) =>
        `<circle class="pt ${p.ours ? "ours" : "base"}" cx="${sx(p.s)}" cy="${sy(p.p)}" r="${p.ours ? 7.5 : 6.5}" data-i="${d.pts.indexOf(p)}" tabindex="0" aria-label="${p.n}: ${p.p} dB, ${p.s} MB"/>` +
        `<text class="lbl ${p.ours ? "ours" : ""}" x="${sx(p.s) + p.dx}" y="${sy(p.p) + p.dy}" text-anchor="${p.a}">${p.n}</text>`).join("");
      host.querySelector("svg")?.remove();
      host.insertAdjacentHTML("afterbegin",
        `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="PSNR versus storage"><g class="axis">${g}${titles}</g>${pts}</svg>`);

      const svg = host.querySelector("svg");
      const showTip = (c) => {
        const p = d.pts[+c.dataset.i];
        const r = svg.getBoundingClientRect(), hr = host.getBoundingClientRect();
        const k = r.width / W;
        tip.innerHTML = `<b>${p.n}</b><br>${p.p.toFixed(3)} dB &middot; ${p.s} MB<br>${p.prim} primitives &middot; ${p.ms} ms / frame`;
        tip.style.left = (r.left - hr.left + +c.getAttribute("cx") * k) + "px";
        tip.style.top = (r.top - hr.top + +c.getAttribute("cy") * k) + "px";
        tip.classList.add("on");
      };
      $$(".pt", svg).forEach((c) => {
        c.addEventListener("pointerenter", () => showTip(c));
        c.addEventListener("focus", () => showTip(c));
        c.addEventListener("pointerleave", () => tip.classList.remove("on"));
        c.addEventListener("blur", () => tip.classList.remove("on"));
      });
    }
    draw(segmented($("#chart-ds"), "ds", draw));
  })();

  /* ------------------------------------------------------------ tables */

  $$("table.rank").forEach((t) => {
    const dirs = t.dataset.dirs.split(",");
    const rows = $$("tbody tr", t);
    dirs.forEach((dir, col) => {
      if (dir !== "up" && dir !== "down") return;
      const cells = rows.map((r) => r.children[col]);
      const vals = cells.map((c) => parseFloat(c.textContent));
      const uniq = [...new Set(vals.filter((v) => !isNaN(v)))].sort((a, b) => (dir === "up" ? b - a : a - b));
      cells.forEach((c, i) => {
        const r = uniq.indexOf(vals[i]);
        if (r >= 0 && r < 3) c.classList.add("r" + (r + 1));
      });
    });
  });

  /* ------------------------------------------------------------ lazy, in-view video */

  const vids = $$("video.lazy");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach(({ target: v, isIntersecting }) => {
        if (isIntersecting) {
          if (!v.src) v.src = v.dataset.src;
          v.play().catch(() => {});
        } else if (!v.paused) {
          v.pause();
        }
      });
    }, { threshold: 0.35 });
    vids.forEach((v) => io.observe(v));
  } else {
    vids.forEach((v) => { v.src = v.dataset.src; v.controls = true; });
  }

  /* ------------------------------------------------------------ nav + misc */

  const nav = $("#topnav");
  const heroLinks = $(".links");
  // Observer instead of a scroll handler, so scrolling never forces a layout read.
  new IntersectionObserver(([e]) => {
    nav.classList.toggle("show", !e.isIntersecting && e.boundingClientRect.bottom < 0);
  }).observe(heroLinks);

  const navLinks = $$(".topnav a.nl");
  const secObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      navLinks.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + e.target.id));
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  navLinks.forEach((a) => { const s = $(a.getAttribute("href")); if (s) secObs.observe(s); });

  const copyBtn = $("#copy-bib");
  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("#bib-text").textContent);
      copyBtn.textContent = "Copied";
    } catch {
      copyBtn.textContent = "Select and copy";
    }
    setTimeout(() => { copyBtn.textContent = "Copy"; }, 1600);
  });

  if (window.renderMathInElement) {
    window.renderMathInElement(document.body, {
      delimiters: [{ left: "$$", right: "$$", display: true }, { left: "\\(", right: "\\)", display: false }],
      throwOnError: false,
    });
  }
})();
