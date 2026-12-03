import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { RipSystem } from './rip.js';

const { MAPS, COSMETICS } = window.LEGLESS;

// ======================= DATA =======================
const MONSTERS = {
  stalker:  { name: 'The Stalker',  color: 0x1a1a22, eye: 0xff2200, scale: 1.0, speed: 1.0, reach: 1.3, lvl: 0,  cost: 0,   desc: 'Long thin arms. Balanced hunter. (Free)' },
  howler:   { name: 'The Howler',   color: 0x5a0f0f, eye: 0xffee00, scale: 1.2, speed: 1.1, reach: 1.5, lvl: 3,  cost: 150, desc: 'Horned screamer. Bigger reach, faster pull.' },
  crawler:  { name: 'The Crawler',  color: 0x203a20, eye: 0x66ff66, scale: 0.9, speed: 1.5, reach: 1.1, lvl: 6,  cost: 400, desc: 'Many-eyed and lightning quick. Short reach.' },
  behemoth: { name: 'The Behemoth', color: 0x30203a, eye: 0xff00ff, scale: 2.0, speed: 0.7, reach: 2.2, lvl: 10, cost: 900, desc: 'Colossal. Slow, but huge devastating reach.' }
};
const SLOT_NAMES = ['hat', 'skin', 'glasses'];
const SLOT_LABEL = { hat: 'Hats', skin: 'Fur', glasses: 'Glasses' };
const MONKEY_FUR = 0x6b4423;
const SURVIVE_XP = 100;

const KEY = 'legless-profile-v2';
let profile = { xp: 0, coins: 0, survived: 0, owned: { stalker: true }, selected: 'stalker', name: '', cosOwned: {}, equipped: { hat: '', skin: '', glasses: '' } };
try { Object.assign(profile, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch (e) {} };
const xpFor = l => 30 * l * (l - 1);                       // XP needed to reach level l
const levelOf = xp => { let l = 1; while (xp >= xpFor(l + 1)) l++; return l; };
const unlocked = k => levelOf(profile.xp) >= MONSTERS[k].lvl || !!profile.owned[k];
const skinDef = id => COSMETICS.skin.find(c => c.id === id);

// ======================= MENU / SHOP =======================
const $ = id => document.getElementById(id);
const menu = $('menu');
$('name').value = profile.name || '';
const setStatus = s => { $('status').textContent = s; };
let ws = null, tab = 'monsters';
const sendCos = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'cos', ...profile.equipped })); };
const sendMonster = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'monster', v: profile.selected })); };

function renderMenu() {
  const lv = levelOf(profile.xp);
  $('profile').textContent = `Level ${lv} • ${profile.xp - xpFor(lv)}/${xpFor(lv + 1) - xpFor(lv)} XP to next • Rounds survived: ${profile.survived} • 🪙 ${profile.coins}`;
  const tabs = $('tabs'); tabs.innerHTML = '';
  for (const [id, label] of [['monsters', 'Monsters'], ...SLOT_NAMES.map(s => [s, SLOT_LABEL[s]])]) {
    const b = document.createElement('button'); b.className = 'tab' + (tab === id ? ' on' : ''); b.textContent = id === 'monsters' ? label : 'Shop: ' + label;
    b.onclick = () => { tab = id; renderMenu(); }; tabs.appendChild(b);
  }
  const box = $('shop'); box.innerHTML = '';
  if (tab === 'monsters') {
    for (const [k, m] of Object.entries(MONSTERS)) {
      const card = document.createElement('div'); card.className = 'card' + (profile.selected === k ? ' sel' : '');
      card.innerHTML = `<b>${m.name}</b><div class="st">${m.desc}<br>Speed ×${m.speed} • Reach ${m.reach}m</div>`;
      const btn = document.createElement('button'); btn.className = 'btn';
      if (unlocked(k)) {
        btn.textContent = profile.selected === k ? 'Equipped' : 'Select'; btn.disabled = profile.selected === k;
        btn.onclick = () => { profile.selected = k; save(); renderMenu(); sendMonster(); };
      } else {
        const info = document.createElement('div'); info.className = 'st'; info.textContent = `Unlock at Level ${m.lvl} or pay ${m.cost} coins`; card.appendChild(info);
        btn.textContent = `Buy (${m.cost} 🪙)`; btn.disabled = profile.coins < m.cost;
        btn.onclick = () => { profile.coins -= m.cost; profile.owned[k] = true; profile.selected = k; save(); renderMenu(); sendMonster(); };
      }
      card.appendChild(btn); box.appendChild(card);
    }
  } else {
    for (const item of COSMETICS[tab]) {
      const on = profile.equipped[tab] === item.id, own = !!profile.cosOwned[item.id];
      const card = document.createElement('div'); card.className = 'card' + (on ? ' sel' : '');
      card.innerHTML = `<b>${item.name}</b><div class="st">${own ? 'Owned' : item.price + ' 🪙'}</div>`;
      const btn = document.createElement('button'); btn.className = 'btn';
      if (own) {
        btn.textContent = on ? 'Unequip' : 'Equip';
        btn.onclick = () => { profile.equipped[tab] = on ? '' : item.id; save(); renderMenu(); sendCos(); applyOwnLook(); };
      } else {
        btn.textContent = `Buy (${item.price} 🪙)`; btn.disabled = profile.coins < item.price;
        btn.onclick = () => { profile.coins -= item.price; profile.cosOwned[item.id] = true; profile.equipped[tab] = item.id; save(); renderMenu(); sendCos(); applyOwnLook(); };
      }
      card.appendChild(btn); box.appendChild(card);
    }
  }
}

// ======================= RENDERER / RIG =======================
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');   // real floor = y 0, so your real height matters like in Gorilla Tag
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 200);
const rig = new THREE.Group();
const EYE_Y = 0.55;
rig.position.y = EYE_Y;                                  // desktop test mode eye height
const baseY = () => (renderer.xr.isPresenting ? 0 : EYE_Y);   // VR: physics decides height (starts on the floor)
rig.add(camera); scene.add(rig);
const UP = new THREE.Vector3(0, 1, 0);
const rips = new RipSystem(scene);   // bloodless rip-apart mechanic (rip.js)
const headLight = new THREE.PointLight(0xcfe8ff, 2.2, 9, 2); camera.add(headLight);

