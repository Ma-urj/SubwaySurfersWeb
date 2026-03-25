'use strict';
// ═══════════════════════════════════════════════════════════
//  SUBWAY SURFERS  ·  HTML5 Canvas Clone
// ═══════════════════════════════════════════════════════════

const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');
const W = canvas.width;   // 480
const H = canvas.height;  // 700

// ─── Perspective Camera ──────────────────────────────────────
const VPX   = W / 2;   // vanishing-point X (screen)
const VPY   = 178;     // vanishing-point Y / horizon line
const CAM_Y = 88;      // camera height above ground (world units)
const CAM_Z = -160;    // camera Z (negative = behind world origin)
const FOCAL = 195;     // focal length

/** Project world (wx, wy, wz) → screen { x, y, s } */
function proj(wx, wy, wz) {
  const dz = wz - CAM_Z;
  const s  = FOCAL / dz;
  return { x: VPX + wx * s, y: VPY + (CAM_Y - wy) * s, s };
}

/** Fill a perspective quad from 4 projected corners */
function fillQuad(tl, tr, br, bl, color, alpha) {
  ctx.globalAlpha = alpha ?? 1;
  ctx.fillStyle   = color;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Stroke a perspective quad */
function strokeQuad(tl, tr, br, bl, color, lw) {
  ctx.strokeStyle = color;
  ctx.lineWidth   = lw;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.stroke();
}

/** Project a rectangular face (front face at given z) */
function projFace(cx, hw, yBot, yTop, z) {
  return {
    tl: proj(cx - hw, yTop, z),
    tr: proj(cx + hw, yTop, z),
    br: proj(cx + hw, yBot, z),
    bl: proj(cx - hw, yBot, z),
  };
}

// ─── World Constants ─────────────────────────────────────────
const LANE    = [-138, 0, 138];   // world-X of each lane centre
const SPAWN_Z = 720;
const EDGE_Z  = -90;
const PLR_Z   = 0;                // player world-Z (fixed)

// ─── Game State ──────────────────────────────────────────────
let gs;            // 'title' | 'play' | 'dead'
let score, coinCount, best, speed, tick, spawnIn;
let obstacles, coinItems;
let P;             // player object

function newGame() {
  score     = 0;
  coinCount = 0;
  speed     = 9;
  tick      = 0;
  spawnIn   = 75;
  obstacles = [];
  coinItems = [];
  P = {
    lane:  1,            // 0 / 1 / 2
    x:     LANE[1],      // current world-X (lerped)
    fromX: LANE[1],      // lane-switch start X
    toX:   LANE[1],      // lane-switch target X
    lerpT: 1,            // 0→1 switch progress (1 = done)
    y:     0,            // height above ground
    vy:    0,            // vertical velocity
    pose:  'run',        // 'run' | 'jump' | 'slide'
    slideTimer: 0,
    runPhase:   0,
    dead:  false,
  };
}

// ─── Input ───────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))
    e.preventDefault();
  onKey(e.code);
});

