/* =========================================================================
   app.js — 겨울 스튜디오 디지털 액자
   시계 · 날짜 · 광교 날씨(XMLHttpRequest) · HUD · 화면 맞춤 · ES5
   ========================================================================= */
(function () {
  'use strict';

  var ART_W = 1672;
  var ART_H = 941;

  var WX_URLS = [
    'https://api.open-meteo.com/v1/forecast' +
      '?latitude=37.2911&longitude=127.0462' +
      '&current_weather=true' +
      '&daily=temperature_2m_max,temperature_2m_min' +
      '&timezone=Asia%2FSeoul&forecast_days=1',
    'https://api.open-meteo.com/v1/forecast' +
      '?latitude=37.2911&longitude=127.0462&current_weather=true'
  ];
  var wxAttempt = 0;

  var DAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

  var elStage, elInfo, elClock, elDate, elWxIcon, elWxTemp, elWxDesc, elWxSub;
  var elHud, elToast, elTip, elUnlock, elVol;
  var elBtnPlay, elBtnMusic, elBtnTip, elBtnFull, elBtnInstall;
  var deferredPrompt = null;
  var hudTimer = 0, tipOpen = false, toastTimer = 0;
  var fit = 'cover';
  var clockTimer = 0, wxTimer = 0, wxRetry = 0;
  var wxLoaded = false;
  var firstTouchDone = false;

  /* ------------------------------------------------------------ 저장 */
  function store(key, val) {
    try { window.localStorage.setItem(key, val); } catch (e) { }
  }
  function load(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }

  /* ------------------------------------------------------------ 전체 화면(안드로이드) */
  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement ||
           document.mozFullScreenElement || document.msFullscreenElement || null;
  }
  function fsSupported() {
    var el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen ||
              el.mozRequestFullScreen || el.msRequestFullscreen);
  }
  function fsAdvise(msg) {
    /* 조용히 실패하지 않고 사용자에게 보이는 안내를 띄운다 */
    toast(msg, 5200);
  }
  function enterFullscreen() {
    var el = document.documentElement;
    var fn = el.requestFullscreen || el.webkitRequestFullscreen ||
             el.mozRequestFullScreen || el.msRequestFullscreen;
    if (!fn) {
      fsAdvise('이 브라우저는 전체 화면을 지원하지 않아요 · 홈 화면에 설치하면 전체 화면으로 열립니다');
      return;
    }
    var p = null;
    try { p = fn.call(el); }
    catch (e) {
      fsAdvise('전체 화면을 열 수 없어요 · 화면을 한 번 더 눌러 주세요');
      return;
    }
    /* 최신 브라우저는 Promise 반환 · 거부되면(백그라운드 탭·권한 차단 등) 안내 */
    if (p && typeof p.then === 'function') {
      p.then(null, function () {
        fsAdvise('전체 화면이 차단됐어요 · 창을 한 번 눌러 활성화한 뒤 다시 시도하거나, 홈 화면에 설치해 주세요');
      });
    }
  }
  function exitFullscreen() {
    var fn = document.exitFullscreen || document.webkitExitFullscreen ||
             document.mozCancelFullScreen || document.msExitFullscreen;
    if (!fn) { return; }
    var p = null;
    try { p = fn.call(document); } catch (e) { return; }
    if (p && typeof p.then === 'function') { p.then(null, function () { }); }
  }
  function toggleFullscreen() {
    if (fsElement()) { exitFullscreen(); } else { enterFullscreen(); }
  }
  function syncFullBtn() {
    if (!elBtnFull) { return; }
    elBtnFull.className = fsElement() ? 'hbtn on' : 'hbtn';
  }

  /* ------------------------------------------------------------ 화면 맞춤 */
  function layout() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var kx = vw / ART_W;
    var ky = vh / ART_H;
    var k = fit === 'contain' ? Math.min(kx, ky) : Math.max(kx, ky);
    var w = Math.round(ART_W * k);
    var h = Math.round(ART_H * k);

    elStage.style.width = w + 'px';
    elStage.style.height = h + 'px';
    elStage.style.left = Math.round((vw - w) / 2) + 'px';
    elStage.style.top = Math.round((vh - h) / 2) + 'px';

    /* 위젯·HUD 글자 크기를 액자 크기에 맞춘다 */
    var fs = Math.min(w / 40, h / 27.5);
    if (fs < 12) { fs = 12; }
    elStage.style.fontSize = Math.round(fs) + 'px';

    /* 시계 위젯은 오른쪽 위, '채우기'로 양옆이 잘려도 보이는 영역 안에 둔다 */
    var cropX = w > vw ? (w - vw) / 2 : 0;
    var cropY = h > vh ? (h - vh) / 2 : 0;
    elInfo.style.right = Math.round(cropX + (w - cropX * 2) * 0.03) + 'px';
    elInfo.style.top = Math.round(cropY + (h - cropY * 2) * 0.034) + 'px';

    if (window.KMDScene) { window.KMDScene.relayout(); }
  }

  /* ------------------------------------------------------------ 시계 */
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function tickClock() {
    var d = new Date();
    elClock.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    elDate.textContent = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DAYS[d.getDay()];

    /* 다음 분 경계에 맞춰 다시 그린다 */
    var ms = 1000 - (new Date().getTime() % 1000);
    clockTimer = window.setTimeout(tickClock, ms + 20);
  }

  /* ------------------------------------------------------------ 날씨 */
  var WX_CODE = {
    0: ['☀️', '맑음'], 1: ['🌤', '대체로 맑음'], 2: ['⛅', '구름 조금'], 3: ['☁️', '구름 많음'],
    45: ['🌫', '안개'], 48: ['🌫', '짙은 안개'],
    51: ['🌦', '약한 이슬비'], 53: ['🌦', '이슬비'], 55: ['🌧', '이슬비'],
    56: ['🌧', '어는 이슬비'], 57: ['🌧', '어는 이슬비'],
    61: ['🌦', '약한 비'], 63: ['🌧', '비'], 65: ['🌧', '강한 비'],
    66: ['🌧', '어는 비'], 67: ['🌧', '어는 비'],
    71: ['🌨', '약한 눈'], 73: ['🌨', '눈'], 75: ['❄️', '많은 눈'], 77: ['❄️', '눈알갱이'],
    80: ['🌦', '소나기'], 81: ['🌧', '소나기'], 82: ['⛈', '강한 소나기'],
    85: ['🌨', '소낙눈'], 86: ['❄️', '소낙눈'],
    95: ['⛈', '뇌우'], 96: ['⛈', '뇌우·우박'], 99: ['⛈', '뇌우·우박']
  };

  function wxInfo(code) {
    var v = WX_CODE[code];
    if (!v) { return ['🌡', '—']; }
    return v;
  }

  function fetchWeather() {
    var xhr = new XMLHttpRequest();
    var finished = false;

    function fail() {
      if (finished) { return; }
      finished = true;
      /* 첫 URL(최고/최저 포함)이 안 되면 명세 그대로의 기본 URL로 한 번 더 */
      if (wxAttempt === 0) {
        wxAttempt = 1;
        window.setTimeout(fetchWeather, 400);
        return;
      }
      wxAttempt = 1;
      if (!wxLoaded) {
        elWxDesc.textContent = '광교 · 날씨 확인 안 됨';
        elWxSub.textContent = '네트워크 연결을 확인합니다 · 잠시 후 재시도';
      }
      if (wxRetry) { window.clearTimeout(wxRetry); }
      wxRetry = window.setTimeout(fetchWeather, 60000);
    }

    try {
      xhr.open('GET', WX_URLS[wxAttempt], true);
      xhr.timeout = 15000;
    } catch (e) {
      fail();
      return;
    }

    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) { return; }
      if (xhr.status !== 200) { fail(); return; }
      var j = null;
      try { j = JSON.parse(xhr.responseText); } catch (e) { fail(); return; }
      if (!j || !j.current_weather) { fail(); return; }

      var cw = j.current_weather;
      var info = wxInfo(cw.weathercode);
      var t = Math.round(cw.temperature);
      var wind = cw.windspeed;
      var sub = '바람 ' + (Math.round(wind * 10) / 10) + ' m/s';

      if (j.daily && j.daily.temperature_2m_max && j.daily.temperature_2m_min) {
        var hi = Math.round(j.daily.temperature_2m_max[0]);
        var lo = Math.round(j.daily.temperature_2m_min[0]);
        sub = '최고 ' + hi + '° · 최저 ' + lo + '° · ' + sub;
      }

      elWxIcon.textContent = info[0];
      elWxTemp.textContent = t + '°';
      elWxDesc.textContent = '광교 · ' + info[1];
      elWxSub.textContent = sub;
      wxLoaded = true;
      finished = true;
      wxAttempt = 0;

      if (wxTimer) { window.clearTimeout(wxTimer); }
      wxTimer = window.setTimeout(fetchWeather, 10 * 60 * 1000);
    };

    xhr.ontimeout = fail;
    xhr.onerror = fail;

    try { xhr.send(null); } catch (e) { fail(); }
  }

  /* ------------------------------------------------------------ 토스트 */
  function toast(msg, ms) {
    elToast.textContent = msg;
    elToast.className = 'toast show';
    if (toastTimer) { window.clearTimeout(toastTimer); }
    toastTimer = window.setTimeout(function () {
      elToast.className = 'toast';
    }, ms || 3200);
  }

  /* ------------------------------------------------------------ HUD */
  function showHud() {
    elHud.className = 'hud show';
    if (hudTimer) { window.clearTimeout(hudTimer); }
    hudTimer = window.setTimeout(hideHud, tipOpen ? 12000 : 4000);
  }

  function hideHud() {
    if (tipOpen) { return; }
    elHud.className = 'hud';
  }

  function bumpHud() {
    if (hudTimer) { window.clearTimeout(hudTimer); }
    hudTimer = window.setTimeout(hideHud, tipOpen ? 12000 : 4000);
  }

  function syncPlayBtn() {
    var p = window.KMDScene.isPaused();
    elBtnPlay.textContent = p ? '▶' : '❙❙';
    if (p) { elBtnPlay.className = 'hbtn on'; } else { elBtnPlay.className = 'hbtn'; }
  }

  function syncMusicBtn() {
    if (window.KMDMusic.isPlaying()) {
      elBtnMusic.className = 'hbtn on';
    } else {
      elBtnMusic.className = 'hbtn';
    }
  }

  function syncWeatherSeg() {
    var btns = document.getElementById('segWeather').getElementsByTagName('button');
    var cur = window.KMDScene.getWeatherMode();
    var i;
    for (i = 0; i < btns.length; i++) {
      btns[i].className = (btns[i].getAttribute('data-w') === cur) ? 'sbtn on' : 'sbtn';
    }
  }

  function syncFitSeg() {
    var btns = document.getElementById('segFit').getElementsByTagName('button');
    var i;
    for (i = 0; i < btns.length; i++) {
      btns[i].className = (btns[i].getAttribute('data-f') === fit) ? 'sbtn on' : 'sbtn';
    }
  }

  /* ------------------------------------------------------------ 음악 잠금 해제 */
  function hideUnlock() {
    if (elUnlock && elUnlock.className.indexOf('gone') < 0) {
      elUnlock.className = 'unlock gone';
    }
  }

  function unlockMusic(fromPill) {
    hideUnlock();
    if (!window.KMDMusic.available()) { return; }
    firstTouchDone = true;
    store('ws2.music', '1');
    window.KMDMusic.play();
    syncMusicBtn();
    if (fromPill) { toast('음악을 켰습니다 · ' + window.KMDMusic.currentTitle(), 4200); }
  }

  /* ------------------------------------------------------------ 시작 */
  function boot() {
    elStage = document.getElementById('stage');
    elInfo = document.getElementById('info');
    elClock = document.getElementById('clock');
    elDate = document.getElementById('dateline');
    elWxIcon = document.getElementById('wxIcon');
    elWxTemp = document.getElementById('wxTemp');
    elWxDesc = document.getElementById('wxDesc');
    elWxSub = document.getElementById('wxSub');
    elHud = document.getElementById('hud');
    elToast = document.getElementById('toast');
    elTip = document.getElementById('tip');
    elUnlock = document.getElementById('unlock');
    elVol = document.getElementById('vol');
    elBtnPlay = document.getElementById('btnPlay');
    elBtnMusic = document.getElementById('btnMusic');
    elBtnTip = document.getElementById('btnTip');
    elBtnFull = document.getElementById('btnFull');
    elBtnInstall = document.getElementById('btnInstall');

    /* 저장된 설정 */
    /* 그림이 16:9 라서 4:3(아이패드)·16:10(안드로이드)에서 '채우기'는 양옆(벽난로·램프)을 자른다.
       저장된 선택이 없으면 잘림이 4% 를 넘는 화면에서는 '전체'로 시작한다 */
    var sFit = load('ws2.fit');
    if (sFit === 'contain' || sFit === 'cover') {
      fit = sFit;
    } else {
      fit = (window.innerWidth / window.innerHeight) < (ART_W / ART_H) * 0.96 ? 'contain' : 'cover';
    }
    var sVol = load('ws2.vol');
    if (sVol !== null && sVol !== '') {
      var v = parseFloat(sVol);
      if (!isNaN(v)) { elVol.value = String(Math.round(v * 100)); }
    }

    /* 장면 초기화 */
    window.KMDScene.init({
      bg: document.getElementById('bg'),
      plate: document.getElementById('plate'),
      trees: document.getElementById('trees'),
      vine: document.getElementById('vine'),
      weather: document.getElementById('weather'),
      front: document.getElementById('front'),
      fire: document.getElementById('fire'),
      fx: document.getElementById('fx'),
      maskSrc: 'assets/glass-mask.png',
      treeSrc: 'assets/trees.png',
      vineSrc: 'assets/vine.png',
      plateSrc: 'assets/plate.jpg'
    });
    layout();
    window.KMDScene.start();
    syncPlayBtn();

    /* 음악 초기화 */
    window.KMDMusic.init();
    window.KMDMusic.setVolume(parseFloat(elVol.value) / 100);
    window.KMDMusic.setHandlers(function (title) {
      toast('♪ ' + title, 4200);
    }, function () {
      syncMusicBtn();
    });

    /* 음원이 없으면 '음악 켜기' 안내를 띄우지 않는다 */
    if (!window.KMDMusic.available()) { hideUnlock(); }

    /* 시계 · 날씨 */
    tickClock();
    fetchWeather();

    syncWeatherSeg();
    syncFitSeg();

    /* ---- 이벤트 ---- */
    function handleTapOrClick(e) {
      var t = e.target;
      while (t && t !== document.body) {
        if (t.id === 'hud' || t.id === 'tip' || t.id === 'unlockBtn' ||
            (t.className && t.className.indexOf && t.className.indexOf('hbtn') >= 0)) {
          bumpHud();
          return;
        }
        t = t.parentNode;
      }
      if (tipOpen) { return; }
      showHud();
    }
    document.addEventListener('click', handleTapOrClick, false);
    document.addEventListener('touchend', function (e) {
      /* iOS Safari는 cursor:pointer 없는 캔버스/배경 탭 시 click을 쏘지 않으므로 touchend로 HUD 표시 */
      handleTapOrClick(e);
    }, false);

    /* 처음 열었을 때 컨트롤 바 위치를 바로 볼 수 있도록 5초간 표시 */
    showHud();
    if (hudTimer) { window.clearTimeout(hudTimer); }
    hudTimer = window.setTimeout(hideHud, 5500);

    elBtnPlay.addEventListener('click', function () {
      if (window.KMDScene.isPaused()) { window.KMDScene.resume(); }
      else { window.KMDScene.pause(); }
      syncPlayBtn();
      bumpHud();
    }, false);

    elBtnMusic.addEventListener('click', function () {
      if (!firstTouchDone) { firstTouchDone = true; }
      hideUnlock();
      if (!window.KMDMusic.available()) {
        toast('음원이 아직 없습니다 · assets/audio 에 곡을 넣어 주세요', 4200);
        bumpHud();
        return;
      }
      window.KMDMusic.toggle();
      store('ws2.music', window.KMDMusic.isPlaying() ? '1' : '0');
      syncMusicBtn();
      bumpHud();
    }, false);

    elVol.addEventListener('input', function () {
      window.KMDMusic.setVolume(parseFloat(elVol.value) / 100);
      store('ws2.vol', String(parseFloat(elVol.value) / 100));
    }, false);
    elVol.addEventListener('change', function () {
      window.KMDMusic.setVolume(parseFloat(elVol.value) / 100);
      store('ws2.vol', String(parseFloat(elVol.value) / 100));
    }, false);

    var wBtns = document.getElementById('segWeather').getElementsByTagName('button');
    var i;
    for (i = 0; i < wBtns.length; i++) {
      (function (b) {
        b.addEventListener('click', function () {
          window.KMDScene.setWeather(b.getAttribute('data-w'));
          syncWeatherSeg();
          bumpHud();
        }, false);
      })(wBtns[i]);
    }

    var fBtns = document.getElementById('segFit').getElementsByTagName('button');
    for (i = 0; i < fBtns.length; i++) {
      (function (b) {
        b.addEventListener('click', function () {
          fit = b.getAttribute('data-f');
          store('ws2.fit', fit);
          syncFitSeg();
          layout();
          bumpHud();
        }, false);
      })(fBtns[i]);
    }

    elBtnTip.addEventListener('click', function () {
      tipOpen = !tipOpen;
      elTip.className = tipOpen ? 'tip show' : 'tip';
      if (tipOpen) { bumpHud(); }
      else { bumpHud(); }
    }, false);

    document.getElementById('tipClose').addEventListener('click', function () {
      tipOpen = false;
      elTip.className = 'tip';
      bumpHud();
    }, false);

    /* 전체 화면 토글(안드로이드 크롬 등) · iOS Safari는 Fullscreen API 미지원 → 버튼 숨김 */
    if (elBtnFull) {
      if (!fsSupported()) {
        elBtnFull.style.display = 'none';
      } else {
        elBtnFull.addEventListener('click', function () {
          toggleFullscreen();
          bumpHud();
        }, false);
      }
    }
    document.addEventListener('fullscreenchange', syncFullBtn, false);
    document.addEventListener('webkitfullscreenchange', syncFullBtn, false);
    document.addEventListener('mozfullscreenchange', syncFullBtn, false);
    document.addEventListener('MSFullscreenChange', syncFullBtn, false);
    syncFullBtn();

    /* PWA 설치(전체 화면 앱) · 설치 가능할 때만 버튼 노출 */
    if (elBtnInstall) {
      elBtnInstall.addEventListener('click', function () {
        if (!deferredPrompt) { return; }
        var dp = deferredPrompt;
        deferredPrompt = null;
        elBtnInstall.style.display = 'none';
        try { dp.prompt(); } catch (e) { }
        if (dp.userChoice && dp.userChoice.then) {
          dp.userChoice.then(function (r) {
            if (r && r.outcome === 'accepted') { toast('홈 화면에 설치했습니다', 4200); }
          });
        }
        bumpHud();
      }, false);
    }
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      if (elBtnInstall) { elBtnInstall.style.display = ''; showHud(); }
    }, false);
    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      if (elBtnInstall) { elBtnInstall.style.display = 'none'; }
    }, false);

    document.getElementById('unlockBtn').addEventListener('click', function () {
      unlockMusic(true);
    }, false);

    /* 첫 터치: 이전에 음악을 켜 두었다면 이어서 재생 */
    document.addEventListener('touchstart', function () {
      if (firstTouchDone) { return; }
      firstTouchDone = true;
      if (load('ws2.music') === '1') {
        unlockMusic(false);
      }
    }, false);

    /* 핀치 확대 · 더블탭 확대 막기 */
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); }, false);

    /* 잠금 안내 버튼이 눌리면 25초 뒤 사라짐 */
    window.setTimeout(function () {
      if (!firstTouchDone) { hideUnlock(); }
    }, 25000);

    /* 화면 크기 변화 */
    window.addEventListener('resize', function () { layout(); }, false);
    window.addEventListener('orientationchange', function () {
      window.setTimeout(layout, 260);
    }, false);

    /* 탭 복귀 시 시계·날씨 갱신 */
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        layout();
        tickClock();
        fetchWeather();
      }
    }, false);

    /* 서비스 워커 등록(오프라인 캐시 · PWA 설치 지원) */
    if ('serviceWorker' in navigator) {
      try { navigator.serviceWorker.register('sw.js'); } catch (e) { }
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    window.setTimeout(boot, 0);
  } else {
    document.addEventListener('DOMContentLoaded', boot, false);
  }
})();