// ======================= TEXT SPRITES =======================
function makeText(w, h, font) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false }));
  s.renderOrder = 10;
  s.userData.set = (t, col = '#fff') => { x.clearRect(0, 0, w, h); x.font = font; x.textAlign = 'center'; x.fillStyle = col; x.shadowColor = '#000'; x.shadowBlur = 6; x.fillText(t, w / 2, h * 0.68); tex.needsUpdate = true; };
  return s;
}

// ======================= ENVIRONMENTS (hub + 3 maps) =======================
let env = null;
function clearEnv() {
  rips.clear();
  if (!env) return;
  scene.remove(env.group);
  env.group.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
  });
  env = null;
}
const matStd = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.95 }, o));
function inst(list, mat, geo) {
  const m = new THREE.InstancedMesh(geo || new THREE.BoxGeometry(1, 1, 1), mat, list.length);
  const d = new THREE.Object3D();
  list.forEach((b, i) => { d.position.set(b[0], b[1], b[2]); d.scale.set(b[3], b[4], b[5]); d.rotation.set(0, b[6] || 0, 0); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
  m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; return m;
}
const HUB_ORBS = [
  { key: 'school', x: -4.5, z: -5, color: 0x66ccff },
  { key: 'backrooms', x: 0, z: -6.5, color: 0xffe066 },
  { key: 'forest', x: 4.5, z: -5, color: 0x66ff88 }
];
let lastVotes = '';
function buildHub() {
  clearEnv();
  const g = new THREE.Group();
  env = { key: 'hub', group: g, flick: [], col: [], half: 9, circle: true, orbs: [], ceil: 0 };
  scene.background = new THREE.Color(0x07070c); scene.fog = new THREE.FogExp2(0x07070c, 0.01);
  g.add(new THREE.HemisphereLight(0x7080b0, 0x101018, 1.0));
  const floor = new THREE.Mesh(new THREE.CircleGeometry(10, 40), matStd(0x15151d)); floor.rotation.x = -Math.PI / 2; g.add(floor);
  const posts = []; for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; posts.push([Math.sin(a) * 9.8, 1.5, Math.cos(a) * 9.8, 0.5, 3, 0.5]); }
  g.add(inst(posts, matStd(0x1c1c26)));
  const cl = new THREE.PointLight(0x8844ff, 6, 22, 2); cl.position.set(0, 3, 0); g.add(cl);
  for (const o of HUB_ORBS) {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.35, 20, 16), new THREE.MeshStandardMaterial({ color: o.color, emissive: o.color, emissiveIntensity: 1.2 }));
    orb.position.set(o.x, 0.7, o.z); g.add(orb);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 8, 28), new THREE.MeshBasicMaterial({ color: o.color })); ring.rotation.x = Math.PI / 2; ring.position.set(o.x, 0.05, o.z); g.add(ring);
    const pl = new THREE.PointLight(o.color, 3, 7, 2); pl.position.set(o.x, 1.2, o.z); g.add(pl);
    const label = makeText(512, 128, 'bold 56px sans-serif'); label.scale.set(2.4, 0.6, 1); label.position.set(o.x, 1.7, o.z); g.add(label);
    label.userData.set(`${MAPS[o.key].name} (0)`);
    env.orbs.push({ key: o.key, pos: new THREE.Vector3(o.x, 0.7, o.z), mesh: orb, label });
  }
  scene.add(g); lastVotes = '';
}
function buildMap(key) {
  clearEnv();
  const M = MAPS[key], g = new THREE.Group(), flick = [];
  env = { key, group: g, flick, col: M.col, half: M.half, circle: !!M.circle, ceil: M.ceil || 0 };
  if (key === 'forest') {
    scene.background = new THREE.Color(0x060a10); scene.fog = new THREE.FogExp2(0x0a1218, 0.009);
    g.add(new THREE.HemisphereLight(0x4a6090, 0x0a100a, 1.1));
    const moon = new THREE.DirectionalLight(0x7090c0, 1.0); moon.position.set(-20, 40, 10); g.add(moon);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(62, 48), matStd(0x112211)); ground.rotation.x = -Math.PI / 2; g.add(ground);
    g.add(inst(M.trees.map(t => [t.x, t.h / 2, t.z, 0.3, t.h, 0.3]), matStd(0x1f160c), new THREE.CylinderGeometry(0.5, 1, 1, 6)));
    g.add(inst(M.trees.map(t => [t.x, t.h * 0.95, t.z, 1.4, t.h * 0.8, 1.4]), matStd(0x112a14), new THREE.ConeGeometry(1, 1, 7)));
    const posts = []; for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; posts.push([Math.sin(a) * (M.half + 2), 2, Math.cos(a) * (M.half + 2), 0.25, 4, 0.25]); }
    g.add(inst(posts, matStd(0x1a1a1a)));
  } else if (key === 'school') {
    scene.background = new THREE.Color(0x0a0e0e); scene.fog = new THREE.FogExp2(0x0c1212, 0.008);
    g.add(new THREE.HemisphereLight(0x8fa0b0, 0x2a2a2a, 1.2));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), matStd(0x34443e)); floor.rotation.x = -Math.PI / 2; g.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), matStd(0x222a2a, { side: THREE.DoubleSide })); ceil.rotation.x = Math.PI / 2; ceil.position.y = 3.2; g.add(ceil);
    g.add(inst(M.walls.map(w => [w[0], w[4] / 2, w[1], w[2], w[4], w[3]]), matStd(0x9aaaa2)));
    g.add(inst(M.desks.map(d => [d[0], d[4] / 2, d[1], d[2], d[4], d[3], d[5]]), matStd(0x6b4a2b)));
    g.add(inst(M.lockers.map(l => [l[0], l[3] / 2, l[1], l[2], l[3], l[4]]), matStd(0x2f7a7a)));
    for (const [x, z] of M.lights.filter((_, i) => i % 2 === 0 || i % 3 === 0).slice(0, 10)) {
      const l = new THREE.PointLight(0xffe8c0, 14, 24, 2); l.position.set(x, 2.8, z); g.add(l); flick.push({ l, base: 14, ph: Math.random() * 10 });
    }
  } else if (key === 'backrooms') {
    scene.background = new THREE.Color(0x2a2410); scene.fog = new THREE.FogExp2(0x2a2410, 0.011);
    const hemi = new THREE.HemisphereLight(0xfff2a0, 0x6a5a20, 1.5); g.add(hemi); flick.push({ l: hemi, base: 1.5, ph: 0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), matStd(0x7f6e32)); floor.rotation.x = -Math.PI / 2; g.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), matStd(0xa89a60, { side: THREE.DoubleSide })); ceil.rotation.x = Math.PI / 2; ceil.position.y = 3; g.add(ceil);
    g.add(inst(M.walls.map(w => [w[0], w[4] / 2, w[1], w[2], w[4], w[3]]), matStd(0xb8a24c)));
    g.add(inst(M.lights.map(p => [p[0], 2.96, p[1], 1.6, 0.05, 0.8]), new THREE.MeshBasicMaterial({ color: 0xfffbd0 })));
  }
  scene.add(g);
}
function placeInHub() {
  rig.position.set((Math.random() - 0.5) * 3, baseY(), 2 + Math.random() * 2); rig.rotation.y = 0; resetPhys();
}

