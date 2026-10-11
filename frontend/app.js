/**
 * GymTrack - Core Application Logic
 * 1. Séance du jour selon la routine hebdomadaire (Lundi à Dimanche)
 * 2. Ajout d'exercices manuellement ou par texte (IA Groq)
 * 3. Suivi et ajustement des charges (boutons +/- avec maintien prolongé et synchronisation multi-jours)
 * 4. Authentification sécurisée Gmail (mot de passe / token pour protéger ses séances)
 * 5. Onglet dédié "Suivi & Graphique" avec sélection d'exercice et courbe d'évolution
 */

// ==========================================
// 1. CONFIGURATION & ÉTAT
// ==========================================

const DAYS_OF_WEEK = [
  { key: 'lundi', short: 'Lun', label: 'Lundi' },
  { key: 'mardi', short: 'Mar', label: 'Mardi' },
  { key: 'mercredi', short: 'Mer', label: 'Mercredi' },
  { key: 'jeudi', short: 'Jeu', label: 'Jeudi' },
  { key: 'vendredi', short: 'Ven', label: 'Vendredi' },
  { key: 'samedi', short: 'Sam', label: 'Samedi' },
  { key: 'dimanche', short: 'Dim', label: 'Dimanche' }
];

function getTodayKey() {
  const jsDayMap = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  return jsDayMap[new Date().getDay()];
}

const state = {
  userEmail: localStorage.getItem('gymtrack_user_email') || '',
  authToken: localStorage.getItem('gymtrack_auth_token') || '',
  activeTab: 'routine',
  todayKey: getTodayKey(),
  selectedDay: getTodayKey(),
  routine: {},
  progressStats: null,
  selectedChartExercise: '',
  chartInstance: null,
  syncDebounceTimers: {}
};

// ==========================================
// 2. RETOUR SONORE (Web Audio API)
// ==========================================

let audioCtx = null;
function playTick(freq = 440) {
  try {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioCtx = new AudioContext();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    if (!audioCtx) return;

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.06);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.06);
  } catch (_) {}
}

function triggerHaptic(ms = 10) {
  if (navigator.vibrate) {
    try { navigator.vibrate(ms); } catch (_) {}
  }
}

// ==========================================
// 3. INITIALISATION
// ==========================================

document.addEventListener('DOMContentLoaded', async () => {
  renderDateHeader();
  renderWeekPills();
  updateAuthUI();

  // 1. Charger depuis le cache local pour affichage instantané
  const cacheKey = state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
  const cachedRoutine = localStorage.getItem(cacheKey) || localStorage.getItem('gymtrack_routine');
  if (cachedRoutine) {
    try {
      state.routine = JSON.parse(cachedRoutine);
      renderDayView();
      renderProgressStats();
    } catch (_) {}
  }

  // 2. Synchroniser avec le serveur backend
  await fetchRoutine();
  await fetchProgress();

  if (window.lucide) lucide.createIcons();
});

function renderDateHeader() {
  const el = document.getElementById('header-today-date');
  if (!el) return;
  const now = new Date();
  const options = { weekday: 'long', day: 'numeric', month: 'long' };
  const formatted = now.toLocaleDateString('fr-FR', options);
  el.textContent = formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

// ==========================================
// 4. API & AUTH HEADERS
// ==========================================

function getAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (state.authToken) {
    headers['Authorization'] = `Bearer ${state.authToken}`;
  }
  return headers;
}

function getApiUrl(base) {
  let url = base;
  const params = [];
  if (state.userEmail) {
    params.push(`email=${encodeURIComponent(state.userEmail)}`);
  }
  if (state.authToken) {
    params.push(`token=${encodeURIComponent(state.authToken)}`);
  }
  if (params.length > 0) {
    const sep = url.includes('?') ? '&' : '?';
    url += `${sep}${params.join('&')}`;
  }
  return url;
}