let tx0 = 0, ty0 = 0;
canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  tx0 = e.touches[0].clientX;
  ty0 = e.touches[0].clientY;
  if (gs !== 'play') startGame();
}, { passive: false });
canvas.addEventListener('touchend', e => {
  e.preventDefault();
  const dx = e.changedTouches[0].clientX - tx0;
  const dy = e.changedTouches[0].clientY - ty0;
  if (Math.abs(dx) > Math.abs(dy)) {
    onKey(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
  } else {
    onKey(dy < 0 ? 'ArrowUp' : 'ArrowDown');
  }
}, { passive: false });
canvas.addEventListener('click', () => { if (gs !== 'play') startGame(); });

function startGame() {
  newGame();
  gs = 'play';
}

function onKey(code) {
  if (gs !== 'play') { startGame(); return; }
  if (code === 'ArrowLeft'  || code === 'KeyA') shiftLane(-1);
  if (code === 'ArrowRight' || code === 'KeyD') shiftLane(+1);
  if (code === 'ArrowUp'    || code === 'KeyW' || code === 'Space') doJump();
  if (code === 'ArrowDown'  || code === 'KeyS') doSlide();
}

function shiftLane(dir) {
  if (P.lerpT < 0.35) return;
  const next = P.lane + dir;
  if (next < 0 || next > 2) return;
  P.fromX = P.x;
  P.toX   = LANE[next];
  P.lerpT = 0;
  P.lane  = next;
}

function doJump() {
  if (P.pose === 'slide') { P.pose = 'run'; return; }
  if (P.y <= 0 && P.vy === 0) { P.vy = 20; P.pose = 'jump'; }
}

function doSlide() {
  if (P.pose === 'jump') { P.vy = Math.min(P.vy, -10); return; }
  if (P.pose !== 'slide') { P.pose = 'slide'; P.slideTimer = 50; }
}

// ─── Spawning ────────────────────────────────────────────────
function spawnWave() {
  const r = Math.random();
  if (r < 0.25) {
    // Single train
    addObs('train', ri(3));
  } else if (r < 0.48) {
    // Two trains, one gap
    const gap = ri(3);
    [0,1,2].filter(i => i !== gap).forEach(i => addObs('train', i));
  } else if (r < 0.63) {
    // Hurdle
    addObs('hurdle', ri(3));
  } else if (r < 0.78) {
    // Barrier (duck under)
    addObs('barrier', ri(3));
  } else if (r < 0.88) {
    // Hurdle + barrier in different lanes
    const lanes = shuffled([0,1,2]);
    addObs('hurdle',  lanes[0]);
    addObs('barrier', lanes[1]);
  } else {
    // Coin-only wave
    spawnCoinPattern(ri(3), ri(3));
    return;
  }
  if (Math.random() < 0.5) spawnCoinPattern(ri(3), ri(3));
}

function addObs(type, lane) {
  obstacles.push({ type, lane, z: SPAWN_Z });
}

function spawnCoinPattern(lane, pattern) {
  const n = 6 + ri(5);
  for (let i = 0; i < n; i++) {
    let cy;
    switch (pattern) {
      case 0: cy = 35; break;
      case 1: cy = 30 + Math.sin(i / (n-1) * Math.PI) * 120; break;
      default: cy = 40 + Math.sin(i * 0.9) * 60; break;
    }
    coinItems.push({ x: LANE[lane], y: cy, z: SPAWN_Z + i * 62 });
  }
}

function ri(n) { return Math.floor(Math.random() * n); }
function shuffled(a) { return [...a].sort(() => Math.random() - 0.5); }

// ─── Update ──────────────────────────────────────────────────
function update() {
  if (gs !== 'play') return;
  tick++;

  // Speed ramp
  if (tick % 320 === 0 && speed < 24) speed += 1.0;

  score += speed * 0.065;

  // Lane lerp
  if (P.lerpT < 1) {
    P.lerpT = Math.min(1, P.lerpT + 0.14);
    P.x = lerp(P.fromX, P.toX, easeInOut(P.lerpT));
  }

  // Jump / gravity
  if (P.pose === 'jump' || P.vy !== 0) {
    P.vy -= 1.15;
    P.y  += P.vy;
    if (P.y <= 0) {
      P.y = 0; P.vy = 0;
      if (P.pose === 'jump') P.pose = 'run';
    }
  }

  // Slide timer
  if (P.pose === 'slide') {
    if (--P.slideTimer <= 0) P.pose = 'run';
  }

  // Run animation
  P.runPhase += 0.15;

  // Scroll world
  const dz = speed;
  obstacles.forEach(o => o.z -= dz);
  coinItems.forEach(c => c.z -= dz);
  obstacles = obstacles.filter(o => o.z > EDGE_Z);
  coinItems = coinItems.filter(c => c.z > EDGE_Z && !c.hit);

  // Spawn timer
  if (--spawnIn <= 0) {
    spawnWave();
    spawnIn = Math.max(50, 120 - Math.floor(tick / 250));
  }

  // Coin collection
  for (const c of coinItems) {
    if (!c.hit && c.z < 18 && c.z > -18 && Math.abs(P.x - c.x) < 68) {
      c.hit = true;
      coinCount++;
    }
  }

  // Obstacle collision
  for (const ob of obstacles) {
    if (hitObs(ob)) { die(); return; }
  }
}

function lerp(a, b, t) { return a + (b - a) * t; }
function easeInOut(t)  { return t < 0.5 ? 2*t*t : -1+(4-2*t)*t; }

function pBounds() {
  const hw = 20;
  return P.pose === 'slide'
    ? { minX: P.x-hw, maxX: P.x+hw, minY: 18,  maxY: 52  }
    : { minX: P.x-hw, maxX: P.x+hw, minY:  0,  maxY: 88  };
}

function obsBounds(ob) {
  const cx = LANE[ob.lane], hw = 46;
  if (ob.type === 'train')   return { minX:cx-hw, maxX:cx+hw, minY:0,  maxY:210 };
  if (ob.type === 'hurdle')  return { minX:cx-hw, maxX:cx+hw, minY:0,  maxY:55  };
  if (ob.type === 'barrier') return { minX:cx-hw, maxX:cx+hw, minY:55, maxY:190 };
}

function hitObs(ob) {
  if (ob.z > 28 || ob.z < -38) return false;
  const p = pBounds(), o = obsBounds(ob);
  return p.maxX > o.minX && p.minX < o.maxX &&
         p.maxY > o.minY && p.minY < o.maxY;
}

function die() {
  gs = 'dead';
  if (score > best) best = score;
}

// ─── Static Scenery ──────────────────────────────────────────
const BLDGS = (() => {
  const arr = [];
  let x = 0;
  while (x < W) {
    const bw = 28 + Math.random() * 58;
    const bh = 45 + Math.random() * 90;
    const wins = [];
    for (let wy = 6; wy < bh - 8; wy += 13) {
      for (let wx = 5; wx < bw - 8; wx += 11) {
        if (Math.random() < 0.55) wins.push({ dx: wx, dy: wy, lit: Math.random() < 0.5 });
      }
    }
    arr.push({ x, w: bw, h: bh, wins });
    x += bw + 3;
  }
  return arr;
})();

// ─── Draw: Background ────────────────────────────────────────
function drawBg() {
  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, VPY);
  sky.addColorStop(0, '#060d1a');
  sky.addColorStop(1, '#0f2040');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, VPY);

  // Stars
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 80; i++) {
    // Deterministic star positions
    const sx = ((i * 173 + 37) % W);
    const sy = ((i * 97  + 13) % (VPY - 20));
    const sr = i % 3 === 0 ? 1.2 : 0.6;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Buildings silhouette
  for (const b of BLDGS) {
    ctx.fillStyle = '#080e1a';
    ctx.fillRect(b.x, VPY - b.h, b.w, b.h);
    for (const w of b.wins) {
      ctx.fillStyle = w.lit ? 'rgba(255,220,80,0.65)' : 'rgba(80,130,200,0.12)';
      ctx.fillRect(b.x + w.dx, VPY - b.h + w.dy, 5, 6);
    }
  }

  // Ground below horizon
  const gnd = ctx.createLinearGradient(0, VPY, 0, H);
  gnd.addColorStop(0, '#111a0f');
  gnd.addColorStop(1, '#070d06');
  ctx.fillStyle = gnd;
  ctx.fillRect(0, VPY, W, H - VPY);
}