// ======================= HUD =======================
const hudCanvas = document.createElement('canvas'); hudCanvas.width = 512; hudCanvas.height = 256;
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
const hud = new THREE.Sprite(new THREE.SpriteMaterial({ map: hudTex, transparent: true, depthTest: false, fog: false }));
hud.scale.set(0.9, 0.45, 1); hud.position.set(0, 0.35, -1.3); hud.renderOrder = 999; camera.add(hud);
let toastText = '', toastUntil = 0;
const toast = (s, sec = 4) => { toastText = s; toastUntil = performance.now() + sec * 1000; };
function drawHUD(lines) {
  const c = hudCtx; c.clearRect(0, 0, 512, 256);
  c.textAlign = 'center'; c.shadowColor = '#000'; c.shadowBlur = 8;
  c.font = 'bold 32px monospace'; c.fillStyle = '#c7ff6a'; c.fillText(lines[0] || '', 256, 50);
  c.font = '24px monospace'; c.fillStyle = '#e8f0e0'; c.fillText(lines[1] || '', 256, 92);
  c.font = '20px monospace'; c.fillStyle = '#ffd866'; c.fillText(lines[2] || '', 256, 126);
  if (performance.now() < toastUntil) { c.font = 'bold 28px monospace'; c.fillStyle = '#ff6a5a'; c.fillText(toastText, 256, 200); }
  hudTex.needsUpdate = true;
}

// ======================= AUDIO =======================
let ac = null, master = null, monsterDist = 99;
function initAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = 0.6; master.connect(ac.destination);
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180;
  const g = ac.createGain(); g.gain.value = 0.05; f.connect(g); g.connect(master);
  [43, 45.5, 86].forEach(fr => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(f); o.start(); });
  scheduleBeat();
}
function thump() {
  if (!ac) return; const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.15);
  g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.22);
}
function scream(low) {
  if (!ac) return; const t = ac.currentTime;
  const buf = ac.createBuffer(1, ac.sampleRate * 0.7, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource(); src.buffer = buf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
  bp.frequency.setValueAtTime(low ? 200 : 600, t); bp.frequency.exponentialRampToValueAtTime(low ? 500 : 1900, t + 0.6);
  const g = ac.createGain(); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  src.connect(bp); bp.connect(g); g.connect(master); src.start(t);
}
function tearSound() {
  if (!ac) return; const t = ac.currentTime;
  const buf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.35 ? 1 : 0.15);
  const src = ac.createBufferSource(); src.buffer = buf;
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
  const g = ac.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  src.connect(hp); hp.connect(g); g.connect(master); src.start(t);
  const o = ac.createOscillator(), og = ac.createGain();   // low "thud" as pieces land
  o.frequency.setValueAtTime(90, t + 0.05); o.frequency.exponentialRampToValueAtTime(35, t + 0.3);
  og.gain.setValueAtTime(0.5, t + 0.05); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  o.connect(og); og.connect(master); o.start(t + 0.05); o.stop(t + 0.4);
}
function scheduleBeat() {
  let wait = 1500;
  if (phase === 'playing' && me.role === 'monkey' && me.alive && monsterDist < 28) {
    thump(); setTimeout(thump, 170); wait = 350 + (monsterDist / 28) * 1100;
  }
  setTimeout(scheduleBeat, wait);
}

// ======================= OWN HANDS =======================
const HAND_R = 0.1;        // hand collision radius (m)
const ARM_SCALE = 1.3;     // your virtual arms are 30% longer than your real ones so you can reach the ground
function makeHandMesh() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), new THREE.MeshStandardMaterial({ color: MONKEY_FUR, roughness: 0.9 }));
  m.scale.set(1, 0.75, 1.25); return m;
}
const ctrls = [0, 1].map(i => {
  const c = renderer.xr.getController(i);
  const h3 = new THREE.Object3D(); rig.add(h3);          // the visible/virtual hand (rig-local), driven by movement code
  const mesh = makeHandMesh(); h3.add(mesh);
  c.userData = { gp: null, hand: '', mesh, h3, vh: new THREE.Vector3(), prevVh: null };
  c.addEventListener('connected', e => { c.userData.gp = e.data.gamepad || null; c.userData.hand = e.data.handedness || ''; });
  c.addEventListener('disconnected', () => { c.userData.gp = null; });
  c.addEventListener('selectstart', () => tryDash());
  rig.add(c); return c;
});
const proxies = [-1, 1].map(side => {
  const o = new THREE.Object3D(); o.position.set(side * 0.3, -0.3, -0.6); camera.add(o);
  const m = makeHandMesh(); o.add(m); o.userData.mesh = m; o.userData.side = side; return o;
});
function orderedCtrls() {
  if (ctrls[0].userData.hand === 'right' || ctrls[1].userData.hand === 'left') return [ctrls[1], ctrls[0]];
  return ctrls;
}
const handObjs = () => (renderer.xr.isPresenting ? orderedCtrls().map(c => c.userData.h3) : proxies);

// ======================= GAME STATE =======================
let myId = 0, roomCode = '', phase = 'lobby', tl = 0, hs = 0, nPlayers = 0, aliveMonkeys = 0, myVote = '', lastVoteSent = 0;
let votes = { school: 0, backrooms: 0, forest: 0 };
const me = { role: 'monkey', alive: true, monster: 'stalker' };
const avatars = new Map();
let dashUntil = 0, dashReady = 0;