async function fetchRoutine() {
  try {
    const res = await fetch(getApiUrl('/api/routine'), {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      state.routine = await res.json();
      const cacheKey = state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
      localStorage.setItem(cacheKey, JSON.stringify(state.routine));
      renderDayView();
      if (state.activeTab === 'suivi') {
        populateChartExerciseDropdown();
      }
    } else if (res.status === 401) {
      // Session expirée ou non autorisée
      console.warn("Session expirée ou mot de passe requis.");
    }
  } catch (err) {
    console.warn("Mode hors-ligne ou erreur API routine:", err);
  }
}

async function fetchProgress() {
  try {
    const res = await fetch(getApiUrl('/api/progress'), {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      state.progressStats = await res.json();
      renderProgressStats();
      if (state.activeTab === 'suivi' && state.selectedChartExercise) {
        loadAndRenderExerciseChart(state.selectedChartExercise);
      }
    }
  } catch (err) {
    console.warn("Erreur chargement progression:", err);
  }
}

// ==========================================
// 5. GESTION DES ONGLETS (Séance vs Suivi)
// ==========================================

function switchMainTab(tab) {
  state.activeTab = tab;
  const viewRoutine = document.getElementById('view-routine');
  const viewSuivi = document.getElementById('view-suivi');
  const btnRoutine = document.getElementById('tab-btn-routine');
  const btnSuivi = document.getElementById('tab-btn-suivi');

  if (tab === 'routine') {
    if (viewRoutine) viewRoutine.classList.remove('hidden');
    if (viewSuivi) viewSuivi.classList.add('hidden');

    if (btnRoutine) {
      btnRoutine.className = "flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition bg-emerald-500 text-slate-950 shadow-md";
    }
    if (btnSuivi) {
      btnSuivi.className = "flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition text-slate-400 hover:text-white";
    }
    renderDayView();
  } else {
    if (viewRoutine) viewRoutine.classList.add('hidden');
    if (viewSuivi) viewSuivi.classList.remove('hidden');

    if (btnSuivi) {
      btnSuivi.className = "flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition bg-emerald-500 text-slate-950 shadow-md";
    }
    if (btnRoutine) {
      btnRoutine.className = "flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition text-slate-400 hover:text-white";
    }

    populateChartExerciseDropdown();
  }

  playTick(500);
  if (window.lucide) lucide.createIcons();
}

// ==========================================
// 6. AUTHENTIFICATION SÉCURISÉE (GMAIL & MOT DE PASSE)
// ==========================================

function updateAuthUI() {
  const headerBtn = document.getElementById('btn-auth-header');
  const headerLabel = document.getElementById('header-auth-label');
  const connectedView = document.getElementById('auth-state-connected');
  const disconnectedView = document.getElementById('auth-state-disconnected');
  const connectedEmail = document.getElementById('auth-connected-email');
  const connectedAvatar = document.getElementById('auth-connected-avatar');

  if (state.userEmail && state.authToken) {
    if (headerLabel) headerLabel.textContent = state.userEmail.split('@')[0];
    if (headerBtn) {
      headerBtn.className = "px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold transition flex items-center gap-1.5 shadow-sm";
    }
    if (connectedView) connectedView.classList.remove('hidden');
    if (disconnectedView) disconnectedView.classList.add('hidden');
    if (connectedEmail) connectedEmail.textContent = state.userEmail;
    if (connectedAvatar) connectedAvatar.textContent = state.userEmail.charAt(0).toUpperCase();
  } else {
    if (headerLabel) headerLabel.textContent = "Gmail";
    if (headerBtn) {
      headerBtn.className = "px-2.5 py-1.5 rounded-xl bg-[#172036] hover:bg-slate-800 text-slate-200 border border-[#1e2c47] text-xs font-bold transition flex items-center gap-1.5 shadow-sm";
    }
    if (connectedView) connectedView.classList.add('hidden');
    if (disconnectedView) disconnectedView.classList.remove('hidden');
  }
}

async function loginUser() {
  const emailInput = document.getElementById('input-auth-email');
  const pwInput = document.getElementById('input-auth-password');
  const email = emailInput ? emailInput.value.trim().toLowerCase() : '';
  const password = pwInput ? pwInput.value.trim() : '';

  if (!email || !email.includes('@')) {
    alert("Veuillez entrer une adresse email valide.");
    return;
  }
  if (!password) {
    alert("Veuillez saisir votre mot de passe ou code secret.");
    return;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    if (res.ok) {
      const data = await res.json();
      state.userEmail = data.email;
      state.authToken = data.token;
      localStorage.setItem('gymtrack_user_email', data.email);
      localStorage.setItem('gymtrack_auth_token', data.token);

      updateAuthUI();
      closeModal('modal-auth');

      await fetchRoutine();
      await fetchProgress();
      playTick(700);
    } else {
      const err = await res.json();
      alert(err.detail || "Identifiants incorrects.");
    }
  } catch (err) {
    alert("Erreur de communication avec le serveur.");
  }
}

async function registerUser() {
  const emailInput = document.getElementById('input-auth-email');
  const pwInput = document.getElementById('input-auth-password');
  const email = emailInput ? emailInput.value.trim().toLowerCase() : '';
  const password = pwInput ? pwInput.value.trim() : '';

  if (!email || !email.includes('@')) {
    alert("Veuillez entrer une adresse email valide.");
    return;
  }
  if (password.length < 4) {
    alert("Votre mot de passe doit comporter au moins 4 caractères.");
    return;
  }

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    if (res.ok) {
      const data = await res.json();
      state.userEmail = data.email;
      state.authToken = data.token;
      localStorage.setItem('gymtrack_user_email', data.email);
      localStorage.setItem('gymtrack_auth_token', data.token);

      updateAuthUI();
      closeModal('modal-auth');

      // Si l'utilisateur avait une routine locale, la sauvegarder
      if (Object.keys(state.routine).length > 0) {
        await fetch(getApiUrl('/api/routine'), {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(state.routine)
        });
      }

      await fetchRoutine();
      await fetchProgress();
      playTick(800);
    } else {
      const err = await res.json();
      alert(err.detail || "Erreur lors de la création du compte.");
    }
  } catch (err) {
    alert("Erreur réseau.");
  }
}

async function logoutUser() {
  if (state.authToken) {
    fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: state.authToken })
    }).catch(() => {});
  }

  state.userEmail = '';
  state.authToken = '';
  localStorage.removeItem('gymtrack_user_email');
  localStorage.removeItem('gymtrack_auth_token');

  updateAuthUI();
  closeModal('modal-auth');

  await fetchRoutine();
  await fetchProgress();
  playTick(400);
}