// ─── Draw: Track ─────────────────────────────────────────────
function drawTrack() {
  const FAR = 600, NEAR = -60;

  // Ground quad
  const gfl = proj(-260, 0, FAR), gfr = proj(260, 0, FAR);
  const gnl = proj(-260, 0, NEAR), gnr = proj(260, 0, NEAR);
  fillQuad(gfl, gfr, gnr, gnl, '#131f10');

  // Sleepers / ties
  for (let z = 30; z < FAR; z += 65) {
    const sl = proj(-175, 1, z), sr = proj(175, 1, z);
    ctx.strokeStyle = '#3a2810';
    ctx.lineWidth   = sr.s * 12;
    ctx.lineCap     = 'round';
    ctx.beginPath(); ctx.moveTo(sl.x, sl.y); ctx.lineTo(sr.x, sr.y); ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Outer rails
  for (const rx of [-168, -105, -25, 25, 105, 168]) {
    const pf = proj(rx, 2, FAR), pn = proj(rx, 2, NEAR);
    const isMain = Math.abs(rx) <= 30;
    ctx.strokeStyle = isMain ? '#888' : '#555';
    ctx.lineWidth   = pf.s * (isMain ? 5 : 4);
    ctx.beginPath(); ctx.moveTo(pf.x, pf.y); ctx.lineTo(pn.x, pn.y); ctx.stroke();
  }

  // Lane dividers (dashed)
  ctx.setLineDash([10, 14]);
  for (const lx of [-70, 70]) {
    const pf = proj(lx, 1, FAR), pn = proj(lx, 1, NEAR);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(pf.x, pf.y); ctx.lineTo(pn.x, pn.y); ctx.stroke();
  }
  ctx.setLineDash([]);
}

// ─── Draw: Obstacles ─────────────────────────────────────────
function drawObstacles() {
  const sorted = [...obstacles].sort((a, b) => b.z - a.z);
  for (const ob of sorted) {
    if (ob.z > SPAWN_Z || ob.z < EDGE_Z) continue;
    if (ob.type === 'train')   drawTrain(ob);
    if (ob.type === 'hurdle')  drawHurdle(ob);
    if (ob.type === 'barrier') drawBarrier(ob);
  }
}

function drawTrain(ob) {
  const cx = LANE[ob.lane], z = ob.z, hw = 52, h = 210, depth = 35;

  // Side face (slightly darker)
  const sideCorners = [
    proj(cx + hw, h,     z),
    proj(cx + hw, h,     z + depth),
    proj(cx + hw, 0,     z + depth),
    proj(cx + hw, 0,     z),
  ];
  fillQuad(...sideCorners, '#911520');

  // Top face
  const topCorners = [
    proj(cx - hw, h + 12, z),
    proj(cx + hw, h + 12, z),
    proj(cx + hw, h + 12, z + depth),
    proj(cx - hw, h + 12, z + depth),
  ];
  fillQuad(...topCorners, '#6e0f18');

  // Front face
  const { tl, tr, br, bl } = projFace(cx, hw, 0, h, z);
  fillQuad(tl, tr, br, bl, '#cc2233');
  strokeQuad(tl, tr, br, bl, '#ff4455', 1);

  // Window strip
  const { tl: wt, tr: wtr, br: wbr, bl: wbl } = projFace(cx, 32, 120, 172, z);
  fillQuad(wt, wtr, wbr, wbl, '#99ddff');
  // Window divider
  const wm = proj(cx, 120, z), wmt = proj(cx, 172, z);
  ctx.strokeStyle = '#3388aa';
  ctx.lineWidth   = 1.5;
  ctx.beginPath(); ctx.moveTo(wm.x, wm.y); ctx.lineTo(wmt.x, wmt.y); ctx.stroke();

  // Headlight
  const hl  = proj(cx - 20, 30, z), hr = proj(cx + 20, 30, z);
  const hlb = proj(cx - 20, 15, z), hrb= proj(cx + 20, 15, z);
  fillQuad(hl, hr, hrb, hlb, '#ffeeaa');

  // Glow
  const gc = proj(cx, 22, z);
  const gr = Math.max(4, gc.s * 30);
  const grd = ctx.createRadialGradient(gc.x, gc.y, 0, gc.x, gc.y, gr);
  grd.addColorStop(0, 'rgba(255,240,150,0.4)');
  grd.addColorStop(1, 'rgba(255,240,150,0)');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(gc.x, gc.y, gr, 0, Math.PI * 2); ctx.fill();
}

function drawHurdle(ob) {
  const cx = LANE[ob.lane], z = ob.z, hw = 48, h = 55, depth = 18;

  // Back
  const bf = projFace(cx, hw, 0, h, z + depth);
  fillQuad(bf.tl, bf.tr, bf.br, bf.bl, '#b09000');

  // Side
  fillQuad(
    proj(cx + hw, h, z), proj(cx + hw, h, z + depth),
    proj(cx + hw, 0, z + depth), proj(cx + hw, 0, z),
    '#c0a000'
  );

  // Front
  const { tl, tr, br, bl } = projFace(cx, hw, 0, h, z);
  fillQuad(tl, tr, br, bl, '#e8c400');
  strokeQuad(tl, tr, br, bl, '#fff176', 1);

  // Black stripes
  ctx.globalAlpha = 0.35;
  ctx.fillStyle   = '#000';
  for (let i = 0; i < 3; i++) {
    const sx = cx - 22 + i * 22;
    const sf = projFace(sx, 8, 0, h, z);
    ctx.beginPath();
    ctx.moveTo(sf.tl.x, sf.tl.y); ctx.lineTo(sf.tr.x, sf.tr.y);
    ctx.lineTo(sf.br.x, sf.br.y); ctx.lineTo(sf.bl.x, sf.bl.y);
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawBarrier(ob) {
  const cx = LANE[ob.lane], z = ob.z;
  const yBot = 55, yTop = 190, hw = 48, postHW = 6, depth = 18;

  // Back fill
  const bf = projFace(cx, hw, yBot, yTop, z + depth);
  fillQuad(bf.tl, bf.tr, bf.br, bf.bl, '#223388');

  // Side
  fillQuad(
    proj(cx + hw, yTop, z), proj(cx + hw, yTop, z + depth),
    proj(cx + hw, yBot, z + depth), proj(cx + hw, yBot, z),
    '#2a3e99'
  );

  // Front fill
  const { tl, tr, br, bl } = projFace(cx, hw, yBot, yTop, z);
  fillQuad(tl, tr, br, bl, '#3355cc');
  strokeQuad(tl, tr, br, bl, '#6688ff', 1.5);

  // Chevron stripes
  ctx.globalAlpha = 0.3;
  ctx.fillStyle   = '#88aaff';
  for (let i = 0; i < 3; i++) {
    const sy = yBot + 8 + i * 40;
    const sf = projFace(cx, hw - 6, sy, sy + 18, z);
    ctx.beginPath();
    ctx.moveTo(sf.tl.x, sf.tl.y); ctx.lineTo(sf.tr.x, sf.tr.y);
    ctx.lineTo(sf.br.x, sf.br.y); ctx.lineTo(sf.bl.x, sf.bl.y);
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Posts
  for (const px of [-hw, hw]) {
    const pt = proj(cx + px, yTop, z), pb = proj(cx + px, yBot, z);
    ctx.strokeStyle = '#4466ee';
    ctx.lineWidth   = pt.s * 12;
    ctx.lineCap     = 'round';
    ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    ctx.lineCap = 'butt';
  }
}

// ─── Draw: Coins ─────────────────────────────────────────────
function drawCoins() {
  for (const c of coinItems) {
    if (c.hit || c.z > SPAWN_Z || c.z < EDGE_Z) continue;
    const p = proj(c.x, c.y, c.z);
    const r = Math.max(2, p.s * 13);

    // Glow aura
    const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.5);
    grd.addColorStop(0, 'rgba(255,215,0,0.5)');
    grd.addColorStop(1, 'rgba(255,215,0,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.5, 0, Math.PI * 2); ctx.fill();

    // Coin body
    ctx.fillStyle = '#ffd700';
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();

    // Inner highlight
    ctx.fillStyle = '#ffe566';
    ctx.beginPath(); ctx.arc(p.x - r*0.2, p.y - r*0.2, r * 0.55, 0, Math.PI * 2); ctx.fill();

    // Rim
    ctx.strokeStyle = '#cc9900';
    ctx.lineWidth   = Math.max(0.5, r * 0.12);
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
  }
}

// ─── Draw: Player ────────────────────────────────────────────
function drawPlayer() {
  const p = proj(P.x, P.y, PLR_Z);
  ctx.save();
  ctx.translate(p.x, p.y);
  const s = p.s * 1.35;
  ctx.scale(s, s);

  if      (P.pose === 'slide') drawSlide();
  else if (P.pose === 'jump')  drawJump();
  else                         drawRun(P.runPhase);

  ctx.restore();
}

function drawRun(phase) {
  const ls = Math.sin(phase)       * 22;
  const rs = Math.sin(phase + Math.PI) * 22;
  const bob = Math.abs(Math.sin(phase)) * -3;

  ctx.translate(0, bob);

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 66, 17, 5, 0, 0, Math.PI*2); ctx.fill();

  // Legs
  limb(-5, 30, ls * 1.2, 30, '#1a88ff', 8);
  limb( 5, 30, rs * 1.2, 30, '#1a88ff', 8);

  // Shoes
  shoe(-5, 30, ls * 1.2);
  shoe( 5, 30, rs * 1.2);

  // Torso
  ctx.fillStyle = '#ff6622';
  rr(-13, 10, 26, 28, 4); ctx.fill();

  // Arms
  limb(-13, 16, rs * 0.7, 22, '#ffaa55', 6);
  limb( 13, 16, ls * 0.7, 22, '#ffaa55', 6);

  // Head
  head(0, 0);
}

function drawJump() {
  ctx.translate(0, -10);

  // Shadow (far below while jumping)
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(0, 80 + P.y * 0.5, 14, 4, 0, 0, Math.PI*2); ctx.fill();

  // Knees up
  ctx.fillStyle = '#1a88ff';
  ctx.beginPath(); ctx.ellipse(-8, 34, 9, 14, -0.25, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse( 8, 34, 9, 14,  0.25, 0, Math.PI*2); ctx.fill();

  // Torso
  ctx.fillStyle = '#ff6622';
  rr(-13, 8, 26, 26, 4); ctx.fill();

  // Arms raised
  limb(-13, 12, -50, 22, '#ffaa55', 6);
  limb( 13, 12,  50, 22, '#ffaa55', 6);

  head(0, -2);
}

function drawSlide() {
  ctx.translate(0, 20);

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 28, 22, 5, 0, 0, Math.PI*2); ctx.fill();

  // Body flat
  ctx.fillStyle = '#ff6622';
  rr(-20, -6, 40, 18, 4); ctx.fill();

  // Legs extended back
  ctx.fillStyle = '#1a88ff';
  ctx.fillRect(-24, 8, 22, 10);
  ctx.fillRect( -2, 8, 22, 10);

  // Shoes
  ctx.fillStyle = '#fff';
  ctx.fillRect(-28, 12, 12, 8);
  ctx.fillRect( 16, 12, 12, 8);

  // Head (side-on)
  ctx.fillStyle = '#f5c27a';
  ctx.beginPath(); ctx.arc(-16, -8, 12, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#1a0a00';
  ctx.beginPath(); ctx.arc(-16, -12, 10, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(-20, -9, 2, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(-12, -9, 2, 0, Math.PI*2); ctx.fill();
}

function head(ox, oy) {
  // Neck
  ctx.fillStyle = '#f5c27a';
  ctx.fillRect(ox - 4, oy + 8, 8, 5);

  // Head
  ctx.fillStyle = '#f5c27a';
  ctx.beginPath(); ctx.arc(ox, oy, 13, 0, Math.PI*2); ctx.fill();

  // Hair
  ctx.fillStyle = '#1a0800';
  ctx.beginPath(); ctx.arc(ox, oy - 3, 11, Math.PI, 0); ctx.fill();

  // Eyes
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(ox - 4.5, oy, 2, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(ox + 4.5, oy, 2, 0, Math.PI*2); ctx.fill();

  // Eye whites
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(ox - 4, oy - 0.5, 1, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(ox + 5,  oy - 0.5, 1, 0, Math.PI*2); ctx.fill();
}

function limb(ox, oy, angleDeg, len, color, thick) {
  const a = angleDeg * Math.PI / 180;
  ctx.strokeStyle = color;
  ctx.lineWidth   = thick;
  ctx.lineCap     = 'round';
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox + Math.sin(a) * len, oy + Math.cos(a) * len);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

function shoe(ox, oy, angleDeg) {
  const a  = angleDeg * Math.PI / 180;
  const ex = ox + Math.sin(a) * 30;
  const ey = oy + Math.cos(a) * 30;
  ctx.fillStyle = '#eee';
  ctx.beginPath();
  ctx.ellipse(ex, ey, 9, 5, a, 0, Math.PI*2);
  ctx.fill();
}

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.lineTo(x+w-r, y);
  ctx.arc(x+w-r, y+r, r, -Math.PI/2, 0);
  ctx.lineTo(x+w, y+h-r);
  ctx.arc(x+w-r, y+h-r, r, 0, Math.PI/2);
  ctx.lineTo(x+r, y+h);
  ctx.arc(x+r, y+h-r, r, Math.PI/2, Math.PI);
  ctx.lineTo(x, y+r);
  ctx.arc(x+r, y+r, r, Math.PI, -Math.PI/2);
  ctx.closePath();
}

// ─── Draw: HUD ───────────────────────────────────────────────
function drawHUD() {
  // Score
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.font      = 'bold 30px Arial';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur  = 6;
  ctx.fillText(Math.floor(score).toLocaleString(), 18, 42);
  ctx.font      = '12px Arial';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText('SCORE', 18, 56);

  // Coins
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffd700';
  ctx.font      = 'bold 24px Arial';
  ctx.fillText(`● ${coinCount}`, W - 18, 38);
  ctx.fillStyle = 'rgba(255,215,0,0.55)';
  ctx.font      = '12px Arial';
  ctx.fillText('COINS', W - 18, 54);

  // Speed bar
  const barW = 80, barH = 5, barX = W/2 - barW/2, barY = 14;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.roundRect(barX, barY, barW, barH, 3); ctx.fill();
  ctx.fillStyle = '#4af';
  const fill = ((speed - 9) / (24 - 9)) * barW;
  ctx.beginPath(); ctx.roundRect(barX, barY, fill, barH, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.font = '10px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('SPEED', W/2, barY + 16);

  ctx.shadowBlur = 0;
}

function drawOverlay() {
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.fillRect(0, 0, W, H);

  // Panel
  ctx.fillStyle = 'rgba(6,18,40,0.94)';
  ctx.strokeStyle = '#2255cc';
  ctx.lineWidth   = 2;
  ctx.beginPath();
  ctx.roundRect(W/2 - 162, H/2 - 130, 324, 260, 20);
  ctx.fill(); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,80,255,0.6)';
  ctx.shadowBlur  = 15;

  if (gs === 'title') {
    ctx.fillStyle = '#4af';
    ctx.font      = 'bold 44px Arial';
    ctx.fillText('SUBWAY', W/2, H/2 - 70);
    ctx.fillStyle = '#ff6622';
    ctx.fillText('SURFERS', W/2, H/2 - 22);
  } else {
    ctx.fillStyle = '#ff4455';
    ctx.font      = 'bold 42px Arial';
    ctx.fillText('GAME OVER', W/2, H/2 - 70);

    ctx.shadowBlur = 0;
    ctx.fillStyle  = '#fff';
    ctx.font       = '22px Arial';
    ctx.fillText(`Score:  ${Math.floor(score).toLocaleString()}`, W/2, H/2 - 20);
    ctx.fillStyle = '#ffd700';
    ctx.font      = '18px Arial';
    ctx.fillText(`Best:   ${Math.floor(best).toLocaleString()}`, W/2, H/2 + 12);
    ctx.fillStyle = '#ffd700';
    ctx.font      = '17px Arial';
    ctx.fillText(`Coins:  ${coinCount}`, W/2, H/2 + 40);
  }

  ctx.shadowBlur  = 0;
  ctx.fillStyle   = 'rgba(150,185,255,0.7)';
  ctx.font        = '14px Arial';
  ctx.fillText('← → move   ↑ jump   ↓ slide', W/2, H/2 + 85);
  ctx.fillStyle   = 'rgba(255,255,255,0.42)';
  ctx.font        = '14px Arial';
  ctx.fillText('Press any key or tap to play', W/2, H/2 + 108);
}

// ─── Main Loop ───────────────────────────────────────────────
function loop() {
  update();

  drawBg();
  drawTrack();
  drawCoins();
  drawObstacles();
  drawPlayer();

  if      (gs === 'play')  drawHUD();
  else                     drawOverlay();

  requestAnimationFrame(loop);
}

// ─── Boot ────────────────────────────────────────────────────
best = 0;
gs   = 'title';
newGame();
requestAnimationFrame(loop);
