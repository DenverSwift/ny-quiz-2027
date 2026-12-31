(() => {
  const DATA = window.QUIZ_DATA;
  if (!DATA) return;

  const MODES = ['films', 'music', 'cartoons'];
  const MODE_LABELS = { films: 'Фильмы', music: 'Музыка', cartoons: 'Мультики' };
  const STORAGE_KEY = 'ny_quiz_2027_progress_v2';

  /* =========================================================
     PERSISTENT PROGRESS (silent localStorage resume)
     ========================================================= */
  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { films: 1, music: 1, cartoons: 1 };
      const p = JSON.parse(raw);
      return {
        films: clamp(Number(p.films) || 1, 1, DATA.movies.length),
        music: clamp(Number(p.music) || 1, 1, DATA.music.length),
        cartoons: clamp(Number(p.cartoons) || 1, 1, DATA.cartoons.length),
      };
    } catch {
      return { films: 1, music: 1, cartoons: 1 };
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.rounds));
    } catch {
      // Ignore storage quota / private mode
    }
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /* =========================================================
     WEB AUDIO API — TACTILE GAME-STYLE UI SFX
     (Zero background music, zero jingle bells)
     ========================================================= */
  let audioCtx = null;

  function unlockAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, opts = {}) {
    const ctx = unlockAudio();
    if (!ctx) return;
    const now = ctx.currentTime + (opts.delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = opts.type || 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    if (opts.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(opts.endFreq, now + duration);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(opts.cutoff || 2200, now);

    const vol = opts.gain ?? 0.08;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + (opts.attack || 0.007));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const sfx = {
    tick(shift = 0) {
      playTone(460 + shift * 28, 0.042, { type: 'triangle', gain: 0.058, cutoff: 1700, attack: 0.003 });
    },
    confirm() {
      playTone(587.33, 0.09, { type: 'sine', gain: 0.072, cutoff: 2400 });
      playTone(880.0, 0.14, { type: 'triangle', gain: 0.058, delay: 0.042, cutoff: 2600 });
    },
    hint() {
      playTone(659.25, 0.13, { type: 'sine', gain: 0.06, cutoff: 2600 });
      playTone(987.77, 0.21, { type: 'sine', gain: 0.055, delay: 0.06, cutoff: 2800 });
    },
    reveal() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => {
        playTone(f, 0.42, { type: 'sine', gain: 0.044, delay: i * 0.034, cutoff: 3200, attack: 0.009 });
      });
    },
    back() {
      playTone(480, 0.078, { type: 'triangle', endFreq: 320, gain: 0.05, cutoff: 1300 });
    },
    drawer() {
      playTone(300, 0.085, { type: 'sine', endFreq: 440, gain: 0.048, cutoff: 1100 });
    },
  };

  /* =========================================================
     LIVING GOLDEN BOKEH CANVAS (runs ONLY on Menu screen)
     ========================================================= */
  const bokehCanvas = document.getElementById('hero-bokeh');
  const bokehCtx = bokehCanvas.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let bokehRaf = null;
  let particles = [];

  function initBokeh() {
    if (!bokehCanvas || !bokehCtx) return;
    const rect = bokehCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    bokehCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    bokehCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    bokehCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width || 640;
    const h = rect.height || 720;
    particles = Array.from({ length: 24 }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: i % 4 === 0 ? 7 + Math.random() * 14 : 1.8 + Math.random() * 3.4,
      vx: (Math.random() - 0.5) * 0.16,
      vy: -(0.12 + Math.random() * 0.28),
      phase: Math.random() * Math.PI * 2,
      speed: 0.012 + Math.random() * 0.018,
      warm: i % 3 !== 0,
      soft: i % 4 === 0,
    }));
  }

  function drawBokeh() {
    if (!bokehCtx || state.screen !== 'menu' || reduceMotion) {
      bokehRaf = null;
      return;
    }
    const w = bokehCanvas.clientWidth || 640;
    const h = bokehCanvas.clientHeight || 720;
    bokehCtx.clearRect(0, 0, w, h);

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.phase += p.speed;
      if (p.y < -28) { p.y = h + 28; p.x = Math.random() * w; }
      if (p.x < -28) p.x = w + 28;
      if (p.x > w + 28) p.x = -28;

      const alpha = (p.soft ? 0.11 : 0.42) + Math.sin(p.phase) * (p.soft ? 0.06 : 0.26);
      if (p.soft) {
        const g = bokehCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, `rgba(255, 224, 138, ${alpha.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255, 224, 138, 0)');
        bokehCtx.fillStyle = g;
        bokehCtx.beginPath();
        bokehCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        bokehCtx.fill();
      } else {
        bokehCtx.fillStyle = p.warm
          ? `rgba(255, 226, 132, ${alpha.toFixed(3)})`
          : `rgba(255, 253, 245, ${alpha.toFixed(3)})`;
        bokehCtx.beginPath();
        bokehCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        bokehCtx.fill();
      }
    }
    bokehRaf = requestAnimationFrame(drawBokeh);
  }

  function startBokeh() {
    if (reduceMotion || bokehRaf) return;
    initBokeh();
    bokehRaf = requestAnimationFrame(drawBokeh);
  }

  function stopBokeh() {
    if (bokehRaf) {
      cancelAnimationFrame(bokehRaf);
      bokehRaf = null;
    }
  }

  window.addEventListener('resize', () => {
    if (state.screen === 'menu') initBokeh();
  });

  /* =========================================================
     DOM REFERENCES & STATE
     ========================================================= */
  const app = document.getElementById('app');
  const screens = {
    menu: document.getElementById('screen-menu'),
    film: document.getElementById('screen-film'),
    music: document.getElementById('screen-music'),
    done: document.getElementById('screen-done'),
  };

  const menuItems = Array.from(document.querySelectorAll('.menu-item'));
  const heroPhotos = Array.from(document.querySelectorAll('.hero-photo'));
  const countEls = {
    films: document.getElementById('count-films'),
    music: document.getElementById('count-music'),
    cartoons: document.getElementById('count-cartoons'),
  };

  const filmStage = document.getElementById('film-stage');
  const filmModeName = document.getElementById('film-mode-name');
  const filmRoundNum = document.getElementById('film-round-num');
  const imgRebus = document.getElementById('img-rebus');
  const imgPoster = document.getElementById('img-poster');
  const hintWords = document.getElementById('hint-words');
  const answerTitle = document.getElementById('answer-title');
  const answerYear = document.getElementById('answer-year');
  const filmCueLeft = document.getElementById('film-cue-left');

  const musicStage = document.getElementById('music-stage');
  const musicRoundNum = document.getElementById('music-round-num');
  const vinylNum = document.getElementById('vinyl-num');
  const musicHeading = document.getElementById('music-heading');
  const musicArtist = document.getElementById('music-artist');
  const musicBarFill = document.getElementById('music-bar-fill');
  const musicTimeCur = document.getElementById('music-time-cur');
  const musicTimeMax = document.getElementById('music-time-max');
  const musicActionBtn = document.getElementById('music-action-btn');
  const musicActionText = document.getElementById('music-action-text');
  const musicCueLeft = document.getElementById('music-cue-left');
  const audioEl = document.getElementById('audio-player');

  const doneTitle = document.getElementById('done-title');
  const doneBtn = document.getElementById('done-btn');

  const burstLayer = document.getElementById('burst-layer');
  const jumpBackdrop = document.getElementById('jump-backdrop');
  const jumpTitle = document.getElementById('jump-title');
  const jumpGrid = document.getElementById('jump-grid');

  const state = {
    screen: 'menu',
    menuIndex: 0,
    mode: 'films',
    rounds: loadProgress(),
    totals: {
      films: DATA.movies.length,
      music: DATA.music.length,
      cartoons: DATA.cartoons.length,
    },
    filmStep: 1,
    musicStep: 1,
    jumpOpen: false,
    jumpFocus: 1,
    musicBlocked: false,
  };

  /* =========================================================
     PRELOAD & VISUAL EFFECTS
     ========================================================= */
  const preloaded = new Set();
  function preloadImage(url) {
    if (!url || preloaded.has(url)) return;
    preloaded.add(url);
    const img = new Image();
    img.src = url;
  }

  function triggerBurst() {
    if (reduceMotion) return;
    burstLayer.innerHTML = '';
    const colors = ['#C92A2E', '#F6B93B', '#136646', '#E5631E', '#FFD464'];
    for (let i = 0; i < 16; i++) {
      const dot = document.createElement('span');
      dot.className = 'confetti-dot';
      const angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.28;
      const dist = 10 + Math.random() * 14;
      dot.style.background = colors[i % colors.length];
      dot.style.setProperty('--dx', `calc(var(--u) * ${(Math.cos(angle) * dist).toFixed(1)})`);
      dot.style.setProperty('--dy', `calc(var(--u) * ${(Math.sin(angle) * dist).toFixed(1)})`);
      dot.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 320)}deg`);
      burstLayer.appendChild(dot);
    }
  }

  /* =========================================================
     AUDIO ENGINE FOR MUSIC MODE
     ========================================================= */
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  function stopMusicAudio() {
    audioEl.pause();
    audioEl.currentTime = 0;
    musicStage.classList.remove('is-playing');
    state.musicBlocked = false;
  }

  function updateMusicActionUI() {
    const isAnswer = state.musicStep === 2;
    const playing = !audioEl.paused && !audioEl.ended;
    musicStage.classList.toggle('is-playing', playing);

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
    audioEl.pause();
    if (audioEl.getAttribute('src') !== src) {
      audioEl.setAttribute('src', src);
      audioEl.load();
    } else {
      audioEl.currentTime = 0;
    }
    musicBarFill.style.width = '0%';
    musicTimeCur.textContent = '0:00';
    const playPromise = audioEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          state.musicBlocked = false;
          updateMusicActionUI();
        })
        .catch(() => {
          state.musicBlocked = true;
          updateMusicActionUI();
        });
    } else {
      updateMusicActionUI();
    }
  }

  audioEl.addEventListener('loadedmetadata', () => {
    musicTimeMax.textContent = formatTime(audioEl.duration);
  });

  audioEl.addEventListener('timeupdate', () => {
    const dur = audioEl.duration;
    const cur = audioEl.currentTime;
    if (Number.isFinite(dur) && dur > 0) {
      musicBarFill.style.width = `${Math.min(100, (cur / dur) * 100).toFixed(2)}%`;
      musicTimeCur.textContent = formatTime(cur);
      musicTimeMax.textContent = formatTime(dur);
    }
  });

  audioEl.addEventListener('ended', () => {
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
    app.dataset.screen = name;
    Object.entries(screens).forEach(([k, el]) => {
      el.classList.toggle('is-active', k === name);
    });
    if (name === 'menu') startBokeh();
    else stopBokeh();
  }

  function renderMenu() {
    app.dataset.accent = MODES[state.menuIndex];
    menuItems.forEach((btn, i) => {
      btn.classList.toggle('is-focused', i === state.menuIndex);
    });
    heroPhotos.forEach((img, i) => {
      img.classList.toggle('is-visible', i === state.menuIndex);
    });

    for (const m of MODES) {
      const total = state.totals[m];
      const cur = state.rounds[m];
      countEls[m].textContent = cur > 1 ? `${total} · на ${cur}` : String(total);
    }
  }

  function getVisualList() {
    return state.mode === 'cartoons' ? DATA.cartoons : DATA.movies;
  }

  function renderFilm() {
    app.dataset.accent = state.mode;
    const list = getVisualList();
    const idx = state.rounds[state.mode] - 1;
    const item = list[idx];
    const nextItem = list[idx + 1];

    filmModeName.textContent = MODE_LABELS[state.mode];
    filmRoundNum.textContent = `${item.num} / ${list.length}`;
    filmStage.dataset.step = String(state.filmStep);

    if (imgRebus.getAttribute('src') !== item.rebus) imgRebus.src = item.rebus;
    if (imgPoster.getAttribute('src') !== item.orig) imgPoster.src = item.orig;
    if (nextItem) preloadImage(nextItem.rebus);

    // Build scrambled letter tiles
    hintWords.innerHTML = '';
    const maxWordLen = Math.max(...item.hint.map((w) => w.length));
    hintWords.classList.toggle('is-compact', maxWordLen >= 11 || item.hint.length >= 4);
    for (const word of item.hint) {
      const row = document.createElement('div');
      row.className = 'hint-row';
      for (const ch of word) {
        const tile = document.createElement('span');
        tile.className = 'letter-tile';
        tile.textContent = ch;
        row.appendChild(tile);
      }
      hintWords.appendChild(row);
    }

    answerTitle.textContent = item.title;
    answerYear.textContent = item.year;

    if (state.filmStep === 1) {
      filmCueLeft.textContent = '→ подсказка';
    } else if (state.filmStep === 2) {
      filmCueLeft.textContent = '← картинка · → ответ';
    } else {
      filmCueLeft.textContent = idx + 1 < list.length ? '← подсказка · → следующий' : '← подсказка · → финиш';
    }
  }

  function renderMusic() {
    app.dataset.accent = 'music';
    const idx = state.rounds.music - 1;
    const item = DATA.music[idx];
    const isAnswer = state.musicStep === 2;

    musicStage.dataset.step = String(state.musicStep);
    musicRoundNum.textContent = `${item.num} / ${DATA.music.length}`;
    vinylNum.textContent = String(item.num).padStart(2, '0');

    if (isAnswer) {
      musicHeading.textContent = item.title;
      musicArtist.textContent = item.artist;
      musicCueLeft.textContent = idx + 1 < DATA.music.length ? 'OK пауза · → следующий трек' : 'OK пауза · → финиш';
      playTrackSrc(item.a);
    } else {
      musicHeading.textContent = 'Угадай мелодию';
      musicArtist.textContent = '';
      musicCueLeft.textContent = 'OK повтор · → оригинал';
      playTrackSrc(item.q);
    }
  }

  function openDoneScreen() {
    app.dataset.accent = state.mode;
    const titles = {
      films: 'Все фильмы пройдены!',
      music: 'Вся музыка пройдена!',
      cartoons: 'Все мультики пройдены!',
    };
    doneTitle.textContent = titles[state.mode];
    state.rounds[state.mode] = 1;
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
    state.jumpFocus = state.rounds[state.mode];
    const total = state.totals[state.mode];
    jumpTitle.textContent = `${MODE_LABELS[state.mode]} · выбор номера`;
    jumpGrid.innerHTML = '';

    for (let i = 1; i <= total; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jump-cell';
      if (i === state.rounds[state.mode]) btn.classList.add('is-current');
      if (i === state.jumpFocus) btn.classList.add('is-focused');
      btn.textContent = String(i);
      btn.addEventListener('click', () => {
        state.jumpFocus = i;
        confirmJump();
      });
      jumpGrid.appendChild(btn);
    }

    app.classList.add('jump-open');
    if (state.screen !== 'music' || audioEl.paused) sfx.drawer();
    pushHistoryState('jump');
  }

  function closeJumpDrawer(playSound = false) {
    if (!state.jumpOpen) return;
    state.jumpOpen = false;
    app.classList.remove('jump-open');
    if (playSound && (state.screen !== 'music' || audioEl.paused)) sfx.back();
  }

  function updateJumpFocus() {
    jumpGrid.querySelectorAll('.jump-cell').forEach((cell, idx) => {
      cell.classList.toggle('is-focused', idx + 1 === state.jumpFocus);
    });
  }

  function confirmJump() {
    state.rounds[state.mode] = state.jumpFocus;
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
     ANDROID TV HARDWARE BACK GUARD
     ========================================================= */
  let ignoreNextPop = false;
  function pushHistoryState(tag) {
    try {
      history.pushState({ tag }, '', `#${tag}`);
    } catch {
      // Ignore file:// restrictions
    }
  }

  window.addEventListener('popstate', () => {
    if (ignoreNextPop) {
      ignoreNextPop = false;
      return;
    }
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
    const k = e.key;
    const c = e.keyCode || e.which;
    if (k === 'ArrowUp' || c === 38 || c === 19) return 'Up';
    if (k === 'ArrowDown' || c === 40 || c === 20) return 'Down';
    if (k === 'ArrowLeft' || c === 37 || c === 21) return 'Left';
    if (k === 'ArrowRight' || c === 39 || c === 22) return 'Right';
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
      const total = state.totals[state.mode];
      if (action === 'Back') {
        closeJumpDrawer(true);
      } else if (action === 'Right') {
        state.jumpFocus = state.jumpFocus < total ? state.jumpFocus + 1 : 1;
        updateJumpFocus();
        if (state.screen !== 'music' || audioEl.paused) sfx.tick(1);
      } else if (action === 'Left') {
        state.jumpFocus = state.jumpFocus > 1 ? state.jumpFocus - 1 : total;
        updateJumpFocus();
        if (state.screen !== 'music' || audioEl.paused) sfx.tick(-1);
      } else if (action === 'Down') {
        if (state.jumpFocus + 10 <= total) {
          state.jumpFocus += 10;
          updateJumpFocus();
          if (state.screen !== 'music' || audioEl.paused) sfx.tick(0);
        } else {
          closeJumpDrawer(true);
        }
      } else if (action === 'Up') {
        if (state.jumpFocus - 10 >= 1) {
          state.jumpFocus -= 10;
          updateJumpFocus();
          if (state.screen !== 'music' || audioEl.paused) sfx.tick(0);
        }
      } else if (action === 'OK') {
        confirmJump();
      }
      return;
    }

    if (state.screen === 'menu') {
      if (action === 'Down') {
        state.menuIndex = (state.menuIndex + 1) % MODES.length;
        renderMenu();
        sfx.tick(state.menuIndex);
      } else if (action === 'Up') {
        state.menuIndex = (state.menuIndex + MODES.length - 1) % MODES.length;
        renderMenu();
        sfx.tick(state.menuIndex);
      } else if (action === 'OK' || action === 'Right') {
        enterMode(MODES[state.menuIndex]);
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
      const total = state.totals[state.mode];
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
        } else if (state.rounds[state.mode] < total) {
          state.rounds[state.mode] += 1;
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
        } else if (state.rounds[state.mode] > 1) {
          state.rounds[state.mode] -= 1;
          state.filmStep = 1;
          saveProgress();
          sfx.tick(-1);
          renderFilm();
        }
      }
      return;
    }

    if (state.screen === 'music') {
      const total = state.totals.music;
      if (action === 'Back') {
        returnToMenu();
      } else if (action === 'Up') {
        openJumpDrawer();
      } else if (action === 'OK' || action === 'PlayPause') {
        musicActionBtn.classList.add('is-pressed');
        setTimeout(() => musicActionBtn.classList.remove('is-pressed'), 130);
        const item = DATA.music[state.rounds.music - 1];
        if (state.musicStep === 1) {
          // Always replay the short question clip from 0:00
          playTrackSrc(item.q);
        } else if (audioEl.paused || audioEl.ended) {
          if (audioEl.ended) audioEl.currentTime = 0;
          audioEl.play().catch(() => {});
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
        } else if (state.rounds.music < total) {
          state.rounds.music += 1;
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
        } else if (state.rounds.music > 1) {
          state.rounds.music -= 1;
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

  /* =========================================================
     WIRE EVENTS (Remote, Keyboard, Mouse/Touch fallback)
     ========================================================= */
  window.addEventListener('keydown', (e) => {
    const action = normalizeKey(e);
    if (!action) return;
    e.preventDefault();
    handleAction(action);
  });

  menuItems.forEach((btn, i) => {
    btn.addEventListener('mouseenter', () => {
      if (state.menuIndex !== i) {
        state.menuIndex = i;
        renderMenu();
      }
    });
    btn.addEventListener('click', () => {
      state.menuIndex = i;
      renderMenu();
      handleAction('OK');
    });
  });

  musicActionBtn.addEventListener('click', () => handleAction('OK'));
  doneBtn.addEventListener('click', () => handleAction('OK'));
  jumpBackdrop.addEventListener('click', () => closeJumpDrawer(true));

  // Initial render
  renderMenu();
  startBokeh();
})();
