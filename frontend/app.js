/**
 * GymTrack - Core Application Logic
 * Features:
 * - Live Workout tracker with long-press continuous weight increment/decrement (+ / -)
 * - Groq AI Program Parser (text & file upload)
 * - Audio chimes with Web Audio API (zero audio file dependencies)
 * - Floating Rest Timer with circular progress
 * - Firebase Authentication (Google Sign-In + Email/Password) & Guest Mode
 * - Theme Switcher (Dark Neon, Cyber Cyan, Crimson Red, Crisp Light)
 * - Mobile QR Code generation & PWA install support
 */

// ==========================================
// 1. STATE & GLOBAL VARIABLES
// ==========================================

function getTodayDayOfWeek() {
  const dayNames = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  return dayNames[new Date().getDay()];
}

const state = {
  currentTab: 'dashboard',
  currentTheme: localStorage.getItem('gymtrack_theme') || 'theme-neon',
  selectedDayOfWeek: getTodayDayOfWeek(),
  programs: [],
  workoutsHistory: [],
  stats: {
    total_workouts: 0,
    total_volume_kg: 0,
    personal_records: [],
    bodyweight_history: [],
    latest_bodyweight: 75.0
  },
  activeWorkout: null, // Workout in progress
  workoutTimerInterval: null,
  restTimer: {
    total: 90,
    remaining: 90,
    interval: null,
    exerciseName: ''
  },
  aiParsedProgram: null,
  user: null, // Firebase user or null for Guest
  preferences: {
    haptics: localStorage.getItem('pref_haptics') !== 'false',
    audio: localStorage.getItem('pref_audio') !== 'false'
  }
};

// Global hold interval for weight +/-
let holdTimeout = null;
let holdInterval = null;

// ==========================================
// 2. AUDIO SYNTHESIZER (Web Audio API)
// ==========================================

let audioCtx = null;
function getAudioContext() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) audioCtx = new AudioContext();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playTone(freq, type = 'sine', duration = 0.15, startTime = 0) {
  if (!state.preferences.audio) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + startTime);

    gain.gain.setValueAtTime(0.12, ctx.currentTime + startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(ctx.currentTime + startTime);
    osc.stop(ctx.currentTime + startTime + duration);
  } catch (e) {
    console.warn("Audio playback not permitted or unavailable", e);
  }
}

function playSetCompletedChime() {
  playTone(523.25, 'sine', 0.12, 0); // C5
  playTone(659.25, 'sine', 0.15, 0.1); // E5
  playTone(783.99, 'sine', 0.25, 0.2); // G5
}

function playTimerFinishedBeep() {
  playTone(880, 'triangle', 0.15, 0);
  playTone(880, 'triangle', 0.15, 0.2);
  playTone(1174.66, 'sine', 0.35, 0.4);
}

function triggerHaptic(duration = 15) {
  if (state.preferences.haptics && navigator.vibrate) {
    try {
      navigator.vibrate(duration);
    } catch (_) {}
  }
}

// ==========================================
// 3. INITIALIZATION & DATA FETCHING
// ==========================================

document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(state.currentTheme);
  loadPreferences();
  initFirebase();
  setupDragAndDrop();
  generateMobileQR();

  await fetchAllData();
  restoreSavedActiveWorkout();

  // Refresh lucide icons
  if (window.lucide) lucide.createIcons();
});

async function fetchAllData() {
  try {
    const [progsRes, statsRes, histRes, configRes] = await Promise.all([
      fetch('/api/programs').then(r => r.json()).catch(() => []),
      fetch('/api/stats').then(r => r.json()).catch(() => ({})),
      fetch('/api/workouts').then(r => r.json()).catch(() => []),
      fetch('/api/config').then(r => r.json()).catch(() => ({}))
    ]);

    state.programs = progsRes || [];
    state.stats = statsRes || state.stats;
    state.workoutsHistory = histRes || [];

    updateDashboardUI();
    renderProgramsList();
    renderProgressionUI();

    // Groq status badge in settings
    const groqBadge = document.getElementById('groq-status-badge');
    if (groqBadge) {
      if (configRes.groq_configured) {
        groqBadge.innerHTML = `<i data-lucide="check-circle" class="w-3.5 h-3.5"></i> Clé Groq active (${configRes.groq_model || 'llama-3.3-70b'})`;
        groqBadge.className = 'inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium';
      } else {
        groqBadge.innerHTML = `<i data-lucide="info" class="w-3.5 h-3.5"></i> Aucune clé configurée (mode repli heuristique actif)`;
        groqBadge.className = 'inline-flex items-center gap-1.5 text-xs text-amber-400 font-medium';
      }
    }

    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.error("Erreur lors de la récupération des données:", err);
  }
}

// ==========================================
// 4. NAVIGATION & TAB SWITCHING
// ==========================================

function switchTab(tabName) {
  state.currentTab = tabName;
  const tabs = ['dashboard', 'workout', 'programs', 'ai-import', 'progress', 'settings'];

  tabs.forEach(t => {
    const el = document.getElementById(`tab-${t}`);
    const navBtn = document.getElementById(`nav-${t}`);
    if (el) el.classList.toggle('hidden', t !== tabName);

    if (navBtn) {
      if (t === tabName) {
        navBtn.classList.remove('text-app-secondary');
        navBtn.classList.add('text-app-accent');
      } else {
        navBtn.classList.remove('text-app-accent');
        navBtn.classList.add('text-app-secondary');
      }
    }
  });

  if (tabName === 'progress') {
    setTimeout(renderBodyweightChart, 50);
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (window.lucide) lucide.createIcons();
}

// ==========================================
// 5. THEMES & CUSTOMIZATION
// ==========================================

function setTheme(themeName) {
  document.body.className = `${themeName} antialiased select-none`;
  state.currentTheme = themeName;
  localStorage.setItem('gymtrack_theme', themeName);

  // Update theme color meta tag
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    if (themeName === 'theme-cyber') metaTheme.setAttribute('content', '#06b6d4');
    else if (themeName === 'theme-crimson') metaTheme.setAttribute('content', '#f43f5e');
    else if (themeName === 'theme-light') metaTheme.setAttribute('content', '#2563eb');
    else metaTheme.setAttribute('content', '#10b981');
  }

  // Redraw chart if visible
  if (state.currentTab === 'progress') {
    renderBodyweightChart();
  }
}

function cycleTheme() {
  const themes = ['theme-neon', 'theme-cyber', 'theme-crimson', 'theme-light'];
  const currentIndex = themes.indexOf(state.currentTheme);
  const nextTheme = themes[(currentIndex + 1) % themes.length];
  setTheme(nextTheme);
}

function applyTheme(themeName) {
  setTheme(themeName);
}

// ==========================================
// 6. DASHBOARD & WEEKLY SCHEDULE UI
// ==========================================

function selectDayOfWeek(dow) {
  state.selectedDayOfWeek = dow;
  renderWeeklySchedule();
  if (window.lucide) lucide.createIcons();
}