function applyOwnLook() {
  const def = me.role === 'monster' ? MONSTERS[me.monster] : null;
  const sk = !def ? skinDef(profile.equipped.skin) : null;
  const col = def ? def.color : sk ? sk.color : MONKEY_FUR;
  const sc = def ? def.scale : 1;
  for (const o of [...ctrls, ...proxies]) {
    const mesh = o.userData.mesh;
    mesh.material.color.setHex(col); mesh.scale.set(sc, 0.75 * sc, 1.25 * sc);
    mesh.material.emissive.setHex(def ? def.eye : sk && sk.emissive ? sk.emissive : 0);
    mesh.material.emissiveIntensity = def ? 0.25 : sk && sk.emissive ? 0.6 : 0;
  }
  headLight.color.setHex(def ? def.eye : me.role === 'spectator' ? 0x6688ff : 0xcfe8ff);
  headLight.intensity = me.role === 'spectator' ? 1 : def ? 3.2 : 2.2;
}

// ======================= AVATARS =======================
const v3 = () => new THREE.Vector3();
function hatMesh(id) {
  const g = new THREE.Group();
  const M = (c, e) => new THREE.MeshStandardMaterial({ color: c, emissive: e || 0, roughness: 0.7 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  if (id === 'partyhat') { add(new THREE.ConeGeometry(0.1, 0.28, 12), M(0xff4fa0), 0, 0.3, 0); add(new THREE.SphereGeometry(0.03, 8, 6), M(0xffee44), 0, 0.45, 0); }
  else if (id === 'tophat') { add(new THREE.CylinderGeometry(0.1, 0.1, 0.24, 14), M(0x111111), 0, 0.28, 0); add(new THREE.CylinderGeometry(0.18, 0.18, 0.02, 16), M(0x111111), 0, 0.16, 0); }
  else if (id === 'cowboy') { add(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 18), M(0x7a4a22), 0, 0.17, 0); add(new THREE.CylinderGeometry(0.1, 0.12, 0.14, 14), M(0x7a4a22), 0, 0.24, 0); }
  else if (id === 'crown') {
    add(new THREE.CylinderGeometry(0.12, 0.1, 0.08, 14), M(0xffcc22, 0x553300), 0, 0.2, 0);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.ConeGeometry(0.025, 0.08, 6), M(0xffcc22, 0x553300), Math.sin(a) * 0.1, 0.28, Math.cos(a) * 0.1); }
  } else if (id === 'halo') { const t = add(new THREE.TorusGeometry(0.13, 0.014, 8, 24), new THREE.MeshBasicMaterial({ color: 0xffee66 }), 0, 0.36, 0); t.rotation.x = Math.PI / 2; }
  return g;
}
function glassesMesh(id) {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const blk = new THREE.MeshStandardMaterial({ color: 0x050505 });
  if (id === 'shades') { for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.075, 0.045, 0.01), blk, s * 0.05, 0.02, -0.178); add(new THREE.BoxGeometry(0.03, 0.01, 0.01), blk, 0, 0.03, -0.178); }
  else if (id === 'monocle') { const t = add(new THREE.TorusGeometry(0.035, 0.005, 6, 16), new THREE.MeshStandardMaterial({ color: 0xffcc22, emissive: 0x442200 }), 0.05, 0.02, -0.176); t.rotation.y = 0; }
  else if (id === 'goggles') { for (const s of [-1, 1]) { const c = add(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), new THREE.MeshStandardMaterial({ color: 0x333333 }), s * 0.055, 0.02, -0.175); c.rotation.x = Math.PI / 2; const l = add(new THREE.CylinderGeometry(0.035, 0.035, 0.032, 14), new THREE.MeshBasicMaterial({ color: 0x66ccff }), s * 0.055, 0.02, -0.176); l.rotation.x = Math.PI / 2; } }
  else if (id === 'heart') { for (const s of [-1, 1]) { const h = add(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3070 }), s * 0.052, 0.02, -0.176); h.scale.set(1, 0.9, 0.25); } }
  return g;
}
function buildLook(av, kind, cos) {
  av.g.clear(); av.sig = kind + '|' + cos.join(',');
  const mon = MONSTERS[kind]; const s = mon ? mon.scale : 1; av.scale = s;
  const ghost = kind === 'ghost';
  const sk = (!mon && !ghost) ? skinDef(cos[1]) : null;
  const col = ghost ? 0x88aaff : mon ? mon.color : sk ? sk.color : MONKEY_FUR;
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, transparent: ghost, opacity: ghost ? 0.25 : 1, emissive: sk && sk.emissive ? sk.emissive : 0, emissiveIntensity: sk && sk.emissive ? 0.6 : 0 });
  const head = new THREE.Group();
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17 * s, 16, 12), mat); head.add(skull);
  if (!mon) {
    const tan = new THREE.MeshStandardMaterial({ color: ghost ? 0xaabbff : sk ? 0xd8b890 : 0xd2a679, transparent: ghost, opacity: ghost ? 0.25 : 1 });
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), tan); face.position.set(0, -0.03, -0.1); face.scale.set(1, 0.9, 0.7); head.add(face);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), tan); ear.position.set(sx * 0.17, 0.02, 0); head.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: ghost ? 0xffffff : 0x111111 })); eye.position.set(sx * 0.05, 0.02, -0.16); head.add(eye);
    }
    if (!ghost) { if (cos[0]) head.add(hatMesh(cos[0])); if (cos[2]) head.add(glassesMesh(cos[2])); }
  } else {
    const eyeMat = new THREE.MeshBasicMaterial({ color: mon.eye });
    const eyes = kind === 'crawler' ? [[-.08, .06], [.08, .06], [-.04, 0], [.04, 0], [-.1, -.05], [.1, -.05]] : [[-.07, .03], [.07, .03]];
    for (const [ex, ey] of eyes) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.03 * s, 8, 6), eyeMat); e.position.set(ex * s, ey * s, -0.15 * s); head.add(e); }
    if (kind === 'stalker') skull.scale.set(0.8, 1.5, 0.8);
    if (kind === 'howler') {
      const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.09 * s, 0.05 * s), new THREE.MeshBasicMaterial({ color: 0x110000 })); mouth.position.set(0, -0.08 * s, -0.15 * s); head.add(mouth);
      for (const sx of [-1, 1]) { const h = new THREE.Mesh(new THREE.ConeGeometry(0.04 * s, 0.2 * s, 6), new THREE.MeshStandardMaterial({ color: 0xcfc8b0 })); h.position.set(sx * 0.1 * s, 0.17 * s, 0); h.rotation.z = -sx * 0.4; head.add(h); }
    }
    if (kind === 'behemoth') for (const sx of [-1, 1]) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.035 * s, 0.18 * s, 6), new THREE.MeshStandardMaterial({ color: 0xe0d8c0 })); t.position.set(sx * 0.09 * s, -0.12 * s, -0.14 * s); t.rotation.x = -1.2; head.add(t); }
  }
  const body = new THREE.Group();
  // Gorilla body: broad shoulders and a big chest hanging under the head, tapering to the waist (no legs).
  const taper = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.4 * s, 10), mat); taper.rotation.x = Math.PI; taper.position.y = -0.3 * s; body.add(taper);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 14, 12), mat); chest.position.y = 0.0; chest.scale.set(1.35, 1.0, 0.9); body.add(chest);
  for (const sx of [-1, 1]) { const sh = new THREE.Mesh(new THREE.SphereGeometry(0.1 * s, 10, 8), mat); sh.position.set(sx * 0.27 * s, 0.1 * s, 0); body.add(sh); }
  if (!mon && !ghost) {                       // lighter belly patch
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.15 * s, 12, 10), new THREE.MeshStandardMaterial({ color: sk ? 0xd8b890 : 0xa07850, roughness: 1 }));
    belly.position.set(0, -0.03 * s, -0.12 * s); belly.scale.set(1.1, 1.1, 0.5); body.add(belly);
  }
  if (kind === 'crawler') for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.5, 5), mat);
    leg.position.set(Math.sin(a) * 0.22, -0.15, Math.cos(a) * 0.22); leg.rotation.set(Math.cos(a) * 0.9, 0, -Math.sin(a) * 0.9); body.add(leg);
  }
  const hands = [0, 1].map(() => { const h = new THREE.Mesh(new THREE.SphereGeometry(0.11 * s, 10, 8), mat); h.scale.set(1, 0.75, 1.25); return h; });
  if (mon) hands.forEach(h => { h.material = new THREE.MeshStandardMaterial({ color: mon.color, emissive: mon.eye, emissiveIntensity: 0.25 }); });
  const thick = kind === 'stalker' ? 0.025 : 0.06 * s;          // thick gorilla arms (the Stalker stays spindly)
  const arms = [0, 1].map(() => { const a = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), mat); a.userData.thick = thick; return a; });
  av.head = head; av.body = body; av.hands = hands; av.arms = arms;
  av.g.add(head, body, ...hands, ...arms);
  if (av.label) av.g.add(av.label);
}
function getAvatar(id, name) {
  let av = avatars.get(id);
  if (!av) {
    av = { g: new THREE.Group(), sig: '', scale: 1, cp: v3(), tp: v3(), cq: new THREE.Quaternion(), tq: new THREE.Quaternion(), ch: [v3(), v3()], th: [v3(), v3()], first: true, name: '' };
    scene.add(av.g); avatars.set(id, av);
  }
  if (name !== av.name) {
    if (av.label) av.g.remove(av.label);
    av.label = makeText(256, 64, 'bold 34px sans-serif'); av.label.scale.set(0.8, 0.2, 1); av.label.userData.set(name);
    av.name = name; av.g.add(av.label);
  }
  return av;
}
const _e = new THREE.Euler(), _a = v3(), _b = v3(), _right = v3();
function stretch(m, a, b) {
  const d = _b.subVectors(b, a); const len = d.length() || 0.001;
  m.position.copy(a).addScaledVector(d, 0.5);
  m.scale.set(m.userData.thick, len, m.userData.thick);
  m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
}
function placeAvatar(av, dt) {
  const k = av.first ? 1 : 1 - Math.exp(-14 * dt); av.first = false;
  av.cp.lerp(av.tp, k); av.cq.slerp(av.tq, k); av.ch[0].lerp(av.th[0], k); av.ch[1].lerp(av.th[1], k);
  const s = av.scale;
  av.head.position.copy(av.cp); av.head.quaternion.copy(av.cq);
  _e.setFromQuaternion(av.cq, 'YXZ'); const yaw = _e.y;
  _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  av.body.position.set(av.cp.x, av.cp.y - 0.4 * s, av.cp.z);
  av.body.rotation.y = yaw;                                      // torso turns with your head
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    av.hands[i].position.copy(av.ch[i]); av.hands[i].quaternion.copy(av.cq);
    _a.copy(av.cp).addScaledVector(_right, side * 0.27 * s); _a.y -= 0.3 * s;   // arms start at the shoulders
    stretch(av.arms[i], _a, av.ch[i]);
  }
  if (av.label) av.label.position.set(av.cp.x, av.cp.y + 0.45 * s + 0.15, av.cp.z);
}

