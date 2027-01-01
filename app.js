(function () {
  var RAW_DATA = window.QUIZ_DATA;
  if (!RAW_DATA) return;

  /* Normalize data shape (supports v2 multi-pack and legacy single-pack) */
  var PACK_ORDER = ['p2', 'p1'];
  var PACKS = RAW_DATA.packs ? RAW_DATA.packs : {
    p1: {
      id: 'p1',
      name: 'Пакет 1',
      subtitle: 'Прошлый выпуск',
      movieLayout: 'portrait',
      movies: RAW_DATA.movies || [],
      music: RAW_DATA.music || [],
      cartoons: RAW_DATA.cartoons || [],
    },
  };
  var DEFAULT_PACK = RAW_DATA.defaultPack && PACKS[RAW_DATA.defaultPack] ? RAW_DATA.defaultPack : 'p2';
  if (!PACKS[DEFAULT_PACK]) DEFAULT_PACK = PACK_ORDER[0];

  /* =========================================================
     ROCK-SOLID TV SCALE (1rem = min(w/100, h/56.25))
     Runs on load, resize, and after Android TV immersive layout.
     ========================================================= */
  function updateScale() {
    var w = window.innerWidth || document.documentElement.clientWidth || 1280;
    var h = window.innerHeight || document.documentElement.clientHeight || 720;
    if (w < 100 || h < 100) return;
    var u = Math.min(w / 100, h / 56.25);
    document.documentElement.style.fontSize = u.toFixed(3) + 'px';
  }

  updateScale();
  window.addEventListener('resize', updateScale);
  setTimeout(updateScale, 120);
  setTimeout(updateScale, 450);

  var MODE_LABELS = { films: 'Фильмы', music: 'Музыка', cartoons: 'Мультики' };
  var STORAGE_KEY = 'ny_quiz_2027_progress_v3';

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function getPack(packId) {
    return PACKS[packId || state.packId] || PACKS[DEFAULT_PACK];
  }

  function getPackModes(packId) {
    var pk = getPack(packId);
    var modes = ['films', 'music'];
    if (pk.cartoons && pk.cartoons.length > 0) modes.push('cartoons');
    return modes;
  }

  function getPackTotal(packId, mode) {
    var pk = getPack(packId);
    if (mode === 'films') return pk.movies.length;
    if (mode === 'music') return pk.music.length;
    return pk.cartoons ? pk.cartoons.length : 0;
  }

  /* =========================================================
     PERSISTENT PROGRESS (Independent per Pack: p2 & p1)
     ========================================================= */
  function defaultProgress() {
    return {
      p2: { films: 1, music: 1, cartoons: 1 },
      p1: { films: 1, music: 1, cartoons: 1 },
    };
  }

  function loadProgress() {
    var base = defaultProgress();
    var raw = null;
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.loadProgress === 'function') {
        raw = window.AndroidBridge.loadProgress();
      }
    } catch (e1) {}
    if (!raw) {
      try {
        raw = localStorage.getItem(STORAGE_KEY);
      } catch (e2) {}
    }
    try {
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      /* Migrate v1.x flat {films, music, cartoons} into p1 cleanly */
      if (parsed && typeof parsed.films === 'number' && !parsed.p2) {
        base.p1.films = clamp(Number(parsed.films) || 1, 1, Math.max(1, getPackTotal('p1', 'films')));
        base.p1.music = clamp(Number(parsed.music) || 1, 1, Math.max(1, getPackTotal('p1', 'music')));
        base.p1.cartoons = clamp(Number(parsed.cartoons) || 1, 1, Math.max(1, getPackTotal('p1', 'cartoons')));
        return base;
      }
      for (var i = 0; i < PACK_ORDER.length; i++) {
        var pid = PACK_ORDER[i];
        var src = parsed && parsed[pid] ? parsed[pid] : null;
        if (!src || !PACKS[pid]) continue;
        base[pid].films = clamp(Number(src.films) || 1, 1, Math.max(1, getPackTotal(pid, 'films')));
        base[pid].music = clamp(Number(src.music) || 1, 1, Math.max(1, getPackTotal(pid, 'music')));
        base[pid].cartoons = clamp(Number(src.cartoons) || 1, 1, Math.max(1, getPackTotal(pid, 'cartoons')));
      }
      return base;
    } catch (e3) {
      return base;
    }
  }

  function saveProgress() {
    var serialized = JSON.stringify(state.rounds);
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch (e1) {}
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.saveProgress === 'function') {
        window.AndroidBridge.saveProgress(serialized);
      }
    } catch (e2) {}
  }

  /* =========================================================
     WEB AUDIO API — TACTILE GAME-STYLE UI SFX
     ========================================================= */
  var audioCtx = null;

  function unlockAudio() {
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        var res = audioCtx.resume();
        if (res && typeof res.catch === 'function') res.catch(function () {});
      }
    } catch (e) {}
    return audioCtx;
  }

  function playTone(freq, duration, opts) {
    opts = opts || {};
    var ctx = unlockAudio();
    if (!ctx) return;
    try {
      var now = ctx.currentTime + (opts.delay || 0);
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      var filter = ctx.createBiquadFilter();

      osc.type = opts.type || 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      if (opts.endFreq) {
        osc.frequency.exponentialRampToValueAtTime(opts.endFreq, now + duration);
      }

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(opts.cutoff || 2200, now);

      var vol = opts.gain !== undefined ? opts.gain : 0.08;
      var atk = opts.attack !== undefined ? opts.attack : 0.007;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + atk);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch (e) {}
  }

  var sfx = {
    tick: function (shift) {
      shift = shift || 0;
      playTone(460 + shift * 28, 0.042, { type: 'triangle', gain: 0.058, cutoff: 1700, attack: 0.003 });
    },
    confirm: function () {
      playTone(587.33, 0.09, { type: 'sine', gain: 0.072, cutoff: 2400 });
      playTone(880.0, 0.14, { type: 'triangle', gain: 0.058, delay: 0.042, cutoff: 2600 });
    },
    hint: function () {
      playTone(659.25, 0.13, { type: 'sine', gain: 0.06, cutoff: 2600 });
      playTone(987.77, 0.21, { type: 'sine', gain: 0.055, delay: 0.06, cutoff: 2800 });
    },
    reveal: function () {
      var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      for (var i = 0; i < notes.length; i++) {
        playTone(notes[i], 0.42, { type: 'sine', gain: 0.044, delay: i * 0.034, cutoff: 3200, attack: 0.009 });
      }
    },
    back: function () {
      playTone(480, 0.078, { type: 'triangle', endFreq: 320, gain: 0.05, cutoff: 1300 });
    },
    drawer: function () {
      playTone(300, 0.085, { type: 'sine', endFreq: 440, gain: 0.048, cutoff: 1100 });
    },
  };

  /* =========================================================
     LIVING GOLDEN BOKEH CANVAS (runs ONLY on Menu screen)
     ========================================================= */
  var bokehCanvas = document.getElementById('hero-bokeh');
  var bokehCtx = bokehCanvas && bokehCanvas.getContext ? bokehCanvas.getContext('2d') : null;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var bokehRaf = null;
  var particles = [];

  function initBokeh() {
    if (!bokehCanvas || !bokehCtx) return;
    var rect = bokehCanvas.getBoundingClientRect();
    var w = rect.width || 640;
    var h = rect.height || 720;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    bokehCanvas.width = Math.max(1, Math.floor(w * dpr));
    bokehCanvas.height = Math.max(1, Math.floor(h * dpr));
    bokehCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    particles = [];
    for (var i = 0; i < 24; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: i % 4 === 0 ? 7 + Math.random() * 14 : 1.8 + Math.random() * 3.4,
        vx: (Math.random() - 0.5) * 0.16,
        vy: -(0.12 + Math.random() * 0.28),
        phase: Math.random() * Math.PI * 2,
        speed: 0.012 + Math.random() * 0.018,
        warm: i % 3 !== 0,
        soft: i % 4 === 0,
      });
    }
  }

  function drawBokeh() {
    if (!bokehCtx || state.screen !== 'menu' || reduceMotion) {
      bokehRaf = null;
      return;
    }
    var w = bokehCanvas.clientWidth || 640;
    var h = bokehCanvas.clientHeight || 720;
    bokehCtx.clearRect(0, 0, w, h);

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.phase += p.speed;
      if (p.y < -28) { p.y = h + 28; p.x = Math.random() * w; }
      if (p.x < -28) p.x = w + 28;
      if (p.x > w + 28) p.x = -28;

      var alpha = (p.soft ? 0.11 : 0.42) + Math.sin(p.phase) * (p.soft ? 0.06 : 0.26);
      if (p.soft) {
        var g = bokehCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, 'rgba(255, 224, 138, ' + alpha.toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255, 224, 138, 0)');
        bokehCtx.fillStyle = g;
        bokehCtx.beginPath();
        bokehCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        bokehCtx.fill();
      } else {
        bokehCtx.fillStyle = p.warm
          ? 'rgba(255, 226, 132, ' + alpha.toFixed(3) + ')'
          : 'rgba(255, 253, 245, ' + alpha.toFixed(3) + ')';
        bokehCtx.beginPath();
        bokehCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        bokehCtx.fill();
      }
    }
    bokehRaf = requestAnimationFrame(drawBokeh);
  }

  function startBokeh() {
    if (reduceMotion || bokehRaf || !bokehCtx) return;
    initBokeh();
    bokehRaf = requestAnimationFrame(drawBokeh);
  }

  function stopBokeh() {
    if (bokehRaf) {
      cancelAnimationFrame(bokehRaf);
      bokehRaf = null;
    }
  }

  window.addEventListener('resize', function () {
    if (state.screen === 'menu') initBokeh();
  });

  /* =========================================================
     DOM REFERENCES & STATE
     ========================================================= */
  var app = document.getElementById('app');
  var screens = {
    menu: document.getElementById('screen-menu'),
    film: document.getElementById('screen-film'),
    music: document.getElementById('screen-music'),
    done: document.getElementById('screen-done'),
  };

  var packSwitcher = document.getElementById('pack-switcher');
  var packNameEl = document.getElementById('pack-name');
  var packSubEl = document.getElementById('pack-sub');
  var menuItems = Array.prototype.slice.call(document.querySelectorAll('.menu-item'));
  var menuCartoonsBtn = document.getElementById('menu-cartoons');
  var heroPhotos = Array.prototype.slice.call(document.querySelectorAll('.hero-photo'));
  var countEls = {
    films: document.getElementById('count-films'),
    music: document.getElementById('count-music'),
    cartoons: document.getElementById('count-cartoons'),
  };

  var filmStage = document.getElementById('film-stage');
  var filmModeName = document.getElementById('film-mode-name');
  var filmRoundNum = document.getElementById('film-round-num');
  var imgRebus = document.getElementById('img-rebus');
  var imgPoster = document.getElementById('img-poster');
  var hintWords = document.getElementById('hint-words');
  var answerTitle = document.getElementById('answer-title');
  var answerYear = document.getElementById('answer-year');
  var filmCueLeft = document.getElementById('film-cue-left');

  var musicStage = document.getElementById('music-stage');
  var musicRoundNum = document.getElementById('music-round-num');
  var vinylNum = document.getElementById('vinyl-num');
  var musicHeading = document.getElementById('music-heading');
  var musicArtist = document.getElementById('music-artist');
  var musicBarFill = document.getElementById('music-bar-fill');
  var musicTimeCur = document.getElementById('music-time-cur');
  var musicTimeMax = document.getElementById('music-time-max');
  var musicActionBtn = document.getElementById('music-action-btn');
  var musicActionText = document.getElementById('music-action-text');
  var musicCueLeft = document.getElementById('music-cue-left');
  var audioEl = document.getElementById('audio-player');

  var doneTitle = document.getElementById('done-title');
  var doneBtn = document.getElementById('done-btn');

  var burstLayer = document.getElementById('burst-layer');
  var jumpBackdrop = document.getElementById('jump-backdrop');
  var jumpTitle = document.getElementById('jump-title');
  var jumpGrid = document.getElementById('jump-grid');

  var state = {
    packId: DEFAULT_PACK,
    screen: 'menu',
    menuIndex: 0,
    mode: 'films',
    rounds: loadProgress(),
    filmStep: 1,
    musicStep: 1,
    jumpOpen: false,
    jumpFocus: 1,
    jumpCols: 10,
    musicBlocked: false,
  };

  function currentRound(mode) {
    return state.rounds[state.packId][mode || state.mode];
  }

  function setCurrentRound(val, mode) {
    state.rounds[state.packId][mode || state.mode] = val;
  }

  /* =========================================================
     PRELOAD & CELEBRATION SPARK BURST
     ========================================================= */
  var preloaded = {};
  function preloadImage(url) {
    if (!url || preloaded[url]) return;
    preloaded[url] = true;
    var img = new Image();
    img.src = url;
  }

  function triggerBurst() {
    if (reduceMotion) return;
    burstLayer.innerHTML = '';
    var colors = ['#C92A2E', '#F6B93B', '#136646', '#E5631E', '#FFD464'];
    var dots = [];
    for (var i = 0; i < 16; i++) {
      var dot = document.createElement('span');
      dot.className = 'confetti-dot';
      dot.style.background = colors[i % colors.length];
      dot.style.opacity = '1';
      dot.style.transform = 'translate3d(0, 0, 0) scale(0.5)';
      var angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.28;
      var dist = 10 + Math.random() * 14;
      var dx = (Math.cos(angle) * dist).toFixed(1) + 'rem';
      var dy = (Math.sin(angle) * dist).toFixed(1) + 'rem';
      var rot = Math.round((Math.random() - 0.5) * 320) + 'deg';
      burstLayer.appendChild(dot);
      dots.push({ el: dot, dx: dx, dy: dy, rot: rot });
    }
    void burstLayer.offsetWidth;
    for (var j = 0; j < dots.length; j++) {
      var d = dots[j];
      d.el.style.transform = 'translate3d(' + d.dx + ', ' + d.dy + ', 0) scale(1) rotate(' + d.rot + ')';
      d.el.style.opacity = '0';
    }
  }

  /* =========================================================
     AUDIO ENGINE FOR MUSIC MODE
     ========================================================= */
  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    var rem = s % 60;
    return m + ':' + (rem < 10 ? '0' + rem : String(rem));
  }

  function stopMusicAudio() {
    try {
      audioEl.pause();
      audioEl.currentTime = 0;
    } catch (e) {}
    musicStage.classList.remove('is-playing');
    state.musicBlocked = false;
  }

  function updateMusicActionUI() {
    var isAnswer = state.musicStep === 2;
    var playing = !audioEl.paused && !audioEl.ended;
    if (playing) musicStage.classList.add('is-playing');
    else musicStage.classList.remove('is-playing');

    if (state.musicBlocked) {
      musicActionText.textContent = isAnswer ? 'Включить оригинал' : 'Включить отрывок';
      return;
    }
    if (isAnswer) {
      musicActionText.textContent = playing ? 'Пауза' : 'Повторить оригинал';
    } else {
      musicActionText.textContent = playing ? 'Повторить сначала' : 'Повторить отрывок';
    }
  }

  function playTrackSrc(src) {
    state.musicBlocked = false;
    try {
      audioEl.pause();
      if (audioEl.getAttribute('src') !== src) {
        audioEl.setAttribute('src', src);
        audioEl.load();
      } else {
        audioEl.currentTime = 0;
      }
    } catch (e) {}
    musicBarFill.style.width = '0%';
    musicTimeCur.textContent = '0:00';
    musicTimeMax.textContent = state.musicStep === 2 ? '0:18' : (state.packId === 'p2' ? '0:07' : '0:05');
    var playPromise = null;
    try {
      playPromise = audioEl.play();
    } catch (e2) {
      state.musicBlocked = true;
      updateMusicActionUI();
      return;
    }
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(function () {
        state.musicBlocked = false;
        updateMusicActionUI();
      }, function () {
        state.musicBlocked = true;
        updateMusicActionUI();
      });
    } else {
      updateMusicActionUI();
    }
  }

  audioEl.addEventListener('loadedmetadata', function () {
    musicTimeMax.textContent = formatTime(audioEl.duration);
  });

  audioEl.addEventListener('timeupdate', function () {
    var dur = audioEl.duration;
    var cur = audioEl.currentTime;
    if (isFinite(dur) && dur > 0) {
      musicBarFill.style.width = Math.min(100, (cur / dur) * 100).toFixed(2) + '%';
      musicTimeCur.textContent = formatTime(cur);
      musicTimeMax.textContent = formatTime(dur);
    }
  });

  audioEl.addEventListener('ended', function () {
    musicBarFill.style.width = '100%';
    updateMusicActionUI();
  });

  audioEl.addEventListener('play', updateMusicActionUI);
  audioEl.addEventListener('pause', updateMusicActionUI);

  /* =========================================================
     SCREENS & RENDERING
     ========================================================= */
  function setScreen(name) {
    if (name !== 'music') stopMusicAudio();
    state.screen = name;
    app.setAttribute('data-screen', name);
    var keys = Object.keys(screens);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === name) screens[k].classList.add('is-active');
      else screens[k].classList.remove('is-active');
    }
    if (name === 'menu') startBokeh();
    else stopBokeh();
  }

  function switchPack(dir) {
    var idx = PACK_ORDER.indexOf(state.packId);
    if (idx < 0) idx = 0;
    var nextIdx = (idx + dir + PACK_ORDER.length) % PACK_ORDER.length;
    state.packId = PACK_ORDER[nextIdx];
    var modes = getPackModes(state.packId);
    if (state.menuIndex >= modes.length) state.menuIndex = modes.length - 1;
    renderMenu();
    sfx.tick(state.packId === 'p2' ? 2 : -1);
  }

  function renderMenu() {
    var pk = getPack();
    var modes = getPackModes();
    if (state.menuIndex >= modes.length) state.menuIndex = 0;

    app.setAttribute('data-pack', state.packId);
    app.setAttribute('data-accent', modes[state.menuIndex]);

    if (packNameEl) packNameEl.textContent = pk.name;
    if (packSubEl) packSubEl.textContent = pk.subtitle;

    var hasCartoons = pk.cartoons && pk.cartoons.length > 0;
    if (menuCartoonsBtn) {
      if (hasCartoons) menuCartoonsBtn.classList.remove('is-hidden');
      else menuCartoonsBtn.classList.add('is-hidden');
    }

    for (var i = 0; i < menuItems.length; i++) {
      var mMode = menuItems[i].getAttribute('data-mode');
      if (mMode === modes[state.menuIndex]) menuItems[i].classList.add('is-focused');
      else menuItems[i].classList.remove('is-focused');
    }

    for (var j = 0; j < heroPhotos.length; j++) {
      if (j === state.menuIndex) heroPhotos[j].classList.add('is-visible');
      else heroPhotos[j].classList.remove('is-visible');
    }

    var allModes = ['films', 'music', 'cartoons'];
    for (var k = 0; k < allModes.length; k++) {
      var m = allModes[k];
      var total = getPackTotal(state.packId, m);
      var cur = currentRound(m);
      if (countEls[m]) {
        countEls[m].textContent = cur > 1 ? total + ' · на ' + cur : String(total);
      }
    }
  }

  function getVisualList() {
    var pk = getPack();
    return state.mode === 'cartoons' ? pk.cartoons : pk.movies;
  }

  function renderFilm() {
    var pk = getPack();
    app.setAttribute('data-accent', state.mode);
    var layout = state.mode === 'films' && pk.movieLayout === 'landscape' ? 'landscape' : 'portrait';
    filmStage.setAttribute('data-layout', layout);

    var list = getVisualList();
    var idx = currentRound(state.mode) - 1;
    var item = list[idx];
    var nextItem = list[idx + 1];

    filmModeName.textContent = MODE_LABELS[state.mode];
    filmRoundNum.textContent = item.num + ' / ' + list.length;
    filmStage.setAttribute('data-step', String(state.filmStep));

    if (imgRebus.getAttribute('src') !== item.rebus) imgRebus.src = item.rebus;
    if (imgPoster.getAttribute('src') !== item.orig) imgPoster.src = item.orig;
    if (nextItem) preloadImage(nextItem.rebus);

    hintWords.innerHTML = '';
    var maxWordLen = 0;
    var totalLetters = 0;
    for (var w = 0; w < item.hint.length; w++) {
      var wLen = item.hint[w].length;
      totalLetters += wLen;
      if (wLen > maxWordLen) maxWordLen = wLen;
    }

    hintWords.classList.remove('is-medium');
    hintWords.classList.remove('is-compact');
    if (layout === 'landscape') {
      if (maxWordLen >= 13 || totalLetters >= 22) {
        hintWords.classList.add('is-compact');
      } else if (maxWordLen >= 10 || totalLetters >= 16) {
        hintWords.classList.add('is-medium');
      }
    } else {
      if (maxWordLen >= 11 || item.hint.length >= 4) {
        hintWords.classList.add('is-compact');
      }
    }

    for (var wi = 0; wi < item.hint.length; wi++) {
      var word = item.hint[wi];
      var row = document.createElement('div');
      row.className = 'hint-row';
      for (var ci = 0; ci < word.length; ci++) {
        var tile = document.createElement('span');
        tile.className = 'letter-tile';
        tile.textContent = word[ci];
        row.appendChild(tile);
      }
      hintWords.appendChild(row);
    }

    answerTitle.textContent = item.title;
    if (item.title.length >= 20) answerTitle.classList.add('is-long');
    else answerTitle.classList.remove('is-long');
    answerYear.textContent = item.year;

    if (state.filmStep === 1) {
      filmCueLeft.textContent = '→ подсказка';
    } else if (state.filmStep === 2) {
      filmCueLeft.textContent = '← картинка · → ответ';
    } else {
      filmCueLeft.textContent = idx + 1 < list.length ? '← подсказка · → следующий' : '← подсказка · → финиш';
    }
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function renderMusic() {
    var pk = getPack();
    app.setAttribute('data-accent', 'music');
    var idx = currentRound('music') - 1;
    var item = pk.music[idx];
    var isAnswer = state.musicStep === 2;

    musicStage.setAttribute('data-step', String(state.musicStep));
    musicRoundNum.textContent = item.num + ' / ' + pk.music.length;
    vinylNum.textContent = pad2(item.num);

    if (isAnswer) {
      musicHeading.textContent = item.title;
      musicArtist.textContent = item.artist;
      musicCueLeft.textContent = idx + 1 < pk.music.length ? 'OK пауза · → следующий трек' : 'OK пауза · → финиш';
      playTrackSrc(item.a);
    } else {
      musicHeading.textContent = 'Угадай мелодию';
      musicArtist.textContent = '';
      musicCueLeft.textContent = 'OK повтор · → оригинал';
      playTrackSrc(item.q);
    }
  }

  function openDoneScreen() {
    app.setAttribute('data-accent', state.mode);
    var titles = {
      films: 'Все фильмы пройдены!',
      music: 'Вся музыка пройдена!',
      cartoons: 'Все мультики пройдены!',
    };
    doneTitle.textContent = titles[state.mode];
    setCurrentRound(1, state.mode);
    saveProgress();
    setScreen('done');
    sfx.reveal();
    triggerBurst();
  }

  /* =========================================================
     HIDDEN QUICK NUMBER JUMP DRAWER (↑)
     ========================================================= */
  function openJumpDrawer() {
    if (state.screen !== 'film' && state.screen !== 'music') return;
    state.jumpOpen = true;
    var curNum = currentRound(state.mode);
    state.jumpFocus = curNum;
    var total = getPackTotal(state.packId, state.mode);
    state.jumpCols = total > 30 ? 15 : 10;

    jumpTitle.textContent = MODE_LABELS[state.mode] + ' · выбор номера';
    jumpGrid.innerHTML = '';
    if (total > 30) jumpGrid.classList.add('is-wide');
    else jumpGrid.classList.remove('is-wide');

    for (var i = 1; i <= total; i++) {
      (function (num) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'jump-cell';
        if (num === curNum) btn.classList.add('is-current');
        if (num === state.jumpFocus) btn.classList.add('is-focused');
        btn.textContent = String(num);
        btn.addEventListener('click', function () {
          state.jumpFocus = num;
          confirmJump();
        });
        jumpGrid.appendChild(btn);
      })(i);
    }

    app.classList.add('jump-open');
    if (state.screen !== 'music' || audioEl.paused) sfx.drawer();
    pushHistoryState('jump');
  }

  function closeJumpDrawer(playSound) {
    if (!state.jumpOpen) return;
    state.jumpOpen = false;
    app.classList.remove('jump-open');
    if (playSound && (state.screen !== 'music' || audioEl.paused)) sfx.back();
  }

  function updateJumpFocus() {
    var cells = jumpGrid.querySelectorAll('.jump-cell');
    for (var i = 0; i < cells.length; i++) {
      if (i + 1 === state.jumpFocus) cells[i].classList.add('is-focused');
      else cells[i].classList.remove('is-focused');
    }
  }

  function confirmJump() {
    setCurrentRound(state.jumpFocus, state.mode);
    saveProgress();
    closeJumpDrawer(false);
    if (state.mode === 'music') {
      state.musicStep = 1;
      renderMusic();
    } else {
      sfx.confirm();
      state.filmStep = 1;
      renderFilm();
    }
  }

  /* =========================================================
     HISTORY BACK GUARD (for browser mode)
     ========================================================= */
  function pushHistoryState(tag) {
    if (window.AndroidBridge) return;
    try {
      history.pushState({ tag: tag }, '', '#' + tag);
    } catch (e) {}
  }

  window.addEventListener('popstate', function () {
    if (state.jumpOpen) {
      closeJumpDrawer(true);
    } else if (state.screen !== 'menu') {
      returnToMenu();
    }
  });

  function returnToMenu() {
    closeJumpDrawer(false);
    stopMusicAudio();
    sfx.back();
    setScreen('menu');
    renderMenu();
  }

  /* =========================================================
     D-PAD / REMOTE KEY MAPPING
     ========================================================= */
  function normalizeKey(e) {
    var k = e.key;
    var c = e.keyCode || e.which;
    if (k === 'ArrowUp' || k === 'Up' || c === 38 || c === 19) return 'Up';
    if (k === 'ArrowDown' || k === 'Down' || c === 40 || c === 20) return 'Down';
    if (k === 'ArrowLeft' || k === 'Left' || c === 37 || c === 21) return 'Left';
    if (k === 'ArrowRight' || k === 'Right' || c === 39 || c === 22) return 'Right';
    if (k === 'Enter' || k === ' ' || k === 'Select' || k === 'NumpadEnter' || c === 13 || c === 23 || c === 66) return 'OK';
    if (k === 'MediaPlayPause' || c === 179 || c === 85) return 'PlayPause';
    if (
      k === 'Escape' ||
      k === 'Backspace' ||
      k === 'BrowserBack' ||
      k === 'GoBack' ||
      k === 'XF86Back' ||
      c === 27 ||
      c === 8 ||
      c === 4 ||
      c === 461 ||
      c === 10009
    ) {
      return 'Back';
    }
    return null;
  }

  function handleAction(action) {
    unlockAudio();

    if (state.jumpOpen) {
      var totalJ = getPackTotal(state.packId, state.mode);
      var cols = state.jumpCols || 10;
      if (action === 'Back') {
        closeJumpDrawer(true);
      } else if (action === 'Right') {
        state.jumpFocus = state.jumpFocus < totalJ ? state.jumpFocus + 1 : 1;
        updateJumpFocus();
        if (state.screen !== 'music' || audioEl.paused) sfx.tick(1);
      } else if (action === 'Left') {
        state.jumpFocus = state.jumpFocus > 1 ? state.jumpFocus - 1 : totalJ;
        updateJumpFocus();
        if (state.screen !== 'music' || audioEl.paused) sfx.tick(-1);
      } else if (action === 'Down') {
        if (state.jumpFocus + cols <= totalJ) {
          state.jumpFocus += cols;
          updateJumpFocus();
          if (state.screen !== 'music' || audioEl.paused) sfx.tick(0);
        } else {
          closeJumpDrawer(true);
        }
      } else if (action === 'Up') {
        if (state.jumpFocus - cols >= 1) {
          state.jumpFocus -= cols;
          updateJumpFocus();
          if (state.screen !== 'music' || audioEl.paused) sfx.tick(0);
        }
      } else if (action === 'OK') {
        confirmJump();
      }
      return;
    }

    if (state.screen === 'menu') {
      var modes = getPackModes();
      if (action === 'Down') {
        state.menuIndex = (state.menuIndex + 1) % modes.length;
        renderMenu();
        sfx.tick(state.menuIndex);
      } else if (action === 'Up') {
        state.menuIndex = (state.menuIndex + modes.length - 1) % modes.length;
        renderMenu();
        sfx.tick(state.menuIndex);
      } else if (action === 'Right') {
        switchPack(1);
      } else if (action === 'Left') {
        switchPack(-1);
      } else if (action === 'OK') {
        enterMode(modes[state.menuIndex]);
      } else if (action === 'Back') {
        if (window.AndroidBridge && typeof window.AndroidBridge.exitApp === 'function') {
          window.AndroidBridge.exitApp();
        }
      }
      return;
    }

    if (state.screen === 'done') {
      if (action === 'OK' || action === 'Back' || action === 'Left') {
        returnToMenu();
      }
      return;
    }

    if (state.screen === 'film') {
      var totalF = getPackTotal(state.packId, state.mode);
      var curF = currentRound(state.mode);
      if (action === 'Back') {
        returnToMenu();
      } else if (action === 'Up') {
        openJumpDrawer();
      } else if (action === 'Right' || action === 'OK') {
        if (state.filmStep === 1) {
          state.filmStep = 2;
          sfx.hint();
          renderFilm();
        } else if (state.filmStep === 2) {
          state.filmStep = 3;
          sfx.reveal();
          triggerBurst();
          renderFilm();
        } else if (curF < totalF) {
          setCurrentRound(curF + 1, state.mode);
          state.filmStep = 1;
          saveProgress();
          sfx.tick(2);
          renderFilm();
        } else {
          openDoneScreen();
        }
      } else if (action === 'Left') {
        if (state.filmStep > 1) {
          state.filmStep -= 1;
          sfx.back();
          renderFilm();
        } else if (curF > 1) {
          setCurrentRound(curF - 1, state.mode);
          state.filmStep = 1;
          saveProgress();
          sfx.tick(-1);
          renderFilm();
        }
      }
      return;
    }

    if (state.screen === 'music') {
      var pkM = getPack();
      var totalM = pkM.music.length;
      var curM = currentRound('music');
      if (action === 'Back') {
        returnToMenu();
      } else if (action === 'Up') {
        openJumpDrawer();
      } else if (action === 'OK' || action === 'PlayPause') {
        musicActionBtn.classList.add('is-pressed');
        setTimeout(function () { musicActionBtn.classList.remove('is-pressed'); }, 130);
        var item = pkM.music[curM - 1];
        if (state.musicStep === 1) {
          playTrackSrc(item.q);
        } else if (audioEl.paused || audioEl.ended) {
          if (audioEl.ended) audioEl.currentTime = 0;
          var p = audioEl.play();
          if (p && typeof p.catch === 'function') p.catch(function () {});
          updateMusicActionUI();
        } else {
          audioEl.pause();
          updateMusicActionUI();
        }
      } else if (action === 'Right') {
        if (state.musicStep === 1) {
          state.musicStep = 2;
          triggerBurst();
          renderMusic();
        } else if (curM < totalM) {
          setCurrentRound(curM + 1, 'music');
          state.musicStep = 1;
          saveProgress();
          renderMusic();
        } else {
          openDoneScreen();
        }
      } else if (action === 'Left') {
        if (state.musicStep === 2) {
          state.musicStep = 1;
          renderMusic();
        } else if (curM > 1) {
          setCurrentRound(curM - 1, 'music');
          state.musicStep = 1;
          saveProgress();
          renderMusic();
        }
      }
    }
  }

  function enterMode(mode) {
    state.mode = mode;
    sfx.confirm();
    pushHistoryState('play');
    if (mode === 'music') {
      state.musicStep = 1;
      setScreen('music');
      renderMusic();
    } else {
      state.filmStep = 1;
      setScreen('film');
      renderFilm();
    }
  }

  /* Direct native hook for Android TV MainActivity.java */
  window.__tvKey = function (action) {
    handleAction(action);
  };

  window.addEventListener('keydown', function (e) {
    var action = normalizeKey(e);
    if (!action) return;
    e.preventDefault();
    handleAction(action);
  });

  if (packSwitcher) {
    packSwitcher.addEventListener('click', function () {
      switchPack(1);
    });
  }

  for (var mIdx = 0; mIdx < menuItems.length; mIdx++) {
    (function (i) {
      menuItems[i].addEventListener('mouseenter', function () {
        var modes = getPackModes();
        var mMode = menuItems[i].getAttribute('data-mode');
        var pos = modes.indexOf(mMode);
        if (pos >= 0 && state.menuIndex !== pos) {
          state.menuIndex = pos;
          renderMenu();
        }
      });
      menuItems[i].addEventListener('click', function () {
        var modes = getPackModes();
        var mMode = menuItems[i].getAttribute('data-mode');
        var pos = modes.indexOf(mMode);
        if (pos >= 0) {
          state.menuIndex = pos;
          renderMenu();
          handleAction('OK');
        }
      });
    })(mIdx);
  }

  musicActionBtn.addEventListener('click', function () { handleAction('OK'); });
  doneBtn.addEventListener('click', function () { handleAction('OK'); });
  jumpBackdrop.addEventListener('click', function () { closeJumpDrawer(true); });

  renderMenu();
  startBokeh();
})();
