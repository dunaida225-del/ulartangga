// Ular Tangga 3D — klien: papan 3D (Three.js), mode Online / vs Komputer / Lokal
(function () {
  'use strict';

  // ---------- Konstanta permainan (sama dengan server) ----------
  const LADDERS = { 2: 38, 4: 14, 9: 31, 21: 42, 28: 84, 36: 44, 51: 67, 71: 91, 80: 100 };
  const SNAKES = { 16: 6, 47: 26, 49: 11, 56: 53, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 99: 78 };
  const PLAYER_DEFS = [
    { name: 'Merah', color: '#e53935' },
    { name: 'Biru', color: '#1e88e5' },
    { name: 'Kuning', color: '#fdd835' },
    { name: 'Hijau', color: '#43a047' },
  ];
  const SNAKE_COLORS = [0x8e24aa, 0x00897b, 0xf4511e, 0x5e35b1, 0x3949ab, 0xc0ca33, 0xfb8c00, 0x00acc1, 0xd81b60, 0x6d4c41];

  // ---------- Elemen UI ----------
  const $ = (id) => document.getElementById(id);
  const els = {
    stage: $('stage'), menu: $('menu'), bigDice: $('bigDice'), winBanner: $('winBanner'),
    winText: $('winText'), winSub: $('winSub'), turnSquare: $('turnSquare'), fsTurn: $('fsTurn'),
    rollBtn: $('rollBtn'), fsRollBtn: $('fsRollBtn'), posPanel: $('posPanel'), logBar: $('logBar'),
    roomInfo: $('roomInfo'), roomCodeLabel: $('roomCodeLabel'),
    resignBtn: $('resignBtn'), rematchBtn: $('rematchBtn'), leaveBtn: $('leaveBtn'),
    onlineMsg: $('onlineMsg'), waitBox: $('waitBox'), waitCode: $('waitCode'),
    joinCodeInput: $('joinCodeInput'), fsBtn: $('fsBtn'), exitFsBtn: $('exitFsBtn'),
    fsControls: $('fsControls'), soundBtn: $('soundBtn'),
  };

  // ---------- Suara (WebAudio sederhana) ----------
  let audioCtx = null, soundOn = true;
  function beep(freq, dur, type, vol, when) {
    if (!soundOn) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t = audioCtx.currentTime + (when || 0);
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + dur);
    } catch (e) { /* abaikan */ }
  }
  const sfx = {
    step: () => beep(520, 0.07, 'triangle', 0.08),
    dice: () => { beep(300, .06, 'square', .06); beep(420, .06, 'square', .06, .07); beep(260, .06, 'square', .06, .14); },
    ladder: () => [523, 659, 784, 1047].forEach((f, i) => beep(f, .12, 'triangle', .1, i * .08)),
    snake: () => [700, 560, 420, 280].forEach((f, i) => beep(f, .13, 'sawtooth', .05, i * .09)),
    win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => beep(f, .22, 'triangle', .12, i * .12)),
    turn: () => beep(880, .06, 'sine', .05),
  };
  els.soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    els.soundBtn.textContent = soundOn ? '🔊' : '🔇';
  });

  // ---------- State aplikasi ----------
  let mode = null; // 'online' | 'cpu' | 'local'
  let busy = false; // sedang animasi
  let local = null; // state permainan lokal
  let online = { code: null, token: null, playerIndex: -1, state: null };
  let pollTimer = null, lastMoveKey = '', bigDiceTimer = null;

  // ---------- Logika lokal (cermin server) ----------
  function localApplyRoll(st, idx) {
    const dice = 1 + Math.floor(Math.random() * 6);
    const p = st.players[idx];
    const from = p.pos;
    let to = from + dice, bounced = false;
    if (to > 100) { to = 100 - (to - 100); bounced = true; }
    let via = null;
    if (LADDERS[to]) { via = { type: 'ladder', from: to, to: LADDERS[to] }; to = LADDERS[to]; }
    else if (SNAKES[to]) { via = { type: 'snake', from: to, to: SNAKES[to] }; to = SNAKES[to]; }
    p.pos = to;
    const extraTurn = dice === 6 && to !== 100;
    const move = { player: idx, dice, from, to, via, bounced, extraTurn };
    if (to === 100) { st.status = 'finished'; st.winner = idx; st.winReason = 'finish'; }
    else if (!extraTurn) st.turn = (idx + 1) % st.players.length;
    return move;
  }
  function moveLogText(players, move) {
    const p = players[move.player];
    let msg = `${p.name} melempar ${move.dice}: petak ${move.from} → ${move.to}`;
    if (move.bounced) msg += ' (memantul dari 100)';
    if (move.via && move.via.type === 'ladder') msg += ` — naik tangga ${move.via.from} → ${move.via.to}!`;
    if (move.via && move.via.type === 'snake') msg += ` — kena ular! meluncur ${move.via.from} → ${move.via.to}`;
    if (move.extraTurn) msg += ' — dapat 6, lempar lagi!';
    return msg;
  }

  // =====================================================================
  //  THREE.JS — papan 3D
  // =====================================================================
  let scene, camera, renderer, controls, pawnMeshes = [], diceMesh = null, snakeCurves = {};
  const TILE = 1;

  function tileXZ(n) {
    // petak 1..100 → koordinat papan (row 0 = baris bawah dekat kamera)
    const idx = n - 1, row = Math.floor(idx / 10);
    let col = idx % 10;
    if (row % 2 === 1) col = 9 - col;
    return { x: (col - 4.5) * TILE, z: (4.5 - row) * TILE };
  }
  function pawnPos(n, slot) {
    if (n === 0) return { x: -3.4 + slot * 1.1, z: 6.1 };
    const c = tileXZ(n);
    const offs = [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]];
    const o = offs[slot % 4];
    return { x: c.x + o[0], z: c.z + o[1] };
  }

  function makeTextSprite() { return null; } // (tidak dipakai; angka digambar di tekstur papan)

  function buildBoardTexture() {
    const cell = 100, size = cell * 10;
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, size, size);
    g.font = 'bold 44px Segoe UI, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let n = 1; n <= 100; n++) {
      const idx = n - 1, row = Math.floor(idx / 10);
      let col = idx % 10; if (row % 2 === 1) col = 9 - col;
      const x = col * cell + cell / 2, y = (9 - row) * cell + cell / 2;
      g.fillStyle = 'rgba(20,40,25,0.55)';
      g.fillText(String(n), x, y);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.anisotropy = 4;
    return tex;
  }

  function buildSnake(head, tail, color) {
    const a = tileXZ(head), b = tileXZ(tail);
    const pts = [];
    const segs = 7;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len, pz = dx / len; // tegak lurus
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const wig = Math.sin(t * Math.PI * 2.2) * 0.34 * Math.sin(t * Math.PI);
      pts.push(new THREE.Vector3(
        a.x + dx * t + px * wig,
        0.34 + Math.sin(t * Math.PI) * 0.13,
        a.z + dz * t + pz * wig
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    snakeCurves[head] = curve;
    const geo = new THREE.TubeGeometry(curve, 40, 0.15, 10, false);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
    scene.add(mesh);
    // Kepala 3D: bola pipih + moncong + mata
    const headGroup = new THREE.Group();
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.27, 20, 16), new THREE.MeshStandardMaterial({ color, roughness: 0.45 }));
    skull.scale.set(1.15, 0.75, 1.3);
    headGroup.add(skull);
    const eyeGeo = new THREE.SphereGeometry(0.05, 10, 8);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const dirx = dx / len, dirz = dz / len;
    [-1, 1].forEach((s) => {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(px * 0.13 * s + dirx * 0.1, 0.13, pz * 0.13 * s + dirz * 0.1);
      headGroup.add(eye);
    });
    const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.3), new THREE.MeshStandardMaterial({ color: 0xe91e63 }));
    tongue.position.set(dirx * 0.36, -0.02, dirz * 0.36);
    tongue.rotation.y = Math.atan2(dirx, dirz);
    headGroup.add(tongue);
    headGroup.position.set(a.x, 0.42, a.z);
    headGroup.rotation.y = Math.atan2(dirx, dirz);
    scene.add(headGroup);
  }

  function buildLadder(bottom, top) {
    const a = tileXZ(bottom), b = tileXZ(top);
    const mat = new THREE.MeshStandardMaterial({ color: 0xa9743f, roughness: 0.8 });
    const mat2 = new THREE.MeshStandardMaterial({ color: 0x8d5c2c, roughness: 0.8 });
    const va = new THREE.Vector3(a.x, 0.3, a.z), vb = new THREE.Vector3(b.x, 0.3, b.z);
    const dir = vb.clone().sub(va); const len = dir.length();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(0.24);
    function rail(off) {
      const p1 = va.clone().add(off), p2 = vb.clone().add(off);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      const geo = new THREE.CylinderGeometry(0.05, 0.05, len, 8);
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(mid);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p2.clone().sub(p1).normalize());
      scene.add(m);
    }
    rail(perp); rail(perp.clone().negate());
    const rungs = Math.max(2, Math.floor(len / 0.55));
    for (let i = 1; i < rungs; i++) {
      const t = i / rungs;
      const c = va.clone().lerp(vb, t);
      const geo = new THREE.CylinderGeometry(0.04, 0.04, 0.48, 8);
      const m = new THREE.Mesh(geo, mat2);
      m.position.copy(c);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), perp.clone().normalize());
      scene.add(m);
    }
  }

  function diceFaceTexture(num) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#cccccc'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122);
    const P = { tl: [34, 34], tr: [94, 34], ml: [34, 64], c: [64, 64], mr: [94, 64], bl: [34, 94], br: [94, 94] };
    const map = { 1: ['c'], 2: ['tl', 'br'], 3: ['tl', 'c', 'br'], 4: ['tl', 'tr', 'bl', 'br'], 5: ['tl', 'tr', 'c', 'bl', 'br'], 6: ['tl', 'ml', 'bl', 'tr', 'mr', 'br'] };
    g.fillStyle = '#1a1a1a';
    map[num].forEach((k) => { g.beginPath(); g.arc(P[k][0], P[k][1], 11, 0, Math.PI * 2); g.fill(); });
    return new THREE.CanvasTexture(cv);
  }
  // Urutan material BoxGeometry: [+x, -x, +y, -y, +z, -z] → nilai [3,4,1,6,2,5] (pasangan berlawanan = 7)
  const DICE_TOP_ROTATION = {
    1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0],
    5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2],
  };

  function initThree() {
    if (typeof THREE === 'undefined') return false;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b2417);
    scene.fog = new THREE.Fog(0x0b2417, 26, 46);
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 11.5, 11.5);
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    els.stage.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x1d4028, 0.85));
    const dir = new THREE.DirectionalLight(0xffffff, 0.75);
    dir.position.set(6, 14, 6);
    scene.add(dir);

    // Alas papan
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(10.9, 0.5, 10.9),
      new THREE.MeshStandardMaterial({ color: 0x6d4c2f, roughness: 0.9 })
    );
    base.position.y = -0.16;
    scene.add(base);
    // Petak-petak
    const cA = new THREE.MeshStandardMaterial({ color: 0x3f9e63, roughness: 0.85 });
    const cB = new THREE.MeshStandardMaterial({ color: 0xf0e6c8, roughness: 0.85 });
    const tileGeo = new THREE.BoxGeometry(0.98, 0.22, 0.98);
    for (let n = 1; n <= 100; n++) {
      const idx = n - 1, row = Math.floor(idx / 10), colRaw = idx % 10;
      const m = new THREE.Mesh(tileGeo, (row + colRaw) % 2 === 0 ? cA : cB);
      const c = tileXZ(n);
      m.position.set(c.x, 0, c.z);
      scene.add(m);
    }
    // Angka petak (tekstur transparan di atas papan)
    const numPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ map: buildBoardTexture(), transparent: true, depthWrite: false })
    );
    numPlane.rotation.x = -Math.PI / 2;
    numPlane.position.y = 0.115;
    scene.add(numPlane);

    // Ular & tangga
    Object.keys(SNAKES).forEach((h, i) => buildSnake(Number(h), SNAKES[h], SNAKE_COLORS[i % SNAKE_COLORS.length]));
    Object.keys(LADDERS).forEach((b) => buildLadder(Number(b), LADDERS[b]));

    // Dadu 3D
    const mats = [3, 4, 1, 6, 2, 5].map((v) => new THREE.MeshStandardMaterial({ map: diceFaceTexture(v), roughness: 0.35 }));
    diceMesh = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.85), mats);
    diceMesh.position.set(6.4, 0.55, 3.4);
    diceMesh.visible = false;
    scene.add(diceMesh);

    // Kontrol kamera
    if (THREE.OrbitControls) {
      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.minDistance = 6.5;
      controls.maxDistance = 24;
      controls.maxPolarAngle = 1.35;
      controls.target.set(0, 0, 0.4);
    }

    resize();
    if (window.ResizeObserver) new ResizeObserver(resize).observe(els.stage);
    window.addEventListener('resize', resize);
    renderer.setAnimationLoop(() => {
      stepTweens();
      if (controls) controls.update();
      renderer.render(scene, camera);
    });
    return true;
  }

  function resize() {
    if (!renderer) return;
    const w = els.stage.clientWidth || 1, h = els.stage.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function makePawns(players) {
    pawnMeshes.forEach((m) => scene.remove(m));
    pawnMeshes = players.map((p, i) => {
      const grp = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.color), roughness: 0.4 });
      const baseM = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.16, 20), mat);
      baseM.position.y = 0.08;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.24, 0.42, 16), mat);
      body.position.y = 0.36;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), mat);
      head.position.y = 0.72;
      grp.add(baseM, body, head);
      const pos = pawnPos(p.pos || 0, i);
      grp.position.set(pos.x, 0.11, pos.z);
      scene.add(grp);
      return grp;
    });
  }
  function placePawn(i, tile, instant) {
    const players = currentPlayers();
    if (!pawnMeshes[i] || !players) return;
    const pos = pawnPos(tile, i);
    pawnMeshes[i].position.set(pos.x, 0.11, pos.z);
  }

  // ---------- Sistem animasi (tween sederhana) ----------
  const tweens = [];
  function tween(dur, onUpdate) {
    return new Promise((resolve) => {
      tweens.push({ start: performance.now(), dur, onUpdate, resolve });
    });
  }
  function stepTweens() {
    const now = performance.now();
    for (let i = tweens.length - 1; i >= 0; i--) {
      const t = tweens[i];
      let k = Math.min(1, (now - t.start) / t.dur);
      t.onUpdate(k);
      if (k >= 1) { tweens.splice(i, 1); t.resolve(); }
    }
  }
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function animateDice(value) {
    if (!diceMesh) return;
    sfx.dice();
    diceMesh.visible = true;
    const target = DICE_TOP_ROTATION[value];
    const spins = { x: (Math.random() * 4 + 4) * Math.PI, y: (Math.random() * 4 + 4) * Math.PI, z: (Math.random() * 2 + 2) * Math.PI };
    const startPos = { x: -5.5 + Math.random() * 2, y: 5.5, z: 5.5 };
    const endPos = { x: 6.4, y: 0.55, z: 3.4 };
    diceMesh.position.set(startPos.x, startPos.y, startPos.z);
    await tween(850, (k) => {
      const e = easeOut(k);
      diceMesh.position.x = startPos.x + (endPos.x - startPos.x) * e;
      diceMesh.position.z = startPos.z + (endPos.z - startPos.z) * e;
      diceMesh.position.y = startPos.y + (endPos.y - startPos.y) * e + Math.sin(k * Math.PI) * 1.6 * (1 - k);
      diceMesh.rotation.set(
        target[0] + spins.x * (1 - e),
        target[1] + spins.y * (1 - e),
        target[2] + spins.z * (1 - e)
      );
    });
    diceMesh.rotation.set(target[0], target[1], target[2]);
  }

  async function animateMove(move, players) {
    const mesh = pawnMeshes[move.player];
    if (!mesh) return;
    // Jalur langkah (termasuk pantulan di 100)
    const steps = [];
    let p = move.from, dirStep = 1;
    for (let i = 0; i < move.dice; i++) {
      p += dirStep;
      if (p === 100) dirStep = -1;
      steps.push(p);
    }
    for (const s of steps) {
      const fromPos = { x: mesh.position.x, z: mesh.position.z };
      const toC = pawnPos(s, move.player);
      sfx.step();
      await tween(190, (k) => {
        mesh.position.x = fromPos.x + (toC.x - fromPos.x) * k;
        mesh.position.z = fromPos.z + (toC.z - fromPos.z) * k;
        mesh.position.y = 0.11 + Math.sin(k * Math.PI) * 0.35;
      });
      mesh.position.y = 0.11;
    }
    if (move.via) {
      const dest = pawnPos(move.via.to, move.player);
      if (move.via.type === 'ladder') {
        sfx.ladder();
        const fromPos = { x: mesh.position.x, z: mesh.position.z };
        await tween(650, (k) => {
          const e = easeOut(k);
          mesh.position.x = fromPos.x + (dest.x - fromPos.x) * e;
          mesh.position.z = fromPos.z + (dest.z - fromPos.z) * e;
          mesh.position.y = 0.11 + Math.sin(k * Math.PI) * 0.3;
        });
      } else {
        sfx.snake();
        const curve = snakeCurves[move.via.from];
        if (curve) {
          await tween(900, (k) => {
            const pt = curve.getPoint(k); // kurva digambar kepala→ekor; bidak meluncur kepala→ekor juga
            mesh.position.x = pt.x; mesh.position.z = pt.z;
            mesh.position.y = 0.11 + Math.max(0, pt.y - 0.3);
          });
        }
        mesh.position.set(dest.x, 0.11, dest.z);
      }
      mesh.position.y = 0.11;
    }
  }

  // =====================================================================
  //  UI helpers
  // =====================================================================
  function currentPlayers() {
    if (mode === 'online') return online.state ? online.state.players.filter(Boolean).map((p) => ({ ...p })) : null;
    if (local) return local.players;
    return null;
  }
  function currentTurn() {
    if (mode === 'online') return online.state ? online.state.turn : 0;
    if (local) return local.turn;
    return 0;
  }
  function currentStatus() {
    if (mode === 'online') return online.state ? online.state.status : 'waiting';
    if (local) return local.status;
    return 'menu';
  }

  function showBigDice(n) {
    els.bigDice.textContent = n;
    els.bigDice.classList.remove('hidden');
    // paksa restart animasi
    els.bigDice.style.animation = 'none';
    void els.bigDice.offsetWidth;
    els.bigDice.style.animation = '';
    if (bigDiceTimer) clearTimeout(bigDiceTimer);
    bigDiceTimer = setTimeout(() => els.bigDice.classList.add('hidden'), 3000);
  }

  function refreshUI() {
    const players = currentPlayers();
    if (!players) return;
    const turn = currentTurn(), status = currentStatus();
    // Indikator giliran persegi (bar bawah + versi imersif)
    const active = players[turn];
    [els.turnSquare, els.fsTurn].forEach((sq) => {
      if (!sq) return;
      sq.style.background = active ? active.color : '#555';
      sq.querySelector('.turn-name').textContent = status === 'finished' ? '🏆' : (active ? active.name : '—');
    });
    // Panel posisi
    els.posPanel.innerHTML = players.map((p, i) =>
      `<div class="pos-chip ${i === turn && status === 'playing' ? 'turn' : ''}">
         <span class="dot" style="background:${p.color}"></span>${p.name}
         <span class="pos-num">· petak ${p.pos === 0 ? 'start' : p.pos}</span>
       </div>`).join('');
    // Tombol lempar
    const can = canRoll();
    els.rollBtn.disabled = !can;
    els.fsRollBtn.disabled = !can;
    els.rollBtn.textContent = status === 'waiting' ? '⏳ Menunggu Lawan…' : '🎲 Lempar Dadu';
    // Tombol samping
    const inGame = !!mode && status !== 'menu';
    els.resignBtn.classList.toggle('hidden', !(inGame && status === 'playing'));
    els.leaveBtn.classList.toggle('hidden', !inGame);
    let rematchShow = inGame && status === 'finished';
    if (mode === 'online' && online.state && status === 'finished') {
      const voted = online.state.rematchVotes && online.state.rematchVotes[online.playerIndex];
      els.rematchBtn.textContent = voted ? '⏳ Menunggu Lawan…' : '🔁 Main Ulang';
      els.rematchBtn.disabled = !!voted;
    } else {
      els.rematchBtn.textContent = '🔁 Main Ulang';
      els.rematchBtn.disabled = false;
    }
    els.rematchBtn.classList.toggle('hidden', !rematchShow);
    // Banner menang
    let winner = null, winReason = null;
    if (mode === 'online' && online.state) { winner = online.state.winner; winReason = online.state.winReason; }
    if (local) { winner = local.winner; winReason = local.winReason; }
    if (status === 'finished' && winner !== null && winner !== undefined && players[winner]) {
      els.winText.textContent = `${players[winner].name} menang! 🎉`;
      els.winSub.textContent = winReason === 'resign' ? 'Lawan menyerah.' : winReason === 'leave' ? 'Lawan keluar room.' : 'Mendarat pas di petak 100!';
      els.winBanner.classList.remove('hidden');
    } else {
      els.winBanner.classList.add('hidden');
    }
  }

  function setLog(msg) { els.logBar.textContent = msg || ''; }

  function canRoll() {
    if (busy || !mode) return false;
    if (currentStatus() !== 'playing') return false;
    if (mode === 'online') return online.state && online.state.youIndex === online.state.turn;
    const p = local.players[local.turn];
    return p && p.type === 'human';
  }

  // =====================================================================
  //  Alur permainan
  // =====================================================================
  async function doMove(move, players) {
    busy = true; refreshUI();
    await animateDice(move.dice);
    showBigDice(move.dice);
    await wait(120);
    await animateMove(move, players);
    setLog(moveLogText(players, move));
    if (currentStatus() === 'finished') sfx.win();
    busy = false;
    refreshUI();
    maybeCpuTurn();
  }

  function maybeCpuTurn() {
    if (busy || !local || local.status !== 'playing') return;
    const p = local.players[local.turn];
    if (p && p.type === 'cpu') {
      setTimeout(() => {
        if (busy || !local || local.status !== 'playing') return;
        const move = localApplyRoll(local, local.turn);
        doMove(move, local.players);
      }, 950);
    }
  }

  async function onRoll() {
    if (!canRoll()) return;
    if (mode === 'online') {
      busy = true; refreshUI();
      try {
        const r = await api('/api/rooms/roll', { code: online.code, token: online.token });
        online.state = r.state;
        lastMoveKey = moveKey(r.state);
        await doMoveFromOnline(r.move);
      } catch (e) {
        busy = false;
        setLog('⚠️ ' + e.message);
        refreshUI();
      }
    } else {
      const move = localApplyRoll(local, local.turn);
      doMove(move, local.players);
    }
  }
  async function doMoveFromOnline(move) {
    busy = true; refreshUI();
    await animateDice(move.dice);
    showBigDice(move.dice);
    await wait(120);
    const players = currentPlayers();
    await animateMove(move, players);
    setLog(moveLogText(players, move));
    if (currentStatus() === 'finished') sfx.win();
    busy = false;
    refreshUI();
  }

  els.rollBtn.addEventListener('click', onRoll);
  els.fsRollBtn.addEventListener('click', onRoll);

  // ---------- Mode lokal / vs komputer ----------
  function startLocal(playerTypes) {
    mode = playerTypes === 'cpu' ? 'cpu' : 'local';
    const defs = playerTypes === 'cpu'
      ? [{ ...PLAYER_DEFS[0], type: 'human' }, { ...PLAYER_DEFS[1], type: 'cpu' }]
      : playerTypes.map((t, i) => ({ ...PLAYER_DEFS[i], type: t }));
    local = { players: defs.map((d) => ({ ...d, pos: 0 })), turn: 0, status: 'playing', winner: null, winReason: null };
    online.state = null;
    els.menu.classList.add('hidden');
    els.roomInfo.classList.add('hidden');
    makePawns(local.players);
    setLog('Permainan dimulai! Merah jalan duluan.');
    sfx.turn();
    refreshUI();
    maybeCpuTurn();
  }

  // ---------- Mode online ----------
  async function api(pathname, body) {
    const res = await fetch(pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || 'Permintaan gagal (' + res.status + ')');
    return data;
  }
  async function apiGet(pathname) {
    const res = await fetch(pathname);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || 'Permintaan gagal (' + res.status + ')');
    return data;
  }
  function moveKey(state) {
    if (!state || !state.lastMove) return 'none';
    const m = state.lastMove;
    return [m.player, m.dice, m.from, m.to, state.log ? state.log.length : 0, state.status].join('|');
  }

  function enterOnlineRoom(code, token, playerIndex, state) {
    mode = 'online';
    local = null;
    online = { code, token, playerIndex, state };
    localStorage.setItem('ut3d_code', code);
    localStorage.setItem('ut3d_token', token);
    lastMoveKey = moveKey(state);
    els.menu.classList.add('hidden');
    els.roomInfo.classList.remove('hidden');
    els.roomCodeLabel.textContent = code;
    makePawns(state.players.filter(Boolean));
    setLog(state.status === 'waiting' ? `Room ${code} dibuat. Bagikan kodenya ke temanmu!` : 'Permainan dimulai! Merah jalan duluan.');
    refreshUI();
    startPolling();
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(pollState, 1500);
  }
  function stopPolling() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }

  async function pollState() {
    if (mode !== 'online' || !online.code) return;
    let data;
    try {
      data = await apiGet(`/api/rooms/state?code=${encodeURIComponent(online.code)}&token=${encodeURIComponent(online.token)}`);
    } catch (e) {
      setLog('⚠️ Koneksi ke room terputus: ' + e.message);
      stopPolling();
      return;
    }
    const prev = online.state;
    online.state = data.state;
    const st = data.state;
    // Pemain kedua baru gabung → buat bidaknya
    if (pawnMeshes.length < st.players.filter(Boolean).length) makePawns(st.players.filter(Boolean));
    const key = moveKey(st);
    if (!busy && st.lastMove && key !== lastMoveKey) {
      lastMoveKey = key;
      // Sinkronkan posisi bidak lain dulu, lalu animasikan langkah terakhir
      st.players.forEach((p, i) => { if (p && i !== st.lastMove.player) placePawn(i, p.pos, true); });
      const mv = st.lastMove;
      // bidak yang jalan harus mulai dari posisi 'from'
      if (pawnMeshes[mv.player]) {
        const fp = pawnPos(mv.from, mv.player);
        pawnMeshes[mv.player].position.set(fp.x, 0.11, fp.z);
      }
      doMoveFromOnline(mv);
    } else if (!busy) {
      // Sinkron posisi (mis. setelah rematch / reconnect)
      st.players.forEach((p, i) => { if (p) placePawn(i, p.pos, true); });
      if (prev && prev.status === 'finished' && st.status === 'playing') setLog('Main ulang! Posisi direset, Merah jalan duluan.');
    }
    refreshUI();
  }

  function leaveToMenu() {
    stopPolling();
    mode = null; local = null;
    online = { code: null, token: null, playerIndex: -1, state: null };
    localStorage.removeItem('ut3d_code');
    localStorage.removeItem('ut3d_token');
    els.roomInfo.classList.add('hidden');
    els.waitBox.classList.add('hidden');
    els.menu.classList.remove('hidden');
    els.winBanner.classList.add('hidden');
    els.posPanel.innerHTML = '';
    setLog('');
    refreshBaseButtons();
  }
  function refreshBaseButtons() {
    els.resignBtn.classList.add('hidden');
    els.rematchBtn.classList.add('hidden');
    els.leaveBtn.classList.add('hidden');
    els.rollBtn.disabled = true;
    els.fsRollBtn.disabled = true;
  }

  // ---------- Event menu ----------
  $('createRoomBtn').addEventListener('click', async () => {
    els.onlineMsg.textContent = 'Membuat room…'; els.onlineMsg.className = 'msg';
    try {
      const r = await api('/api/rooms', {});
      els.onlineMsg.textContent = '';
      els.waitBox.classList.remove('hidden');
      els.waitCode.textContent = r.code;
      enterOnlineRoom(r.code, r.token, r.playerIndex, r.state);
      els.menu.classList.remove('hidden'); // tetap tampilkan menu berisi kode sampai lawan gabung
      els.waitBox.classList.remove('hidden');
      els.waitCode.textContent = r.code;
      // Sembunyikan menu begitu permainan mulai (di polling)
      const watcher = setInterval(() => {
        if (mode !== 'online') { clearInterval(watcher); return; }
        if (online.state && online.state.status === 'playing') {
          els.menu.classList.add('hidden');
          clearInterval(watcher);
        }
      }, 700);
    } catch (e) {
      els.onlineMsg.textContent = '⚠️ ' + e.message;
      els.onlineMsg.className = 'msg error';
    }
  });
  $('cancelRoomBtn').addEventListener('click', async () => {
    try { await api('/api/rooms/leave', { code: online.code, token: online.token }); } catch (e) {}
    leaveToMenu();
  });
  $('joinRoomBtn').addEventListener('click', async () => {
    const code = els.joinCodeInput.value.toUpperCase().trim();
    if (code.length !== 6) {
      els.onlineMsg.textContent = '⚠️ Kode room harus 6 karakter.';
      els.onlineMsg.className = 'msg error';
      return;
    }
    els.onlineMsg.textContent = 'Bergabung…'; els.onlineMsg.className = 'msg';
    try {
      const r = await api('/api/rooms/join', { code });
      els.onlineMsg.textContent = '';
      enterOnlineRoom(r.code, r.token, r.playerIndex, r.state);
    } catch (e) {
      els.onlineMsg.textContent = '⚠️ ' + e.message;
      els.onlineMsg.className = 'msg error';
    }
  });
  els.joinCodeInput.addEventListener('input', () => { els.joinCodeInput.value = els.joinCodeInput.value.toUpperCase(); });

  $('vsCpuBtn').addEventListener('click', () => startLocal('cpu'));

  // Pengaturan pemain lokal
  const localTypesState = ['human', 'cpu', 'human', 'cpu'];
  function renderLocalTypes() {
    const count = Number($('localCount').value);
    $('localTypes').innerHTML = '';
    for (let i = 0; i < count; i++) {
      const row = document.createElement('div');
      row.className = 'type-row';
      row.innerHTML = `<span class="type-dot" style="background:${PLAYER_DEFS[i].color}"></span>
        <span class="type-name">${PLAYER_DEFS[i].name}</span>
        <span class="type-toggle">
          <button data-t="human" class="${localTypesState[i] === 'human' ? 'active' : ''}">🧑 Manusia</button>
          <button data-t="cpu" class="${localTypesState[i] === 'cpu' ? 'active' : ''}">🤖 Komputer</button>
        </span>`;
      row.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        localTypesState[i] = b.dataset.t;
        renderLocalTypes();
      }));
      $('localTypes').appendChild(row);
    }
  }
  $('localCount').addEventListener('change', renderLocalTypes);
  renderLocalTypes();
  $('localStartBtn').addEventListener('click', () => {
    const count = Number($('localCount').value);
    startLocal(localTypesState.slice(0, count));
  });

  // ---------- Tombol dalam permainan ----------
  els.resignBtn.addEventListener('click', async () => {
    if (mode === 'online') {
      try {
        const r = await api('/api/rooms/resign', { code: online.code, token: online.token });
        online.state = r.state;
        setLog('Kamu menyerah.');
      } catch (e) { setLog('⚠️ ' + e.message); }
    } else if (local) {
      local.status = 'finished';
      local.winner = (local.turn + 1) % local.players.length;
      local.winReason = 'resign';
      setLog(`${local.players[local.turn].name} menyerah.`);
    }
    refreshUI();
  });
  els.rematchBtn.addEventListener('click', async () => {
    if (mode === 'online') {
      try {
        const r = await api('/api/rooms/rematch', { code: online.code, token: online.token });
        online.state = r.state;
        if (r.rematchStarted) {
          lastMoveKey = moveKey(r.state);
          r.state.players.forEach((p, i) => { if (p) placePawn(i, 0, true); });
          setLog('Main ulang! Posisi direset, Merah jalan duluan.');
        } else {
          setLog('Kamu setuju main ulang. Menunggu lawan…');
        }
      } catch (e) { setLog('⚠️ ' + e.message); }
    } else if (local) {
      local.players.forEach((p) => (p.pos = 0));
      local.turn = 0; local.status = 'playing'; local.winner = null; local.winReason = null;
      local.players.forEach((p, i) => placePawn(i, 0, true));
      setLog('Main ulang! Posisi direset, Merah jalan duluan.');
      maybeCpuTurn();
    }
    refreshUI();
  });
  els.leaveBtn.addEventListener('click', async () => {
    if (mode === 'online') {
      try { await api('/api/rooms/leave', { code: online.code, token: online.token }); } catch (e) {}
    }
    leaveToMenu();
  });

  // ---------- Mode imersif (di dalam halaman) ----------
  els.fsBtn.addEventListener('click', () => {
    document.body.classList.add('immersive');
    els.exitFsBtn.classList.remove('hidden');
    els.fsControls.classList.remove('hidden');
    setTimeout(resize, 60);
  });
  els.exitFsBtn.addEventListener('click', () => {
    document.body.classList.remove('immersive');
    els.exitFsBtn.classList.add('hidden');
    els.fsControls.classList.add('hidden');
    setTimeout(resize, 60);
  });

  // ---------- Mulai ----------
  refreshBaseButtons();
  const threeOk = initThree();
  if (!threeOk) {
    $('cdnError').classList.remove('hidden');
  } else {
    // Bidak pratinjau di menu
    makePawns(PLAYER_DEFS.slice(0, 2).map((d) => ({ ...d, pos: 0 })));
  }

  // Coba sambung ulang room online dari sesi sebelumnya
  (async function tryReconnect() {
    const code = localStorage.getItem('ut3d_code');
    const token = localStorage.getItem('ut3d_token');
    if (!code || !token) return;
    try {
      const r = await api('/api/rooms/join', { code, token });
      if (r.state && r.state.status !== 'finished') {
        enterOnlineRoom(r.code, r.token, r.playerIndex, r.state);
        r.state.players.forEach((p, i) => { if (p) placePawn(i, p.pos, true); });
        setLog('Tersambung ulang ke room ' + r.code + '.');
      }
    } catch (e) {
      localStorage.removeItem('ut3d_code');
      localStorage.removeItem('ut3d_token');
    }
  })();
})();