// ======================= NETWORK =======================
function connect() {
  const name = ($('name').value.trim() || 'Ape').slice(0, 14);
  profile.name = name; save();
  setStatus('Connecting…');
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room: $('room').value.trim(), name, monster: profile.selected, ...profile.equipped }));
  ws.onclose = () => { setStatus('Disconnected from server. Refresh to rejoin.'); toast('DISCONNECTED', 99); };
  ws.onerror = () => setStatus('Could not reach server. Is `node server.js` running?');
  ws.onmessage = ev => onMsg(JSON.parse(ev.data));
}
let vrButtonAdded = false;
function onMsg(m) {
  if (m.t === 'joined') {
    myId = m.id; roomCode = m.room;
    setStatus(`In lobby ${roomCode} (max ${m.max}). Enter VR or play on desktop. Share the code with friends!`);
    $('play').disabled = true; $('desk').style.display = '';
    if (!vrButtonAdded) { document.body.appendChild(VRButton.createButton(renderer)); vrButtonAdded = true; }
    ws.send(JSON.stringify({ t: 'want', v: $('want').checked }));
  } else if (m.t === 'full') {
    setStatus(`That lobby is full (${m.max}/${m.max}). Try another code or quick play.`); ws.close();
  } else if (m.t === 'start') {
    buildMap(m.map); myVote = '';
    const sp = m.spawns[myId];
    if (sp) { rig.position.set(sp[0], baseY(), sp[1]); rig.rotation.y = Math.atan2(sp[0], sp[1]); resetPhys(); }
    toast(m.monsterId === myId ? 'YOU ARE THE MONSTER' : MAPS[m.map].name.toUpperCase() + ' — RUN', 5);
  } else if (m.t === 'caught') {
    const killer = avatars.get(m.by), victim = avatars.get(m.id);
    const from = killer ? killer.cp.clone() : (m.by === myId ? _P.clone() : null);
    tearSound();
    if (m.id === myId) {
      const sk = skinDef(profile.equipped.skin);
      rips.ripSelf(_P.clone(), from, sk ? sk.color : MONKEY_FUR);
      scream(false); toast('YOU WERE TORN APART — spectating', 5);
    } else {
      if (victim) { rips.ripAvatar(victim, from); victim.g.visible = false; }  // pieces fly off, body hidden
      if (m.by === myId) { scream(true); toast('TORE ONE APART!', 2.5); }
    }
  } else if (m.t === 'novote') {
    toast(`Need ${m.need}+ players to start`, 4);
  } else if (m.t === 'left') {
    const av = avatars.get(m.id); if (av) { scene.remove(av.g); avatars.delete(m.id); }
  } else if (m.t === 'end') {
    onEnd(m);
  } else if (m.t === 'snap') {
    const prevPhase = phase;
    phase = m.phase; tl = m.tl; hs = m.hs; nPlayers = m.n; votes = m.v;
    if (!env || ((phase === 'lobby' || phase === 'voting') && env.key !== 'hub')) {
      if (phase === 'playing' && m.map && MAPS[m.map]) buildMap(m.map);
      else { buildHub(); placeInHub(); myVote = ''; }
    }
    if (phase === 'lobby' && prevPhase !== 'lobby') myVote = '';
    const seen = new Set(); aliveMonkeys = 0;
    for (const p of m.ps) {
      const [id, , role, mon, alive] = p;
      seen.add(id);
      if (role === 'monkey' && alive) aliveMonkeys++;
      if (id === myId) applyMyRole(role, mon, !!alive);
    }
    for (const p of m.ps) {
      const [id, name, role, mon, , pos, q, h, cos] = p;
      if (id === myId) continue;
      const av = getAvatar(id, name);
      const kind = role === 'monster' ? mon : role === 'spectator' ? 'ghost' : 'monkey';
      const sig = kind + '|' + cos.join(',');
      if (av.sig !== sig) buildLook(av, kind, cos);
      av.tp.set(pos[0], pos[1], pos[2]); av.tq.set(q[0], q[1], q[2], q[3]);
      av.th[0].set(h[0][0], h[0][1], h[0][2]); av.th[1].set(h[1][0], h[1][1], h[1][2]);
      av.g.visible = kind !== 'ghost' || me.role === 'spectator';
      av.role = role;
    }
    for (const id of [...avatars.keys()]) if (!seen.has(id)) { scene.remove(avatars.get(id).g); avatars.delete(id); }
  }
}
function applyMyRole(role, mon, alive) {
  const changed = role !== me.role || mon !== me.monster;
  me.role = role; me.monster = mon; me.alive = alive;
  if (changed) applyOwnLook();
}
function onEnd(m) {
  const s = m.stats[myId];
  if (!s || s.role === 'spectator') { toast(m.winner === 'monster' ? 'THE MONSTER WINS' : 'THE MONKEYS WIN', 6); return; }
  const survived = s.role === 'monkey' ? s.alive : m.winner === 'monster';
  let xp = 0, coins = 0;
  if (s.role === 'monkey') { coins = s.alive ? 40 : 5; if (s.alive) xp = SURVIVE_XP; }
  else { coins = s.caught * 10 + (survived ? 50 : 5); if (survived) xp = SURVIVE_XP; }
  const before = levelOf(profile.xp);
  profile.xp += xp; profile.coins += coins; if (survived) profile.survived++;
  save(); renderMenu();
  const after = levelOf(profile.xp);
  toast(`${survived ? 'SURVIVED' : 'YOU DIED'}  +${xp}XP +${coins}🪙${after > before ? '  LEVEL ' + after + '!' : ''}`, 7);
}