// ==========================================
// 7. SÉLECTEUR DU JOUR (Lundi -> Dimanche)
// ==========================================

function renderWeekPills() {
  const container = document.getElementById('week-pills-bar');
  if (!container) return;

  container.innerHTML = DAYS_OF_WEEK.map(d => {
    const isSelected = d.key === state.selectedDay;
    const isToday = d.key === state.todayKey;

    let baseClasses = "relative flex flex-col items-center justify-center py-2.5 px-1 rounded-xl font-bold transition text-xs border ";
    if (isSelected) {
      baseClasses += "bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/20";
    } else {
      baseClasses += "bg-[#172036] text-slate-300 border-[#1e2c47] hover:border-slate-500";
    }

    return `
      <button onclick="selectDay('${d.key}')" class="${baseClasses}">
        ${isToday ? '<span class="absolute -top-1 px-1 rounded-full text-[8px] font-black bg-emerald-400 text-slate-950">AUJ</span>' : ''}
        <span class="text-[10px] tracking-wider uppercase">${d.short}</span>
      </button>
    `;
  }).join('');
}

function selectDay(dayKey) {
  state.selectedDay = dayKey;
  renderWeekPills();
  renderDayView();
  playTick(600);
}

function renderDayView() {
  const dayKey = state.selectedDay;
  const dayData = state.routine[dayKey] || {
    title: dayKey.charAt(0).toUpperCase() + dayKey.slice(1),
    is_rest: false,
    notes: "",
    exercises: []
  };

  const badgeEl = document.getElementById('active-day-badge');
  if (badgeEl) {
    if (dayKey === state.todayKey) {
      badgeEl.textContent = "AUJOURD'HUI";
      badgeEl.className = "px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30";
    } else {
      const dObj = DAYS_OF_WEEK.find(d => d.key === dayKey);
      badgeEl.textContent = dObj ? dObj.label.toUpperCase() : dayKey.toUpperCase();
      badgeEl.className = "px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700";
    }
  }

  const titleEl = document.getElementById('selected-day-title');
  if (titleEl) titleEl.textContent = dayData.title || dayKey.toUpperCase();

  const notesEl = document.getElementById('selected-day-notes');
  if (notesEl) {
    notesEl.textContent = dayData.notes || (dayData.is_rest ? "Jour de récupération et régénération" : "Séance d'entraînement");
  }

  const container = document.getElementById('exercises-list-container');
  if (!container) return;

  const exercises = dayData.exercises || [];

  if (dayData.is_rest && exercises.length === 0) {
    container.innerHTML = `
      <div class="bg-[#0f1626] border border-[#1e2c47] rounded-2xl p-6 text-center space-y-3">
        <div class="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto text-xl">
          🌙
        </div>
        <h4 class="text-base font-bold text-white">Jour de Repos & Récupération</h4>
        <p class="text-xs text-slate-400 max-w-sm mx-auto">
          ${dayData.notes || "Pas de musculation aujourd'hui. Laissez vos muscles se reconstruire et hydratez-vous bien."}
        </p>
        <button onclick="openAddModalForCurrentDay()" class="mt-2 text-xs font-bold text-emerald-400 hover:underline">
          + Ajouter un exercice malgré tout
        </button>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  if (exercises.length === 0) {
    container.innerHTML = `
      <div class="bg-[#0f1626] border border-dashed border-[#1e2c47] rounded-2xl p-6 text-center space-y-2">
        <p class="text-xs text-slate-400">Aucun exercice programmé pour ce jour.</p>
        <button onclick="openAddModalForCurrentDay()" class="text-xs font-bold text-emerald-400 hover:underline">
          + Ajouter votre premier exercice
        </button>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  container.innerHTML = exercises.map(ex => renderExerciseCard(ex, dayKey)).join('');
  if (window.lucide) lucide.createIcons();
}

// ==========================================
// 8. SUIVI DU POIDS & SYNCHRONISATION MULTI-JOURS
// ==========================================

function renderExerciseCard(ex, dayKey) {
  const currentW = parseFloat(ex.weight || 0);
  const initialW = parseFloat(ex.initial_weight !== undefined ? ex.initial_weight : currentW);
  const diff = Math.round((currentW - initialW) * 10) / 10;

  let diffBadge = '';
  if (diff > 0) {
    diffBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">+${diff} kg</span>`;
  } else if (diff < 0) {
    diffBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-black bg-amber-500/20 text-amber-400 border border-amber-500/30">${diff} kg</span>`;
  }

  return `
    <div class="bg-[#0f1626] border border-[#1e2c47] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 transition hover:border-slate-700" id="card-${ex.id}">
      <div class="flex items-start justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <h3 class="font-black text-white text-base">${escapeHtml(ex.name)}</h3>
            ${diffBadge}
          </div>
          <div class="flex items-center gap-2 text-xs text-slate-400 mt-1">
            <span class="px-2 py-0.5 rounded bg-[#172036] font-bold text-slate-300 border border-[#1e2c47]">${ex.sets || 3} séries</span>
            <span>×</span>
            <span class="px-2 py-0.5 rounded bg-[#172036] font-bold text-slate-300 border border-[#1e2c47]">${escapeHtml(String(ex.reps || 10))} reps</span>
          </div>
        </div>

        <button onclick="deleteExercise('${dayKey}', '${ex.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition" title="Supprimer">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>

      <div class="bg-[#172036] border border-[#1e2c47] rounded-xl p-3 flex items-center justify-between">
        <span class="text-xs font-bold text-slate-400 uppercase tracking-wider">Charge de travail</span>

        <div class="flex items-center gap-2">
          <!-- Bouton Moins (-) -->
          <button 
            type="button"
            class="hold-btn w-9 h-9 rounded-xl bg-[#0f1626] border border-[#1e2c47] text-slate-200 font-black text-base flex items-center justify-center hover:bg-slate-800 active:scale-95 transition"
            onmousedown="startWeightHold('${dayKey}', '${ex.id}', -0.5)"
            onmouseup="stopWeightHold()"
            onmouseleave="stopWeightHold()"
            ontouchstart="startWeightHold('${dayKey}', '${ex.id}', -0.5, event)"
            ontouchend="stopWeightHold()"
            ontouchcancel="stopWeightHold()"
            title="Appuyer ou maintenir pour diminuer">
            −
          </button>

          <!-- Affichage Poids -->
          <div class="min-w-[70px] text-center font-mono font-black text-emerald-400 text-lg" id="weight-val-${ex.id}">
            ${currentW} <span class="text-xs text-slate-400 font-sans font-normal">kg</span>
          </div>

          <!-- Bouton Plus (+) -->
          <button 
            type="button"
            class="hold-btn w-9 h-9 rounded-xl bg-[#0f1626] border border-[#1e2c47] text-slate-200 font-black text-base flex items-center justify-center hover:bg-slate-800 active:scale-95 transition"
            onmousedown="startWeightHold('${dayKey}', '${ex.id}', 0.5)"
            onmouseup="stopWeightHold()"
            onmouseleave="stopWeightHold()"
            ontouchstart="startWeightHold('${dayKey}', '${ex.id}', 0.5, event)"
            ontouchend="stopWeightHold()"
            ontouchcancel="stopWeightHold()"
            title="Appuyer ou maintenir pour augmenter">
            +
          </button>
        </div>
      </div>
    </div>
  `;
}

let holdTimeout = null;
let holdInterval = null;
let currentHoldDelta = 0;

function startWeightHold(dayKey, exerciseId, delta, event) {
  if (event && event.cancelable) event.preventDefault();
  stopWeightHold();

  applyWeightChange(dayKey, exerciseId, delta);
  triggerHaptic(12);

  currentHoldDelta = delta;

  holdTimeout = setTimeout(() => {
    let speed = 90;
    holdInterval = setInterval(() => {
      applyWeightChange(dayKey, exerciseId, currentHoldDelta);
      triggerHaptic(8);
    }, speed);
  }, 250);
}

function stopWeightHold() {
  if (holdTimeout) {
    clearTimeout(holdTimeout);
    holdTimeout = null;
  }
  if (holdInterval) {
    clearInterval(holdInterval);
    holdInterval = null;
  }
}

function applyWeightChange(dayKey, exerciseId, delta) {
  const dayData = state.routine[dayKey];
  if (!dayData || !dayData.exercises) return;

  const ex = dayData.exercises.find(e => String(e.id) === String(exerciseId));
  if (!ex) return;

  let currentW = parseFloat(ex.weight || 0);
  let newW = Math.max(0, Math.round((currentW + delta) * 10) / 10);
  if (newW === currentW) return;

  const targetName = ex.name.trim().toLowerCase();

  // SYNCHRONISATION MULTI-JOURS :
  // Met à jour la charge sur TOUS les jours où le même exercice existe !
  for (const d of DAYS_OF_WEEK) {
    const dObj = state.routine[d.key];
    if (dObj && dObj.exercises) {
      for (const e of dObj.exercises) {
        if (e.name.trim().toLowerCase() === targetName) {
          e.weight = newW;
          const valEl = document.getElementById(`weight-val-${e.id}`);
          if (valEl) {
            valEl.innerHTML = `${newW} <span class="text-xs text-slate-400 font-sans font-normal">kg</span>`;
          }
        }
      }
    }
  }

  playTick(delta > 0 ? 550 : 380);

  const cacheKey = state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
  localStorage.setItem(cacheKey, JSON.stringify(state.routine));

  debounceSyncWeight(dayKey, exerciseId, newW);
}

function debounceSyncWeight(dayKey, exerciseId, newWeight) {
  const key = `${dayKey}_${exerciseId}`;
  if (state.syncDebounceTimers[key]) {
    clearTimeout(state.syncDebounceTimers[key]);
  }

  state.syncDebounceTimers[key] = setTimeout(async () => {
    try {
      await fetch(getApiUrl('/api/routine/weight'), {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          day: dayKey,
          exercise_id: exerciseId,
          weight: newWeight,
          email: state.userEmail || null
        })
      });
      fetchProgress();
    } catch (err) {
      console.warn("Échec de synchronisation du poids:", err);
    }
  }, 350);
}

