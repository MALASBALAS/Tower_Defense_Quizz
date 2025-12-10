// game.js - Tower Defense + Quiz (loads questions from Preguntas.xml)
// Keep this file in the same folder as index.html and Preguntas.xml.

window.addEventListener('load', () => {
  // --- DOM refs ---
  const qEl = document.getElementById('question');
  const pointsEl = document.getElementById('points');
  const hpEl = document.getElementById('hp');
  const qIndexEl = document.getElementById('qindex');
  const remainingEl = document.getElementById('remaining');
  const buttons = document.querySelectorAll('.answers button');
  const buyBtn = document.getElementById('buyTower');
  const startBtn = document.getElementById('startBtn');

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // grid config for placement
  const GRID_SIZE = 40; // pixels per cell
  const gridCols = Math.floor(canvas.width / GRID_SIZE);
  const gridRows = Math.floor(canvas.height / GRID_SIZE);
  const occupied = new Set(); // store "col,row" keys for occupied cells

  // --- Game state ---
  const state = {
    points: 0,
    hp: 10,
    running: false,
    qIndex: 0,
    towers: [],
    enemies: [],
    bullets: [],
    lastEnemySpawn: 0,
    enemySpawnInterval: 3000, // ms
  elapsed: 0, // ms since start
  placementMode: false, // when true, next click places tower, show preview
  placementPreview: { x: 0, y: 0 }
  };

  // Tower type definitions
  const towerTypes = {
  basic: { cost: 100, r: 14, cooldown: 1000, bulletSpeed: 3, dmg: 10, range: 120, color: '#2d7' },
  fast:  { cost: 150, r: 12, cooldown: 500,  bulletSpeed: 4, dmg: 6,  range: 110, color: '#0bb' },
  sniper:{ cost: 200, r: 12, cooldown: 1600, bulletSpeed: 5, dmg: 24, range: 260, color: '#c24' },
  cannon:{ cost: 180, r: 16, cooldown: 1400, bulletSpeed: 3.2, dmg: 14, range: 140, color: '#a52' , aoe:20},
  slow:  { cost: 170, r: 14, cooldown: 1200, bulletSpeed: 3, dmg: 4, range: 120, color: '#49b', slow: 0.6, slowDur: 1600},
  laser: { cost: 240, r: 10, cooldown: 2000, bulletSpeed: 999, dmg: 60, range: 220, color:'#ff4', beam: true }
  };

  // quiz will be filled after loading XML
  let quiz = [];
  let answeredCorrect = [];
  let currentQuestion = 0;

  // --- Utility ---
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // rounded rectangle helper
  function roundRect(ctx, x, y, w, h, r) {
    if (w < 2 * r) r = w / 2;
    if (h < 2 * r) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // distance from point to segment
  function distToSegment(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1, vy = y2 - y1;
    const wx = px - x1, wy = py - y1;
    const c1 = vx*wx + vy*wy;
    if (c1 <= 0) return Math.hypot(px - x1, py - y1);
    const c2 = vx*vx + vy*vy;
    if (c2 <= c1) return Math.hypot(px - x2, py - y2);
    const b = c1 / c2;
    const bx = x1 + b * vx, by = y1 + b * vy;
    return Math.hypot(px - bx, py - by);
  }

  // check if a position is on the path (within threshold)
  function isOnPath(x, y, threshold = 28) {
    for (let i=0;i<path.length-1;i++) {
      if (distToSegment(x,y, path[i].x, path[i].y, path[i+1].x, path[i+1].y) < threshold) return true;
    }
    return false;
  }

  // --- Load XML questions ---
  async function loadQuestionsFromXML(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, 'application/xml');
      const qNodes = Array.from(doc.querySelectorAll('quiz > question'));
      if (qNodes.length === 0) throw new Error('No <question> nodes found');

      const loaded = qNodes.map(qn => {
        const txtNode = qn.querySelector('text');
        const options = Array.from(qn.querySelectorAll('option'));
        // map options to A,B,C,D in order
        const obj = { question: (txtNode ? txtNode.textContent.trim() : 'Sin texto') };
        const letters = ['A','B','C','D'];
        let correctLetter = 'A';
        options.slice(0,4).forEach((opt, i) => {
          const letter = letters[i];
          obj[letter] = opt.textContent.trim();
          if (opt.getAttribute('correct') === 'true') correctLetter = letter;
        });
        obj.correct = correctLetter;
        return obj;
      });

      return loaded;
    } catch (err) {
      console.warn('Fallo al cargar XML:', err);
      return null;
    }
  }

  // fallback quiz (in case XML can't be loaded due to local file restrictions)
  const fallbackQuiz = [
    { question: 'Fallback: ¿1+1?', A: '1', B: '2', C: '3', D: '4', correct: 'B' },
    { question: 'Fallback: ¿Color del cielo?', A: 'Verde', B: 'Rojo', C: 'Azul', D: 'Amarillo', correct: 'C' }
  ];

  // --- Quiz functions ---
  function showQuestion() {
    if (quiz.length === 0) { qEl.textContent = 'No hay preguntas cargadas.'; return; }
    // find next unanswered question
    const idx = answeredCorrect.findIndex(v => !v);
    if (idx === -1) {
      // no remaining -> win
      state.running = false; showEndScreen(true); return;
    }
    currentQuestion = idx;
    const q = quiz[currentQuestion];
    qEl.textContent = q.question;
    buttons.forEach(btn => {
      const key = btn.dataset.choice;
      btn.textContent = key + ': ' + (q[key] || '---');
    });
    qIndexEl.textContent = (currentQuestion + 1);
    if (remainingEl) remainingEl.textContent = String(answeredCorrect.filter(v => !v).length);
  }

  function answer(chosen) {
    if (!state.running) return;
    const q = quiz[currentQuestion];
    if (!q) return;
    if (chosen === q.correct) {
      state.points += 100; pointsEl.textContent = state.points;
      answeredCorrect[currentQuestion] = true;
      const remaining = answeredCorrect.filter(v => !v).length;
      if (remainingEl) remainingEl.textContent = String(remaining);
      if (remaining === 0) { state.running = false; showEndScreen(true); return; }
    } else {
      spawnEnemy(true);
    }
    // show next unanswered question
    showQuestion();
  }

  buttons.forEach(b => b.addEventListener('click', () => answer(b.dataset.choice)));

  // --- Game entities ---
  // Path waypoints: enemies will move from waypoint 0 -> 1 -> 2 ... -> last
  const path = [
    { x: -40, y: 200 },
    { x: 120, y: 200 },
    { x: 300, y: 120 },
    { x: 520, y: 120 },
    { x: 700, y: 260 },
    { x: 840, y: 260 }
  ];

  function spawnEnemy(isPenalty=false) {
  // base values
  let baseSpeed = 0.4 + Math.random() * 0.6;
  let baseHp = 20 + Math.floor(Math.random()*20);
  if (isPenalty) { baseSpeed += 0.15; baseHp += 10; }
  // difficulty scaling factors
  // time factor: small exponential over minutes, capped
  const minutes = state.elapsed / 60000;
  const timeFactor = Math.min(1.6, Math.pow(1.08, minutes)); // gentle growth up to ~1.6x
  // question factor: more correct answers slightly increase difficulty
  const correctCount = answeredCorrect.filter(v => v).length;
  const qFactor = Math.min(1.5, 1 + correctCount * 0.03); // +3% per correct up to 1.5x

  const speed = baseSpeed * timeFactor * qFactor;
  const hp = Math.floor(baseHp * timeFactor * qFactor);
    // enemy stores path index and progress between points (0..1)
  const e = { px: 0, py: 0, pathIndex: 0, progress: 0, speed, hp, w: 36, h: 26, slowFactor: 1, slowTimer: 0 };
  // initialize position at first path point
  const p0 = path[0];
  e.x = p0.x; e.y = p0.y; e.progress = 0; e.pathIndex = 0;
  state.enemies.push(e);
  }

  function buyTower() {
  // buyTower optionally accepts an init object {col,row,x,y}
  const sel = document.getElementById('towerType');
  const type = sel ? sel.value : 'basic';
  const meta = towerTypes[type] || towerTypes.basic;
  if (state.points < meta.cost) return;
  state.points -= meta.cost; pointsEl.textContent = state.points;
  state.placementMode = true;
  state.placementPreview = { x: canvas.width/2, y: canvas.height/2, type, meta, moving: false };
  // if caller passed initial position via arguments, apply it
  if (buyTower.init && typeof buyTower.init === 'object') {
    const c = buyTower.init.col; const r = buyTower.init.row;
    state.placementPreview.col = c; state.placementPreview.row = r;
    state.placementPreview.x = c * GRID_SIZE + GRID_SIZE/2; state.placementPreview.y = r * GRID_SIZE + GRID_SIZE/2;
    buyTower.init = null; // reset
  }
  }

  function spawnBullet(from) {
    state.bullets.push({ x: from.x, y: from.y, r: 4, speed: 3, dmg: 10 });
  }

  // --- Main loop ---
  let lastFrame = performance.now();

  function update(dt) {
    if (state.running) {
  state.elapsed = (state.elapsed || 0) + dt;
      state.lastEnemySpawn += dt;
      if (state.lastEnemySpawn > state.enemySpawnInterval) {
        spawnEnemy(false);
        state.lastEnemySpawn = 0;
      }
    }

    // move enemies along the path
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      const segA = path[e.pathIndex];
      const segB = path[Math.min(e.pathIndex + 1, path.length - 1)];
      if (!segA || !segB) { state.enemies.splice(i,1); continue; }
      // compute segment length
      const dx = segB.x - segA.x; const dy = segB.y - segA.y; const segLen = Math.hypot(dx,dy) || 1;
  // apply slow factor if any
  if (e.slowTimer > 0) { e.slowTimer -= dt; if (e.slowTimer <= 0) { e.slowFactor = 1; e.slowTimer = 0; } }
  const move = e.speed * (e.slowFactor || 1) * dt * 0.06; // arbitrary scaling
      e.progress += move / segLen;
      if (e.progress >= 1) {
        e.progress = 0;
        e.pathIndex++;
        if (e.pathIndex >= path.length - 1) {
          // reached end
            state.hp -= 1; hpEl.textContent = state.hp;
            state.enemies.splice(i,1);
            if (state.hp <= 0) { state.running = false; showEndScreen(false); }
          continue;
        }
      }
      // interpolate position
      const sa = path[e.pathIndex]; const sb = path[e.pathIndex + 1];
      e.x = sa.x + (sb.x - sa.x) * e.progress;
      e.y = sa.y + (sb.y - sa.y) * e.progress;
    }

  state.towers.forEach(t => {
      t.cooldown -= dt;
      const meta = t.meta || towerTypes[t.type] || towerTypes.basic;
      if (t.cooldown <= 0) {
        // find nearest enemy within range
        let target = null; let best = 1e9;
        for (const e of state.enemies) {
          const dx = e.x - t.x; const dy = e.y - t.y; const dist = Math.hypot(dx,dy);
          if (dist < meta.range && dist < best) { best = dist; target = e; }
        }
        if (target) {
          // compute velocity towards target and spawn bullet with persistent vx/vy
          const dx = target.x - t.x; const dy = target.y - t.y; const dist = Math.hypot(dx,dy) || 1;
          const vx = (dx / dist) * meta.bulletSpeed; const vy = (dy / dist) * meta.bulletSpeed;
          const bullet = { x: t.x, y: t.y, r: 4, speed: meta.bulletSpeed, dmg: meta.dmg, vx, vy, target };
          // special flags
          if (meta.aoe) bullet.aoe = meta.aoe;
          if (meta.slow) { bullet.slow = meta.slow; bullet.slowDur = meta.slowDur; }
          if (meta.beam) bullet.beam = true;
          state.bullets.push(bullet);
        }
        t.cooldown = meta.cooldown;
      }
    });

    for (let i = state.bullets.length - 1; i >= 0; i--) {
      const b = state.bullets[i];
      // move towards target if alive, otherwise go straight
      const targ = b.target;
      let hit = false;
      if (targ && state.enemies.includes(targ)) {
        // homing: update last velocity towards target, and move
        const dx = targ.x - b.x; const dy = targ.y - b.y; const dist = Math.hypot(dx,dy) || 1;
        b.vx = (dx / dist) * (b.speed || meta && meta.bulletSpeed || b.vx || 3);
        b.vy = (dy / dist) * (b.speed || meta && meta.bulletSpeed || b.vy || 3);
        b.x += b.vx * dt * 0.06; b.y += b.vy * dt * 0.06;
        if (Math.hypot(targ.x - b.x, targ.y - b.y) < 8) {
          // hit
          if (b.aoe) {
            // area damage
            for (const e2 of state.enemies.slice()) {
              if (Math.hypot(e2.x - b.x, e2.y - b.y) <= b.aoe) {
                e2.hp -= b.dmg;
                if (b.slow) { e2.slowFactor = b.slow; e2.slowTimer = b.slowDur; }
                if (e2.hp <= 0) { const idx = state.enemies.indexOf(e2); if (idx >= 0) { state.enemies.splice(idx,1); state.points += 10; pointsEl.textContent = state.points; } }
              }
            }
          } else if (b.beam) {
            // instant heavy damage
            targ.hp -= b.dmg * 0.25; // laser does partial per tick
            if (targ.hp <= 0) { const idx = state.enemies.indexOf(targ); if (idx >= 0) { state.enemies.splice(idx,1); state.points += 10; pointsEl.textContent = state.points; } }
          } else {
            targ.hp -= b.dmg; if (b.slow) { targ.slowFactor = b.slow; targ.slowTimer = b.slowDur; }
            if (targ.hp <= 0) { state.points += 10; pointsEl.textContent = state.points; const idx = state.enemies.indexOf(targ); if (idx >= 0) state.enemies.splice(idx,1); }
          }
          hit = true;
        }
      } else {
        // target gone: continue on last stored velocity
        if (b.vx == null || b.vy == null) {
          // fallback straight
          b.x += (b.speed || 3) * dt * 0.06;
        } else {
          b.x += b.vx * dt * 0.06; b.y += b.vy * dt * 0.06;
        }
      }
      if (hit || b.x > canvas.width + 40 || b.y < -40 || b.y > canvas.height + 40) state.bullets.splice(i,1);
    }
  }

  // create end-screen overlay DOM and show/hide
  const endContainer = document.getElementById('endOverlayContainer');
  function showEndScreen(win) {
    // clear existing
    endContainer.innerHTML = '';
    const wrap = document.createElement('div'); wrap.className = 'endOverlay ' + (win ? 'win' : 'lose');
    const card = document.createElement('div'); card.className = 'card';
    const title = document.createElement('div'); title.className = 'title';
    title.textContent = win ? '¡Has Ganado!' : 'Has Perdido';
    const sub = document.createElement('div'); sub.className = 'sub';
    sub.textContent = win ? 'Contestaste todas las preguntas.' : 'Tu HP llegó a 0.';
    const actions = document.createElement('div'); actions.className = 'actions';
    const btnRestart = document.createElement('button'); btnRestart.className = 'btn restart'; btnRestart.textContent = 'Reiniciar';
    const btnMenu = document.createElement('button'); btnMenu.className = 'btn menu'; btnMenu.textContent = 'Ir al Menú';
    actions.appendChild(btnRestart); actions.appendChild(btnMenu);
    card.appendChild(title); card.appendChild(sub); card.appendChild(actions);
    wrap.appendChild(card); endContainer.appendChild(wrap);
    // stop interactions on canvas while overlay visible
    endContainer.style.pointerEvents = 'auto';

    btnRestart.addEventListener('click', () => location.reload());
    btnMenu.addEventListener('click', () => { location.reload(); });
  }

  function draw() {
  // grass background (tiled subtle pattern)
  ctx.clearRect(0,0,canvas.width, canvas.height);
  // base grass
  ctx.fillStyle = '#2d6b2d'; ctx.fillRect(0,0,canvas.width,canvas.height);
  // add subtle stripes to simulate grass blades
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#1f5a1f';
  for (let y=0;y<canvas.height;y+=6) ctx.fillRect(0,y,canvas.width,2);
  ctx.restore();

  // draw grid lines
  ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,0.06)'; ctx.lineWidth = 1;
  for (let x=0;x<=canvas.width;x+=GRID_SIZE) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,canvas.height); ctx.stroke(); }
  for (let y=0;y<=canvas.height;y+=GRID_SIZE) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(canvas.width,y); ctx.stroke(); }
  ctx.restore();

    // helper to draw a tower with turret and cooldown
    function drawTower(t) {
      const meta = t.meta || towerTypes[t.type] || towerTypes.basic;
      // determine target for visual aiming (nearest within range)
      let best = 1e9, target = null;
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - t.x, e.y - t.y);
        if (d < meta.range && d < best) { best = d; target = e; }
      }
      // compute angle
      const angle = target ? Math.atan2(target.y - t.y, target.x - t.x) : (t.angle || 0);
      t.angle = angle; // store for smoothness if needed

      ctx.save();
      // base
      ctx.beginPath(); ctx.fillStyle = meta.color; ctx.arc(t.x, t.y, meta.r + 3, 0, Math.PI*2); ctx.fill();
      // turret (rectangular barrel)
      ctx.translate(t.x, t.y);
      ctx.rotate(angle);
      ctx.fillStyle = '#333';
      ctx.fillRect(0, -3, meta.r + 10, 6);
      // muzzle glow
      ctx.fillStyle = 'rgba(255,255,200,0.15)'; ctx.beginPath(); ctx.arc(meta.r + 12, 0, 6, 0, Math.PI*2); ctx.fill();
      // cooldown arc
      if (t.cooldown && meta.cooldown) {
        const pct = Math.max(0, Math.min(1, t.cooldown / meta.cooldown));
        ctx.rotate(-angle);
        ctx.translate(-t.x, -t.y);
        ctx.beginPath(); ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 3;
        ctx.arc(t.x, t.y, meta.r + 6, -Math.PI/2, -Math.PI/2 + Math.PI*2*(1-pct)); ctx.stroke();
      }
      ctx.restore();
    }

    // draw enemies with nicer visuals
    const time = performance.now();
  // draw path for visual guidance
    ctx.save();
    ctx.strokeStyle = 'rgba(10,60,100,0.08)'; ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(path[0].x, path[0].y);
    for (let i=1;i<path.length;i++) ctx.lineTo(path[i].x, path[i].y);
    ctx.stroke(); ctx.restore();

    // draw occupied cells subtle marker
    ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = '#000';
    for (const key of occupied) {
      const [c,r] = key.split(',').map(Number);
      ctx.fillRect(c*GRID_SIZE+2, r*GRID_SIZE+2, GRID_SIZE-4, GRID_SIZE-4);
    }
    ctx.restore();

  for (const e of state.enemies) {
      ctx.save();
      // wobble effect
      const wobble = Math.sin((e.x + time * 0.002) * 0.06) * 3;
      const ex = e.x, ey = e.y + wobble;

      // body gradient
      const grad = ctx.createLinearGradient(ex, ey, ex + e.w, ey + e.h);
      grad.addColorStop(0, '#ffb3b3');
      grad.addColorStop(0.6, '#ff6b6b');
      grad.addColorStop(1, '#cc3b3b');
      ctx.fillStyle = grad;
      // rounded rect body
      roundRect(ctx, ex, ey, e.w, e.h, 4);
      ctx.fill();

      // eyes
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ex + e.w*0.35, ey + e.h*0.4, 3.5, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(ex + e.w*0.7, ey + e.h*0.4, 3.5, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(ex + e.w*0.35, ey + e.h*0.4, 1.5, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(ex + e.w*0.7, ey + e.h*0.4, 1.5, 0, Math.PI*2); ctx.fill();

      // health bar background
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.fillRect(ex, ey - 8, e.w, 5);
      // health color from green->red
      const hpRatio = clamp(e.hp / 40, 0, 1);
      const hpGrad = ctx.createLinearGradient(ex,0,ex+e.w,0);
      hpGrad.addColorStop(0, '#49d049'); hpGrad.addColorStop(1 - hpRatio, '#ffd24a'); hpGrad.addColorStop(1, '#ff5a5a');
      ctx.fillStyle = hpGrad;
      const hpW = Math.max(0, (e.hp / 40) * e.w);
      ctx.fillRect(ex, ey - 8, hpW, 5);

      ctx.restore();
    }

    // draw bullets
    for (const b of state.bullets) {
      ctx.save(); ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI*2); ctx.fill(); ctx.restore();
    }
  // draw towers with auto-aim visuals
  for (const t of state.towers) drawTower(t);

    // paused/ready banner
    if (!state.running) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(canvas.width/2 - 140, 14, 280, 34);
      ctx.fillStyle = '#163'; ctx.font = '16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Pausa / Listo - Presiona Iniciar', canvas.width/2, 36);
      ctx.restore();
    }

    // draw placement preview if in placement mode
    if (state.placementMode) {
  ctx.save();
      const px = state.placementPreview.x, py = state.placementPreview.y;
      const ttype = state.placementPreview.type || 'basic';
      const meta = towerTypes[ttype] || towerTypes.basic;
  const invalid = isOnPath(px, py, 30) || occupied.has((state.placementPreview.col||0)+","+(state.placementPreview.row||0));
      // range circle
      ctx.globalAlpha = 0.12; ctx.fillStyle = meta.color; ctx.beginPath(); ctx.arc(px, py, meta.range, 0, Math.PI*2); ctx.fill(); ctx.globalAlpha = 1;
  // highlight cell
  const col = state.placementPreview.col || 0; const row = state.placementPreview.row || 0;
  ctx.fillStyle = invalid ? 'rgba(200,40,40,0.25)' : 'rgba(0,100,0,0.12)';
  ctx.fillRect(col*GRID_SIZE+2, row*GRID_SIZE+2, GRID_SIZE-4, GRID_SIZE-4);
  // preview body
  ctx.beginPath(); ctx.arc(px, py, meta.r, 0, Math.PI*2);
  ctx.fillStyle = invalid ? '#ff6b6b' : meta.color; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = invalid ? 'rgba(200,0,0,0.6)' : 'rgba(0,0,0,0.08)'; ctx.stroke();
      // invalid hint
      if (invalid) {
        ctx.fillStyle = '#800'; ctx.font = '12px sans-serif'; ctx.fillText('No se puede colocar sobre el camino', px + meta.r + 6, py + 4);
      }
      ctx.restore();
    }

  for (const b of state.bullets) { ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI*2); ctx.fill(); }

    ctx.fillStyle = '#ddd'; ctx.fillRect(0, canvas.height-30, canvas.width, 4);
  }

  function loop(now) {
    const dt = now - lastFrame; lastFrame = now;
  // always update spawn timer display (seconds until next auto-spawn)
  let until = Math.max(0, Math.ceil((state.enemySpawnInterval - state.lastEnemySpawn) / 1000));
  const spawnEl = document.getElementById('spawnTimer'); if (spawnEl) spawnEl.textContent = until === 0 ? '0' : String(until);

  // update state when running
  if (state.running) update(dt);
  draw();
    requestAnimationFrame(loop);
  }

  // when tab is hidden, requestAnimationFrame may throttle; keep a fallback interval
  setInterval(() => {
    if (!document.hidden) return;
    // simulate ~60fps ticks of 16ms
    if (state.running) update(16);
  }, 1000/30);

  // --- Events ---
  buyBtn.addEventListener('click', buyTower);
  startBtn.addEventListener('click', () => {
    if (state.running) { location.reload(); return; }
    // reset main state
    state.points = 0; state.hp = 10; state.towers = []; state.enemies = []; state.bullets = []; state.running = true; state.lastEnemySpawn = 0;
    // reset quiz progress
    answeredCorrect = new Array(quiz.length).fill(false);
    if (remainingEl) remainingEl.textContent = String(quiz.length);
    pointsEl.textContent = state.points; hpEl.textContent = state.hp;
    showQuestion();
  });

  canvas.addEventListener('click', (e) => {
    const rect = canvas.getBoundingClientRect(); const x = e.clientX - rect.left; const y = e.clientY - rect.top;
    // first: detect if clicked on existing tower to pick it up for moving
    const clickedTowerIndex = state.towers.findIndex(t => Math.hypot(t.x - x, t.y - y) < Math.max(16, t.r + 4));
    if (clickedTowerIndex >= 0) {
      // pick up tower: remove from towers, free occupied cell, enter placementMode with moving=true
      const t = state.towers.splice(clickedTowerIndex, 1)[0];
      // compute its cell
      const pickCol = Math.floor(t.x / GRID_SIZE), pickRow = Math.floor(t.y / GRID_SIZE);
      const pickKey = `${pickCol},${pickRow}`;
      occupied.delete(pickKey);
      state.placementMode = true;
      state.placementPreview = { x: t.x, y: t.y, col: pickCol, row: pickRow, type: t.type, meta: t.meta, moving: true, originalKey: pickKey };
      return;
    }

    // if already in placement mode, try to place the preview (snapped)
    if (state.placementMode) {
      const col = Math.floor(x / GRID_SIZE); const row = Math.floor(y / GRID_SIZE);
      const px = col * GRID_SIZE + GRID_SIZE/2, py = row * GRID_SIZE + GRID_SIZE/2;
      const ttype = state.placementPreview.type || 'basic';
      const meta = towerTypes[ttype] || towerTypes.basic;
      const cellKey = `${col},${row}`;
      // invalid placement if occupied or on path
      if (occupied.has(cellKey) || isOnPath(px, py, 30)) {
        // if this was a move, restore the original tower to its original cell
        if (state.placementPreview.moving) {
          // restore
          const ok = state.placementPreview.originalKey || '';
          const [oc, orow] = ok.split(',').map(Number);
          const ox = (oc || col) * GRID_SIZE + GRID_SIZE/2; const oy = (orow || row) * GRID_SIZE + GRID_SIZE/2;
          state.towers.push({ x: ox, y: oy, r: meta.r, cooldown: 0, type: ttype, meta });
          occupied.add(ok);
          state.placementMode = false; return;
        }
        // otherwise cancel and refund purchase
        state.points += meta.cost; pointsEl.textContent = state.points;
        state.placementMode = false; return;
      }
      // valid placement
      state.towers.push({ x: px, y: py, r: meta.r, cooldown: 0, type: ttype, meta });
      occupied.add(cellKey);
      state.placementMode = false; return;
    }

    // otherwise clicking the canvas acts like a quick-buy+place (one click): immediate purchase and place at snapped cell
    const sel = document.getElementById('towerType'); const type = sel ? sel.value : 'basic'; const meta = towerTypes[type] || towerTypes.basic;
    const col = Math.floor(x / GRID_SIZE); const row = Math.floor(y / GRID_SIZE);
    const px = col * GRID_SIZE + GRID_SIZE/2, py = row * GRID_SIZE + GRID_SIZE/2;
    const destKey = `${col},${row}`;
    if (occupied.has(destKey) || isOnPath(px, py, 30)) return;
    if (state.points >= meta.cost) {
      state.points -= meta.cost; pointsEl.textContent = state.points;
      state.towers.push({ x: px, y: py, r: meta.r, cooldown: 0, type, meta });
      occupied.add(destKey);
    }
  });

  // move preview with mouse when in placement mode
  canvas.addEventListener('mousemove', (e) => {
    if (!state.placementMode) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left, my = e.clientY - rect.top;
  const col = Math.floor(mx / GRID_SIZE); const row = Math.floor(my / GRID_SIZE);
  state.placementPreview.col = col; state.placementPreview.row = row;
  state.placementPreview.x = col * GRID_SIZE + GRID_SIZE/2; state.placementPreview.y = row * GRID_SIZE + GRID_SIZE/2;
  });

  // cancel placement with Esc and refund
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.placementMode) {
  // if we were moving an existing tower, restore it without refund
  const ttype = state.placementPreview.type || 'basic';
  if (state.placementPreview.moving) {
    const ok = state.placementPreview.originalKey || '';
    const [oc, orow] = ok.split(',').map(Number);
    const ox = (oc || 0) * GRID_SIZE + GRID_SIZE/2; const oy = (orow || 0) * GRID_SIZE + GRID_SIZE/2;
    state.towers.push({ x: ox, y: oy, r: (towerTypes[ttype]||towerTypes.basic).r, cooldown: 0, type: ttype, meta: towerTypes[ttype]||towerTypes.basic });
    occupied.add(ok);
    state.placementMode = false;
  } else {
    // refund based on tower type
    state.placementMode = false;
    const refund = (towerTypes[ttype] || towerTypes.basic).cost || 100;
    state.points += refund; pointsEl.textContent = state.points;
  }
    }
  });

  // --- Initialization: load XML, fallback if needed ---
  (async () => {
    const loaded = await loadQuestionsFromXML('Preguntas.xml');
    quiz = loaded || fallbackQuiz;
    // initialize answered flags and remaining counter
    answeredCorrect = new Array(quiz.length).fill(false);
    if (remainingEl) remainingEl.textContent = String(quiz.length);
    showQuestion();
    // spawn a couple enemies to start
  for (let i=0;i<2;i++) spawnEnemy(false);
  // update topbar values
  const pEl = document.getElementById('points'); const hEl = document.getElementById('hp');
  if (pEl) pEl.textContent = state.points; if (hEl) hEl.textContent = state.hp;
  requestAnimationFrame(loop);
  })();

});
