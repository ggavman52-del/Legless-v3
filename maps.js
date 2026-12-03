// Shared by server (require) and client (<script>): map layouts, spawns, collision, cosmetics.
(function (root) {
  'use strict';
  function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  const MAPS = {};

  // ---------------- FOREST ----------------
  (function () {
    const r = rng(77), half = 44, trees = [], spawns = [];
    for (let i = 0; i < 140; i++) {
      const a = r() * Math.PI * 2, d = 7 + r() * (half - 9);
      trees.push({ x: Math.sin(a) * d, z: Math.cos(a) * d, h: 3 + r() * 4 });
    }
    let guard = 0;
    while (spawns.length < 28 && guard++ < 3000) {
      const a = r() * Math.PI * 2, d = 26 + r() * 12, x = Math.sin(a) * d, z = Math.cos(a) * d;
      if (trees.every(t => Math.hypot(t.x - x, t.z - z) > 2)) spawns.push([x, z]);
    }
    MAPS.forest = { name: 'Dead Forest', half, circle: true, trees, spawns, monster: [0, 0], walls: [], col: trees.map(t => [t.x, t.z, 0.35, 0.35, t.h]), ceil: 0 };
  })();

  // ---------------- SCHOOL ----------------
  (function () {
    const r = rng(2024), half = 40, T = 0.4, H = 3.2;
    const walls = [], desks = [], lockers = [], spawns = [], lights = [];
    walls.push([0, -half, 2 * half + T, T, H], [0, half, 2 * half + T, T, H], [-half, 0, T, 2 * half + T, H], [half, 0, T, 2 * half + T, H]);
    for (const cx of [-30, -10, 10, 30]) for (const cz of [-30, -10, 10, 30]) {
      lights.push([cx, cz]);
      for (const sx of [-5, 5]) for (const sz of [-5, 5]) spawns.push([cx + sx, cz + sz]);
    }
    function seg(vert, line, a, b, door) {
      const g = 1.6;
      for (const [s, e] of [[a, door - g], [door + g, b]]) {
        if (e - s < 0.2) continue;
        const len = e - s, mid = (s + e) / 2;
        if (vert) walls.push([line, mid, T, len, H]); else walls.push([mid, line, len, T, H]);
      }
    }
    for (const line of [-20, 0, 20]) for (let k = 0; k < 4; k++) {
      const c0 = -half + k * 20;
      seg(true, line, c0, c0 + 20, c0 + 10 + (r() - 0.5) * 10);
      seg(false, line, c0, c0 + 20, c0 + 10 + (r() - 0.5) * 10);
    }
    for (const cx of [-30, -10, 10, 30]) for (const cz of [-30, -10, 10, 30]) {
      let placed = 0, tries = 0;
      while (placed < 5 && tries++ < 60) {
        const x = cx + (r() - 0.5) * 13, z = cz + (r() - 0.5) * 13;
        if (spawns.some(s => Math.hypot(s[0] - x, s[1] - z) < 2.6) || Math.hypot(cx - x, cz - z) < 2.6) continue;
        desks.push([x, z, 1.2, 0.6, 0.75, r() < 0.5 ? 0 : Math.PI / 2]); placed++;
      }
    }
    for (let t = -36; t <= 36; t += 2.2) {
      if (r() < 0.6) lockers.push([t, -half + 0.45, 0.5, 2.1, 0.5]);
      if (r() < 0.6) lockers.push([t, half - 0.45, 0.5, 2.1, 0.5]);
      if (r() < 0.6) lockers.push([-half + 0.45, t, 0.5, 2.1, 0.5]);
      if (r() < 0.6) lockers.push([half - 0.45, t, 0.5, 2.1, 0.5]);
    }
    // col entries: [centerX, centerZ, halfX, halfZ, height] — used for body AND hand collision
    const col = walls.map(w => [w[0], w[1], w[2] / 2, w[3] / 2, w[4]])
      .concat(desks.map(d => { const sw = Math.abs(Math.sin(d[5])) > 0.5; return [d[0], d[1], (sw ? d[3] : d[2]) / 2, (sw ? d[2] : d[3]) / 2, d[4]]; }))
      .concat(lockers.map(l => [l[0], l[1], l[2] / 2, l[4] / 2, l[3]]));
    MAPS.school = { name: 'Abandoned School', half, circle: false, walls, desks, lockers, lights, spawns, monster: [10, 10], col, ceil: H };
  })();

  // ---------------- BACKROOMS ----------------
  (function () {
    const n = 14, cell = 5, half = n * cell / 2, T = 0.4, H = 3, r = rng(4242);
    const vw = [], hw = [];
    for (let i = 0; i <= n; i++) vw.push(new Array(n).fill(true));
    for (let i = 0; i < n; i++) hw.push(new Array(n + 1).fill(true));
    const seen = [...Array(n)].map(() => Array(n).fill(false));
    const st = [[0, 0]]; seen[0][0] = true;
    while (st.length) {
      const [i, j] = st[st.length - 1], opts = [];
      if (i + 1 < n && !seen[i + 1][j]) opts.push([1, 0]);
      if (i > 0 && !seen[i - 1][j]) opts.push([-1, 0]);
      if (j + 1 < n && !seen[i][j + 1]) opts.push([0, 1]);
      if (j > 0 && !seen[i][j - 1]) opts.push([0, -1]);
      if (!opts.length) { st.pop(); continue; }
      const [di, dj] = opts[(r() * opts.length) | 0];
      if (di === 1) vw[i + 1][j] = false; else if (di === -1) vw[i][j] = false;
      else if (dj === 1) hw[i][j + 1] = false; else hw[i][j] = false;
      seen[i + di][j + dj] = true; st.push([i + di, j + dj]);
    }
    for (let i = 1; i < n; i++) for (let j = 0; j < n; j++) if (vw[i][j] && r() < 0.2) vw[i][j] = false;
    for (let i = 0; i < n; i++) for (let j = 1; j < n; j++) if (hw[i][j] && r() < 0.2) hw[i][j] = false;
    const walls = [], spawns = [], lights = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) if (vw[i][j]) walls.push([-half + i * cell, -half + j * cell + cell / 2, T, cell + T, H]);
    for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) if (hw[i][j]) walls.push([-half + i * cell + cell / 2, -half + j * cell, cell + T, T, H]);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = -half + cell * (i + 0.5), z = -half + cell * (j + 0.5);
      spawns.push([x, z]); if ((i + j) % 2 === 0) lights.push([x, z]);
    }
    const mc = -half + cell * 7.5;
    MAPS.backrooms = { name: 'The Backrooms', half, circle: false, walls, lights, spawns, monster: [mc, mc], col: walls.map(w => [w[0], w[1], w[2] / 2, w[3] / 2, w[4]]), ceil: H };
  })();

  // ---------------- COSMETICS ----------------
  const COSMETICS = {
    hat: [
      { id: 'partyhat', name: 'Party Hat', price: 50 },
      { id: 'tophat', name: 'Top Hat', price: 120 },
      { id: 'cowboy', name: 'Cowboy Hat', price: 180 },
      { id: 'crown', name: 'Gold Crown', price: 300 },
      { id: 'halo', name: 'Halo', price: 400 }
    ],
    skin: [
      { id: 'albino', name: 'Albino Fur', price: 100, color: 0xe8e4dc },
      { id: 'golden', name: 'Golden Fur', price: 150, color: 0xd4a017 },
      { id: 'blue', name: 'Arctic Blue', price: 200, color: 0x4a7fb5 },
      { id: 'shadow', name: 'Shadow Fur', price: 250, color: 0x0c0c10 },
      { id: 'lava', name: 'Lava Fur', price: 350, color: 0x8a1a00, emissive: 0xff4400 }
    ],
    glasses: [
      { id: 'shades', name: 'Sunglasses', price: 80 },
      { id: 'monocle', name: 'Monocle', price: 120 },
      { id: 'goggles', name: 'Goggles', price: 150 },
      { id: 'heart', name: 'Heart Specs', price: 200 }
    ]
  };

  const out = { MAPS, COSMETICS };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else root.LEGLESS = out;
})(typeof window !== 'undefined' ? window : globalThis);