// ==========================================
// 9. LE GRAPHIQUE DE SUIVI DÉDIÉ (Chart.js)
// ==========================================

function getAllRoutineExercises() {
  const list = [];
  const seen = new Set();

  for (const day of DAYS_OF_WEEK) {
    const dData = state.routine[day.key];
    if (dData && dData.exercises) {
      for (const ex of dData.exercises) {
        const norm = ex.name.trim().toLowerCase();
        if (!seen.has(norm)) {
          seen.add(norm);
          list.push({
            name: ex.name.trim(),
            day: day.label,
            dayKey: day.key,
            id: ex.id,
            weight: ex.weight || 0
          });
        }
      }
    }
  }
  return list;
}

function populateChartExerciseDropdown() {
  const select = document.getElementById('chart-exercise-select');
  if (!select) return;

  const exercises = getAllRoutineExercises();

  if (exercises.length === 0) {
    select.innerHTML = `<option value="">Aucun exercice dans votre routine</option>`;
    return;
  }

  select.innerHTML = exercises.map(ex => `
    <option value="${escapeHtml(ex.name)}" ${ex.name === state.selectedChartExercise ? 'selected' : ''}>
      ${escapeHtml(ex.name)} (${ex.day}) — ${ex.weight} kg
    </option>
  `).join('');

  if (!state.selectedChartExercise || !exercises.some(e => e.name === state.selectedChartExercise)) {
    state.selectedChartExercise = exercises[0].name;
    select.value = exercises[0].name;
  }

  loadAndRenderExerciseChart(state.selectedChartExercise);
}