function renderWeeklySchedule() {
  const container = document.getElementById('selected-day-details');
  const selectorBar = document.getElementById('weekly-days-selector');
  const titleEl = document.getElementById('today-schedule-title');
  const dateEl = document.getElementById('today-current-date');
  const headerActionEl = document.getElementById('today-header-action');
  const todayBadge = document.getElementById('today-live-badge');

  if (!container || !selectorBar) return;

  const todayDow = getTodayDayOfWeek();
  const currentDow = state.selectedDayOfWeek || todayDow;

  // Format today's human-readable date in French (ex: Dimanche 11 Octobre 2026)
  const now = new Date();
  const formattedToday = now.toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (dateEl) {
    dateEl.textContent = formattedToday.charAt(0).toUpperCase() + formattedToday.slice(1);
  }

  // Active program
  const activeProg = state.programs.length > 0 ? state.programs[0] : null;
  const programDays = activeProg ? (activeProg.days || []) : [];

  const daysOrder = [
    { key: 'lundi', short: 'LUN', full: 'Lundi' },
    { key: 'mardi', short: 'MAR', full: 'Mardi' },
    { key: 'mercredi', short: 'MER', full: 'Mercredi' },
    { key: 'jeudi', short: 'JEU', full: 'Jeudi' },
    { key: 'vendredi', short: 'VEN', full: 'Vendredi' },
    { key: 'samedi', short: 'SAM', full: 'Samedi' },
    { key: 'dimanche', short: 'DIM', full: 'Dimanche' }
  ];

  // Render Day Selector Pills
  selectorBar.innerHTML = daysOrder.map(d => {
    const isToday = (d.key === todayDow);
    const isSelected = (d.key === currentDow);

    // Find day info in program
    const dayInfo = programDays.find(pd => 
      (pd.day_of_week && pd.day_of_week.toLowerCase() === d.key) ||
      pd.name.toLowerCase().includes(d.key)
    );

    const isRest = dayInfo ? dayInfo.is_rest : false;

    let btnClass = 'flex flex-col items-center justify-center p-2 rounded-xl transition border text-xs ';
    if (isSelected) {
      btnClass += 'bg-app-accent text-white font-black shadow-lg bg-app-accent-glow border-app-accent scale-105';
    } else if (isToday) {
      btnClass += 'bg-app-card-sub border-emerald-500/50 text-emerald-400 font-bold';
    } else {
      btnClass += 'bg-app-card-sub border-app text-app-secondary hover:text-app-primary hover:border-app-accent';
    }

    return `
      <button onclick="selectDayOfWeek('${d.key}')" class="${btnClass}">
        <span class="text-[10px] uppercase font-bold tracking-wider">${d.short}</span>
        <div class="flex items-center gap-1 mt-1">
          <span class="w-1.5 h-1.5 rounded-full ${isRest ? 'bg-sky-400' : 'bg-emerald-400'}"></span>
          ${isToday ? '<span class="text-[8px] font-black uppercase">AUJ</span>' : ''}
        </div>
      </button>
    `;
  }).join('');

  // Find day info for currentDow
  const dayIndex = programDays.findIndex(pd => 
    (pd.day_of_week && pd.day_of_week.toLowerCase() === currentDow) ||
    pd.name.toLowerCase().includes(currentDow)
  );
  const day = dayIndex !== -1 ? programDays[dayIndex] : null;

  if (todayBadge) {
    todayBadge.textContent = (currentDow === todayDow) ? "AUJOURD'HUI" : currentDow.toUpperCase();
  }

  if (!day) {
    container.innerHTML = `
      <div class="text-center py-8 bg-app-card-sub rounded-xl border border-app text-app-secondary">
        <p class="text-xs">Aucun entraînement ou jour de repos configuré pour le <strong>${currentDow}</strong>.</p>
      </div>
    `;
    if (headerActionEl) headerActionEl.innerHTML = '';
    return;
  }

  if (titleEl) {
    titleEl.textContent = day.name;
  }

  // If REST DAY
  if (day.is_rest) {
    if (headerActionEl) {
      headerActionEl.innerHTML = `
        <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30 text-xs font-bold">
          <i data-lucide="moon" class="w-3.5 h-3.5"></i> Récupération Active
        </span>
      `;
    }

    const nutritionList = (day.nutrition_notes || []).map(note => `
      <div class="flex items-start gap-2.5 p-2.5 rounded-xl bg-app-card border border-app text-xs text-app-primary">
        <i data-lucide="utensils" class="w-4 h-4 text-sky-400 shrink-0 mt-0.5"></i>
        <div class="leading-relaxed font-sans">${note}</div>
      </div>
    `).join('');

    container.innerHTML = `
      <div class="bg-gradient-to-br from-sky-500/10 via-app-card-sub to-app-card rounded-xl p-4 sm:p-5 border border-sky-500/30 space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px] font-bold mb-1">
              🌙 PAS DE MUSCULATION
            </div>
            <h4 class="font-black text-base text-app-primary">${day.focus || 'Récupération & Jeûne'}</h4>
            <p class="text-xs text-app-secondary mt-0.5">${day.tips || 'Journée dédiée à la réparation musculaire et au système digestif.'}</p>
          </div>
        </div>

        ${nutritionList ? `
          <div class="space-y-2">
            <div class="text-[10px] font-bold uppercase tracking-wider text-sky-300">Protocole Nutrition, Jeûne & Compléments :</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${nutritionList}
            </div>
          </div>
        ` : ''}

        <div class="p-3 rounded-xl bg-app-card/60 border border-app flex items-center justify-between text-xs text-app-secondary">
          <span class="flex items-center gap-2"><i data-lucide="droplet" class="w-4 h-4 text-sky-400"></i> Hydratation : minimum 2.5L d'eau</span>
          <span class="text-sky-400 font-bold">5g créatine</span>
        </div>
      </div>
    `;
    return;
  }

  // If WORKOUT DAY
  if (headerActionEl) {
    headerActionEl.innerHTML = `
      <button onclick="startWorkoutFromProgram('${activeProg.id}', ${dayIndex})" class="px-4 py-2 rounded-xl bg-app-accent font-bold text-xs shadow-lg bg-app-accent-glow hover:opacity-95 transition flex items-center gap-1.5">
        <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i> Lancer la séance
      </button>
    `;
  }

  // Render exercises & supersets
  const exercisesHtml = (day.exercises || []).map((ex, idx) => {
    const isSuperset = ex.is_superset || !!ex.superset_label;
    return `
      <div class="p-3 rounded-xl border ${isSuperset ? 'bg-amber-500/5 border-amber-500/30' : 'bg-app-card-sub border-app'} flex items-center justify-between gap-3">
        <div class="min-w-0">
          ${isSuperset ? `<div class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[9px] font-black uppercase mb-1"><i data-lucide="flame" class="w-3 h-3"></i> ${ex.superset_label || 'SUPERSET'}</div>` : ''}
          <div class="font-bold text-xs text-app-primary truncate">${idx + 1}. ${ex.name}</div>
          <div class="text-[10px] text-app-secondary flex items-center gap-2 mt-0.5">
            <span class="text-app-accent font-semibold">${ex.muscle_group}</span>
            <span>•</span>
            <span>Repos: ${ex.rest_seconds}s</span>
            ${ex.notes ? `<span>• ${ex.notes}</span>` : ''}
          </div>
        </div>
        <div class="text-right shrink-0">
          <div class="text-xs font-mono font-black text-app-primary">${ex.sets} × ${ex.reps}</div>
          <div class="text-[10px] font-mono text-app-muted">${ex.starting_weight ? ex.starting_weight + ' kg' : 'PDC'}</div>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-app-card-sub border border-app">
        <div>
          <div class="text-[10px] font-bold text-app-accent uppercase tracking-wider">${day.schedule_time ? day.schedule_time + ' — ' : ''}${day.focus || 'Musculation'}</div>
          <div class="text-xs text-app-primary font-bold mt-0.5">${(day.exercises || []).length} exercices au total</div>
          ${day.tips ? `<div class="text-[11px] text-amber-400/90 mt-1 flex items-center gap-1.5"><i data-lucide="lightbulb" class="w-3.5 h-3.5 shrink-0"></i> ${day.tips}</div>` : ''}
        </div>
        <button onclick="startWorkoutFromProgram('${activeProg.id}', ${dayIndex})" class="px-5 py-2.5 rounded-xl bg-app-accent font-black text-xs shadow-md bg-app-accent-glow hover:opacity-95 transition flex items-center justify-center gap-2 self-start sm:self-auto">
          <i data-lucide="dumbbell" class="w-4 h-4"></i> Démarrer cette séance (${day.name.split('—')[0].trim()})
        </button>
      </div>

      <div class="space-y-2">
        <div class="text-[10px] font-bold text-app-muted uppercase tracking-wider">Programme des exercices :</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${exercisesHtml}
        </div>
      </div>

      ${(day.nutrition_notes || []).length > 0 ? `
        <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2.5 text-xs text-emerald-400 font-medium">
          <i data-lucide="sparkles" class="w-4 h-4 shrink-0"></i>
          <span>${day.nutrition_notes.join(' • ')}</span>
        </div>
      ` : ''}
    </div>
  `;
}

function updateDashboardUI() {
  const volEl = document.getElementById('dash-volume');
  const countEl = document.getElementById('dash-workouts-count');
  const progEl = document.getElementById('dash-programs-count');
  const bwEl = document.getElementById('dash-bodyweight');

  if (volEl) volEl.textContent = `${(state.stats.total_volume_kg || 0).toLocaleString('fr-FR')} kg`;
  if (countEl) countEl.textContent = state.stats.total_workouts || 0;
  if (progEl) progEl.textContent = state.programs.length || 0;
  if (bwEl) bwEl.textContent = `${(state.stats.latest_bodyweight || 75.0).toFixed(1)} kg`;

  // Render weekly schedule & today's exercises
  renderWeeklySchedule();

  // Active Program preview
  const progContainer = document.getElementById('dash-active-program-container');
  if (progContainer) {
    if (state.programs.length > 0) {
      const p = state.programs[0];
      const daysCount = (p.days || []).length;
      progContainer.innerHTML = `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-app-card-sub p-4 rounded-xl border border-app">
          <div>
            <div class="text-xs font-bold text-app-accent mb-0.5">${p.target_days_per_week || daysCount} séances / semaine</div>
            <h4 class="font-black text-app-primary text-base">${p.name}</h4>
            <p class="text-xs text-app-secondary line-clamp-1 mt-0.5">${p.description || 'Votre programme régulier'}</p>
          </div>
          <button onclick="startWorkoutFromProgram('${p.id}', 0)" class="px-4 py-2 rounded-xl bg-app-accent font-bold text-xs shadow-md bg-app-accent-glow hover:opacity-95 transition flex items-center justify-center gap-1.5 self-start sm:self-auto">
            <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i> Démarrer Séance 1
          </button>
        </div>
      `;
    } else {
      progContainer.innerHTML = `
        <div class="text-center py-4 text-xs text-app-secondary">
          Aucun programme encore enregistré. 
          <span onclick="switchTab('ai-import')" class="text-app-accent underline cursor-pointer font-bold">Importez-en un avec l'IA !</span>
        </div>
      `;
    }
  }

  // PR preview list
  const prList = document.getElementById('dash-pr-list');
  if (prList) {
    const prs = state.stats.personal_records || [];
    if (prs.length > 0) {
      prList.innerHTML = prs.slice(0, 3).map((pr, idx) => `
        <div class="bg-app-card-sub border border-app p-3 rounded-xl flex items-center justify-between">
          <div class="min-w-0 pr-2">
            <div class="text-xs font-bold text-app-primary truncate">${pr.exercise}</div>
            <div class="text-[10px] text-app-secondary">${pr.muscle_group || 'Exercice'}</div>
          </div>
          <div class="text-right">
            <div class="text-sm font-black text-yellow-400 font-mono">${pr.max_weight} kg</div>
            <div class="text-[9px] text-app-muted">${pr.reps_at_max || 1} reps</div>
          </div>
        </div>
      `).join('');
    } else {
      prList.innerHTML = `
        <div class="col-span-3 text-center py-2 text-xs text-app-secondary">
          Validez votre première séance pour débloquer vos records personnels !
        </div>
      `;
    }
  }
}

// ==========================================
// 7. WEIGHT CONTROLLER WITH HOLD +/- FEATURE
// (Maintenir sur plus ou sur moins)
// ==========================================

/**
 * Commencer la modification de poids continue
 * @param {string} exerciseId
 * @param {number} setIndex
 * @param {number} delta - +0.5 ou -0.5
 */
function startHoldWeightChange(exerciseId, setIndex, delta) {
  // Déclenchement haptique et mise à jour initiale immédiate
  triggerHaptic(18);
  applyWeightChange(exerciseId, setIndex, delta);

  clearHoldTimers();

  // Après 300ms de maintien continu, incrémente/décrémente à haute cadence
  let speedCount = 0;
  holdTimeout = setTimeout(() => {
    holdInterval = setInterval(() => {
      speedCount++;
      // Accélération : si maintenu longtemps (>15 ticks), passe à des pas de 1kg ou 2.5kg
      let effectiveDelta = delta;
      if (speedCount > 25) {
        effectiveDelta = delta > 0 ? 2.5 : -2.5;
      } else if (speedCount > 10) {
        effectiveDelta = delta > 0 ? 1.0 : -1.0;
      }

      applyWeightChange(exerciseId, setIndex, effectiveDelta);
      triggerHaptic(10);
    }, 75);
  }, 320);
}

function stopHoldWeightChange() {
  clearHoldTimers();
}

function clearHoldTimers() {
  if (holdTimeout) {
    clearTimeout(holdTimeout);
    holdTimeout = null;
  }
  if (holdInterval) {
    clearInterval(holdInterval);
    holdInterval = null;
  }
}

function applyWeightChange(exerciseId, setIndex, delta) {
  if (!state.activeWorkout) return;
  const ex = state.activeWorkout.exercises.find(e => e.id === exerciseId);
  if (!ex || !ex.sets[setIndex]) return;

  const currentW = parseFloat(ex.sets[setIndex].weight || 0);
  let newW = Math.max(0, currentW + delta);
  // Arrondi propre à 1 décimale (ex: 62.5 kg)
  newW = Math.round(newW * 10) / 10;

  ex.sets[setIndex].weight = newW;

  // Mise à jour ciblée dans le DOM sans re-rendre toute la liste
  const weightDisplay = document.getElementById(`weight-val-${exerciseId}-${setIndex}`);
  if (weightDisplay) {
    weightDisplay.value = newW;
  }

  updateLiveWorkoutTonnage();
  saveActiveWorkoutLocally();
}

function onManualWeightChange(exerciseId, setIndex, rawValue) {
  if (!state.activeWorkout) return;
  const ex = state.activeWorkout.exercises.find(e => e.id === exerciseId);
  if (!ex || !ex.sets[setIndex]) return;

  const val = Math.max(0, parseFloat(rawValue) || 0);
  ex.sets[setIndex].weight = val;
  updateLiveWorkoutTonnage();
  saveActiveWorkoutLocally();
}

function onRepsChange(exerciseId, setIndex, rawValue) {
  if (!state.activeWorkout) return;
  const ex = state.activeWorkout.exercises.find(e => e.id === exerciseId);
  if (!ex || !ex.sets[setIndex]) return;

  ex.sets[setIndex].actual_reps = Math.max(0, parseInt(rawValue) || 0);
  updateLiveWorkoutTonnage();
  saveActiveWorkoutLocally();
}

function quickAddWeight(exerciseId, setIndex, amount) {
  triggerHaptic(20);
  applyWeightChange(exerciseId, setIndex, amount);
}

// ==========================================
// 8. LIVE WORKOUT RUNNER & SET CHECKING
// ==========================================

function startWorkoutFromProgram(programId, dayIndex = 0) {
  const prog = state.programs.find(p => p.id === programId);
  if (!prog || !prog.days || !prog.days[dayIndex]) return;

  const day = prog.days[dayIndex];

  state.activeWorkout = {
    id: 'wo_' + Date.now(),
    program_id: prog.id,
    program_name: prog.name,
    day_name: day.name,
    started_at: new Date().toISOString(),
    completed_at: null,
    duration_seconds: 0,
    exercises: day.exercises.map((ex, exIdx) => {
      const setsCount = parseInt(ex.sets) || 3;
      const targetReps = parseInt(ex.reps) || 10;
      const startingWeight = parseFloat(ex.starting_weight) || 20.0;
      const sets = [];

      for (let i = 1; i <= setsCount; i++) {
        sets.push({
          set_num: i,
          target_reps: ex.reps || "10",
          actual_reps: targetReps,
          weight: startingWeight,
          completed: false
        });
      }

      return {
        id: `ex_${exIdx}_${Date.now()}`,
        name: ex.name,
        muscle_group: ex.muscle_group || 'Corps',
        rest_seconds: parseInt(ex.rest_seconds) || 90,
        is_superset: !!ex.is_superset,
        superset_label: ex.superset_label || '',
        notes: ex.notes || '',
        sets: sets
      };
    })
  };

  saveActiveWorkoutLocally();
  initWorkoutSessionUI();
  switchTab('workout');
}

function startFreeWorkout() {
  state.activeWorkout = {
    id: 'wo_' + Date.now(),
    program_id: null,
    program_name: 'Séance Libre',
    day_name: 'Entraînement Libre',
    started_at: new Date().toISOString(),
    completed_at: null,
    duration_seconds: 0,
    exercises: [
      {
        id: 'ex_free_1',
        name: 'Développé couché à la barre',
        muscle_group: 'Poitrine',
        rest_seconds: 90,
        notes: '',
        sets: [
          { set_num: 1, target_reps: '10', actual_reps: 10, weight: 60.0, completed: false },
          { set_num: 2, target_reps: '10', actual_reps: 10, weight: 60.0, completed: false },
          { set_num: 3, target_reps: '10', actual_reps: 10, weight: 60.0, completed: false }
        ]
      }
    ]
  };

  saveActiveWorkoutLocally();
  initWorkoutSessionUI();
  switchTab('workout');
}

function startQuickWorkout() {
  if (state.activeWorkout) {
    switchTab('workout');
    return;
  }
  if (state.programs.length > 0) {
    const activeProg = state.programs[0];
    const todayDow = getTodayDayOfWeek();
    const todayIndex = (activeProg.days || []).findIndex(d => 
      (d.day_of_week && d.day_of_week.toLowerCase() === todayDow) ||
      d.name.toLowerCase().includes(todayDow)
    );

    if (todayIndex !== -1 && !activeProg.days[todayIndex].is_rest) {
      startWorkoutFromProgram(activeProg.id, todayIndex);
      return;
    }

    // Si aujourd'hui est un jour de repos, lancer le premier jour d'entraînement disponible
    const firstWorkoutIndex = (activeProg.days || []).findIndex(d => !d.is_rest);
    if (firstWorkoutIndex !== -1) {
      startWorkoutFromProgram(activeProg.id, firstWorkoutIndex);
      return;
    }

    startWorkoutFromProgram(activeProg.id, 0);
  } else {
    startFreeWorkout();
  }
}

function initWorkoutSessionUI() {
  if (!state.activeWorkout) return;

  const inactiveView = document.getElementById('workout-inactive-view');
  const activeView = document.getElementById('workout-active-view');
  const headerBadge = document.getElementById('header-live-badge');
  const navDot = document.getElementById('nav-workout-dot');

  if (inactiveView) inactiveView.classList.add('hidden');
  if (activeView) activeView.classList.remove('hidden');
  if (headerBadge) headerBadge.classList.remove('hidden');
  if (headerBadge) headerBadge.classList.add('flex');
  if (navDot) navDot.classList.remove('hidden');

  document.getElementById('live-session-title').textContent = state.activeWorkout.day_name;

  // Start workout duration timer
  clearInterval(state.workoutTimerInterval);
  const startMs = new Date(state.activeWorkout.started_at).getTime();

  state.workoutTimerInterval = setInterval(() => {
    const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
    state.activeWorkout.duration_seconds = elapsedSec;

    const hrs = String(Math.floor(elapsedSec / 3600)).padStart(2, '0');
    const mins = String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0');
    const secs = String(elapsedSec % 60).padStart(2, '0');
    const timeStr = `${hrs}:${mins}:${secs}`;

    const timerEl = document.getElementById('live-session-timer');
    const headerTimerEl = document.getElementById('header-workout-timer');
    if (timerEl) timerEl.textContent = timeStr;
    if (headerTimerEl) headerTimerEl.textContent = `${mins}:${secs}`;
  }, 1000);

  renderLiveWorkoutExercises();
  updateLiveWorkoutTonnage();
}

function renderLiveWorkoutExercises() {
  const container = document.getElementById('live-exercises-container');
  if (!container || !state.activeWorkout) return;

  container.innerHTML = state.activeWorkout.exercises.map((ex, exIdx) => `
    <div class="bg-app-card border border-app rounded-2xl p-4 sm:p-5 shadow-sm space-y-3" id="ex-card-${ex.id}">
      <!-- Exercise Header -->
      <div class="flex items-center justify-between">
        <div>
          ${(ex.is_superset || ex.superset_label) ? `
            <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-400 text-[10px] font-black uppercase mb-1 border border-amber-500/30">
              <i data-lucide="flame" class="w-3 h-3"></i> ${ex.superset_label || 'SUPERSET'}
            </div>
          ` : ''}
          <div class="flex items-center gap-2">
            <h3 class="font-black text-app-primary text-base">${ex.name}</h3>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-app-badge text-app-accent">${ex.muscle_group}</span>
          </div>
          <p class="text-xs text-app-secondary mt-0.5">Repos conseillé : ${ex.rest_seconds}s ${ex.notes ? '• ' + ex.notes : ''}</p>
        </div>
        <div class="flex items-center gap-1.5">
          <button onclick="openPlateCalculatorModal(${ex.sets[0]?.weight || 60})" title="Calculateur de disques" class="p-2 rounded-xl bg-app-card-sub border border-app text-app-secondary hover:text-app-accent transition">
            <i data-lucide="disc" class="w-4 h-4"></i>
          </button>
          <button onclick="removeExerciseFromWorkout('${ex.id}')" title="Supprimer exercice" class="p-2 rounded-xl bg-app-card-sub border border-app text-rose-400 hover:bg-rose-500/10 transition">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </div>
      </div>

      <!-- Sets Table -->
      <div class="space-y-2.5">
        <div class="grid grid-cols-12 text-[10px] uppercase font-bold text-app-muted px-2">
          <div class="col-span-1 text-center">SÉRIE</div>
          <div class="col-span-6 text-center">CHARGE (KG) • MAINTENIR +/-</div>
          <div class="col-span-3 text-center">REPS</div>
          <div class="col-span-2 text-center">VALIDER</div>
        </div>

        ${ex.sets.map((set, sIdx) => `
          <div class="grid grid-cols-12 items-center gap-1.5 p-2 rounded-xl border ${set.completed ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-app-card-sub border-app'} transition-all">
            <!-- Set Number -->
            <div class="col-span-1 text-center font-bold text-xs font-mono text-app-secondary">
              ${set.set_num}
            </div>

            <!-- WEIGHT CONTROLLER WITH HOLD BUTTONS -->
            <div class="col-span-6 flex items-center justify-center gap-1">
              <!-- MINUS BUTTON (HOLD TO DECREMENT) -->
              <button
                type="button"
                class="hold-btn w-9 h-9 rounded-xl bg-app-card border border-app flex items-center justify-center text-app-primary font-black text-lg active:bg-rose-500/20 active:text-rose-400"
                title="Cliquez ou maintenez pour diminuer le poids"
                onpointerdown="startHoldWeightChange('${ex.id}', ${sIdx}, -0.5)"
                onpointerup="stopHoldWeightChange()"
                onpointerleave="stopHoldWeightChange()"
                onpointercancel="stopHoldWeightChange()"
              >
                −
              </button>

              <!-- WEIGHT INPUT / DISPLAY -->
              <div class="relative flex-1 max-w-[90px]">
                <input
                  type="number"
                  step="0.5"
                  id="weight-val-${ex.id}-${sIdx}"
                  value="${set.weight}"
                  onchange="onManualWeightChange('${ex.id}', ${sIdx}, this.value)"
                  class="w-full text-center font-mono font-black text-sm bg-app-card border border-app rounded-xl py-1.5 px-1 text-app-primary focus:outline-none focus:border-app-accent"
                >
                <span class="absolute right-1 top-2 text-[9px] text-app-muted font-bold pointer-events-none">kg</span>
              </div>

              <!-- PLUS BUTTON (HOLD TO INCREMENT) -->
              <button
                type="button"
                class="hold-btn w-9 h-9 rounded-xl bg-app-card border border-app flex items-center justify-center text-app-primary font-black text-lg active:bg-emerald-500/20 active:text-emerald-400"
                title="Cliquez ou maintenez pour augmenter le poids"
                onpointerdown="startHoldWeightChange('${ex.id}', ${sIdx}, 0.5)"
                onpointerup="stopHoldWeightChange()"
                onpointerleave="stopHoldWeightChange()"
                onpointercancel="stopHoldWeightChange()"
              >
                +
              </button>
            </div>

            <!-- REPS INPUT -->
            <div class="col-span-3">
              <input
                type="number"
                value="${set.actual_reps}"
                onchange="onRepsChange('${ex.id}', ${sIdx}, this.value)"
                class="w-full text-center font-mono font-bold text-xs bg-app-card border border-app rounded-xl py-1.5 text-app-primary focus:outline-none focus:border-app-accent"
              >
            </div>

            <!-- CHECK BUTTON (COMPLETE SET & TRIGGER REST) -->
            <div class="col-span-2 flex justify-center">
              <button
                onclick="toggleSetComplete('${ex.id}', ${sIdx})"
                class="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs transition-all ${set.completed ? 'bg-app-accent text-white shadow-lg bg-app-accent-glow scale-105' : 'bg-app-card border border-app text-app-muted hover:border-app-accent'}"
              >
                <i data-lucide="${set.completed ? 'check' : 'circle'}" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
        `).join('')}
      </div>

      <!-- Add Set Button -->
      <div class="flex justify-between items-center pt-1">
        <div class="flex gap-1.5">
          <button onclick="quickAddWeight('${ex.id}', ${ex.sets.length - 1}, 2.5)" class="px-2 py-0.5 rounded-lg bg-app-card-sub border border-app text-[10px] font-mono text-app-secondary hover:text-app-primary">+2.5kg</button>
          <button onclick="quickAddWeight('${ex.id}', ${ex.sets.length - 1}, 5)" class="px-2 py-0.5 rounded-lg bg-app-card-sub border border-app text-[10px] font-mono text-app-secondary hover:text-app-primary">+5kg</button>
          <button onclick="quickAddWeight('${ex.id}', ${ex.sets.length - 1}, 10)" class="px-2 py-0.5 rounded-lg bg-app-card-sub border border-app text-[10px] font-mono text-app-secondary hover:text-app-primary">+10kg</button>
        </div>
        <button onclick="addSetToExercise('${ex.id}')" class="text-xs font-bold text-app-accent hover:underline flex items-center gap-1">
          <i data-lucide="plus" class="w-3.5 h-3.5"></i> Ajouter une série
        </button>
      </div>
    </div>
  `).join('');

  if (window.lucide) lucide.createIcons();
}

function toggleSetComplete(exerciseId, setIndex) {
  if (!state.activeWorkout) return;
  const ex = state.activeWorkout.exercises.find(e => e.id === exerciseId);
  if (!ex || !ex.sets[setIndex]) return;

  const set = ex.sets[setIndex];
  set.completed = !set.completed;

  if (set.completed) {
    triggerHaptic(25);
    playSetCompletedChime();
    startRestTimer(ex.rest_seconds || 90, ex.name);
  }

  saveActiveWorkoutLocally();
  renderLiveWorkoutExercises();
  updateLiveWorkoutTonnage();
}

function addSetToExercise(exerciseId) {
  if (!state.activeWorkout) return;
  const ex = state.activeWorkout.exercises.find(e => e.id === exerciseId);
  if (!ex) return;

  const lastSet = ex.sets[ex.sets.length - 1];
  const newSetNum = ex.sets.length + 1;

  ex.sets.push({
    set_num: newSetNum,
    target_reps: lastSet ? lastSet.target_reps : "10",
    actual_reps: lastSet ? lastSet.actual_reps : 10,
    weight: lastSet ? lastSet.weight : 20.0,
    completed: false
  });

  saveActiveWorkoutLocally();
  renderLiveWorkoutExercises();
  updateLiveWorkoutTonnage();
}

function removeExerciseFromWorkout(exerciseId) {
  if (!state.activeWorkout) return;
  state.activeWorkout.exercises = state.activeWorkout.exercises.filter(e => e.id !== exerciseId);
  saveActiveWorkoutLocally();
  renderLiveWorkoutExercises();
  updateLiveWorkoutTonnage();
}

function updateLiveWorkoutTonnage() {
  if (!state.activeWorkout) return;
  let totalTonnage = 0;
  state.activeWorkout.exercises.forEach(ex => {
    ex.sets.forEach(s => {
      if (s.completed) {
        totalTonnage += (parseFloat(s.weight || 0) * parseInt(s.actual_reps || 0));
      }
    });
  });

  const tonnageEl = document.getElementById('live-session-tonnage');
  if (tonnageEl) {
    tonnageEl.textContent = `${Math.round(totalTonnage).toLocaleString('fr-FR')} kg soulevés`;
  }
}

// ==========================================
// 9. FLOATING REST TIMER
// ==========================================

function startRestTimer(seconds, exerciseName = '') {
  clearInterval(state.restTimer.interval);
  state.restTimer.total = seconds;
  state.restTimer.remaining = seconds;
  state.restTimer.exerciseName = exerciseName;

  const timerWidget = document.getElementById('floating-rest-timer');
  const exNameEl = document.getElementById('timer-exercise-name');
  if (timerWidget) timerWidget.classList.remove('hidden');
  if (exNameEl) exNameEl.textContent = exerciseName || 'Exercice';

  updateRestTimerUI();

  state.restTimer.interval = setInterval(() => {
    state.restTimer.remaining--;
    updateRestTimerUI();

    if (state.restTimer.remaining <= 0) {
      clearInterval(state.restTimer.interval);
      playTimerFinishedBeep();
      triggerHaptic(60);
      setTimeout(() => {
        if (timerWidget) timerWidget.classList.add('hidden');
      }, 3000);
    }
  }, 1000);
}

function updateRestTimerUI() {
  const textEl = document.getElementById('timer-countdown-text');
  const circleEl = document.getElementById('timer-circle-progress');
  const rem = Math.max(0, state.restTimer.remaining);

  if (textEl) textEl.textContent = `${rem}s`;

  if (circleEl) {
    const totalCirc = 125.6;
    const progress = rem / state.restTimer.total;
    const offset = totalCirc * (1 - progress);
    circleEl.style.strokeDashoffset = offset;
  }
}

function addRestTime(seconds) {
  state.restTimer.remaining += seconds;
  state.restTimer.total += seconds;
  updateRestTimerUI();
}

function skipRestTimer() {
  clearInterval(state.restTimer.interval);
  const timerWidget = document.getElementById('floating-rest-timer');
  if (timerWidget) timerWidget.classList.add('hidden');
}

// ==========================================
// 10. FINISH & PERSIST WORKOUT
// ==========================================

function promptFinishWorkout() {
  if (!state.activeWorkout) return;
  finishActiveWorkout();
}

function promptCancelWorkout() {
  if (confirm("Voulez-vous vraiment abandonner la séance en cours ? Les données de cette séance seront perdues.")) {
    clearActiveWorkout();
  }
}

async function finishActiveWorkout() {
  if (!state.activeWorkout) return;

  clearInterval(state.workoutTimerInterval);
  clearInterval(state.restTimer.interval);
  document.getElementById('floating-rest-timer').classList.add('hidden');

  state.activeWorkout.completed_at = new Date().toISOString();

  // Save to backend
  try {
    const response = await fetch('/api/workouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.activeWorkout)
    });
    const saved = await response.json();

    // Trigger celebratory confetti
    if (window.confetti) {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 }
      });
    }

    // Show Celebration Modal
    const durMins = Math.max(1, Math.round((saved.duration_seconds || 0) / 60));
    document.getElementById('summary-duration').textContent = `${durMins} min`;
    document.getElementById('summary-tonnage').textContent = `${(saved.total_volume_kg || 0).toLocaleString('fr-FR')} kg`;
    document.getElementById('summary-sets').textContent = saved.total_sets || 0;
    document.getElementById('summary-prs').textContent = 'Validé !';

    openModal('workout-summary-modal');

    // Refresh state
    clearActiveWorkout(false);
    await fetchAllData();

  } catch (err) {
    alert("Erreur lors de l'enregistrement de la séance : " + err.message);
  }
}

function clearActiveWorkout(resetUI = true) {
  clearInterval(state.workoutTimerInterval);
  state.activeWorkout = null;
  localStorage.removeItem('gymtrack_active_workout');

  if (resetUI) {
    document.getElementById('workout-inactive-view').classList.remove('hidden');
    document.getElementById('workout-active-view').classList.add('hidden');
    document.getElementById('header-live-badge').classList.add('hidden');
    document.getElementById('nav-workout-dot').classList.add('hidden');
  }
}

function saveActiveWorkoutLocally() {
  if (state.activeWorkout) {
    localStorage.setItem('gymtrack_active_workout', JSON.stringify(state.activeWorkout));
  }
}

function restoreSavedActiveWorkout() {
  const saved = localStorage.getItem('gymtrack_active_workout');
  if (saved) {
    try {
      state.activeWorkout = JSON.parse(saved);
      initWorkoutSessionUI();
    } catch (_) {
      localStorage.removeItem('gymtrack_active_workout');
    }
  }
}

// ==========================================
// 11. GROQ AI PROGRAM PARSER
// ==========================================

function handleFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;

  const badge = document.getElementById('selected-file-badge');
  const nameEl = document.getElementById('selected-file-name');
  if (badge) badge.classList.remove('hidden');
  if (nameEl) nameEl.textContent = file.name;

  const reader = new FileReader();
  reader.onload = (event) => {
    document.getElementById('program-text-input').value = event.target.result;
  };
  reader.readAsText(file);
}

function setupDragAndDrop() {
  const dropZone = document.getElementById('file-drop-zone');
  const fileInput = document.getElementById('program-file-input');
  if (!dropZone || !fileInput) return;

  dropZone.addEventListener('click', () => fileInput.click());

  ['dragenter', 'dragover'].forEach(name => {
    dropZone.addEventListener(name, (e) => {
      e.preventDefault();
      dropZone.classList.add('border-emerald-500', 'bg-emerald-500/10');
    });
  });

  ['dragleave', 'drop'].forEach(name => {
    dropZone.addEventListener(name, (e) => {
      e.preventDefault();
      dropZone.classList.remove('border-emerald-500', 'bg-emerald-500/10');
    });
  });

  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length) {
      fileInput.files = files;
      handleFileSelect({ target: { files } });
    }
  });
}

function loadExampleProgramText() {
  document.getElementById('program-text-input').value = `LUNDI — REPOS + JEÛNE
🌙 Récupération
Pas de musculation.
Avant le jeûne
	•	3 œufs, 100 g pain complet, 250 g fromage blanc, 1 banane, 20 g amandes, Eau
20h30 — repas
	•	2–3 dattes, 150–200 g poulet, 250 g riz cuit, Légumes, 1 c. à soupe huile d’olive, 1 fruit
22h30
	•	250 g fromage blanc, 40 g flocons d’avoine, 20 g noix, 1 banane
🧪 Créatine : 5 g

⸻

🔴 MARDI — PECTORAUX + ÉPAULES + TRICEPS
12h — Musculation
Pectoraux
	1.	Développé couché — 4 × 6–8
	2.	Développé incliné haltères — 3 × 8–10
	3.	Écartés poulie — 3 × 10–15
Épaules
	4.	Développé épaules — 3 × 8–10
	5.	Élévations latérales — 4 × 12–15
🔥 SUPERSET TRICEPS A — 3 tours
	•	Triceps poulie — 10–12
	•	Extension triceps au-dessus de la tête — 12–15
	•	Repos : 60 sec
🔥 SUPERSET TRICEPS B — 3 tours
	•	Triceps corde — 12–15
	•	Pompes serrées — presque à l’échec
	•	Repos : 60 sec
Après séance
	•	30 g whey
	•	5 g créatine

⸻

🔵 MERCREDI — DOS + BICEPS
12h — Musculation
Dos
	1.	Tractions / tirage vertical — 4 × 6–10
	2.	Rowing — 4 × 8–10
	3.	Tirage horizontal — 3 × 8–12
	4.	Tirage vertical prise neutre — 3 × 10–12
	5.	Face pull — 3 × 12–15
🔥 SUPERSET BICEPS A — 3 tours
	•	Curl barre — 8–10
	•	Curl incliné haltères — 10–12
	•	Repos : 60 sec
🔥 SUPERSET BICEPS B — 3 tours
	•	Curl marteau — 10–12
	•	Curl poulie — 12–15
	•	Repos : 45–60 sec
➡️ Ici, priorité à la qualité des répétitions. Pas besoin de tricher pour mettre plus lourd.

⸻

🟢 JEUDI — REPOS + JEÛNE
🌙 Récupération complète
Même principe que lundi.
Pas de musculation.
🧪 5 g créatine avec ton repas.

⸻

🟩 VENDREDI — JAMBES
12h — Musculation
	1.	Squat — 4 × 6–8
	2.	Presse — 3 × 8–12
	3.	Soulevé de terre roumain — 3 × 8–10
	4.	Leg curl — 3 × 10–12
	5.	Leg extension — 3 × 12–15
	6.	Mollets — 4 × 12–15
🔥 Finisher optionnel — 2 tours
	•	Leg extension — 15–20
	•	Leg curl — 15–20
	•	Repos 60 sec
Pas de gros travail bras ce jour-là : ils doivent récupérer avant samedi.

⸻

🟧 SAMEDI — UPPER + SPÉCIAL BRAS 🔥
C’est la grosse séance bras de la semaine.
Haut du corps
	1.	Développé incliné machine — 3 × 8–12
	2.	Tirage horizontal — 3 × 8–12
	3.	Développé épaules — 3 × 8–12
	4.	Tirage vertical — 3 × 8–12
	5.	Élévations latérales — 3 × 12–15
💥 SUPERSET BRAS A — 4 tours
	•	Curl biceps — 10–12
	•	Triceps poulie — 10–12
	•	Repos : 60 sec
💥 SUPERSET BRAS B — 3 tours
	•	Curl marteau — 10–12
	•	Extension triceps au-dessus de la tête — 12–15
	•	Repos : 60 sec
🔥 SUPERSET BRAS C — 2 tours
	•	Curl poulie léger — 15–20
	•	Triceps corde léger — 15–20
	•	Repos : 45 sec
➡️ Le dernier superset sert à faire un gros pump, pas à battre un record de charge.

⸻

🟪 DIMANCHE — JAMBES + ABDOS
12h — Musculation
	1.	Hack squat / presse — 4 × 8–10
	2.	Fentes bulgares — 3 × 8–10 par jambe
	3.	Leg curl — 3 × 10–12
	4.	Hip thrust — 3 × 8–12
	5.	Leg extension — 3 × 12–15
	6.	Mollets — 4 × 12–15
Abdos
	1.	Crunch poulie — 3 × 12–15
	2.	Relevés de jambes — 3 × 10–15`;
}

async function parseProgramWithAI() {
  const text = document.getElementById('program-text-input').value.trim();
  if (!text) {
    alert("Veuillez entrer du texte ou téléverser un fichier avant de lancer l'analyse.");
    return;
  }

  const btn = document.getElementById('btn-parse-ai');
  const loader = document.getElementById('parse-loading');
  const previewContainer = document.getElementById('ai-preview-container');

  btn.classList.add('hidden');
  loader.classList.remove('hidden');
  previewContainer.classList.add('hidden');

  try {
    const res = await fetch('/api/ai/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    });

    if (!res.ok) throw new Error("Erreur serveur lors de l'analyse.");
    const parsedData = await res.json();
    state.aiParsedProgram = parsedData;

    renderAIParsedPreview(parsedData);
  } catch (err) {
    alert("Erreur lors de l'analyse : " + err.message);
  } finally {
    btn.classList.remove('hidden');
    loader.classList.add('hidden');
  }
}

function renderAIParsedPreview(prog) {
  const container = document.getElementById('ai-preview-container');
  if (!container) return;

  const daysHtml = (prog.days || []).map((day, dIdx) => `
    <div class="bg-app-card-sub border border-app rounded-xl p-4 space-y-2.5">
      <div class="flex items-center justify-between">
        <h4 class="font-black text-sm text-app-primary">${day.name}</h4>
        <span class="text-[10px] text-app-accent font-bold">${day.focus || ''}</span>
      </div>
      <div class="space-y-1.5 font-mono text-xs">
        ${(day.exercises || []).map(ex => `
          <div class="flex items-center justify-between py-1 border-b border-app/50 text-app-secondary">
            <span class="font-sans font-medium text-app-primary">${ex.name}</span>
            <span class="text-app-accent">${ex.sets} séries × ${ex.reps} @ <strong class="text-white">${ex.starting_weight}kg</strong></span>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');

  container.innerHTML = `
    <div class="bg-app-card border-2 border-emerald-500/40 rounded-2xl p-5 space-y-4 shadow-xl">
      <div class="flex items-center justify-between">
        <div>
          <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Programme détecté avec succès</span>
          <h3 class="text-lg font-black text-app-primary">${prog.name}</h3>
          <p class="text-xs text-app-secondary mt-0.5">${prog.description || ''}</p>
        </div>
        <span class="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 font-bold text-xs">
          ${(prog.days || []).length} Séances
        </span>
      </div>

      <div class="space-y-3">
        ${daysHtml}
      </div>

      <button onclick="saveAIParsedProgram()" class="w-full py-3 rounded-xl bg-app-accent font-black text-sm shadow-lg bg-app-accent-glow hover:opacity-95 transition flex items-center justify-center gap-2">
        <i data-lucide="check" class="w-4 h-4"></i> Valider & Enregistrer dans mes programmes
      </button>
    </div>
  `;

  container.classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

async function saveAIParsedProgram() {
  if (!state.aiParsedProgram) return;

  try {
    const res = await fetch('/api/programs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.aiParsedProgram)
    });
    const saved = await res.json();

    state.aiParsedProgram = null;
    document.getElementById('ai-preview-container').classList.add('hidden');
    document.getElementById('program-text-input').value = '';

    await fetchAllData();
    switchTab('programs');
    alert(`🎉 Le programme "${saved.name}" a été ajouté à votre compte !`);
  } catch (err) {
    alert("Erreur lors de la sauvegarde du programme : " + err.message);
  }
}

// ==========================================
// 12. PROGRAMS LIST VIEW
// ==========================================

function renderProgramsList() {
  const container = document.getElementById('programs-list');
  if (!container) return;

  if (state.programs.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 bg-app-card rounded-2xl border border-app space-y-3">
        <i data-lucide="folder-plus" class="w-10 h-10 mx-auto text-app-muted"></i>
        <h4 class="font-bold text-app-primary">Aucun programme pour le moment</h4>
        <p class="text-xs text-app-secondary max-w-sm mx-auto">
          Importez un programme avec l'IA Groq pour structurer automatiquement vos semaines d'entraînement.
        </p>
        <button onclick="switchTab('ai-import')" class="px-4 py-2 rounded-xl bg-app-accent font-bold text-xs mt-2">
          Importer avec l'IA
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = state.programs.map((prog) => `
    <div class="bg-app-card border border-app rounded-2xl p-5 shadow-sm space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <h3 class="font-black text-lg text-app-primary">${prog.name}</h3>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-app-badge text-app-accent">
              ${(prog.days || []).length} Jours
            </span>
          </div>
          <p class="text-xs text-app-secondary mt-1">${prog.description || 'Programme complet de musculation'}</p>
        </div>
        <button onclick="deleteProgram('${prog.id}')" title="Supprimer le programme" class="text-app-muted hover:text-rose-400 transition p-1">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>

      <!-- Days Grid -->
      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
        ${(prog.days || []).map((day, dIdx) => `
          <div class="bg-app-card-sub border border-app rounded-xl p-3.5 flex flex-col justify-between space-y-2">
            <div>
              <div class="font-black text-xs text-app-primary mb-1">${day.name}</div>
              <div class="text-[11px] text-app-secondary mb-2">${(day.exercises || []).length} exercices</div>
              <ul class="text-[10px] text-app-muted space-y-1 line-clamp-3">
                ${(day.exercises || []).slice(0, 3).map(e => `<li>• ${e.name} (${e.starting_weight}kg)</li>`).join('')}
                ${(day.exercises || []).length > 3 ? `<li class="italic">+ ${(day.exercises.length - 3)} autres...</li>` : ''}
              </ul>
            </div>
            <button onclick="startWorkoutFromProgram('${prog.id}', ${dIdx})" class="w-full py-2 rounded-lg bg-app-accent font-bold text-[11px] shadow hover:opacity-90 transition flex items-center justify-center gap-1.5 mt-2">
              <i data-lucide="play" class="w-3 h-3 fill-current"></i> Lancer cette séance
            </button>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');

  if (window.lucide) lucide.createIcons();
}

async function deleteProgram(programId) {
  if (!confirm("Voulez-vous vraiment supprimer ce programme ?")) return;
  try {
    await fetch(`/api/programs/${programId}`, { method: 'DELETE' });
    await fetchAllData();
  } catch (err) {
    alert("Erreur suppression : " + err.message);
  }
}

// ==========================================
// 13. PROGRESSION & CHARTS
// ==========================================

let bodyweightChartInstance = null;

function renderProgressionUI() {
  // All PRs
  const prsContainer = document.getElementById('all-prs-table');
  if (prsContainer) {
    const prs = state.stats.personal_records || [];
    if (prs.length > 0) {
      prsContainer.innerHTML = prs.map((pr, idx) => `
        <div class="flex items-center justify-between p-2.5 rounded-xl bg-app-card-sub border border-app">
          <div class="flex items-center gap-3">
            <span class="w-6 h-6 rounded-full flex items-center justify-center font-black text-xs ${idx === 0 ? 'bg-yellow-400/20 text-yellow-400' : idx === 1 ? 'bg-slate-300/20 text-slate-300' : 'bg-amber-600/20 text-amber-500'}">
              ${idx + 1}
            </span>
            <div>
              <div class="font-bold text-xs text-app-primary">${pr.exercise}</div>
              <div class="text-[10px] text-app-secondary">${pr.muscle_group || 'Général'}</div>
            </div>
          </div>
          <div class="text-right">
            <div class="font-mono font-black text-sm text-app-accent">${pr.max_weight} kg</div>
            <div class="text-[10px] text-app-muted">${pr.reps_at_max || 1} reps</div>
          </div>
        </div>
      `).join('');
    } else {
      prsContainer.innerHTML = `<div class="text-xs text-app-secondary text-center py-2">Aucun record enregistré.</div>`;
    }
  }

  // Workouts History List
  const histContainer = document.getElementById('workout-history-list');
  if (histContainer) {
    if (state.workoutsHistory.length > 0) {
      histContainer.innerHTML = state.workoutsHistory.map(w => {
        const d = new Date(w.started_at);
        const dateStr = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        const durMins = Math.round((w.duration_seconds || 0) / 60);

        return `
          <div class="p-3 bg-app-card-sub border border-app rounded-xl flex items-center justify-between">
            <div>
              <div class="font-bold text-xs text-app-primary">${w.day_name || 'Entraînement'}</div>
              <div class="text-[10px] text-app-secondary">${dateStr} • ${durMins} min</div>
            </div>
            <div class="text-right">
              <div class="font-mono font-bold text-xs text-emerald-400">${(w.total_volume_kg || 0).toLocaleString('fr-FR')} kg</div>
              <div class="text-[10px] text-app-muted">${w.total_sets || 0} séries</div>
            </div>
          </div>
        `;
      }).join('');
    } else {
      histContainer.innerHTML = `<div class="text-xs text-app-secondary text-center py-2">Aucun historique de séance.</div>`;
    }
  }
}

function renderBodyweightChart() {
  const canvas = document.getElementById('bodyweight-chart');
  if (!canvas) return;

  const history = state.stats.bodyweight_history || [];
  const labels = history.map(h => {
    const d = new Date(h.recorded_at);
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  });
  const data = history.map(h => h.weight_kg);

  // If chart already exists, destroy it before recreating
  if (bodyweightChartInstance) {
    bodyweightChartInstance.destroy();
  }

  const isDark = document.body.classList.contains('theme-neon') || document.body.classList.contains('theme-cyber') || document.body.classList.contains('theme-crimson');
  const textColor = isDark ? '#94a3b8' : '#475569';
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)';
  
  let accentColor = '#10b981';
  if (document.body.classList.contains('theme-cyber')) accentColor = '#06b6d4';
  if (document.body.classList.contains('theme-crimson')) accentColor = '#f43f5e';
  if (document.body.classList.contains('theme-light')) accentColor = '#2563eb';

  bodyweightChartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels: labels.length ? labels : ['Départ'],
      datasets: [{
        label: 'Poids (kg)',
        data: data.length ? data : [75.0],
        borderColor: accentColor,
        backgroundColor: accentColor + '20',
        borderWidth: 3,
        tension: 0.35,
        fill: true,
        pointBackgroundColor: accentColor,
        pointRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        x: {
          ticks: { color: textColor, font: { size: 10 } },
          grid: { color: gridColor }
        },
        y: {
          ticks: { color: textColor, font: { size: 10 } },
          grid: { color: gridColor }
        }
      }
    }
  });
}

async function saveNewBodyweight() {
  const val = parseFloat(document.getElementById('input-new-bodyweight').value);
  if (!val || val <= 0) return;

  try {
    await fetch('/api/bodyweight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weight_kg: val })
    });
    closeModal('bodyweight-modal');
    await fetchAllData();
  } catch (err) {
    alert("Erreur lors de l'enregistrement : " + err.message);
  }
}

// ==========================================
// 14. PLATE CALCULATOR
// ==========================================

function openPlateCalculatorModal(targetWeight) {
  const target = Math.max(20, targetWeight || 60);
  document.getElementById('plate-target-weight').textContent = `${target} kg`;

  const barWeight = 20.0;
  const weightPerSide = Math.max(0, (target - barWeight) / 2);

  const availablePlates = [25, 20, 15, 10, 5, 2.5, 1.25];
  let remaining = weightPerSide;
  const breakdown = [];

  for (const plate of availablePlates) {
    const count = Math.floor(remaining / plate);
    if (count > 0) {
      breakdown.push({ plate, count });
      remaining = Math.round((remaining - count * plate) * 100) / 100;
    }
  }

  const listEl = document.getElementById('plate-breakdown-list');
  if (breakdown.length === 0) {
    listEl.innerHTML = `<div class="text-xs text-app-muted py-1">Seulement la barre olympique de 20 kg à vide.</div>`;
  } else {
    listEl.innerHTML = breakdown.map(item => `
      <div class="flex items-center justify-between p-2 rounded-lg bg-app-card-sub border border-app">
        <span class="text-app-primary font-bold">Disque de ${item.plate} kg</span>
        <span class="text-app-accent font-black">× ${item.count} par côté</span>
      </div>
    `).join('');
  }

  openModal('plate-calc-modal');
}

// ==========================================
// 15. SETTINGS & PREFERENCES
// ==========================================

async function saveGroqKey() {
  const key = document.getElementById('settings-groq-key').value.trim();
  if (!key) return;

  try {
    const res = await fetch('/api/settings/groq-key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key })
    });
    const data = await res.json();
    alert("Clé Groq enregistrée avec succès !");
    await fetchAllData();
  } catch (err) {
    alert("Erreur enregistrement clé : " + err.message);
  }
}

function savePreferences() {
  const haptics = document.getElementById('pref-haptics').checked;
  const audio = document.getElementById('pref-audio').checked;
  state.preferences.haptics = haptics;
  state.preferences.audio = audio;
  localStorage.setItem('pref_haptics', haptics);
  localStorage.setItem('pref_audio', audio);
}

function loadPreferences() {
  const hapticsEl = document.getElementById('pref-haptics');
  const audioEl = document.getElementById('pref-audio');
  if (hapticsEl) hapticsEl.checked = state.preferences.haptics;
  if (audioEl) audioEl.checked = state.preferences.audio;
}

// ==========================================
// 16. MOBILE ACCESS & QR CODE GENERATION
// ==========================================

function generateMobileQR() {
  const host = window.location.host;
  const protocol = window.location.protocol;
  const fullUrl = `${protocol}//${host}`;

  const qrContainer = document.getElementById('qrcode-container');
  const qrText = document.getElementById('qr-url-text');
  const settingsMobileUrl = document.getElementById('settings-mobile-url');

  if (qrText) qrText.textContent = fullUrl;
  if (settingsMobileUrl) settingsMobileUrl.textContent = fullUrl;

  if (qrContainer && window.QRCode) {
    qrContainer.innerHTML = '';
    new QRCode(qrContainer, {
      text: fullUrl,
      width: 180,
      height: 180,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M
    });
  }
}

function copyMobileUrl() {
  const fullUrl = `${window.location.protocol}//${window.location.host}`;
  navigator.clipboard.writeText(fullUrl).then(() => {
    alert("Lien copié dans le presse-papier : " + fullUrl);
  });
}

// ==========================================
// 17. FIREBASE AUTHENTICATION (Google & Email)
// ==========================================

let firebaseAuth = null;

function initFirebase() {
  // If Firebase config is present in window or localStorage, initialize it
  const defaultFirebaseConfig = {
    apiKey: "AIzaSyDummyKeyForGymTrackLocalOffline123",
    authDomain: "gymtrack-app.firebaseapp.com",
    projectId: "gymtrack-app",
    storageBucket: "gymtrack-app.appspot.com",
    appId: "1:123456789:web:abcdef"
  };

  try {
    if (window.firebase && !firebase.apps.length) {
      firebase.initializeApp(defaultFirebaseConfig);
      firebaseAuth = firebase.auth();

      firebaseAuth.onAuthStateChanged((user) => {
        if (user) {
          state.user = user;
          updateAuthUI(user);
        } else {
          state.user = null;
          updateAuthUI(null);
        }
      });
    }
  } catch (e) {
    console.log("[Firebase] Mode Invité / Local actif.");
  }
}

function updateAuthUI(user) {
  const displayNameEl = document.getElementById('user-display-name');
  const loggedInView = document.getElementById('auth-logged-in-view');
  const loggedOutView = document.getElementById('auth-logged-out-view');
  const emailEl = document.getElementById('auth-user-email');
  const avatarLetter = document.getElementById('auth-avatar-letter');

  if (user) {
    const name = user.displayName || user.email.split('@')[0];
    if (displayNameEl) displayNameEl.textContent = name;
    if (emailEl) emailEl.textContent = user.email;
    if (avatarLetter) avatarLetter.textContent = name.charAt(0).toUpperCase();

    if (loggedInView) loggedInView.classList.remove('hidden');
    if (loggedOutView) loggedOutView.classList.add('hidden');
  } else {
    if (displayNameEl) displayNameEl.textContent = "Invité";
    if (loggedInView) loggedInView.classList.add('hidden');
    if (loggedOutView) loggedOutView.classList.remove('hidden');
  }
}

async function firebaseGoogleSignIn() {
  if (!firebaseAuth) {
    alert("Simulation Mode Invité : Vous êtes connecté localement sous le nom 'Sportif GymTrack'.");
    updateAuthUI({ displayName: "Sportif GymTrack", email: "sportif@gymtrack.app" });
    closeModal('auth-modal');
    return;
  }

  const provider = new firebase.auth.GoogleAuthProvider();
  try {
    await firebaseAuth.signInWithPopup(provider);
    closeModal('auth-modal');
  } catch (err) {
    alert("Authentification Google : " + err.message + "\n(Vous pouvez continuer à utiliser l'application en mode local).");
  }
}

async function firebaseEmailSignIn() {
  const email = document.getElementById('auth-email-input').value.trim();
  const password = document.getElementById('auth-password-input').value;
  if (!email || !password) return alert("Veuillez renseigner un email et un mot de passe.");

  if (!firebaseAuth) {
    updateAuthUI({ displayName: email.split('@')[0], email });
    closeModal('auth-modal');
    return;
  }

  try {
    await firebaseAuth.signInWithEmailAndPassword(email, password);
    closeModal('auth-modal');
  } catch (err) {
    alert("Erreur de connexion : " + err.message);
  }
}

async function firebaseEmailSignUp() {
  const email = document.getElementById('auth-email-input').value.trim();
  const password = document.getElementById('auth-password-input').value;
  if (!email || !password) return alert("Veuillez renseigner un email et un mot de passe.");

  if (!firebaseAuth) {
    updateAuthUI({ displayName: email.split('@')[0], email });
    closeModal('auth-modal');
    return;
  }

  try {
    await firebaseAuth.createUserWithEmailAndPassword(email, password);
    closeModal('auth-modal');
  } catch (err) {
    alert("Erreur d'inscription : " + err.message);
  }
}

async function firebaseSignOut() {
  if (firebaseAuth) {
    await firebaseAuth.signOut();
  }
  updateAuthUI(null);
  closeModal('auth-modal');
}

// ==========================================
// 18. MODAL CONTROLS
// ==========================================

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.add('hidden');
}

function openSelectWorkoutModal() {
  const listEl = document.getElementById('select-routine-list');
  if (!listEl) return;

  if (state.programs.length === 0) {
    listEl.innerHTML = `<div class="text-xs text-app-secondary text-center py-4">Aucun programme disponible. Créez-en un ou importez-le avec l'IA.</div>`;
  } else {
    listEl.innerHTML = state.programs.map(prog => `
      <div class="bg-app-card-sub border border-app rounded-xl p-3 space-y-2">
        <div class="font-black text-xs text-app-accent uppercase">${prog.name}</div>
        <div class="space-y-1">
          ${(prog.days || []).map((day, dIdx) => `
            <button onclick="closeModal('select-routine-modal'); startWorkoutFromProgram('${prog.id}', ${dIdx})" class="w-full text-left p-2 rounded-lg bg-app-card hover:bg-emerald-500/10 border border-app text-xs font-bold text-app-primary flex items-center justify-between transition">
              <span>${day.name}</span>
              <span class="text-[10px] text-app-accent font-mono">${(day.exercises || []).length} ex</span>
            </button>
          `).join('')}
        </div>
      </div>
    `).join('');
  }

  openModal('select-routine-modal');
}