// ======================= MOVEMENT (gorilla-tag style) =======================
// Your hands are your only way to move. Whenever a hand touches a surface (floor, wall, tree,
// desk, locker) and you move it, you're pushed the OPPOSITE way, so you pull and shove yourself
// along like a gorilla. Let go and you keep your momentum, then gravity takes over.
const GRAVITY = 9.8;       // m/s²
const MAX_SPEED = 8;       // launch speed cap (m/s)
const LAUNCH_MULT = 1.15;  // how much of your hand speed you keep when you let go
const AIR_DRAG = 0.15;     // gentle slow-down while airborne
const MAX_PUSH = 0.6;      // max metres moved by hand pushes in one frame
const MOVE_GAIN = 1.25;    // overall movement strength: raise to move faster per arm swing, lower to slow down
const HEAD_MIN = 0.55;     // lowest your head can go (your body hangs below it)
const BODY_DROP = 0.6;     // torso bottom is this far under your head
const vel = new THREE.Vector3();
const hist = [];
let wasTouching = false, dashPending = false;
const _d = v3(), _p0 = v3(), _p1 = v3(), _hp = v3();
const _n = v3(), _w = v3(), _dW = v3(), _push = v3(), _corr = v3(), _sh = v3();

function resetPhys() {
  vel.set(0, 0, 0); hist.length = 0; wasTouching = false; dashPending = false;
  for (const c of ctrls) c.userData.prevVh = null;
}
function turn(a) {
  camera.getWorldPosition(_p0); rig.rotation.y += a; rig.updateMatrixWorld(true); camera.getWorldPosition(_p1);
  rig.position.x += _p0.x - _p1.x; rig.position.z += _p0.z - _p1.z;
}
function tryDash() {
  const t = performance.now() / 1000;
  if (me.role !== 'monster' || t < dashReady || hs > 0.05) return;
  dashUntil = t + 0.9; dashReady = t + 6; dashPending = true; scream(true); toast('DASH!', 0.8);
}
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'Space') tryDash(); if (e.code === 'Escape' && !renderer.xr.isPresenting) menu.style.display = ''; });
addEventListener('keyup', e => { keys[e.code] = false; });
let desktopMode = false, camPitch = 0, swing = 0;
addEventListener('mousemove', e => {
  if (!desktopMode || !(e.buttons & 1)) return;
  rig.rotation.y -= e.movementX * 0.003; camPitch = Math.max(-1.3, Math.min(1.3, camPitch - e.movementY * 0.003));
});