function onExerciseChartSelect(exerciseName) {
  if (!exerciseName) return;
  state.selectedChartExercise = exerciseName;
  loadAndRenderExerciseChart(exerciseName);
  playTick(600);
}

async function loadAndRenderExerciseChart(exerciseName) {
  if (!exerciseName) return;

  try {
    const url = getApiUrl(`/api/progress/history?exercise=${encodeURIComponent(exerciseName)}`);
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) return;

    const data = await res.json();
    renderExerciseChartUI(data);
  } catch (err) {
    console.warn("Erreur chargement graphique:", err);
  }
}

function renderExerciseChartUI(data) {
  const nameEl = document.getElementById('chart-exercise-display-name');
  const badgeDayEl = document.getElementById('chart-exercise-day-badge');
  const diffEl = document.getElementById('chart-stat-diff');
  const currentEl = document.getElementById('chart-stat-current');

  if (nameEl) nameEl.textContent = data.exercise_name || state.selectedChartExercise;
  if (badgeDayEl) badgeDayEl.textContent = data.day || "Séance";
  if (currentEl) currentEl.textContent = `${data.current_weight} kg`;

  if (diffEl) {
    const diff = data.diff;
    if (diff > 0) {
      diffEl.textContent = `+${diff} kg 🔥`;
      diffEl.className = "text-sm font-black text-emerald-400";
    } else if (diff < 0) {
      diffEl.textContent = `${diff} kg`;
      diffEl.className = "text-sm font-black text-amber-400";
    } else {
      diffEl.textContent = `0.0 kg`;
      diffEl.className = "text-sm font-black text-slate-400";
    }
  }

  const canvas = document.getElementById('progress-chart');
  if (!canvas || !window.Chart) return;

  const history = data.history || [];
  const labels = [];
  const weights = [];

  history.forEach((h, idx) => {
    let label = `Pt ${idx + 1}`;
    if (h.recorded_at === "Départ") {
      label = "Départ";
    } else if (h.recorded_at === "Actuel") {
      label = "Actuel";
    } else if (h.recorded_at) {
      try {
        const d = new Date(h.recorded_at);
        label = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
      } catch (_) {
        label = `S${idx + 1}`;
      }
    }
    labels.push(label);
    weights.push(h.weight);
  });

  const minW = Math.max(0, Math.floor(Math.min(...weights) - 5));
  const maxW = Math.ceil(Math.max(...weights) + 5);

  const ctx = canvas.getContext('2d');

  const gradient = ctx.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, 'rgba(16, 185, 129, 0.35)');
  gradient.addColorStop(1, 'rgba(16, 185, 129, 0.0)');

  if (state.chartInstance) {
    state.chartInstance.destroy();
  }

  state.chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [{
        label: 'Charge (kg)',
        data: weights,
        borderColor: '#10b981',
        borderWidth: 3,
        backgroundColor: gradient,
        fill: true,
        tension: 0.35,
        pointBackgroundColor: '#34d399',
        pointBorderColor: '#0f1626',
        pointBorderWidth: 2,
        pointRadius: 6,
        pointHoverRadius: 9,
        pointHoverBackgroundColor: '#10b981',
        pointHoverBorderColor: '#ffffff',
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f1626',
          titleColor: '#34d399',
          bodyColor: '#f8fafc',
          borderColor: '#1e2c47',
          borderWidth: 1,
          padding: 10,
          displayColors: false,
          callbacks: {
            label: (item) => `Charge : ${item.parsed.y} kg`
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: { color: '#94a3b8', font: { weight: 'bold', size: 11 } }
        },
        y: {
          min: minW,
          max: maxW,
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: {
            color: '#94a3b8',
            font: { weight: 'bold', size: 11 },
            callback: (val) => `${val} kg`
          }
        }
      }
    }
  });
}

