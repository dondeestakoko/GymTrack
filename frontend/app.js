/**
 * GymTrack - Core Application Logic (C40 Editorial Edition)
 * 1. Séance du jour selon la routine hebdomadaire (Lundi à Dimanche)
 * 2. Ajout d'exercices manuellement ou par texte (IA Groq)
 * 3. Suivi et ajustement des charges (+/- maintien, saisie directe, synchro multi-jours, sauvegarde garantie)
 * 4. Authentification sécurisée Gmail (mot de passe / token)
 * 5. Onglet dédié "Suivi & Graphique" avec sélection d'exercice et courbe Chart.js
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
  storageMode: 'unknown', // 'postgres' | 'sqlite_local' | 'ephemeral'
  activeTab: 'routine',
  todayKey: getTodayKey(),
  selectedDay: getTodayKey(),
  routine: {},
  progressStats: null,
  selectedChartExercise: '',
  chartInstance: null,
  syncDebounceTimers: {},
  saveBadgeTimeout: null
};

// ==========================================
// 2. CACHE LOCAL & HISTORIQUE LOCAL
// ==========================================

function getRoutineCacheKey() {
  return state.userEmail ? `gymtrack_routine_${state.userEmail}` : 'gymtrack_routine';
}

function getHistoryCacheKey() {
  return state.userEmail ? `gymtrack_history_${state.userEmail}` : 'gymtrack_history';
}

function saveRoutineToLocalCache(routine) {
  try {
    localStorage.setItem(getRoutineCacheKey(), JSON.stringify(routine));
    localStorage.setItem(`${getRoutineCacheKey()}_dirty`, '1');
  } catch (_) {}
}

function loadRoutineFromLocalCache() {
  try {
    const raw = localStorage.getItem(getRoutineCacheKey());
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return null;
}

function appendLocalWeightHistory(exerciseName, weight) {
  try {
    const key = getHistoryCacheKey();
    const map = JSON.parse(localStorage.getItem(key) || '{}');
    const norm = exerciseName.trim().toLowerCase();
    if (!map[norm]) map[norm] = [];
    map[norm].push({
      weight: parseFloat(weight),
      recorded_at: new Date().toISOString()
    });
    // Keep last 60 points per exercise
    if (map[norm].length > 60) map[norm] = map[norm].slice(-60);
    localStorage.setItem(key, JSON.stringify(map));
  } catch (_) {}
}

function getLocalWeightHistory(exerciseName) {
  try {
    const map = JSON.parse(localStorage.getItem(getHistoryCacheKey()) || '{}');
    return map[exerciseName.trim().toLowerCase()] || [];
  } catch (_) {
    return [];
  }
}

function computeLocalProgressStats() {
  let totalExercises = 0;
  let totalTrackedWeight = 0;
  const records = [];

  for (const d of DAYS_OF_WEEK) {
    const dayData = state.routine[d.key];
    if (!dayData || !dayData.exercises) continue;
    for (const ex of dayData.exercises) {
      totalExercises++;
      const w = parseFloat(ex.weight || 0);
      const initW = parseFloat(ex.initial_weight !== undefined ? ex.initial_weight : w);
      const diff = Math.round((w - initW) * 10) / 10;
      totalTrackedWeight += w;
      records.push({
        day: d.label,
        exercise: ex.name,
        current_weight: w,
        initial_weight: initW,
        diff
      });
    }
  }

  return {
    total_exercises: totalExercises,
    total_tracked_weight: Math.round(totalTrackedWeight * 10) / 10,
    records
  };
}

// ==========================================
// 3. RETOUR SONORE & VISUEL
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
    gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.05);
  } catch (_) {}
}

function triggerHaptic(ms = 10) {
  if (navigator.vibrate) {
    try { navigator.vibrate(ms); } catch (_) {}
  }
}

function showSaveStatus(text = 'Enregistré ✓', isError = false) {
  const badge = document.getElementById('save-status-badge');
  if (!badge) return;

  badge.textContent = text;
  badge.classList.remove('hidden', 'bg-[#66D145]', 'bg-[#FF5722]', 'text-white', 'text-black');
  if (isError) {
    badge.classList.add('bg-[#FF5722]', 'text-white');
  } else {
    badge.classList.add('bg-[#66D145]', 'text-black');
  }

  if (state.saveBadgeTimeout) clearTimeout(state.saveBadgeTimeout);
  state.saveBadgeTimeout = setTimeout(() => {
    badge.classList.add('hidden');
  }, 2200);
}

// ==========================================
// 4. INITIALISATION
// ==========================================

document.addEventListener('DOMContentLoaded', async () => {
  renderDateHeader();
  renderWeekPills();
  updateAuthUI();

  // 1. Afficher le cache local instantanément
  const cached = loadRoutineFromLocalCache();
  if (cached) {
    state.routine = cached;
    state.progressStats = computeLocalProgressStats();
    renderDayView();
    renderProgressStats();
  }

  // 2. Vérifier le mode de stockage serveur (/api/health)
  await checkServerHealth();

  // 3. Synchroniser avec le serveur sans jamais écraser des poids locaux en mode éphémère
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

async function checkServerHealth() {
  const pill = document.getElementById('storage-status-pill');
  const warn = document.getElementById('ephemeral-db-warning');
  try {
    const res = await fetch('/api/health');
    if (res.ok) {
      const data = await res.json();
      state.storageMode = data.storage_mode || 'sqlite_local';

      if (pill) {
        if (state.storageMode === 'postgres') {
          pill.textContent = 'Cloud DB ✓';
          pill.className = 'px-2.5 py-1 bg-[#66D145] border-2 border-black font-display text-[10px] font-bold uppercase tracking-wider text-black';
        } else if (state.storageMode === 'ephemeral') {
          pill.textContent = 'Sauvegarde locale ✓';
          pill.className = 'px-2.5 py-1 bg-[#FFD600] border-2 border-black font-display text-[10px] font-bold uppercase tracking-wider text-black';
        } else {
          pill.textContent = 'SQLite DB ✓';
          pill.className = 'px-2.5 py-1 bg-white border-2 border-black font-display text-[10px] font-bold uppercase tracking-wider text-black';
        }
      }

      if (warn) {
        if (state.storageMode === 'ephemeral') {
          warn.classList.remove('hidden');
        } else {
          warn.classList.add('hidden');
        }
      }
    }
  } catch (_) {
    state.storageMode = 'offline';
    if (pill) pill.textContent = 'Mode hors-ligne';
  }
}

// ==========================================
// 5. API & AUTH HEADERS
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
  const localCached = loadRoutineFromLocalCache();
  const isLocalDirty = localStorage.getItem(`${getRoutineCacheKey()}_dirty`) === '1';

  // Si Vercel tourne en mode /tmp éphémère et que l'utilisateur a déjà sauvegardé des poids localement,
  // ne JAMAIS écraser ses données avec le DEFAULT_ROUTINE réinitialisé du conteneur !
  if (state.storageMode === 'ephemeral' && localCached && isLocalDirty) {
    state.routine = localCached;
    renderDayView();
    // Pousser les données locales vers l'instance active pour les endpoints stats/IA
    fetch(getApiUrl('/api/routine'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(state.routine)
    }).catch(() => {});
    if (state.activeTab === 'suivi') populateChartExerciseDropdown();
    return;
  }

  try {
    const res = await fetch(getApiUrl('/api/routine'), {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      state.routine = await res.json();
      localStorage.setItem(getRoutineCacheKey(), JSON.stringify(state.routine));
      renderDayView();
      if (state.activeTab === 'suivi') {
        populateChartExerciseDropdown();
      }
    } else if (res.status === 401) {
      console.warn('Session expirée ou authentification requise.');
    }
  } catch (err) {
    console.warn('Mode hors-ligne ou erreur API routine:', err);
  }
}

async function fetchProgress() {
  // Calcul instantané local d'abord
  state.progressStats = computeLocalProgressStats();
  renderProgressStats();

  if (state.storageMode === 'ephemeral') {
    if (state.activeTab === 'suivi' && state.selectedChartExercise) {
      loadAndRenderExerciseChart(state.selectedChartExercise);
    }
    return;
  }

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
    console.warn('Erreur chargement progression:', err);
  }
}

// ==========================================
// 6. GESTION DES ONGLETS (Séance vs Suivi)
// ==========================================

function switchMainTab(tab) {
  state.activeTab = tab;
  const viewRoutine = document.getElementById('view-routine');
  const viewSuivi = document.getElementById('view-suivi');

  // Desktop nav tabs
  const navRoutine = document.getElementById('nav-tab-routine');
  const navSuivi = document.getElementById('nav-tab-suivi');
  // Mobile nav tabs
  const mobRoutine = document.getElementById('mob-tab-routine');
  const mobSuivi = document.getElementById('mob-tab-suivi');

  if (tab === 'routine') {
    if (viewRoutine) viewRoutine.classList.remove('hidden');
    if (viewSuivi) viewSuivi.classList.add('hidden');

    if (navRoutine) navRoutine.className = 'font-display text-xs font-bold uppercase tracking-wider pb-1 border-b-2 border-black text-black transition';
    if (navSuivi) navSuivi.className = 'font-display text-xs font-bold uppercase tracking-wider pb-1 border-b-2 border-transparent text-neutral-600 hover:text-black transition';

    if (mobRoutine) mobRoutine.className = 'py-2.5 px-3 border-r-2 border-black font-display text-xs font-bold uppercase tracking-wider bg-black text-white flex items-center justify-center gap-1.5';
    if (mobSuivi) mobSuivi.className = 'py-2.5 px-3 font-display text-xs font-bold uppercase tracking-wider bg-white text-black flex items-center justify-center gap-1.5';

    renderDayView();
  } else {
    if (viewRoutine) viewRoutine.classList.add('hidden');
    if (viewSuivi) viewSuivi.classList.remove('hidden');

    if (navSuivi) navSuivi.className = 'font-display text-xs font-bold uppercase tracking-wider pb-1 border-b-2 border-black text-black transition';
    if (navRoutine) navRoutine.className = 'font-display text-xs font-bold uppercase tracking-wider pb-1 border-b-2 border-transparent text-neutral-600 hover:text-black transition';

    if (mobSuivi) mobSuivi.className = 'py-2.5 px-3 font-display text-xs font-bold uppercase tracking-wider bg-black text-white flex items-center justify-center gap-1.5';
    if (mobRoutine) mobRoutine.className = 'py-2.5 px-3 border-r-2 border-black font-display text-xs font-bold uppercase tracking-wider bg-white text-black flex items-center justify-center gap-1.5';

    populateChartExerciseDropdown();
  }

  playTick(500);
  if (window.lucide) lucide.createIcons();
}

// ==========================================
// 7. AUTHENTIFICATION SÉCURISÉE (GMAIL & MDP)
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
      headerBtn.className = 'px-4 sm:px-6 py-3 flex items-center gap-2 bg-[#00B8F0] hover:bg-black hover:text-white transition font-display text-xs font-bold uppercase tracking-wider';
    }
    if (connectedView) connectedView.classList.remove('hidden');
    if (disconnectedView) disconnectedView.classList.add('hidden');
    if (connectedEmail) connectedEmail.textContent = state.userEmail;
    if (connectedAvatar) connectedAvatar.textContent = state.userEmail.charAt(0).toUpperCase();
  } else {
    if (headerLabel) headerLabel.textContent = 'Compte';
    if (headerBtn) {
      headerBtn.className = 'px-4 sm:px-6 py-3 flex items-center gap-2 hover:bg-black hover:text-white transition font-display text-xs font-bold uppercase tracking-wider';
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
    alert('Veuillez entrer une adresse email valide.');
    return;
  }
  if (!password) {
    alert('Veuillez saisir votre mot de passe ou code secret.');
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
      showSaveStatus('Connecté ✓');
      playTick(700);
    } else {
      const err = await res.json();
      alert(err.detail || 'Identifiants incorrects.');
    }
  } catch (err) {
    alert('Erreur de communication avec le serveur.');
  }
}

async function registerUser() {
  const emailInput = document.getElementById('input-auth-email');
  const pwInput = document.getElementById('input-auth-password');
  const email = emailInput ? emailInput.value.trim().toLowerCase() : '';
  const password = pwInput ? pwInput.value.trim() : '';

  if (!email || !email.includes('@')) {
    alert('Veuillez entrer une adresse email valide.');
    return;
  }
  if (password.length < 4) {
    alert('Votre mot de passe doit comporter au moins 4 caractères.');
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

      if (Object.keys(state.routine).length > 0) {
        await fetch(getApiUrl('/api/routine'), {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(state.routine)
        });
      }

      await fetchRoutine();
      await fetchProgress();
      showSaveStatus('Compte créé ✓');
      playTick(800);
    } else {
      const err = await res.json();
      alert(err.detail || 'Erreur lors de la création du compte.');
    }
  } catch (err) {
    alert('Erreur réseau.');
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
// 8. SÉLECTEUR DU JOUR (Lundi -> Dimanche)
// ==========================================

function renderWeekPills() {
  const container = document.getElementById('week-pills-bar');
  if (!container) return;

  container.innerHTML = DAYS_OF_WEEK.map(d => {
    const isSelected = d.key === state.selectedDay;
    const isToday = d.key === state.todayKey;

    let classes = 'relative flex flex-col items-center justify-center py-2.5 px-1 border-2 border-black font-display font-bold uppercase transition text-xs ';
    if (isSelected) {
      classes += 'bg-black text-white';
    } else {
      classes += 'bg-white text-black hover:bg-[#00B8F0]';
    }

    return `
      <button onclick="selectDay('${d.key}')" class="${classes}">
        ${isToday ? '<span class="absolute -top-2.5 px-1.5 py-0.5 text-[8px] font-extrabold bg-[#FFD600] text-black border border-black tracking-wider">AUJ</span>' : ''}
        <span class="text-[11px] tracking-wider">${d.short}</span>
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
    notes: '',
    exercises: []
  };

  const badgeEl = document.getElementById('active-day-badge');
  if (badgeEl) {
    if (dayKey === state.todayKey) {
      badgeEl.textContent = "AUJOURD'HUI";
      badgeEl.className = 'inline-block px-2.5 py-0.5 bg-black text-white font-display text-[10px] font-bold uppercase tracking-widest';
    } else {
      const dObj = DAYS_OF_WEEK.find(d => d.key === dayKey);
      badgeEl.textContent = dObj ? dObj.label.toUpperCase() : dayKey.toUpperCase();
      badgeEl.className = 'inline-block px-2.5 py-0.5 bg-white text-black border-2 border-black font-display text-[10px] font-bold uppercase tracking-widest';
    }
  }

  const titleEl = document.getElementById('selected-day-title');
  if (titleEl) titleEl.textContent = dayData.title || dayKey.toUpperCase();

  const notesEl = document.getElementById('selected-day-notes');
  if (notesEl) {
    notesEl.textContent = dayData.notes || (dayData.is_rest ? 'Jour de récupération et régénération.' : "Séance d'entraînement du jour.");
  }

  const container = document.getElementById('exercises-list-container');
  if (!container) return;

  const exercises = dayData.exercises || [];

  if (dayData.is_rest && exercises.length === 0) {
    container.innerHTML = `
      <div class="md:col-span-2 bg-white border-2 border-black p-8 text-center space-y-3 c40-shadow">
        <div class="inline-block px-3 py-1 bg-[#FFD600] border-2 border-black font-display text-xs font-extrabold uppercase tracking-widest">
          RÉCUPÉRATION
        </div>
        <h3 class="font-display text-2xl font-extrabold text-black">Jour de Repos &amp; Jeûne</h3>
        <p class="text-sm text-neutral-700 max-w-md mx-auto">
          ${escapeHtml(dayData.notes || "Pas de musculation aujourd'hui. Laissez vos muscles se reconstruire et hydratez-vous bien.")}
        </p>
        <div class="pt-2">
          <button onclick="openAddModalForCurrentDay()" class="c40-btn-cyan px-4 py-2 text-xs">
            + Ajouter un exercice malgré tout
          </button>
        </div>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  if (exercises.length === 0) {
    container.innerHTML = `
      <div class="md:col-span-2 bg-white border-2 border-dashed border-black p-8 text-center space-y-3">
        <p class="text-sm font-medium text-neutral-700">Aucun exercice programmé pour ce jour.</p>
        <button onclick="openAddModalForCurrentDay()" class="c40-btn-cyan px-4 py-2 text-xs">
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
// 9. SUIVI DU POIDS (MAINTIEN + SAISIE DIRECTE)
// ==========================================

function renderExerciseCard(ex, dayKey) {
  const currentW = parseFloat(ex.weight || 0);
  const initialW = parseFloat(ex.initial_weight !== undefined ? ex.initial_weight : currentW);
  const diff = Math.round((currentW - initialW) * 10) / 10;

  let diffBadge = '';
  if (diff > 0) {
    diffBadge = `<span id="diff-badge-${ex.id}" class="px-2 py-0.5 text-[10px] font-display font-extrabold uppercase bg-[#66D145] text-black border border-black">+${diff} kg</span>`;
  } else if (diff < 0) {
    diffBadge = `<span id="diff-badge-${ex.id}" class="px-2 py-0.5 text-[10px] font-display font-extrabold uppercase bg-[#FFD600] text-black border border-black">${diff} kg</span>`;
  } else {
    diffBadge = `<span id="diff-badge-${ex.id}" class="hidden"></span>`;
  }

  return `
    <div class="c40-card flex flex-col justify-between" id="card-${ex.id}">
      <!-- Card Header -->
      <div class="p-4 sm:p-5 flex items-start justify-between gap-3">
        <div class="space-y-2 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="font-display font-extrabold text-black text-base sm:text-lg leading-snug">${escapeHtml(ex.name)}</h3>
            ${diffBadge}
          </div>
          <div class="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider">
            <span class="px-2 py-0.5 bg-[#F5F5F5] border border-black text-black">${ex.sets || 3} séries</span>
            <span class="text-black">×</span>
            <span class="px-2 py-0.5 bg-[#F5F5F5] border border-black text-black">${escapeHtml(String(ex.reps || 10))} reps</span>
          </div>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          <button onclick="openEditExerciseModal('${dayKey}', '${ex.id}')" class="w-8 h-8 border-2 border-black bg-white hover:bg-[#FFD600] text-black flex items-center justify-center transition" title="Modifier l'exercice">
            <i data-lucide="pencil" class="w-4 h-4"></i>
          </button>
          <button onclick="deleteExercise('${dayKey}', '${ex.id}')" class="w-8 h-8 border-2 border-black bg-white hover:bg-[#FF5722] hover:text-white flex items-center justify-center transition" title="Supprimer">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </div>
      </div>

      <!-- Weight Control Footer -->
      <div class="border-t-2 border-black bg-[#F5F5F5] px-4 py-3 flex items-center justify-between gap-2">
        <span class="font-display text-[11px] font-extrabold uppercase tracking-wider text-black">Charge (kg)</span>

        <div class="flex items-stretch">
          <!-- Bouton Moins (-) -->
          <button
            type="button"
            class="hold-btn w-10 h-10 bg-white border-2 border-black text-black font-display font-extrabold text-lg flex items-center justify-center hover:bg-black hover:text-white"
            onmousedown="startWeightHold('${dayKey}', '${ex.id}', -0.5)"
            onmouseup="stopWeightHold()"
            onmouseleave="stopWeightHold()"
            ontouchstart="startWeightHold('${dayKey}', '${ex.id}', -0.5, event)"
            ontouchend="stopWeightHold()"
            ontouchcancel="stopWeightHold()"
            title="Appuyer ou maintenir pour diminuer">
            −
          </button>

          <!-- Saisie directe du poids -->
          <div class="flex items-center justify-center bg-white border-y-2 border-black px-2 min-w-[78px]">
            <input
              type="number"
              step="0.5"
              min="0"
              id="weight-input-${ex.id}"
              value="${currentW}"
              onchange="onDirectWeightInput('${dayKey}', '${ex.id}', this.value)"
              class="w-14 text-center font-display font-extrabold text-black text-base bg-transparent outline-none"
              aria-label="Poids en kg"
            />
            <span class="font-display text-[11px] font-bold text-neutral-600 ml-0.5">kg</span>
          </div>

          <!-- Bouton Plus (+) -->
          <button
            type="button"
            class="hold-btn w-10 h-10 bg-[#00B8F0] border-2 border-black text-black font-display font-extrabold text-lg flex items-center justify-center hover:bg-black hover:text-white"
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
    holdInterval = setInterval(() => {
      applyWeightChange(dayKey, exerciseId, currentHoldDelta);
      triggerHaptic(8);
    }, 90);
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

function onDirectWeightInput(dayKey, exerciseId, rawValue) {
  const parsed = parseFloat(rawValue);
  if (isNaN(parsed) || parsed < 0) return;
  const rounded = Math.round(parsed * 10) / 10;
  setExerciseWeight(dayKey, exerciseId, rounded);
}

function applyWeightChange(dayKey, exerciseId, delta) {
  const dayData = state.routine[dayKey];
  if (!dayData || !dayData.exercises) return;

  const ex = dayData.exercises.find(e => String(e.id) === String(exerciseId));
  if (!ex) return;

  const currentW = parseFloat(ex.weight || 0);
  const newW = Math.max(0, Math.round((currentW + delta) * 10) / 10);
  if (newW === currentW) return;

  playTick(delta > 0 ? 550 : 380);
  setExerciseWeight(dayKey, exerciseId, newW);
}

function setExerciseWeight(dayKey, exerciseId, newW) {
  const dayData = state.routine[dayKey];
  if (!dayData || !dayData.exercises) return;

  const ex = dayData.exercises.find(e => String(e.id) === String(exerciseId));
  if (!ex) return;

  const targetName = ex.name.trim().toLowerCase();

  // SYNCHRONISATION MULTI-JOURS
  for (const d of DAYS_OF_WEEK) {
    const dObj = state.routine[d.key];
    if (dObj && dObj.exercises) {
      for (const e of dObj.exercises) {
        if (e.name.trim().toLowerCase() === targetName) {
          if (e.initial_weight === undefined) e.initial_weight = e.weight || 0;
          e.weight = newW;

          const inputEl = document.getElementById(`weight-input-${e.id}`);
          if (inputEl && document.activeElement !== inputEl) {
            inputEl.value = newW;
          }

          const diff = Math.round((newW - parseFloat(e.initial_weight || 0)) * 10) / 10;
          const badgeEl = document.getElementById(`diff-badge-${e.id}`);
          if (badgeEl) {
            if (diff > 0) {
              badgeEl.textContent = `+${diff} kg`;
              badgeEl.className = 'px-2 py-0.5 text-[10px] font-display font-extrabold uppercase bg-[#66D145] text-black border border-black';
            } else if (diff < 0) {
              badgeEl.textContent = `${diff} kg`;
              badgeEl.className = 'px-2 py-0.5 text-[10px] font-display font-extrabold uppercase bg-[#FFD600] text-black border border-black';
            } else {
              badgeEl.className = 'hidden';
            }
          }
        }
      }
    }
  }

  // 1. Sauvegarde immédiate en cache local
  saveRoutineToLocalCache(state.routine);
  state.progressStats = computeLocalProgressStats();

  // 2. Synchronisation debounced vers la base de données
  debounceSyncWeight(dayKey, exerciseId, ex.name, newW);
}

function debounceSyncWeight(dayKey, exerciseId, exerciseName, newWeight) {
  const key = `${dayKey}_${exerciseId}`;
  if (state.syncDebounceTimers[key]) {
    clearTimeout(state.syncDebounceTimers[key]);
  }

  state.syncDebounceTimers[key] = setTimeout(async () => {
    appendLocalWeightHistory(exerciseName, newWeight);

    try {
      const res = await fetch(getApiUrl('/api/routine/weight'), {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          day: dayKey,
          exercise_id: exerciseId,
          exercise_name: exerciseName,
          weight: newWeight,
          email: state.userEmail || null
        })
      });

      if (res.ok) {
        showSaveStatus('Enregistré ✓');
        fetchProgress();
      } else if (res.status === 404) {
        // Instance serveur fraîche : pousser toute la routine puis réessayer
        const pushRes = await fetch(getApiUrl('/api/routine'), {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(state.routine)
        });
        if (pushRes.ok) {
          showSaveStatus('Enregistré ✓');
        } else {
          showSaveStatus('Sauvé en local ✓');
        }
      } else {
        showSaveStatus('Sauvé en local ✓');
      }
    } catch (err) {
      console.warn('Synchronisation réseau impossible, sauvegardé en local:', err);
      showSaveStatus('Sauvé en local ✓');
    }
  }, 350);
}

// ==========================================
// 10. LE GRAPHIQUE DE SUIVI (C40 Chart.js)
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
            weight: ex.weight || 0,
            initial_weight: ex.initial_weight !== undefined ? ex.initial_weight : (ex.weight || 0)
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

  const allEx = getAllRoutineExercises();
  const localEx = allEx.find(e => e.name.toLowerCase() === exerciseName.toLowerCase());
  const localHist = getLocalWeightHistory(exerciseName);

  // Construire un fallback local fiable
  const fallbackData = {
    exercise_name: localEx ? localEx.name : exerciseName,
    day: localEx ? localEx.day : 'Séance',
    initial_weight: localEx ? parseFloat(localEx.initial_weight || 0) : 0,
    current_weight: localEx ? parseFloat(localEx.weight || 0) : 0,
    diff: localEx ? Math.round((parseFloat(localEx.weight || 0) - parseFloat(localEx.initial_weight || 0)) * 10) / 10 : 0,
    history: localHist.length > 0
      ? localHist
      : [{ weight: localEx ? parseFloat(localEx.weight || 0) : 0, recorded_at: 'Actuel' }]
  };

  if (state.storageMode === 'ephemeral' || state.storageMode === 'offline') {
    renderExerciseChartUI(fallbackData);
    return;
  }

  try {
    const url = getApiUrl(`/api/progress/history?exercise=${encodeURIComponent(exerciseName)}`);
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (res.ok) {
      const data = await res.json();
      // Si l'historique local a plus de points (mode hybride), les fusionner
      if ((!data.history || data.history.length <= 1) && localHist.length > 1) {
        data.history = localHist;
      }
      renderExerciseChartUI(data);
    } else {
      renderExerciseChartUI(fallbackData);
    }
  } catch (err) {
    renderExerciseChartUI(fallbackData);
  }
}

function renderExerciseChartUI(data) {
  const nameEl = document.getElementById('chart-exercise-display-name');
  const badgeDayEl = document.getElementById('chart-exercise-day-badge');
  const diffEl = document.getElementById('chart-stat-diff');
  const currentEl = document.getElementById('chart-stat-current');

  if (nameEl) nameEl.textContent = data.exercise_name || state.selectedChartExercise;
  if (badgeDayEl) badgeDayEl.textContent = (data.day || 'Séance').toUpperCase();
  if (currentEl) currentEl.textContent = `${data.current_weight} kg`;

  if (diffEl) {
    const diff = data.diff;
    if (diff > 0) {
      diffEl.textContent = `+${diff} kg`;
      diffEl.className = 'font-display text-base font-extrabold text-[#16a34a]';
    } else if (diff < 0) {
      diffEl.textContent = `${diff} kg`;
      diffEl.className = 'font-display text-base font-extrabold text-[#FF5722]';
    } else {
      diffEl.textContent = '0.0 kg';
      diffEl.className = 'font-display text-base font-extrabold text-black';
    }
  }

  const canvas = document.getElementById('progress-chart');
  if (!canvas || !window.Chart) return;

  const history = data.history || [];
  const labels = [];
  const weights = [];

  history.forEach((h, idx) => {
    let label = `S${idx + 1}`;
    if (h.recorded_at === 'Départ') {
      label = 'Départ';
    } else if (h.recorded_at === 'Actuel') {
      label = 'Actuel';
    } else if (h.recorded_at) {
      try {
        const d = new Date(h.recorded_at);
        label = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
      } catch (_) {}
    }
    labels.push(label);
    weights.push(h.weight);
  });

  const minW = Math.max(0, Math.floor(Math.min(...weights) - 5));
  const maxW = Math.ceil(Math.max(...weights) + 5);

  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, 'rgba(0, 184, 240, 0.40)');
  gradient.addColorStop(1, 'rgba(0, 184, 240, 0.02)');

  if (state.chartInstance) {
    state.chartInstance.destroy();
  }

  state.chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Charge (kg)',
        data: weights,
        borderColor: '#000000',
        borderWidth: 3,
        backgroundColor: gradient,
        fill: true,
        tension: 0.25,
        pointBackgroundColor: '#00B8F0',
        pointBorderColor: '#000000',
        pointBorderWidth: 2,
        pointRadius: 6,
        pointHoverRadius: 9,
        pointHoverBackgroundColor: '#FFD600',
        pointHoverBorderColor: '#000000',
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#000000',
          titleColor: '#00B8F0',
          bodyColor: '#ffffff',
          borderColor: '#000000',
          borderWidth: 2,
          cornerRadius: 0,
          padding: 10,
          displayColors: false,
          callbacks: {
            label: (item) => `Charge : ${item.parsed.y} kg`
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(0, 0, 0, 0.08)' },
          border: { color: '#000000', width: 2 },
          ticks: { color: '#000000', font: { family: 'Space Grotesk', weight: '700', size: 11 } }
        },
        y: {
          min: minW,
          max: maxW,
          grid: { color: 'rgba(0, 0, 0, 0.08)' },
          border: { color: '#000000', width: 2 },
          ticks: {
            color: '#000000',
            font: { family: 'Space Grotesk', weight: '700', size: 11 },
            callback: (val) => `${val} kg`
          }
        }
      }
    }
  });
}

// ==========================================
// 11. AJOUT MANUEL & PAR TEXTE IA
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
  const reps = document.getElementById('input-manual-reps').value.trim() || '10';
  const weight = parseFloat(document.getElementById('input-manual-weight').value) || 0;

  if (!name) {
    alert("Veuillez entrer le nom de l'exercice.");
    return;
  }

  const localFallbackEx = {
    id: `${day.slice(0, 3)}_${Date.now().toString(36)}`,
    name,
    sets,
    reps,
    weight,
    initial_weight: weight
  };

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

    const exToAdd = res.ok ? (await res.json()).exercise : localFallbackEx;

    if (!state.routine[day]) {
      state.routine[day] = { title: day.charAt(0).toUpperCase() + day.slice(1), is_rest: false, exercises: [] };
    }
    state.routine[day].is_rest = false;
    state.routine[day].exercises.push(exToAdd);
    saveRoutineToLocalCache(state.routine);

    closeModal('modal-add-manual');
    document.getElementById('input-manual-name').value = '';

    if (day === state.selectedDay) {
      renderDayView();
    } else {
      selectDay(day);
    }
    fetchProgress();
    showSaveStatus('Exercice ajouté ✓');
    playTick(700);
  } catch (err) {
    if (!state.routine[day]) {
      state.routine[day] = { title: day.charAt(0).toUpperCase() + day.slice(1), is_rest: false, exercises: [] };
    }
    state.routine[day].is_rest = false;
    state.routine[day].exercises.push(localFallbackEx);
    saveRoutineToLocalCache(state.routine);
    closeModal('modal-add-manual');
    renderDayView();
    showSaveStatus('Ajouté en local ✓');
  }
}

async function submitAIImport() {
  const textInput = document.getElementById('ai-text-input');
  const text = textInput ? textInput.value.trim() : '';

  if (!text) {
    alert('Veuillez coller le texte de votre programme.');
    return;
  }

  const btn = document.getElementById('btn-parse-ai');
  const btnText = document.getElementById('btn-parse-text');
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = 'Analyse IA en cours...';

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
        saveRoutineToLocalCache(state.routine);
        closeModal('modal-add-ai');
        textInput.value = '';
        renderDayView();
        fetchProgress();
        showSaveStatus('Programme importé ✓');
        playTick(800);
      }
    } else {
      const err = await res.json();
      alert(err.detail || 'Erreur lors du traitement IA.');
    }
  } catch (err) {
    alert("Erreur réseau lors de l'appel à l'IA.");
  } finally {
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = "Classer avec l'IA";
  }
}

function openEditExerciseModal(dayKey, exerciseId) {
  const dayData = state.routine[dayKey];
  if (!dayData || !dayData.exercises) return;

  const ex = dayData.exercises.find(e => String(e.id) === String(exerciseId));
  if (!ex) return;

  document.getElementById('edit-ex-id').value = ex.id;
  document.getElementById('edit-ex-orig-day').value = dayKey;
  document.getElementById('edit-ex-day').value = dayKey;
  document.getElementById('edit-ex-name').value = ex.name || '';
  document.getElementById('edit-ex-sets').value = ex.sets || 3;
  document.getElementById('edit-ex-reps').value = ex.reps || '10';
  document.getElementById('edit-ex-weight').value = ex.weight !== undefined ? ex.weight : 0;

  openModal('modal-edit-exercise');
  const nameInput = document.getElementById('edit-ex-name');
  if (nameInput) nameInput.focus();
  if (window.lucide) lucide.createIcons();
}

async function submitEditExercise() {
  const exerciseId = document.getElementById('edit-ex-id').value;
  const origDay = document.getElementById('edit-ex-orig-day').value;
  const newDay = document.getElementById('edit-ex-day').value;
  const name = document.getElementById('edit-ex-name').value.trim();
  const sets = parseInt(document.getElementById('edit-ex-sets').value) || 3;
  const reps = document.getElementById('edit-ex-reps').value.trim() || '10';
  const weightVal = parseFloat(document.getElementById('edit-ex-weight').value);
  const weight = isNaN(weightVal) || weightVal < 0 ? 0 : Math.round(weightVal * 10) / 10;

  if (!name) {
    alert("Veuillez entrer le nom de l'exercice.");
    return;
  }

  // 1. Mise à jour locale immédiate
  const origDayData = state.routine[origDay];
  let exFound = null;
  let exIdx = -1;
  if (origDayData && origDayData.exercises) {
    exIdx = origDayData.exercises.findIndex(e => String(e.id) === String(exerciseId));
    if (exIdx !== -1) exFound = origDayData.exercises[exIdx];
  }

  if (exFound) {
    const oldWeight = parseFloat(exFound.weight || 0);
    exFound.name = name;
    exFound.sets = sets;
    exFound.reps = reps;
    if (exFound.initial_weight === undefined) exFound.initial_weight = oldWeight;
    exFound.weight = weight;

    if (newDay !== origDay) {
      origDayData.exercises.splice(exIdx, 1);
      if (!state.routine[newDay]) {
        state.routine[newDay] = { title: newDay.charAt(0).toUpperCase() + newDay.slice(1), is_rest: false, notes: '', exercises: [] };
      }
      state.routine[newDay].is_rest = false;
      state.routine[newDay].exercises.push(exFound);
    }

    if (weight !== oldWeight) {
      const normName = name.toLowerCase();
      for (const d of DAYS_OF_WEEK) {
        const dObj = state.routine[d.key];
        if (dObj && dObj.exercises) {
          for (const e of dObj.exercises) {
            if (e.name.trim().toLowerCase() === normName) e.weight = weight;
          }
        }
      }
      appendLocalWeightHistory(name, weight);
    }

    saveRoutineToLocalCache(state.routine);
  }

  closeModal('modal-edit-exercise');

  if (newDay !== state.selectedDay) {
    selectDay(newDay);
  } else {
    renderDayView();
  }
  playTick(700);

  // 2. Synchronisation vers le backend
  try {
    const res = await fetch(getApiUrl('/api/routine/exercise'), {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        day: origDay,
        exercise_id: exerciseId,
        name,
        sets,
        reps,
        weight,
        new_day: newDay,
        email: state.userEmail || null
      })
    });

    if (res.ok) {
      showSaveStatus('Modifié ✓');
      fetchProgress();
    } else if (res.status === 404) {
      await fetch(getApiUrl('/api/routine'), {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(state.routine)
      });
      showSaveStatus('Modifié ✓');
    } else {
      showSaveStatus('Modifié en local ✓');
    }
  } catch (err) {
    console.warn('Erreur réseau lors de la modification:', err);
    showSaveStatus('Modifié en local ✓');
  }
}

async function deleteExercise(dayKey, exerciseId) {
  if (!confirm('Supprimer cet exercice de la routine ?')) return;

  if (state.routine[dayKey] && state.routine[dayKey].exercises) {
    state.routine[dayKey].exercises = state.routine[dayKey].exercises.filter(
      ex => String(ex.id) !== String(exerciseId)
    );
    saveRoutineToLocalCache(state.routine);
  }
  renderDayView();
  showSaveStatus('Supprimé ✓');

  try {
    const url = getApiUrl(`/api/routine/exercise/${dayKey}/${exerciseId}`);
    await fetch(url, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    fetchProgress();
  } catch (err) {
    console.warn('Erreur lors de la suppression serveur:', err);
  }
}

// ==========================================
// 12. RÉCAPITULATIF PROGRESSION
// ==========================================

function renderProgressStats() {
  const container = document.getElementById('progression-summary-container');
  const countEl = document.getElementById('total-exercises-count');
  if (!container) return;

  const records = (state.progressStats && state.progressStats.records) || [];
  if (countEl) countEl.textContent = `${records.length} exercices`;

  if (records.length === 0) {
    container.innerHTML = `
      <p class="text-xs text-neutral-600 py-2">
        Ajustez vos charges au fil des séances pour voir votre progression s'afficher ici.
      </p>
    `;
    return;
  }

  const sorted = [...records].sort((a, b) => b.diff - a.diff);

  container.innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
      ${sorted.map(r => {
        let diffBadge = `<span class="text-[11px] font-display font-bold text-neutral-600">0 kg</span>`;
        if (r.diff > 0) {
          diffBadge = `<span class="px-1.5 py-0.5 text-[10px] font-display font-extrabold bg-[#66D145] text-black border border-black">+${r.diff} kg</span>`;
        } else if (r.diff < 0) {
          diffBadge = `<span class="px-1.5 py-0.5 text-[10px] font-display font-extrabold bg-[#FFD600] text-black border border-black">${r.diff} kg</span>`;
        }

        return `
          <button onclick="onSelectExerciseFromSummary('${escapeHtml(r.exercise)}')" class="bg-white hover:bg-[#00B8F0] border-2 border-black p-3 flex items-center justify-between text-xs text-left transition w-full">
            <div class="truncate pr-2">
              <span class="font-display text-[10px] uppercase font-bold text-neutral-600 block">${r.day}</span>
              <p class="font-display font-extrabold text-black truncate text-sm">${escapeHtml(r.exercise)}</p>
            </div>
            <div class="text-right whitespace-nowrap flex flex-col items-end gap-1">
              <span class="font-display font-extrabold text-black text-sm">${r.current_weight} kg</span>
              ${diffBadge}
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
// 13. UTILITAIRES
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