// Does a hand sphere at world position w touch anything? Returns penetration depth and writes the surface normal to `out`.
function handContact(w, out) {
  const r = HAND_R + 0.03;      // "touch" distance; a hand rests ~2cm inside it so contact doesn't flicker
  let best = 0;
  const floorPen = r - w.y;                                   // the floor
  if (floorPen > 0) { best = floorPen; out.set(0, 1, 0); }
  if (!env) return best;
  for (const b of env.col) {                                   // walls, trees, desks, lockers (boxes)
    if (Math.abs(w.x - b[0]) > b[2] + r || Math.abs(w.z - b[1]) > b[3] + r || w.y > b[4] + r) continue;
    const cx = Math.max(b[0] - b[2], Math.min(w.x, b[0] + b[2]));
    const cy = Math.max(0, Math.min(w.y, b[4]));
    const cz = Math.max(b[1] - b[3], Math.min(w.z, b[1] + b[3]));
    const dx = w.x - cx, dy = w.y - cy, dz = w.z - cz, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r * r) continue;
    let p, nx, ny, nz;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); p = r - d; nx = dx / d; ny = dy / d; nz = dz / d; }
    else {                                                     // hand centre is inside the box: leave by the nearest face
      const fx = b[2] - Math.abs(w.x - b[0]), fz = b[3] - Math.abs(w.z - b[1]), fy = b[4] - w.y;
      if (fy <= fx && fy <= fz) { nx = 0; ny = 1; nz = 0; p = fy + r; }
      else if (fx < fz) { nx = Math.sign(w.x - b[0]) || 1; ny = 0; nz = 0; p = fx + r; }
      else { nx = 0; ny = 0; nz = Math.sign(w.z - b[1]) || 1; p = fz + r; }
    }
    if (p > best) { best = p; out.set(nx, ny, nz); }
  }
  return best;
}

function stepGorilla(dt, mult, frozen, t) {
  const yaw = rig.rotation.y;
  const dashing = t < dashUntil;
  _push.set(0, 0, 0); _corr.set(0, 0, 0);
  let touching = false;
  for (const c of ctrls) {
    const u = c.userData;
    // Virtual hand = your real hand extended away from the shoulder, so short arms still reach the ground.
    _sh.copy(camera.position); _sh.y -= 0.2;
    u.vh.copy(c.position).sub(_sh).multiplyScalar(ARM_SCALE).add(_sh);
    u.h3.position.copy(u.vh); u.h3.quaternion.copy(c.quaternion);
    _w.copy(u.vh).applyAxisAngle(UP, yaw).add(rig.position);            // world position of the hand
    if (u.prevVh && !frozen) {
      _dW.copy(u.vh).sub(u.prevVh).applyAxisAngle(UP, yaw);             // how the hand moved this frame (world)
      const pen = handContact(_w, _n);
      if (pen > 0) {
        touching = true;
        const away = _dW.dot(_n);
        if (away > 0) _dW.addScaledVector(_n, -away);                   // moving away from the surface = letting go
        _push.addScaledVector(_dW, -mult * MOVE_GAIN);                  // hand goes one way, you go the other
        _corr.addScaledVector(_n, Math.min(Math.max(pen - 0.02, 0), 0.25));   // don't let the hand sink into the surface
      }
    }
    if (!u.prevVh) u.prevVh = new THREE.Vector3();
    u.prevVh.copy(u.vh);
    const gp = u.gp;
    if (gp && gp.axes.length >= 4 && Math.abs(gp.axes[2]) > 0.3) turn(-gp.axes[2] * dt * 1.8);
  }
  if (frozen) { vel.set(0, 0, 0); return; }
  const pl = _push.length(); if (pl > MAX_PUSH) _push.multiplyScalar(MAX_PUSH / pl);
  rig.position.add(_push).add(_corr);
  if (touching && !dashing) {
    hist.push(_push.clone().divideScalar(Math.max(dt, 1e-3))); if (hist.length > 6) hist.shift();
    vel.set(0, 0, 0); wasTouching = true;
  } else {
    if (wasTouching) {                                                  // you let go: launch with your hand speed
      _d.set(0, 0, 0); for (const h of hist) _d.add(h);
      if (hist.length) _d.divideScalar(hist.length);
      vel.copy(_d).multiplyScalar(LAUNCH_MULT);
      const sp = vel.length(); if (sp > MAX_SPEED) vel.multiplyScalar(MAX_SPEED / sp);
      hist.length = 0; wasTouching = false;
    }
    if (dashPending) {                                                  // monster dash: burst forward
      camera.getWorldDirection(_d); _d.y = 0; if (_d.lengthSq() < 1e-4) _d.set(0, 0, -1);
      _d.normalize().multiplyScalar(9); vel.set(_d.x, 1.2, _d.z); dashPending = false; hist.length = 0; wasTouching = false;
    }
    vel.y -= GRAVITY * dt;
    vel.multiplyScalar(Math.max(0, 1 - AIR_DRAG * dt));
    rig.position.addScaledVector(vel, dt);
  }
}

