/* =========================================================================
   scene.js — 겨울 복층 스튜디오 디지털 액자 장면 애니메이션
   iPad mini 2 / iOS 12.5.7 Safari 대응: 엄격한 ES5 (var, function, for)

   레이어(아래 → 위)
     #bg      office.jpg 원본
     #plate   흔들리는 것(앞쪽 전나무·덩굴)을 지운 배경(plate.jpg)
     #trees   창밖 전나무 레이어를 가로 띠로 잘라 바람만큼 휘어 그림
     #vine    책장 덩굴 잎 레이어(위는 고정, 아래로 갈수록 살랑)
     #weather 천창 + 통창 전체에 내리는 비·눈·강풍
     #front   들보·창틀·모니터·램프 등(원본에서 유리만 뚫은 정지 캔버스)
     #fire    벽난로: 일렁이는 불꽃 + 튀어 오르는 불티
     #fx      난롯불이 비친 바닥 빛, 실내 온기, 모니터 글로우, 머그잔 김

   하나의 바람 세기(windF)가 빗줄기 기울기·눈발 쏠림·나뭇잎 속도·나무 휨을,
   하나의 불 세기(fireL)가 불꽃과 바닥 빛 반사를 함께 움직인다.
   ========================================================================= */
var KMDScene = (function () {
  'use strict';

  /* ---- 원본 그림 좌표계 (assets/office.jpg = 1672 x 941) ---- */
  var ART_W = 1672;
  var ART_H = 941;

  /* 유리 전체(천창 + 통창)를 감싸는 상자 — 마스크 PNG·날씨 캔버스와 같은 좌표 */
  var PANE = { x: 288, y: 0, w: 1384, h: 756 };
  /* 흔들리는 전나무 / 덩굴 / 벽난로 캔버스가 덮는 상자 */
  var TBOX = { x: 504, y: 0, w: 1168, h: 564 };
  var VBOX = { x: 0, y: 0, w: 264, h: 348 };
  var FBOX = { x: 0, y: 470, w: 132, h: 176 };

  /* 머그잔 — 커피 표면 중심 */
  var MUG = { cx: 1397, cy: 714 };

  var CYCLE_SEC = 45;      /* 자동 순환 주기 */
  var FADE_SEC = 3.2;      /* 전환 크로스페이드 길이 */
  var TILE = 512;          /* 먼 겹 비·눈 타일 한 변 */

  /* 흔들리는 전나무 묶음 (TBOX 안 좌표). delay = 돌풍이 닿는 시차(초) */
  var TREES = [
    { x0: 778, x1: 1168, y0: 0, y1: 564, top: 0, pivot: 560, p: 1.6, amp: 6.2, delay: 0.0, w: 1.25, ph: 0.4, edgeR: true },
    { x0: 0, x1: 514, y0: 60, y1: 564, top: 90, pivot: 560, p: 1.5, amp: 5.6, delay: 1.1, w: 1.05, ph: 4.0, edgeR: false }
  ];
  /* ---------------------------------------------------------------- 상태 */
  var fx = null, fxc = null;          /* 실내 온기·김 */
  var wx = null, wxc = null;          /* 날씨 */
  var tr = null, trc = null;          /* 나무 */
  var vn = null, vnc = null;          /* 덩굴 */
  var fr = null, frc = null;          /* 벽난로 */
  var frontEl = null, plateEl = null, bgEl = null;
  var maskImg = null, treeImg = null;
  var treeCv = null;                  /* 백버퍼 해상도로 미리 줄여 둔 나무 레이어 */
  var vineImg = null, vineCv = null, vineReady = false;
  var bgReady = false, maskReady = false, frontReady = false;
  var treeReady = false, plateReady = false;

  /* 미리 그려 두는 스프라이트 */
  var sprRainL = null, sprRainD = null, tileRainFar = null, tileRainMid = null;
  var sprDrop = null, sprTrail = null;
  var sprFlake = [], sprSoft = null, sprBokeh = null, tileSnow = null;
  var sprMist = null, sprSpeckL = null, sprSpeckD = null, leafCvs = [], leafSoftCvs = [];
  var sprWarm = null, sprSteam = [];
  var sprFlame = [], sprSpark = null, sprEmber = null, sprPink = null, sprBlue = null, sprStar = null;

  var sFX = 1, sWX = 1, sTR = 1, sVN = 1, sFR = 1;
  var paused = false;
  var rafId = 0;
  var lastFrame = 0;
  var timeSec = 0;
  var frameNo = 0;

  var modeUser = 'auto';   /* auto | rain | snow | wind */
  var curMode = 'snow';
  var nextMode = 'wind';
  var cycleT = 0;
  var switching = false;
  var fadeT = 0;

  /* 바람 */
  var windLevel = 0.5;     /* 날씨별 기본 세기(천천히 따라감) */
  var windF = 0.3;         /* 지금 이 순간의 바람 세기(돌풍 포함) */

  /* 파티클 */
  var rainMid = [], rainNear = [], gdrops = [], runners = [], mist = [];
  var rainOff = [0, 0];
  var snowMid = [], snowNear = [], snowClose = [];
  var snowOff = [0, 0, 0, 0];
  var wisps = [], specks = [], leaves = [];
  var steam = [];
  var flames = [], sparks = [];
  var fireL = 0.7, fireSlow = 0.7, burstT = 4;

  var warmNow = 1.06;

  /* 자동 품질 조절 (A7 이 버거울 때 밀도를 낮춘다) */
  var PERF_STEPS = [1.0, 0.78, 0.60, 0.46];
  var perfLv = 0, perfAvg = 0.033, perfFrames = 0;

  /* ------------------------------------------------------------ 유틸 ES5 */
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function nowMs() {
    return (window.performance && window.performance.now) ? window.performance.now() : new Date().getTime();
  }

  function mkCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function makeBlob(size, stops) {
    var cv = mkCanvas(size, size);
    var c = cv.getContext('2d');
    var r = size / 2;
    var g = c.createRadialGradient(r, r, 0, r, r, r);
    var i;
    for (i = 0; i < stops.length; i++) {
      g.addColorStop(stops[i][0], stops[i][1]);
    }
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return cv;
  }

  /* 부드러운 점 하나를 타일에 찍되, 가장자리를 넘으면 반대편에 이어 찍는다 */
  function stamp(c, spr, x, y, w, h, T) {
    var i, j;
    for (i = -1; i <= 0; i++) {
      for (j = -1; j <= 0; j++) {
        c.drawImage(spr, x + i * T, y + j * T, w, h);
      }
    }
  }

  /* ------------------------------------------------------------ 스프라이트 */
  /* 빗줄기: 위(꼬리)는 사라지고 아래(머리)가 밝은, 가장자리가 흐린 세로 줄 */
  function makeRainStreak(cr) {
    var W = 16, H = 128;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(' + cr + ',0)');
    g.addColorStop(0.5, 'rgba(' + cr + ',1)');
    g.addColorStop(1, 'rgba(' + cr + ',0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.9, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return cv;
  }

  /* 먼 겹 비: 가는 빗줄기 수백 개를 한 장에 미리 그린 이음매 없는 타일 */
  function makeRainTile(n, lenA, lenB, wA, wB, aA, aB) {
    var cv = mkCanvas(TILE, TILE);
    var c = cv.getContext('2d');
    var i, len, w;
    for (i = 0; i < n; i++) {
      len = rnd(lenA, lenB);
      w = rnd(wA, wB) * 3.2;
      c.globalAlpha = rnd(aA, aB);
      stamp(c, Math.random() < 0.24 ? sprRainD : sprRainL, rnd(0, TILE), rnd(0, TILE), w, len, TILE);
    }
    return cv;
  }

  /* 유리에 맺힌 물방울: 렌즈처럼 위는 어둡고 아래에 하늘빛이 맺힌다 */
  function makeDrop() {
    var S = 48, r = 19;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var g;
    c.translate(S / 2, S / 2);
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.closePath();
    c.save();
    c.clip();
    g = c.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, 'rgba(14,22,34,0.62)');
    g.addColorStop(0.45, 'rgba(60,76,96,0.20)');
    g.addColorStop(0.72, 'rgba(214,226,240,0.34)');
    g.addColorStop(1, 'rgba(255,255,255,0.86)');
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    g = c.createRadialGradient(-r * 0.3, -r * 0.42, 0, -r * 0.3, -r * 0.42, r * 0.42);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
    c.lineWidth = 1.6;
    c.strokeStyle = 'rgba(8,14,24,0.16)';
    c.stroke();
    return cv;
  }

  /* 물방울이 흘러내린 자국 */
  function makeTrail() {
    var W = 16, H = 128;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(10,18,30,0)');
    g.addColorStop(0.28, 'rgba(10,18,30,0.34)');
    g.addColorStop(0.5, 'rgba(232,240,250,0.62)');
    g.addColorStop(0.72, 'rgba(10,18,30,0.30)');
    g.addColorStop(1, 'rgba(10,18,30,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return cv;
  }

  /* 눈송이: 동그란 점이 아니라 몇 덩이가 뭉친 불규칙한 송이 */
  function makeFlake(n, spread) {
    var S = 64;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var core = makeBlob(32, [
      [0, 'rgba(255,255,255,1)'],
      [0.45, 'rgba(255,255,255,0.72)'],
      [1, 'rgba(244,249,255,0)']
    ]);
    var i, a, d, r;
    c.drawImage(core, 12, 12, 40, 40);
    for (i = 0; i < n; i++) {
      a = rnd(0, 6.28);
      d = rnd(spread * 0.4, spread);
      r = rnd(9, 15);
      c.globalAlpha = rnd(0.55, 0.9);
      c.drawImage(core, 32 + Math.cos(a) * d - r, 32 + Math.sin(a) * d - r, r * 2, r * 2);
    }
    return cv;
  }

  function makeSnowTile() {
    var cv = mkCanvas(TILE, TILE);
    var c = cv.getContext('2d');
    var dot = makeBlob(32, [
      [0, 'rgba(255,255,255,1)'],
      [0.5, 'rgba(255,255,255,0.55)'],
      [1, 'rgba(244,249,255,0)']
    ]);
    var i, r;
    for (i = 0; i < 400; i++) {
      r = rnd(1.8, 4.6);
      c.globalAlpha = rnd(0.5, 1);
      stamp(c, dot, rnd(0, TILE), rnd(0, TILE), r * 2, r * 2, TILE);
    }
    return cv;
  }

  /* 바람에 날리는 티끌·솔잎: 진행 방향으로 번진 짧은 줄 */
  function makeSpeck(cr) {
    var W = 64, H = 16;
    var cv = mkCanvas(W, H);
    var c = cv.getContext('2d');
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(' + cr + ',0)');
    g.addColorStop(0.5, 'rgba(' + cr + ',1)');
    g.addColorStop(1, 'rgba(' + cr + ',0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'destination-in';
    g = c.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.3, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return cv;
  }

  function makeLeaf(col) {
    var S = 32, r = 14;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    c.translate(S / 2, S / 2);
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, -r);
    c.quadraticCurveTo(r * 0.95, -r * 0.2, 0, r);
    c.quadraticCurveTo(-r * 0.95, -r * 0.2, 0, -r);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.22)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, -r * 0.75);
    c.lineTo(0, r * 0.75);
    c.stroke();
    return cv;
  }

  /* 가까운(초점 밖) 나뭇잎: 작게 줄였다 키워 흐리게 */
  function makeSoft(src) {
    var small = mkCanvas(8, 8);
    var cv = mkCanvas(32, 32);
    small.getContext('2d').drawImage(src, 0, 0, 8, 8);
    cv.getContext('2d').drawImage(small, 0, 0, 32, 32);
    return cv;
  }

  /* 김: 여러 덩이가 겹친 불규칙한 연기 뭉치 */
  function makeSteam(n, tall) {
    var S = 128;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var puff = makeBlob(64, [
      [0, 'rgba(255,252,246,0.9)'],
      [0.4, 'rgba(255,251,244,0.42)'],
      [1, 'rgba(252,248,240,0)']
    ]);
    var i, x, y, r;
    for (i = 0; i < n; i++) {
      x = 64 + rnd(-22, 22);
      y = 64 + rnd(-22, 22) * tall;
      r = rnd(20, 38);
      c.globalAlpha = rnd(0.35, 0.7);
      c.drawImage(puff, x - r, y - r * tall, r * 2, r * 2 * tall);
    }
    return cv;
  }

  /* 화면 속 제품 위에서 깜박이는 네 갈래 반짝임 */
  function makeStar() {
    var S = 48;
    var cv = mkCanvas(S, S);
    var c = cv.getContext('2d');
    var g = c.createRadialGradient(24, 24, 0, 24, 24, 9);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath();
    c.moveTo(24, 2); c.lineTo(26, 22); c.lineTo(46, 24); c.lineTo(26, 26);
    c.lineTo(24, 46); c.lineTo(22, 26); c.lineTo(2, 24); c.lineTo(22, 22);
    c.closePath();
    c.fill();
    return cv;
  }

  function buildSprites() {
    var i;
    var cols = ['#c98b3c', '#a9743a', '#8d7a3e', '#b5642c', '#6f7f45', '#8a552a', '#59663a'];

    sprRainL = makeRainStreak('226,236,250');
    sprRainD = makeRainStreak('38,50,70');
    tileRainFar = makeRainTile(460, 12, 30, 0.45, 0.75, 0.22, 0.55);
    tileRainMid = makeRainTile(190, 26, 62, 0.6, 1.0, 0.24, 0.58);
    sprDrop = makeDrop();
    sprTrail = makeTrail();

    sprFlake = [makeFlake(0, 0), makeFlake(3, 9), makeFlake(5, 12)];
    sprSoft = makeBlob(64, [
      [0, 'rgba(255,255,255,0.95)'],
      [0.35, 'rgba(255,255,255,0.60)'],
      [0.75, 'rgba(248,251,255,0.16)'],
      [1, 'rgba(244,249,255,0)']
    ]);
    sprBokeh = makeBlob(64, [
      [0, 'rgba(255,255,255,0.70)'],
      [0.62, 'rgba(252,254,255,0.62)'],
      [0.84, 'rgba(246,250,255,0.22)'],
      [1, 'rgba(240,247,255,0)']
    ]);
    tileSnow = makeSnowTile();

    sprMist = makeBlob(128, [
      [0, 'rgba(206,218,232,1)'],
      [0.55, 'rgba(206,218,232,0.42)'],
      [1, 'rgba(206,218,232,0)']
    ]);
    sprSpeckL = makeSpeck('232,238,246');
    sprSpeckD = makeSpeck('52,44,30');
    leafCvs = [];
    leafSoftCvs = [];
    for (i = 0; i < cols.length; i++) {
      leafCvs.push(makeLeaf(cols[i]));
      leafSoftCvs.push(makeSoft(leafCvs[i]));
    }

    sprWarm = makeBlob(128, [
      [0, 'rgba(255,214,158,1)'],
      [0.40, 'rgba(255,198,136,0.50)'],
      [1, 'rgba(255,182,112,0)']
    ]);
    sprSteam = [makeSteam(7, 1.0), makeSteam(8, 1.25), makeSteam(6, 1.45)];

    /* 불꽃 혀: 속은 노랗게 달아오르고 겉은 주황~붉게 */
    sprFlame = [
      makeBlob(64, [[0, 'rgba(255,244,190,1)'], [0.35, 'rgba(255,196,84,0.78)'], [0.7, 'rgba(255,120,30,0.30)'], [1, 'rgba(255,80,10,0)']]),
      makeBlob(64, [[0, 'rgba(255,214,120,1)'], [0.4, 'rgba(255,140,40,0.66)'], [0.75, 'rgba(240,70,14,0.24)'], [1, 'rgba(200,40,0,0)']]),
      makeBlob(64, [[0, 'rgba(255,150,60,0.9)'], [0.45, 'rgba(236,80,20,0.46)'], [1, 'rgba(160,30,0,0)']])
    ];
    sprSpark = makeBlob(32, [[0, 'rgba(255,250,214,1)'], [0.3, 'rgba(255,190,90,0.85)'], [1, 'rgba(255,110,20,0)']]);
    sprEmber = makeBlob(128, [[0, 'rgba(255,150,62,1)'], [0.45, 'rgba(255,124,44,0.46)'], [1, 'rgba(255,100,30,0)']]);
    sprPink = makeBlob(128, [[0, 'rgba(255,170,205,1)'], [0.45, 'rgba(255,150,195,0.45)'], [1, 'rgba(255,140,190,0)']]);
    sprBlue = makeBlob(128, [[0, 'rgba(120,170,255,1)'], [0.45, 'rgba(100,150,255,0.45)'], [1, 'rgba(90,140,255,0)']]);
    sprStar = makeStar();
  }

  /* ------------------------------------------------------------ 파티클 준비 */
  function newRain(near, anyY) {
    var p = {
      x: rnd(-240, PANE.w + 240),
      y: anyY ? rnd(-200, PANE.h) : rnd(-320, -40),
      on: true
    };
    if (near) {
      p.l = rnd(110, 230);
      p.w = rnd(1.1, 1.9);
      p.v = rnd(1700, 2400);
      p.a = rnd(0.10, 0.22);
      p.dk = Math.random() < 0.3;
    } else {
      p.l = rnd(36, 90);
      p.w = rnd(0.6, 1.05);
      p.v = rnd(1050, 1550);
      p.a = rnd(0.30, 0.62);
      p.dk = Math.random() < 0.24;
    }
    return p;
  }

  function newGlassDrop(age) {
    return {
      x: rnd(6, PANE.w - 6), y: rnd(6, PANE.h - 20),
      r: Math.random() < 0.85 ? rnd(1.2, 2.6) : rnd(2.6, 4.4),
      sq: rnd(0.95, 1.3),
      age: age, life: rnd(7, 24), a: rnd(0.35, 0.7), on: true
    };
  }

  function resetRunner(p, first) {
    p.x = rnd(20, PANE.w - 20);
    p.y = first ? rnd(0, PANE.h * 0.8) : rnd(-20, PANE.h * 0.45);
    p.y0 = p.y;
    p.r = rnd(2.2, 3.8);
    p.v = rnd(70, 190);
    p.f = rnd(0.7, 1.6);
    p.ph = rnd(0, 6.28);
    p.wait = first ? rnd(0, 5) : rnd(0.5, 7);
  }

  function newFlake(layer, anyY) {
    var p = { x: rnd(-60, PANE.w + 60), y: anyY ? rnd(-60, PANE.h + 20) : rnd(-90, -12), ph: rnd(0, 6.28), on: true };
    if (layer === 0) {
      p.r = rnd(1.9, 4.2); p.v = rnd(44, 86); p.sw = rnd(10, 30); p.a = rnd(0.55, 0.96);
      p.k = (Math.random() * 3) | 0;
    } else if (layer === 1) {
      p.r = rnd(4.4, 9.5); p.v = rnd(92, 150); p.sw = rnd(18, 46); p.a = rnd(0.55, 0.92);
    } else {
      p.r = rnd(11, 25); p.v = rnd(170, 265); p.sw = rnd(30, 70); p.a = rnd(0.16, 0.30);
    }
    p.wf = rnd(0.5, 1.3);
    return p;
  }

  function resetLeaf(p, anyX) {
    var z = Math.random();
    z = z * z;                                /* 대부분 멀고 작게, 가끔 크게 */
    p.z = z;
    p.x = anyX ? rnd(-30, PANE.w + 40) : PANE.w + rnd(20, 260);
    p.y = rnd(-60, PANE.h * 0.86);
    p.r = 3.2 + z * 11.5;
    p.v = 0.45 + z * 0.8 + rnd(0, 0.2);
    p.rot = rnd(0, 6.28);
    p.spin = rnd(-9, 9);
    p.flip = rnd(0, 6.28);
    p.fs = rnd(3, 10);
    p.ph = rnd(0, 6.28);
    p.ci = (Math.random() * 7) | 0;
    p.a = z > 0.6 ? rnd(0.45, 0.7) : rnd(0.7, 0.95);
  }

  function newSteam(t) {
    var p = {
      life: rnd(3.6, 6.2),
      x0: rnd(-24, 24),
      y0: rnd(-2, 3),
      rise: rnd(22, 36),
      r: rnd(7, 12),
      grow: rnd(22, 40),
      a: rnd(0.30, 0.52),
      ph: rnd(0, 6.28),
      k: (Math.random() * 3) | 0,
      drift: rnd(-14, 8)
    };
    p.age = t * p.life;
    return p;
  }

  /* 장작 위에서 솟는 불꽃 혀 하나 (벽난로 그림 좌표) */
  function newFlame() {
    var c = Math.random();
    return {
      age: 0,
      life: rnd(0.45, 1.0),
      x: 22 + c * 70,
      y: rnd(588, 604),
      v: rnd(46, 92) * (1 - Math.abs(c - 0.45) * 0.9),   /* 가운데가 가장 높이 솟는다 */
      w: rnd(7, 13),
      ph: rnd(0, 6.28),
      a: rnd(0.22, 0.40)
    };
  }

  function seedAll() {
    var i, p;

    rainMid = [];
    for (i = 0; i < 230; i++) { rainMid.push(newRain(false, true)); }
    rainNear = [];
    for (i = 0; i < 36; i++) { rainNear.push(newRain(true, true)); }
    gdrops = [];
    for (i = 0; i < 70; i++) { p = newGlassDrop(0); p.age = rnd(0, p.life); gdrops.push(p); }
    runners = [];
    for (i = 0; i < 10; i++) { p = { on: true }; resetRunner(p, true); runners.push(p); }
    mist = [];
    for (i = 0; i < 9; i++) {
      mist.push({
        x: rnd(0, PANE.w), y: rnd(60, PANE.h - 20),
        r: rnd(180, 400), v: rnd(8, 26),
        a: rnd(0.04, 0.095), ph: rnd(0, 6.28)
      });
    }

    snowMid = [];
    for (i = 0; i < 480; i++) { snowMid.push(newFlake(0, true)); }
    snowNear = [];
    for (i = 0; i < 200; i++) { snowNear.push(newFlake(1, true)); }
    snowClose = [];
    for (i = 0; i < 26; i++) { snowClose.push(newFlake(2, true)); }

    wisps = [];
    for (i = 0; i < 12; i++) {
      wisps.push({
        x: rnd(-400, PANE.w + 400), y: rnd(20, PANE.h - 20),
        l: rnd(380, 820), h: rnd(46, 130), v: rnd(0.5, 1.0),
        a: rnd(0.10, 0.20), ph: rnd(0, 6.28), on: true
      });
    }
    specks = [];
    for (i = 0; i < 150; i++) {
      specks.push({
        x: rnd(-60, PANE.w + 200), y: rnd(-20, PANE.h + 140),
        l: rnd(9, 30), w: rnd(1.2, 2.6), v: rnd(0.6, 1.35),
        a: rnd(0.40, 0.85), dk: Math.random() < 0.6, ph: rnd(0, 6.28), on: true
      });
    }
    leaves = [];
    for (i = 0; i < 72; i++) { p = { on: true }; resetLeaf(p, true); leaves.push(p); }

    steam = [];
    for (i = 0; i < 46; i++) { steam.push(newSteam(Math.random())); }

    flames = [];
    for (i = 0; i < 30; i++) { p = newFlame(); p.age = rnd(0, p.life); flames.push(p); }
    sparks = [];
    for (i = 0; i < 12; i++) { sparks.push({ live: false, age: 0, life: 1, x: 0, y: 0, vx: 0, vy: 0, r: 1, ph: 0 }); }
  }

  /* ------------------------------------------------------------ 초기화 */
  function place(el, b) {
    if (!el) { return; }
    el.style.left = (b.x / ART_W * 100) + '%';
    el.style.top = (b.y / ART_H * 100) + '%';
    el.style.width = (b.w / ART_W * 100) + '%';
    el.style.height = (b.h / ART_H * 100) + '%';
  }

  function init(o) {
    fx = o.fx; fxc = fx.getContext('2d');
    wx = o.weather; wxc = wx.getContext('2d');
    tr = o.trees || null; trc = tr ? tr.getContext('2d') : null;
    vn = o.vine || null; vnc = vn ? vn.getContext('2d') : null;
    fr = o.fire || null; frc = fr ? fr.getContext('2d') : null;
    frontEl = o.front;
    plateEl = o.plate || null;
    bgEl = o.bg;

    place(wx, PANE); place(frontEl, PANE); place(tr, TBOX); place(vn, VBOX); place(fr, FBOX);

    buildSprites();
    seedAll();

    if (bgEl.complete && bgEl.naturalWidth) {
      bgReady = true;
    } else {
      bgEl.addEventListener('load', function () { bgReady = true; buildFront(); }, false);
    }

    maskImg = new Image();
    maskImg.onload = function () { maskReady = true; buildFront(); };
    maskImg.src = o.maskSrc;

    /* 나무·덩굴 레이어와 그것들을 지운 배경은 모두 받은 뒤에만 켠다(하나라도 빠지면 원본 그대로) */
    if (tr && vn && plateEl && o.treeSrc && o.vineSrc && o.plateSrc) {
      treeImg = new Image();
      treeImg.onload = function () { treeReady = true; buildLayerCache(); showPlate(); };
      treeImg.src = o.treeSrc;
      vineImg = new Image();
      vineImg.onload = function () { vineReady = true; buildLayerCache(); showPlate(); };
      vineImg.src = o.vineSrc;
      plateEl.onload = function () { plateReady = true; showPlate(); };
      plateEl.src = o.plateSrc;
    }
    return true;
  }

  /* 들보·창틀·소품만 남긴 정지 덮개: 원본에서 유리 부분을 뚫는다(한 번만) */
  function buildFront() {
    var c;
    if (frontReady || !bgReady || !maskReady || !frontEl) { return; }
    frontEl.width = PANE.w;
    frontEl.height = PANE.h;
    c = frontEl.getContext('2d');
    c.drawImage(bgEl, PANE.x, PANE.y, PANE.w, PANE.h, 0, 0, PANE.w, PANE.h);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(maskImg, 0, 0, PANE.w, PANE.h);
    c.globalCompositeOperation = 'source-over';
    frontReady = true;
  }

  function layersOn() {
    return treeReady && vineReady && plateReady && treeCv && vineCv && frontReady;
  }

  function showPlate() {
    if (treeReady && vineReady && plateReady && treeCv && vineCv) {
      plateEl.style.visibility = 'visible';
    }
  }

  function buildLayerCache() {
    if (treeReady && tr && tr.width) {
      treeCv = mkCanvas(tr.width, tr.height);
      treeCv.getContext('2d').drawImage(treeImg, 0, 0, tr.width, tr.height);
    }
    if (vineReady && vn && vn.width) {
      vineCv = mkCanvas(vn.width, vn.height);
      vineCv.getContext('2d').drawImage(vineImg, 0, 0, vn.width, vn.height);
    }
  }

  function sizeTo(cv, box, scale, lo, hi) {
    var w;
    if (!cv || !cv.clientWidth) { return 0; }
    w = clamp(Math.round(cv.clientWidth * scale), lo, hi);
    cv.width = w;
    cv.height = Math.round(w * box.h / box.w);
    return w / box.w;
  }

  /* 화면 배치가 바뀔 때마다 백버퍼 크기 재설정 */
  function relayout() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var k;
    /* 부드러운 것(날씨·김·빛)은 낮은 해상도로 충분 — 유리 면적이 넓어 상한을 둔다 */
    k = sizeTo(wx, PANE, dpr * 0.5, 520, 960); if (k) { sWX = k; }
    k = sizeTo(fx, { w: ART_W, h: ART_H }, dpr * 0.5, 560, 1100); if (k) { sFX = k; }
    /* 사진의 일부인 것(나무·덩굴·불꽃)은 원본 해상도까지 선명하게 */
    k = sizeTo(tr, TBOX, dpr, 420, TBOX.w); if (k) { sTR = k; }
    k = sizeTo(vn, VBOX, dpr, 120, VBOX.w); if (k) { sVN = k; }
    k = sizeTo(fr, FBOX, dpr, 80, FBOX.w * 2); if (k) { sFR = k; }
    buildLayerCache();
    showPlate();
  }

  /* ------------------------------------------------------------ 날씨 시스템 */
  function pickNext(cur) {
    var order = ['rain', 'snow', 'wind'];
    var i;
    for (i = 0; i < 3; i++) {
      if (order[i] === cur) { return order[(i + 1) % 3]; }
    }
    return 'rain';
  }

  function setWeather(m) {
    modeUser = m;
    if (m === 'auto') {
      cycleT = 0;
      switching = false;
      fadeT = 0;
      return;
    }
    if (curMode !== m) {
      nextMode = m;
      switching = true;
      fadeT = 0;
      cycleT = 0;
    } else {
      switching = false;
      fadeT = 0;
    }
  }

  function updateWeather(dt) {
    if (modeUser === 'auto' && !switching) {
      cycleT += dt;
      if (cycleT >= CYCLE_SEC) {
        switching = true;
        fadeT = 0;
        nextMode = pickNext(curMode);
      }
    }
    if (switching) {
      fadeT += dt / FADE_SEC;
      if (fadeT >= 1) {
        curMode = nextMode;
        nextMode = pickNext(curMode);
        switching = false;
        cycleT = 0;
        fadeT = 0;
      }
    }
  }

  function active(m) {
    return curMode === m || (switching && nextMode === m);
  }

  function blend(fn) {
    return switching ? fn(curMode) * (1 - fadeT) + fn(nextMode) * fadeT : fn(curMode);
  }

  function warmOf(m) {
    if (m === 'rain') { return 1.10; }
    if (m === 'snow') { return 0.98; }
    return 1.04;
  }

  /* 날씨별 바람: 눈은 살랑, 비는 제법, 강풍은 거세게 */
  function windOf(m) {
    if (m === 'rain') { return 0.50; }
    if (m === 'snow') { return 0.16; }
    return 1.0;
  }

  /* 돌풍: 주기가 다른 파동을 겹쳐 밀려왔다 잦아드는 불규칙한 세기 */
  function forceAt(t) {
    var g = 0.5 + 0.28 * Math.sin(t * 0.37) + 0.17 * Math.sin(t * 0.83 + 1.7) +
      0.11 * Math.sin(t * 1.71 + 0.6) + 0.07 * Math.sin(t * 3.3 + 2.1);
    if (g < 0) { g = 0; }
    return windLevel * (0.35 + 0.85 * g);
  }

  function updateAir(dt) {
    warmNow += (blend(warmOf) - warmNow) * Math.min(1, dt * 0.5);
    updateFire(dt);
    windLevel += (blend(windOf) - windLevel) * Math.min(1, dt * 0.7);
    windF = forceAt(timeSec);
  }

  /* ------------------------------------------------------------ 업데이트 */
  function updateRain(dt) {
    var i, p;
    rainOff[0] = (rainOff[0] + 660 * dt) % TILE;
    rainOff[1] = (rainOff[1] + 980 * dt) % (TILE * 1.3);

    for (i = 0; i < rainMid.length; i++) {
      p = rainMid[i];
      p.y += p.v * dt;
      if (p.y - p.l > PANE.h + 10) { p.x = rnd(-240, PANE.w + 240); p.y = rnd(-260, -30); }
    }
    for (i = 0; i < rainNear.length; i++) {
      p = rainNear[i];
      p.y += p.v * dt;
      if (p.y - p.l > PANE.h + 10) { p.x = rnd(-240, PANE.w + 240); p.y = rnd(-900, -60); }
    }
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      p.x -= p.v * (0.5 + windF * 2) * dt;
      p.y += Math.sin(timeSec * 0.25 + p.ph) * 2.2 * dt;
      if (p.x + p.r < -60) { p.x = PANE.w + p.r; }
    }
    /* 유리에 맺혔다 사라지는 물방울 */
    for (i = 0; i < gdrops.length; i++) {
      p = gdrops[i];
      p.age += dt;
      if (p.age > p.life) {
        gdrops[i] = newGlassDrop(0);
        gdrops[i].on = p.on;
      }
    }
    /* 맺힌 물이 무거워져 멈칫거리며 흘러내린다 */
    for (i = 0; i < runners.length; i++) {
      p = runners[i];
      if (p.wait > 0) { p.wait -= dt; continue; }
      p.ph += dt * p.f;
      p.y += p.v * (0.12 + 1.5 * Math.pow(Math.max(0, Math.sin(p.ph)), 3)) * dt;
      p.x += Math.sin(p.ph * 2.7) * 5 * dt - windF * 3 * dt;
      if (p.y > PANE.h + 20) { resetRunner(p, false); }
    }
  }

  function updateFlakes(list, layer, dt, drift, mul) {
    var i, p;
    for (i = 0; i < list.length; i++) {
      p = list[i];
      p.y += p.v * (1 + 0.22 * Math.sin(timeSec * p.wf * 1.7 + p.ph)) * dt;
      p.x += (Math.sin(timeSec * p.wf + p.ph) * p.sw - drift * mul) * dt;
      if (p.y > PANE.h + p.r + 6) {
        p.y = rnd(-80, -p.r - 4);
        p.x = rnd(-60, PANE.w + 120);
      }
      if (p.x < -70) { p.x = PANE.w + 60; }
      if (p.x > PANE.w + 130) { p.x = -60; }
    }
  }

  function updateSnow(dt) {
    var drift = 12 + 170 * windF;
    var sw = Math.sin(timeSec * 0.5) * 9;
    snowOff[0] = (snowOff[0] - (drift * 0.40 + sw) * dt) % TILE;
    snowOff[1] = (snowOff[1] + 25 * dt) % TILE;
    snowOff[2] = (snowOff[2] - (drift * 0.62 - sw) * dt) % (TILE * 1.5);
    snowOff[3] = (snowOff[3] + 38 * dt) % (TILE * 1.5);
    updateFlakes(snowMid, 0, dt, drift, 1.0);
    updateFlakes(snowNear, 1, dt, drift, 1.6);
    updateFlakes(snowClose, 2, dt, drift, 2.5);
  }

  function updateWind(dt) {
    var i, p, v;
    for (i = 0; i < wisps.length; i++) {
      p = wisps[i];
      p.x -= p.v * (0.25 + windF) * 900 * dt;
      p.y += Math.sin(timeSec * 0.7 + p.ph) * 12 * dt;
      if (p.x + p.l < -80) {
        p.x = PANE.w + rnd(40, 500);
        p.y = rnd(20, PANE.h - 20);
      }
    }
    /* 티끌은 기울어진 좌표계(화면 y = Y + 0.13·X)에서 X 로만 달린다 */
    for (i = 0; i < specks.length; i++) {
      p = specks[i];
      p.x -= p.v * (0.15 + windF) * 1050 * dt;
      p.y += Math.sin(timeSec * 2.3 + p.ph) * 26 * dt;
      if (p.x < -60) {
        p.x = PANE.w + rnd(10, 240);
        p.y = rnd(-20, PANE.h + 140);
      }
    }
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      v = 0.12 + windF;
      p.x -= p.v * v * 640 * dt;
      /* 돌풍 때는 떠오르며 휘날리고, 잦아들면 가라앉는다 */
      p.y += (Math.sin(timeSec * 1.9 + p.ph) * 85 * v + 70 - 62 * windF) * (0.5 + p.z) * dt;
      p.rot += p.spin * (0.3 + windF) * dt;
      p.flip += p.fs * (0.3 + windF) * dt;
      if (p.x < -40 || p.y > PANE.h + 40) { resetLeaf(p, false); }
    }
  }

  function updateSteam(dt) {
    var i;
    for (i = 0; i < steam.length; i++) {
      steam[i].age += dt;
      if (steam[i].age > steam[i].life) { steam[i] = newSteam(0); }
    }
  }

  /* ------------------------------------------------------------ 그리기: 날씨 */
  function tintAlpha(m) {
    if (m === 'rain') { return 0.215; }
    if (m === 'snow') { return 0.16; }
    return 0.07;
  }

  function tintColor(m) {
    if (m === 'rain') { return 'rgb(24,38,62)'; }
    if (m === 'snow') { return 'rgb(212,224,240)'; }
    return 'rgb(150,164,186)';
  }

  function drawTint(c, m, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a;
    c.fillStyle = tintColor(m);
    c.fillRect(0, 0, PANE.w, PANE.h);
    c.globalAlpha = 1;
  }

  function drawTiles(c, tile, T, ox, oy, x0, x1, y1) {
    var x, y;
    ox = ox % T; if (ox < 0) { ox += T; }
    oy = oy % T; if (oy < 0) { oy += T; }
    for (x = x0 + ox - T; x < x1; x += T) {
      for (y = oy - T; y < y1; y += T) {
        c.drawImage(tile, x, y, T, T);
      }
    }
  }

  function drawRain(c, k) {
    var s = sWX;
    var slant = 0.08 + 0.52 * windF;        /* 바람이 셀수록 빗줄기가 눕는다 */
    var i, p, t, a, len, top;

    /* 흐린 유리 너머 옅은 안개 */
    for (i = 0; i < mist.length; i++) {
      p = mist[i];
      c.globalAlpha = k * p.a;
      c.drawImage(sprMist, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    }

    /* 기울어진 좌표계: 화면 x = X - slant·(Y - 높이/2). 이 안에서 비는 수직 낙하 */
    c.setTransform(s, 0, -slant * s, s, slant * PANE.h * 0.5 * s, 0);

    /* 먼 겹·중간 겹: 미리 그린 타일을 서로 다른 속도로 흘린다 */
    c.globalAlpha = k * 0.85;
    drawTiles(c, tileRainFar, TILE, 137, rainOff[0], -240, PANE.w + 240, PANE.h);
    if (perfLv < 3) {
      c.globalAlpha = k * 0.9;
      drawTiles(c, tileRainMid, TILE * 1.3, 61, rainOff[1], -240, PANE.w + 240, PANE.h);
    }

    /* 낱낱의 빗줄기 */
    for (i = 0; i < rainMid.length; i++) {
      p = rainMid[i];
      if (!p.on) { continue; }
      c.globalAlpha = k * p.a;
      c.drawImage(p.dk ? sprRainD : sprRainL, p.x - p.w * 1.6, p.y - p.l, p.w * 3.2, p.l);
    }
    /* 유리 바로 앞을 스치는 굵고 흐린 빗줄기 */
    for (i = 0; i < rainNear.length; i++) {
      p = rainNear[i];
      if (!p.on) { continue; }
      c.globalAlpha = k * p.a;
      c.drawImage(p.dk ? sprRainD : sprRainL, p.x - p.w * 1.6, p.y - p.l, p.w * 3.2, p.l);
    }

    /* 유리에 맺힌 물방울과 흘러내리는 물길 */
    c.setTransform(s, 0, 0, s, 0, 0);
    for (i = 0; i < gdrops.length; i++) {
      p = gdrops[i];
      if (!p.on) { continue; }
      t = p.age;
      a = t < 0.5 ? t / 0.5 : (p.life - t < 2 ? (p.life - t) / 2 : 1);
      c.globalAlpha = k * p.a * a;
      c.drawImage(sprDrop, p.x - p.r * 1.26, p.y - p.r * 1.26 * p.sq, p.r * 2.52, p.r * 2.52 * p.sq);
    }
    for (i = 0; i < runners.length; i++) {
      p = runners[i];
      if (!p.on || p.wait > 0) { continue; }
      len = Math.min(p.y - p.y0, 190);
      if (len > 4) {
        top = p.y - len;
        c.globalAlpha = k * 0.32;
        c.drawImage(sprTrail, p.x - p.r * 0.75, top, p.r * 1.5, len);
      }
      c.globalAlpha = k * 0.75;
      c.drawImage(sprDrop, p.x - p.r * 1.26, p.y - p.r * 1.7, p.r * 2.52, p.r * 3.4);
    }
    c.globalAlpha = 1;
  }

  function drawSnow(c, k) {
    var i, p, R;

    /* 가장 먼 두 겹: 자잘한 눈발이 장막처럼 */
    c.globalAlpha = k * 0.85;
    drawTiles(c, tileSnow, TILE, snowOff[0], snowOff[1], -10, PANE.w + 10, PANE.h);
    if (perfLv < 3) {
      c.globalAlpha = k * 0.95;
      drawTiles(c, tileSnow, TILE * 1.5, snowOff[2] + 190, snowOff[3] + 90, -10, PANE.w + 10, PANE.h);
    }

    for (i = 0; i < snowMid.length; i++) {
      p = snowMid[i];
      if (!p.on) { continue; }
      R = p.r * 2.1;
      c.globalAlpha = k * p.a;
      c.drawImage(sprFlake[p.k], p.x - R, p.y - R, R * 2, R * 2);
    }
    for (i = 0; i < snowNear.length; i++) {
      p = snowNear[i];
      if (!p.on) { continue; }
      R = p.r * 1.9;
      c.globalAlpha = k * p.a;
      c.drawImage(sprSoft, p.x - R, p.y - R, R * 2, R * 2);
    }
    /* 유리 바로 앞, 초점 밖으로 크게 번진 눈송이 */
    for (i = 0; i < snowClose.length; i++) {
      p = snowClose[i];
      if (!p.on) { continue; }
      R = p.r * 1.5;
      c.globalAlpha = k * p.a;
      c.drawImage(sprBokeh, p.x - R, p.y - R * 1.12, R * 2, R * 2.24);
    }
    c.globalAlpha = 1;
  }

  function drawWind(c, k) {
    var s = sWX;
    var i, p, ca, sa, fl, L, R, gain;

    /* 빠르게 쓸려 가는 옅은 안개 자락 */
    gain = 0.45 + windF * 0.75;
    for (i = 0; i < wisps.length; i++) {
      p = wisps[i];
      if (!p.on) { continue; }
      c.globalAlpha = k * p.a * gain;
      c.drawImage(sprMist, p.x, p.y - p.h / 2, p.l, p.h);
    }

    /* 티끌·솔잎: 속도만큼 길게 번진다 */
    c.setTransform(s, 0.13 * s, 0, s, 0, 0);
    for (i = 0; i < specks.length; i++) {
      p = specks[i];
      if (!p.on) { continue; }
      L = p.l * (0.5 + windF * 1.5);
      c.globalAlpha = k * p.a * clamp(0.3 + windF, 0, 1);
      c.drawImage(p.dk ? sprSpeckD : sprSpeckL, p.x, p.y - 0.13 * p.x - p.w * 1.5, L, p.w * 3);
    }

    /* 뒤집히고 맴돌며 날리는 나뭇잎 */
    for (i = 0; i < leaves.length; i++) {
      p = leaves[i];
      if (!p.on) { continue; }
      ca = Math.cos(p.rot);
      sa = Math.sin(p.rot);
      fl = Math.cos(p.flip);
      if (fl > -0.12 && fl < 0.12) { fl = fl < 0 ? -0.12 : 0.12; }
      R = p.r * 1.15;
      c.setTransform(s * ca, s * sa, -s * sa * fl, s * ca * fl, s * p.x, s * p.y);
      c.globalAlpha = k * p.a;
      c.drawImage(p.z > 0.6 ? leafSoftCvs[p.ci] : leafCvs[p.ci], -R, -R, R * 2, R * 2);
    }
    c.setTransform(s, 0, 0, s, 0, 0);
    c.globalAlpha = 1;
  }

  function drawMode(c, m, k) {
    if (k <= 0.004) { return; }
    if (m === 'rain') { drawRain(c, k); }
    else if (m === 'snow') { drawSnow(c, k); }
    else { drawWind(c, k); }
    c.setTransform(sWX, 0, 0, sWX, 0, 0);
  }

  function renderWeather() {
    var c = wxc;
    if (!c) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, wx.width, wx.height);
    if (!frontReady) { return; }             /* 창틀 덮개가 준비되기 전에는 그리지 않는다 */
    c.setTransform(sWX, 0, 0, sWX, 0, 0);

    if (!switching) {
      drawTint(c, curMode, tintAlpha(curMode));
      drawMode(c, curMode, 1);
    } else {
      drawTint(c, curMode, tintAlpha(curMode) * (1 - fadeT));
      drawTint(c, nextMode, tintAlpha(nextMode) * fadeT);
      drawMode(c, curMode, 1 - fadeT);
      drawMode(c, nextMode, fadeT);
    }
  }

  /* ------------------------------------------------------------ 그리기: 나무 */
  /* 밑동은 고정, 위로 갈수록 크게: (바람에 눕는 양 + 탄성 흔들림)·높이^p + 잔가지 떨림 */
  function renderTrees() {
    var c = trc;
    var s = sTR;
    var SH = 3 + perfLv;                      /* 띠 높이(백버퍼 px) */
    var gi, g, f, lean, osc, y, y0, y1, sx, sw, sh, ya, h, dx, span, rate, flAmp;

    if (!c || !layersOn()) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, tr.width, tr.height);

    for (gi = 0; gi < TREES.length; gi++) {
      g = TREES[gi];
      f = forceAt(timeSec - g.delay);
      lean = -g.amp * 0.62 * f;
      osc = g.amp * 0.38 * (0.42 + f) * Math.sin(timeSec * g.w + g.ph) +
        g.amp * 0.13 * (0.3 + f) * Math.sin(timeSec * g.w * 2.37 + g.ph * 1.7);
      flAmp = 0.5 + 1.7 * f;
      rate = 2.3 + 2.4 * f;
      span = g.pivot - g.top;
      y0 = Math.floor(g.y0 * s);
      y1 = Math.min(Math.ceil(g.y1 * s), tr.height);
      sx = Math.floor(g.x0 * s);
      sw = Math.min(Math.ceil(g.x1 * s), tr.width) - sx;

      for (y = y0; y < y1; y += SH) {
        sh = y + SH > y1 ? y1 - y : SH;
        ya = (y + sh * 0.5) / s;
        h = (g.pivot - ya) / span;
        if (h <= 0) { h = 0; } else if (h > 1) { h = 1; }
        dx = ((lean + osc) * Math.pow(h, g.p) +
          flAmp * h * (Math.sin(ya * 0.043 - timeSec * rate + g.ph) + 0.5 * Math.sin(ya * 0.11 + timeSec * rate * 1.6))) * s;
        c.drawImage(treeCv, sx, y, sw, sh, sx + dx, y, sw, sh);
        if (g.edgeR && dx < -0.5) {
          /* 화면 오른쪽 끝에서 나무가 밀려나며 생기는 틈을 끝 화소로 메운다 */
          c.drawImage(treeCv, sx + sw - 2, y, 2, sh, sx + sw - 2 + dx, y, 2 - dx, sh);
        }
      }
    }
  }

  /* 덩굴: 위쪽 줄기는 고정, 아래로 늘어진 끝일수록 실내 공기에 아주 살짝 흔들린다 */
  function renderVine() {
    var c = vnc;
    var s = sVN;
    var SH = 3;
    var y, sh, ya, h, dx;
    if (!c || !layersOn()) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, vn.width, vn.height);
    for (y = 0; y < vn.height; y += SH) {
      sh = y + SH > vn.height ? vn.height - y : SH;
      ya = (y + sh * 0.5) / s;
      h = ya / VBOX.h;
      dx = (1.5 * Math.pow(h, 1.3) * (Math.sin(timeSec * 0.83) + 0.45 * Math.sin(timeSec * 1.9 + 1.3)) +
        0.55 * h * Math.sin(ya * 0.052 - timeSec * 1.5)) * s;
      c.drawImage(vineCv, 0, y, vn.width, sh, dx, y, vn.width, sh);
    }
  }

  /* ------------------------------------------------------------ 벽난로 */
  /* 불 세기: 빠른 깜박임 + 느린 숨. 불꽃·바닥 빛이 이 값을 함께 쓴다 */
  function updateFire(dt) {
    var t = timeSec;
    var i, p, n, target;
    target = 0.70 + 0.13 * Math.sin(t * 7.3) + 0.09 * Math.sin(t * 12.7 + 1.1) +
      0.08 * Math.sin(t * 3.1 + 2.0) + 0.06 * Math.sin(t * 19.0 + 0.4);
    fireL += (target - fireL) * Math.min(1, dt * 16);
    fireSlow += (fireL - fireSlow) * Math.min(1, dt * 2.2);

    for (i = 0; i < flames.length; i++) {
      p = flames[i];
      p.age += dt;
      if (p.age > p.life) { flames[i] = newFlame(); }
    }

    /* 불티: 평소엔 드문드문, 가끔 장작이 '탁' 튀며 한꺼번에 */
    n = Math.random() < dt * 0.55 ? 1 : 0;
    burstT -= dt;
    if (burstT <= 0) {
      burstT = rnd(5, 13);
      n = 3 + ((Math.random() * 5) | 0);
    }
    for (i = 0; i < sparks.length; i++) {
      p = sparks[i];
      if (!p.live) {
        if (n > 0) {
          n -= 1;
          p.live = true;
          p.age = 0;
          p.life = rnd(0.7, 1.7);
          p.x = rnd(26, 88);
          p.y = rnd(586, 604);
          p.vx = rnd(-26, 30);
          p.vy = -rnd(58, 135);
          p.r = rnd(1.5, 2.6);
          p.ph = rnd(0, 6.28);
        }
        continue;
      }
      p.age += dt;
      p.vy += 34 * dt;                                   /* 식으며 느려진다 */
      p.x += (p.vx + Math.sin(timeSec * 9 + p.ph) * 22) * dt;
      p.y += p.vy * dt;
      if (p.age > p.life) { p.live = false; }
    }
  }

  function renderFire() {
    var c = frc;
    var s = sFR;
    var i, p, t, y, h, dx, w, hh, k, a;
    if (!c) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fr.width, fr.height);
    if (!bgReady) { return; }
    c.setTransform(s, 0, 0, s, -FBOX.x * s, -FBOX.y * s);

    /* 화실 안쪽으로만 */
    c.save();
    c.beginPath();
    c.rect(0, 481, 126, 158);
    c.clip();

    /* 그림 속 불꽃 자체를 아지랑이처럼 흔든다: 장작 위는 고정, 위로 갈수록 크게 */
    for (y = 500; y < 602; y += 2) {
      h = (602 - y) / 102;
      dx = (2.9 * Math.pow(h, 1.15) * Math.sin(y * 0.15 + timeSec * 8.6) +
        1.5 * h * Math.sin(y * 0.33 + timeSec * 13.3 + 1.7)) * (0.7 + 0.5 * fireL);
      c.drawImage(bgEl, 6, y, 108, 2, 6 + dx, y, 108, 2);
    }

    /* 솟구치는 불꽃 혀 */
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < flames.length; i++) {
      p = flames[i];
      t = p.age / p.life;
      if (t >= 1) { continue; }
      k = t < 0.3 ? 0 : (t < 0.62 ? 1 : 2);
      w = p.w * (1.15 - 0.75 * t);
      hh = w * (2.1 + 1.2 * t);
      a = p.a * (t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88) * (0.6 + 0.6 * fireL);
      c.globalAlpha = a;
      c.drawImage(sprFlame[k],
        p.x + Math.sin(timeSec * 7 + p.ph + t * 5) * (2 + 5 * t) - w,
        p.y - p.v * p.age * (1.2 - 0.3 * t) - hh, w * 2, hh * 2);
    }
    /* 장작 사이 숯불의 숨 */
    c.globalAlpha = 0.20 + 0.22 * fireSlow;
    c.drawImage(sprEmber, 14, 590, 92, 40);

    /* 불티 */
    for (i = 0; i < sparks.length; i++) {
      p = sparks[i];
      if (!p.live) { continue; }
      t = p.age / p.life;
      c.globalAlpha = (1 - t * t) * (0.7 + 0.3 * Math.sin(timeSec * 30 + p.ph));
      w = p.r * (1.6 - 0.7 * t);
      c.drawImage(sprSpark, p.x - w * 2, p.y - w * 2, w * 4, w * 4);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.restore();
  }

  /* ------------------------------------------------------------ 그리기: 실내 */
  function glowAt(c, spr, x, y, rx, ry, a) {
    if (a <= 0.002) { return; }
    c.globalAlpha = a > 1 ? 1 : a;
    c.setTransform(sFX * rx / 64, 0, 0, sFX * ry / 64, sFX * x, sFX * y);
    c.drawImage(spr, -64, -64, 128, 128);
  }

  /* 난롯불 박자에 맞춰 화덕 돌과 마룻바닥에 비친 주황빛이 일렁인다 */
  function drawFireLight(c) {
    var f = fireL - 0.42;                /* 약 0.05 ~ 0.6 */
    var g = fireSlow - 0.42;
    if (f < 0) { f = 0; }
    if (g < 0) { g = 0; }
    c.globalCompositeOperation = 'lighter';
    glowAt(c, sprEmber, 62, 562, 150, 120, 0.16 * f);       /* 화실 안팎 */
    glowAt(c, sprEmber, 150, 560, 70, 170, 0.20 * f);       /* 오른쪽 돌기둥 안쪽 면 */
    glowAt(c, sprEmber, 80, 652, 170, 26, 0.42 * f);        /* 화덕 윗돌 */
    glowAt(c, sprEmber, 110, 700, 220, 60, 0.16 * g);       /* 화덕 앞면 */
    glowAt(c, sprEmber, 300, 718, 250, 46, 0.34 * f);       /* 바로 앞 마룻바닥 */
    glowAt(c, sprEmber, 470, 700, 300, 40, 0.20 * g);       /* 멀리 번진 반사 */
    glowAt(c, sprEmber, 250, 800, 330, 90, 0.10 * g);       /* 러그·앞바닥 */
    glowAt(c, sprEmber, 60, 760, 160, 70, 0.10 * f);        /* 달걀 상자 쪽 */
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  /* 간접 조명·램프의 아주 느린 호흡 (바깥이 거셀수록 조금 더 따뜻하게) */
  function drawWarmth(c) {
    var t = timeSec;
    var b1 = 1 + Math.sin(t * 0.50) * 0.10 + Math.sin(t * 0.17 + 1.7) * 0.05;
    var b2 = 1 + Math.sin(t * 0.37 + 2.3) * 0.08;
    var w = warmNow;
    c.globalCompositeOperation = 'lighter';
    glowAt(c, sprWarm, 90, 150, 200, 60, 0.10 * b1 * w);      /* 책장 간접 조명 */
    glowAt(c, sprWarm, 100, 300, 210, 60, 0.10 * b2 * w);
    glowAt(c, sprWarm, 296, 345, 60, 48, 0.12 * b1 * w);      /* 복층 스탠드 */
    glowAt(c, sprWarm, 412, 562, 56, 46, 0.12 * b2 * w);      /* 작업 책상 스탠드 */
    glowAt(c, sprWarm, 1436, 590, 120, 60, 0.12 * b1 * w);    /* 황동 램프 갓 */
    glowAt(c, sprWarm, 1440, 770, 250, 90, 0.085 * b2 * w);   /* 램프가 비춘 책상 */
    glowAt(c, sprWarm, 420, 640, 520, 300, 0.035 * b2 * w);   /* 방 안 전체의 옅은 온기 */
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  /* 모니터: 켜져 있는 화면의 미세한 밝기 숨, 스치는 광택, 반짝임 */
  var STARS = [[1262, 622, 0.0, 7], [1300, 640, 2.1, 5], [1247, 662, 4.0, 5], [1290, 678, 1.2, 6], [1218, 640, 3.3, 4]];

  function drawScreens(c) {
    var t = timeSec;
    var br = 0.5 + 0.5 * Math.sin(t * 0.8);
    var i, u, a, x, g;

    /* pochua 모니터 화면 안쪽 */
    c.save();
    c.beginPath();
    c.moveTo(1141, 585); c.lineTo(1319, 586); c.lineTo(1315, 701); c.lineTo(1129, 696);
    c.closePath();
    c.clip();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = 'rgba(255,236,246,' + (0.030 + 0.045 * br).toFixed(3) + ')';
    c.fillRect(1120, 575, 210, 135);
    /* 9초에 한 번 비스듬히 스치는 광택 */
    u = (t % 9) / 2.4;
    if (u < 1) {
      x = 1100 + u * 280;
      g = c.createLinearGradient(x - 46, 0, x + 46, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,' + (0.16 * Math.sin(u * Math.PI)).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.setTransform(sFX, 0, -0.35 * sFX, sFX, 0.35 * sFX * 640, 0);
      c.fillRect(x - 46, 570, 92, 140);
      c.setTransform(sFX, 0, 0, sFX, 0, 0);
    }
    /* 제품 둘레의 반짝임 */
    for (i = 0; i < STARS.length; i++) {
      a = Math.sin(t * 1.15 + STARS[i][2]);
      if (a <= 0) { continue; }
      a = a * a * a;
      c.globalAlpha = a * 0.9;
      x = STARS[i][3] * (0.6 + 0.6 * a);
      c.drawImage(sprStar, STARS[i][0] - x, STARS[i][1] - x, x * 2, x * 2);
    }
    /* 버튼의 느린 맥박 */
    c.globalAlpha = 0.10 + 0.16 * (0.5 + 0.5 * Math.sin(t * 1.7));
    c.drawImage(sprPink, 1140, 662, 50, 20);
    c.globalAlpha = 1;
    c.restore();

    /* 화면 빛이 주변에 번지는 글로우 */
    c.globalCompositeOperation = 'lighter';
    glowAt(c, sprPink, 1226, 642, 150, 100, 0.050 + 0.045 * br);
    glowAt(c, sprPink, 1222, 728, 150, 30, 0.070 + 0.060 * br);      /* 책상에 비친 분홍빛 */
    /* 뒤쪽 AI 듀얼 모니터: 화면마다 박자가 다른 푸른 숨 + 가운데 'AI' 맥박 */
    glowAt(c, sprBlue, 273, 566, 34, 24, 0.10 + 0.07 * Math.sin(t * 0.9));
    glowAt(c, sprBlue, 313, 560, 42, 30, 0.13 + 0.08 * Math.sin(t * 0.7 + 2.0));
    glowAt(c, sprBlue, 363, 561, 38, 28, 0.10 + 0.07 * Math.sin(t * 1.1 + 4.0));
    glowAt(c, sprWarm, 313, 556, 9, 6, 0.30 * (0.5 + 0.5 * Math.sin(t * 1.6)));
    glowAt(c, sprBlue, 320, 596, 110, 16, 0.07 + 0.04 * Math.sin(t * 0.7 + 2.0));   /* 책상 반사 */
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  /* 김: 잔 입구에서 진하게 피어올라, 한 줄기 리본처럼 굽이치며 퍼져 사라진다 */
  function drawSteam(c) {
    var i, p, t, h, x, y, a, rr, sway;
    for (i = 0; i < steam.length; i++) {
      p = steam[i];
      t = p.age / p.life;
      if (t >= 1) { continue; }
      h = p.rise * p.age * (1 - 0.22 * t);
      sway = Math.sin(h * 0.034 - timeSec * 0.9 + 0.6) * (2 + h * 0.13) +
        Math.sin(h * 0.075 + timeSec * 1.35 + p.ph) * (h * 0.04);
      x = MUG.cx + p.x0 * (1 - 0.45 * Math.min(1, t * 3)) + sway + p.drift * t * t;
      y = MUG.cy + p.y0 - h;
      a = p.a * (t < 0.09 ? t / 0.09 : Math.pow(1 - (t - 0.09) / 0.91, 1.25));
      if (a <= 0.003) { continue; }
      rr = p.r + p.grow * t;
      c.globalAlpha = a;
      c.drawImage(sprSteam[p.k], x - rr, y - rr * 1.25, rr * 2, rr * 2.5);
    }
    c.globalAlpha = 1;
  }

  function renderFx() {
    var c = fxc;
    if (!c) { return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fx.width, fx.height);
    c.setTransform(sFX, 0, 0, sFX, 0, 0);
    drawWarmth(c);
    drawFireLight(c);
    drawScreens(c);
    drawSteam(c);
  }

  /* ------------------------------------------------------ 자동 품질 조절 */
  function thin(list, q) {
    var i;
    for (i = 0; i < list.length; i++) { list[i].on = Math.random() < q; }
  }

  function setDensity(lv) {
    var q = PERF_STEPS[lv];
    perfLv = lv;
    thin(rainMid, q); thin(rainNear, q); thin(gdrops, q); thin(runners, q);
    thin(snowMid, q); thin(snowNear, q); thin(snowClose, q);
    thin(wisps, q); thin(specks, q); thin(leaves, q);
  }

  function perfTick(dt) {
    perfAvg = perfAvg * 0.9 + dt * 0.1;
    perfFrames += 1;
    if (perfFrames < 120) { return; }
    perfFrames = 0;
    if (perfAvg > 0.062 && perfLv < PERF_STEPS.length - 1) {
      setDensity(perfLv + 1);
      perfAvg = 0.05;
    }
  }

  function step(dt) {
    timeSec += dt;
    frameNo += 1;

    updateWeather(dt);
    updateAir(dt);
    if (active('rain')) { updateRain(dt); }
    if (active('snow')) { updateSnow(dt); }
    if (active('wind')) { updateWind(dt); }
    updateSteam(dt);

    /* 품질을 많이 낮춘 뒤에는 나무를 한 프레임 걸러 그린다 */
    if (perfLv < 2 || (frameNo & 1) === 0) { renderTrees(); }
    renderWeather();
    renderVine();
    renderFire();
    renderFx();
    perfTick(dt);
  }

  function loop(ts) {
    rafId = window.requestAnimationFrame(loop);
    if (!ts) { ts = nowMs(); }
    if (ts - lastFrame < 30) { return; }        /* ~30fps 상한 */
    var dt = (ts - lastFrame) / 1000;
    lastFrame = ts;
    if (dt > 0.12) { dt = 0.12; }
    if (paused) { return; }
    step(dt);
  }

  function start() {
    if (rafId) { return; }
    lastFrame = 0;
    rafId = window.requestAnimationFrame(loop);
  }

  function pause() { paused = true; }

  function resume() {
    paused = false;
    lastFrame = 0;
  }

  function isPaused() { return paused; }

  /* ------------------------------------------------------------ 공개 API */
  return {
    init: init,
    relayout: relayout,
    start: start,
    pause: pause,
    resume: resume,
    isPaused: isPaused,
    setWeather: setWeather,
    getWeatherMode: function () { return modeUser; },
    getCurrentWeather: function () { return curMode; }
  };
})();