// ==========================================
// 10. AJOUT MANUEL & PAR TEXTE IA
// ==========================================

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('hidden');
    if (modalId === 'modal-add-manual') {
      const daySelect = document.getElementById('input-manual-day');
      if (daySelect) daySelect.value = state.selectedDay;
      const nameInput = document.getElementById('input-manual-name');
      if (nameInput) nameInput.focus();
    } else if (modalId === 'modal-add-ai') {
      const ta = document.getElementById('ai-text-input');
      if (ta) ta.focus();
    } else if (modalId === 'modal-auth') {
      const emInput = document.getElementById('input-auth-email');
      if (emInput) emInput.focus();
    }
  }
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.classList.add('hidden');
}

function openAddModalForCurrentDay() {
  openModal('modal-add-manual');
}

async function submitManualExercise() {
  const day = document.getElementById('input-manual-day').value;
  const name = document.getElementById('input-manual-name').value.trim();
  const sets = parseInt(document.getElementById('input-manual-sets').value) || 3;
  const reps = document.getElementById('input-manual-reps').value.trim() || "10";
  const weight = parseFloat(document.getElementById('input-manual-weight').value) || 0;

  if (!name) {
    alert("Veuillez entrer le nom de l'exercice.");
    return;
  }

  try {
    const res = await fetch(getApiUrl('/api/routine/exercise'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        day,
        name,
        sets,
        reps,
        weight,
        email: state.userEmail || null
      })
    });

    if (res.ok) {
      const data = await res.json();
      if (!state.routine[day]) {
        state.routine[day] = { title: day.charAt(0).toUpperCase() + day.slice(1), is_rest: false, exercises: [] };
      }
      state.routine[day].is_rest = false;
      state.routine[day].exercises.push(data.exercise);

      const cacheKey = state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
      localStorage.setItem(cacheKey, JSON.stringify(state.routine));

      closeModal('modal-add-manual');
      document.getElementById('input-manual-name').value = '';

      if (day === state.selectedDay) {
        renderDayView();
      } else {
        selectDay(day);
      }
      fetchProgress();
      playTick(700);
    } else {
      const err = await res.json();
      alert(err.detail || "Erreur lors de l'ajout de l'exercice");
    }
  } catch (err) {
    alert("Erreur de communication avec le serveur.");
  }
}