function collide() {
  if (!env) return;
  const R = 0.3, c = Math.cos(rig.rotation.y), s = Math.sin(rig.rotation.y);
  const lx = camera.position.x, lz = camera.position.z;
  const x0 = rig.position.x + lx * c + lz * s, z0 = rig.position.z - lx * s + lz * c;   // head position (world xz)
  const hy = rig.position.y + camera.position.y;
  let x = x0, z = z0;
  for (const b of env.col) {
    if (hy - BODY_DROP >= b[4]) continue;                         // you're above it (e.g. flying over a desk)
    const dx = x - b[0], dz = z - b[1];
    const ox = b[2] + R - Math.abs(dx), oz = b[3] + R - Math.abs(dz);
    if (ox > 0 && oz > 0) { if (ox < oz) x += (dx < 0 ? -1 : 1) * ox; else z += (dz < 0 ? -1 : 1) * oz; }
  }
  if (env.circle) { const d = Math.hypot(x, z); if (d > env.half) { x *= env.half / d; z *= env.half / d; } }
  else { const L = env.half - 0.5; x = Math.max(-L, Math.min(L, x)); z = Math.max(-L, Math.min(L, z)); }
  const cx = x - x0, cz = z - z0;
  if (cx || cz) {
    rig.position.x += cx; rig.position.z += cz;
    const len = Math.hypot(cx, cz), nx = cx / len, nz = cz / len, vn = vel.x * nx + vel.z * nz;
    if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; }           // kill speed going into the wall
  }
}
function clampHead(dt) {
  const hy = rig.position.y + camera.position.y;
  if (hy < HEAD_MIN + 0.005) {
    rig.position.y += Math.max(0, HEAD_MIN - hy); if (vel.y < 0) vel.y = 0;
    const f = Math.exp(-5 * dt); vel.x *= f; vel.z *= f;          // belly on the floor: friction slows you down
  }
  if (env && env.ceil) {
    const top = env.ceil - 0.2;
    if (hy > top) { rig.position.y -= hy - top; if (vel.y > 0) vel.y = 0; }
  }
}
function locomote(dt) {
  const t = performance.now() / 1000;
  const def = me.role === 'monster' ? MONSTERS[me.monster] || MONSTERS.stalker : null;
  const mult = def ? def.speed : 1;
  const frozen = me.role === 'monster' && phase === 'playing' && hs > 0.05;
  if (renderer.xr.isPresenting) {
    stepGorilla(dt, mult, frozen, t);
    collide();
    clampHead(dt);
  } else {
    if (desktopMode) {
      camera.rotation.x = camPitch;
      let f = 0, s = 0;
      if (keys.KeyW) f++; if (keys.KeyS) f--; if (keys.KeyD) s++; if (keys.KeyA) s--;
      const moving = f || s, dm = mult * (def && t < dashUntil ? 2.2 : 1);
      if (moving && !frozen) { _d.set(s, 0, -f).normalize().applyAxisAngle(UP, rig.rotation.y).multiplyScalar(2.2 * dm * dt); rig.position.add(_d); }
      swing += moving ? dt * 8 : 0;
      proxies.forEach((o, i) => o.position.set(o.userData.side * 0.3, -0.3, -0.6 + (moving ? Math.sin(swing + i * Math.PI) * 0.22 : 0)));
    }
    rig.position.y = EYE_Y;
    collide();
  }
}

// ======================= MAIN LOOP =======================
let lastT = performance.now(), sendAcc = 0, hudAcc = 0;
const _P = v3(), _Q = new THREE.Quaternion();
const r3 = v => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
function sendState() {
  if (!ws || ws.readyState !== 1 || !myId) return;
  camera.getWorldPosition(_P); camera.getWorldQuaternion(_Q);
  const hands = handObjs().map(o => r3(o.getWorldPosition(_hp)));
  ws.send(JSON.stringify({ t: 's', p: r3(_P), q: [+_Q.x.toFixed(3), +_Q.y.toFixed(3), +_Q.z.toFixed(3), +_Q.w.toFixed(3)], h: hands }));
}
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  proxies.forEach(o => { o.userData.mesh.visible = !renderer.xr.isPresenting; });
  ctrls.forEach(c => { c.userData.h3.visible = renderer.xr.isPresenting; });
  locomote(dt);
  camera.getWorldPosition(_P);
  if (env) {
    for (const f of env.flick) { f.ph += dt * 12; f.l.intensity = Math.max(0, f.base * (0.78 + 0.22 * Math.sin(f.ph) * Math.sin(f.ph * 2.3) + (Math.random() < 0.012 ? -0.5 : 0))); }
    if (env.key === 'hub') {
      const hp = handObjs().map(o => o.getWorldPosition(new THREE.Vector3()));
      const vs = JSON.stringify(votes);
      for (const o of env.orbs) {
        o.mesh.position.y = 0.7 + Math.sin(now / 500 + o.pos.x) * 0.05;
        o.mesh.scale.setScalar(myVote === o.key ? 1.25 + Math.sin(now / 150) * 0.05 : 1);
        if (vs !== lastVotes) o.label.userData.set(`${MAPS[o.key].name} (${votes[o.key] || 0})`, myVote === o.key ? '#ffe066' : '#fff');
        if ((phase === 'lobby' || phase === 'voting') && myVote !== o.key && now - lastVoteSent > 700 &&
          (_P.distanceTo(o.pos) < 0.75 || hp.some(h => h.distanceTo(o.pos) < 0.6))) {
          myVote = o.key; lastVoteSent = now;
          if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'vote', map: o.key }));
          lastVotes = ''; toast('Voted: ' + MAPS[o.key].name, 2);
        }
      }
      if (vs !== lastVotes) lastVotes = vs;
    }
  }
  monsterDist = 99;
  for (const av of avatars.values()) { placeAvatar(av, dt); if (av.role === 'monster') monsterDist = Math.min(monsterDist, av.cp.distanceTo(_P)); }
  rips.update(dt);
  sendAcc += dt; if (sendAcc >= 0.05) { sendAcc = 0; sendState(); }
  hudAcc += dt; if (hudAcc >= 0.2) {
    hudAcc = 0;
    const foot = `Lv ${levelOf(profile.xp)} • 🪙 ${profile.coins} • room ${roomCode}`;
    let l0 = '', l1 = '';
    if (phase === 'lobby') { l0 = 'TOUCH A MAP ORB TO VOTE'; l1 = `${nPlayers}/20 here • first vote starts 20s timer`; }
    else if (phase === 'voting') { l0 = `VOTING ${Math.ceil(tl)}s`; l1 = `Sch ${votes.school} | Back ${votes.backrooms} | For ${votes.forest}`; }
    else if (phase === 'playing') {
      if (me.role === 'monster') { l0 = hs > 0.05 ? `YOU WAKE IN ${Math.ceil(hs)}` : `HUNT!  ${fmt(tl)}`; l1 = `monkeys left: ${aliveMonkeys}`; }
      else if (me.role === 'monkey') { l0 = `SURVIVE  ${fmt(tl)}`; l1 = `monkeys left: ${aliveMonkeys}`; }
      else { l0 = 'SPECTATING'; l1 = `${fmt(tl)} • monkeys left: ${aliveMonkeys}`; }
    } else { l0 = 'ROUND OVER'; l1 = 'back to lobby soon…'; }
    drawHUD([l0, l1, foot]);
  }
  renderer.render(scene, camera);
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// ======================= UI WIRING =======================
buildHub(); placeInHub();
renderMenu(); applyOwnLook();
$('play').onclick = () => { initAudio(); connect(); };
$('want').onchange = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'want', v: $('want').checked })); };
$('desk').onclick = () => { initAudio(); desktopMode = true; menu.style.display = 'none'; };
renderer.xr.addEventListener('sessionstart', () => { initAudio(); menu.style.display = 'none'; rig.position.y = 0; resetPhys(); });
renderer.xr.addEventListener('sessionend', () => { menu.style.display = ''; renderMenu(); rig.position.y = EYE_Y; resetPhys(); });
