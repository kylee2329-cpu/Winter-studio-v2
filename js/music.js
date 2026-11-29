/* =========================================================================
   music.js — 겨울 스튜디오 디지털 액자 음악 재생기
   assets/audio/tracks.js 의 곡 목록 연속 재생 · 곡 사이 페이드 · ES5
   ========================================================================= */
var KMDMusic = (function () {
  'use strict';

  /* 곡 목록은 assets/audio/tracks.js 의 WS_TRACKS 에서 온다(파일만 넣고 목록에 한 줄 추가) */
  var TRACKS = (window.WS_TRACKS && window.WS_TRACKS.length) ? window.WS_TRACKS : [];
  var errRun = 0;          /* 연달아 실패한 곡 수 — 전부 실패하면 멈춘다 */

  var BASE = 'assets/audio/';
  var audio = null;
  var cur = 0;
  var playing = false;
  var vol = 0.55;
  var volOk = true;
  var fadeTimer = 0;
  var switching = false;
  var endedHandled = false;
  var onTrack = null;
  var onState = null;

  function nowMs() {
    return (window.performance && window.performance.now) ? window.performance.now() : new Date().getTime();
  }

  function notifyTrack() {
    if (onTrack && TRACKS.length) { onTrack(TRACKS[cur].t, cur); }
  }

  function notifyState() {
    if (onState) { onState(playing, cur); }
  }

  function clearFade() {
    if (fadeTimer) {
      window.clearInterval(fadeTimer);
      fadeTimer = 0;
    }
  }

  /* 볼륨 페이드 (iOS에서 volume 조절이 막힌 경우 즉시 전환) */
  function fadeTo(target, ms, done) {
    clearFade();
    if (!volOk) {
      try { audio.volume = target; } catch (e) { }
      if (done) { done(); }
      return;
    }
    var start = audio.volume;
    var t0 = nowMs();
    fadeTimer = window.setInterval(function () {
      var k = (nowMs() - t0) / ms;
      if (k >= 1) {
        k = 1;
        clearFade();
        try { audio.volume = target; } catch (e) { }
        if (done) { done(); }
        return;
      }
      var v = start + (target - start) * k;
      try { audio.volume = v < 0 ? 0 : (v > 1 ? 1 : v); } catch (e) { }
    }, 55);
  }

  function available() { return TRACKS.length > 0; }

  function load(i) {
    if (!TRACKS.length) { return; }
    cur = (i + TRACKS.length) % TRACKS.length;
    endedHandled = false;
    audio.src = BASE + TRACKS[cur].f;
    try { audio.load(); } catch (e) { }
  }

  function startPlay() {
    try {
      var p = audio.play();
      if (p && typeof p['catch'] === 'function') {
        p['catch'](function () { });
      }
    } catch (e) { }
  }

  function play() {
    if (playing || !TRACKS.length) { return; }
    errRun = 0;
    playing = true;
    try { audio.volume = 0; } catch (e) { }
    startPlay();
    fadeTo(vol, 1800, null);
    notifyTrack();
    notifyState();
  }

  function pause() {
    if (!playing) { return; }
    playing = false;
    fadeTo(0, 700, function () {
      try { audio.pause(); } catch (e) { }
    });
    notifyState();
  }

  function toggle() {
    if (playing) { pause(); } else { play(); }
  }

  function next(auto) {
    if (switching) { return; }
    switching = true;
    fadeTo(0, auto ? 2600 : 900, function () {
      load(cur + 1);
      if (playing) {
        startPlay();
        fadeTo(vol, auto ? 2200 : 1400, null);
        notifyTrack();
      }
      switching = false;
    });
  }

  function prev() {
    if (switching) { return; }
    switching = true;
    fadeTo(0, 600, function () {
      load(cur - 1);
      if (playing) {
        startPlay();
        fadeTo(vol, 1200, null);
        notifyTrack();
      }
      switching = false;
    });
  }

  function setVolume(v) {
    vol = v < 0 ? 0 : (v > 1 ? 1 : v);
    if (!switching && !fadeTimer) {
      try { audio.volume = playing ? vol : 0; } catch (e) { }
    }
  }

  function getVolume() { return vol; }
  function isPlaying() { return playing; }
  function currentTitle() { return TRACKS.length ? TRACKS[cur].t : ''; }
  function trackCount() { return TRACKS.length; }

  function init() {
    audio = new Audio();
    audio.preload = 'auto';
    audio.loop = false;
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    try { audio.volume = vol; } catch (e) { }

    /* iOS에서 volume 프로퍼티가 실제로 먹는지 한 번 확인 */
    try {
      audio.volume = 0.7;
      if (Math.abs(audio.volume - 0.7) > 0.05) { volOk = false; }
      audio.volume = vol;
    } catch (e) {
      volOk = false;
    }

    audio.addEventListener('ended', function () {
      if (endedHandled) { return; }
      endedHandled = true;
      next(true);
    }, false);

    audio.addEventListener('error', function () {
      /* 파일을 못 읽으면 다음 곡으로 */
      if (endedHandled || !TRACKS.length) { return; }
      endedHandled = true;
      errRun += 1;
      if (errRun >= TRACKS.length) {
        /* 모든 곡을 못 읽었다: 끝없이 넘기지 않고 멈춘다 */
        if (playing) { playing = false; notifyState(); }
        return;
      }
      window.setTimeout(function () { next(false); }, 400);
    }, false);

    /* 곡 끝 3초 전부터 서서히 줄여 자연스럽게 넘긴다 */
    audio.addEventListener('playing', function () { errRun = 0; }, false);

    audio.addEventListener('timeupdate', function () {
      if (!playing || switching) { return; }
      var d = audio.duration;
      if (!d || !isFinite(d)) { return; }
      if (d - audio.currentTime <= 3.0 && d - audio.currentTime > 0.2) {
        if (!endedHandled) {
          endedHandled = true;
          next(true);
        }
      }
    }, false);

    /* 첫 곡 준비 */
    load(0);
    return true;
  }

  function setHandlers(trackCb, stateCb, unlockCb) {
    onTrack = trackCb;
    onState = stateCb;
    if (unlockCb) { onUnlock = unlockCb; }
  }

  var onUnlock = null;

  return {
    init: init,
    available: available,
    setHandlers: setHandlers,
    play: play,
    pause: pause,
    toggle: toggle,
    next: next,
    prev: prev,
    setVolume: setVolume,
    getVolume: getVolume,
    isPlaying: isPlaying,
    currentTitle: currentTitle,
    trackCount: trackCount
  };
})();