async function submitAIImport() {
  const textInput = document.getElementById('ai-text-input');
  const text = textInput ? textInput.value.trim() : '';

  if (!text) {
    alert("Veuillez coller le texte de votre programme.");
    return;
  }

  const btn = document.getElementById('btn-parse-ai');
  const btnText = document.getElementById('btn-parse-text');
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = "Analyse IA en cours...";

  try {
    const res = await fetch(getApiUrl('/api/ai/parse'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        text,
        email: state.userEmail || null
      })
    });

    if (res.ok) {
      const data = await res.json();
      if (data.routine) {
        state.routine = data.routine;
        const cacheKey = state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
        localStorage.setItem(cacheKey, JSON.stringify(state.routine));
        closeModal('modal-add-ai');
        textInput.value = '';
        renderDayView();
        fetchProgress();
        playTick(800);
      }
    } else {
      const err = await res.json();
      alert(err.detail || "Erreur lors du traitement IA.");
    }
  } catch (err) {
    alert("Erreur réseau lors de l'appel à l'IA.");
  } finally {
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = "Classer avec l'IA";
  }
}

async function deleteExercise(dayKey, exerciseId) {
  if (!confirm("Supprimer cet exercice de la routine ?")) return;

  try {
    const url = getApiUrl(`/api/routine/exercise/${dayKey}/${exerciseId}`);
    const res = await fetch(url, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });

    if (res.ok) {
      if (state.routine[dayKey] && state.routine[dayKey].exercises) {
        state.routine[dayKey].exercises = state.routine[dayKey].exercises.filter(
          ex => String(ex.id) !== String(exerciseId)
        );
        const cacheKey = state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
        localStorage.setItem(cacheKey, JSON.stringify(state.routine));
      }
      renderDayView();
      fetchProgress();
    }
  } catch (err) {
    console.warn("Erreur lors de la suppression:", err);
  }
}

// ==========================================
// 11. RÉCAPITULATIF PROGRESSION
// ==========================================

function renderProgressStats() {
  const container = document.getElementById('progression-summary-container');
  const countEl = document.getElementById('total-exercises-count');
  if (!container) return;

  const records = (state.progressStats && state.progressStats.records) || [];
  if (countEl) countEl.textContent = `${records.length} exercices`;

  if (records.length === 0) {
    container.innerHTML = `
      <p class="text-xs text-slate-400 py-2">
        Ajustez vos charges au fil des séances pour voir votre progression s'afficher ici.
      </p>
    `;
    return;
  }

  const sorted = [...records].sort((a, b) => b.diff - a.diff);

  container.innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
      ${sorted.map(r => {
        let diffColor = 'text-slate-400';
        let diffStr = `${r.diff} kg`;
        if (r.diff > 0) {
          diffColor = 'text-emerald-400 font-black';
          diffStr = `+${r.diff} kg 🔥`;
        } else if (r.diff < 0) {
          diffColor = 'text-amber-400 font-bold';
        }

        return `
          <button onclick="onSelectExerciseFromSummary('${escapeHtml(r.exercise)}')" class="bg-[#172036] hover:bg-slate-800 border border-[#1e2c47] rounded-xl p-2.5 flex items-center justify-between text-xs text-left transition w-full">
            <div class="truncate pr-2">
              <span class="text-[10px] uppercase font-bold text-slate-500">${r.day}</span>
              <p class="font-bold text-white truncate">${escapeHtml(r.exercise)}</p>
            </div>
            <div class="text-right whitespace-nowrap">
              <span class="font-mono font-bold text-white">${r.current_weight} kg</span>
              <p class="text-[10px] ${diffColor}">${diffStr}</p>
            </div>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function onSelectExerciseFromSummary(exerciseName) {
  switchMainTab('suivi');
  const select = document.getElementById('chart-exercise-select');
  if (select) {
    select.value = exerciseName;
  }
  onExerciseChartSelect(exerciseName);
}

// ==========================================
// 12. UTILITAIRES
// ==========================================

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
