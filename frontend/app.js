/**
 * GymTrack - Core Application Logic (Online DB + C40 Editorial Edition)
 * 1. Séance du jour selon la routine hebdomadaire (Lundi à Dimanche)
 * 2. Ajout, modification & suppression d'exercices (manuel, texte IA, ou générateur IA)
 * 3. Suivi et ajustement des charges (+/- maintien, saisie directe, synchro multi-jours)
 * 4. Authentification sécurisée Gmail — données 100% sauvegardées en ligne (Neon Postgres)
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
  storageMode: 'unknown',
  activeTab: 'routine',
  todayKey: getTodayKey(),
  selectedDay: getTodayKey(),
  routine: {},
  progressStats: null,
  selectedChartExercise: '',
  chartInstance: null,
  syncDebounceTimers: {},
  saveBadgeTimeout: null,
  isGeneratingAI: false,
  water: { glasses: 0, goal_glasses: 10, date: '' },
  waterDebounceTimer: null,
  pendingSharedRoutine: null
};

// Nettoyer les anciens caches locaux de routine/historique (les données vivent uniquement sur la DB en ligne)
function purgeLegacyLocalWorkoutCache() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('gymtrack_routine') || k.startsWith('gymtrack_history'))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch (_) {}
}

// ==========================================
// 2. RETOUR SONORE & VISUEL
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

function showSaveStatus(text = 'Enregistré en ligne ✓', isError = false) {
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
  }, 2400);
}

// ==========================================
// 3. INITIALISATION
// ==========================================

document.addEventListener('DOMContentLoaded', async () => {
  purgeLegacyLocalWorkoutCache();
  renderDateHeader();
  renderWeekPills();
  updateAuthUI();

  await checkServerHealth();
  await fetchRoutine();
  await fetchProgress();
  await fetchWater();
  await checkSharedLinkInUrl();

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
          pill.textContent = 'DB Temporaire';
          pill.className = 'px-2.5 py-1 bg-[#FFD600] border-2 border-black font-display text-[10px] font-bold uppercase tracking-wider text-black';
        } else {
          pill.textContent = 'Base SQLite ✓';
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
    if (pill) pill.textContent = 'Hors-ligne';
  }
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
      renderDayView();
      if (state.activeTab === 'suivi') {
        populateChartExerciseDropdown();
      }
    } else if (res.status === 401) {
      // Session invalide : déconnecter proprement et inviter à se reconnecter
      state.userEmail = '';
      state.authToken = '';
      localStorage.removeItem('gymtrack_user_email');
      localStorage.removeItem('gymtrack_auth_token');
      updateAuthUI();
      showSaveStatus('Reconnectez-vous', true);
    }
  } catch (err) {
    console.warn('Erreur API routine:', err);
    showSaveStatus('Erreur réseau', true);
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
    console.warn('Erreur chargement progression:', err);
  }
}

// ==========================================
// 5. GESTION DES ONGLETS (Séance vs Suivi)
// ==========================================

function switchMainTab(tab) {
  state.activeTab = tab;
  const viewRoutine = document.getElementById('view-routine');
  const viewSuivi = document.getElementById('view-suivi');

  const navRoutine = document.getElementById('nav-tab-routine');
  const navSuivi = document.getElementById('nav-tab-suivi');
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
// 6. AUTHENTIFICATION SÉCURISÉE (GMAIL & MDP)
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
      await fetchWater();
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

      // Le nouveau compte démarre VIDE sur la base en ligne avec les suggestions IA
      await fetchRoutine();
      await fetchProgress();
      await fetchWater();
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
  await fetchWater();
  playTick(400);
}

// ==========================================
// 7. SÉLECTEUR DU JOUR & ÉTAT VIDE IA
// ==========================================

function isRoutineEmpty() {
  if (!state.routine || Object.keys(state.routine).length === 0) return true;
  for (const d of DAYS_OF_WEEK) {
    const dData = state.routine[d.key];
    if (dData && Array.isArray(dData.exercises) && dData.exercises.length > 0) {
      return false;
    }
  }
  return true;
}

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

function renderEmptyAISuggestions() {
  const disabledAttr = state.isGeneratingAI ? 'disabled' : '';
  const loadingText = state.isGeneratingAI ? 'Génération IA en cours...' : "Générer avec l'IA";

  return `
    <div class="md:col-span-2 bg-white border-2 border-black c40-shadow overflow-hidden">
      <div class="bg-[#FFD600] border-b-2 border-black px-5 py-4 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <i data-lucide="sparkles" class="w-5 h-5 text-black"></i>
          <h3 class="font-display text-base sm:text-lg font-extrabold uppercase tracking-wider text-black">
            Votre routine est vide — Suggestions IA
          </h3>
        </div>
        <span class="px-2 py-0.5 bg-black text-white font-display text-[10px] font-bold uppercase tracking-widest">
          AUTO-SAVE EN LIGNE
        </span>
      </div>

      <div class="p-5 sm:p-6 space-y-6">
        <p class="text-sm text-neutral-700">
          Choisissez un programme prêt à l'emploi généré par l'IA ou décrivez votre objectif ci-dessous. Votre routine sera automatiquement sauvegardée dans votre base de données en ligne.
        </p>

        <!-- 3 Quick Preset Buttons -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button ${disabledAttr} onclick="generateAIRoutine('ppl')" class="text-left p-4 bg-white hover:bg-[#00B8F0] border-2 border-black transition flex flex-col justify-between gap-2 group">
            <div>
              <span class="inline-block px-2 py-0.5 bg-black text-white font-display text-[10px] font-bold uppercase tracking-wider mb-2">5 JOURS</span>
              <h4 class="font-display font-extrabold text-base text-black">Push / Pull / Legs</h4>
              <p class="text-xs text-neutral-700 group-hover:text-black mt-1">Hypertrophie complète haut &amp; bas du corps.</p>
            </div>
            <span class="font-display text-[11px] font-extrabold uppercase underline">Générer →</span>
          </button>

          <button ${disabledAttr} onclick="generateAIRoutine('fullbody')" class="text-left p-4 bg-white hover:bg-[#00B8F0] border-2 border-black transition flex flex-col justify-between gap-2 group">
            <div>
              <span class="inline-block px-2 py-0.5 bg-[#66D145] text-black border border-black font-display text-[10px] font-bold uppercase tracking-wider mb-2">3 JOURS</span>
              <h4 class="font-display font-extrabold text-base text-black">Full Body</h4>
              <p class="text-xs text-neutral-700 group-hover:text-black mt-1">Idéal pour débuter ou reprendre efficacement.</p>
            </div>
            <span class="font-display text-[11px] font-extrabold uppercase underline">Générer →</span>
          </button>

          <button ${disabledAttr} onclick="generateAIRoutine('upperlower')" class="text-left p-4 bg-white hover:bg-[#00B8F0] border-2 border-black transition flex flex-col justify-between gap-2 group">
            <div>
              <span class="inline-block px-2 py-0.5 bg-[#E8C3B9] text-black border border-black font-display text-[10px] font-bold uppercase tracking-wider mb-2">4 JOURS</span>
              <h4 class="font-display font-extrabold text-base text-black">Upper / Lower</h4>
              <p class="text-xs text-neutral-700 group-hover:text-black mt-1">Équilibre optimal entre force et volume.</p>
            </div>
            <span class="font-display text-[11px] font-extrabold uppercase underline">Générer →</span>
          </button>
        </div>

        <!-- Custom AI Prompt Box -->
        <div class="border-t-2 border-black pt-5 space-y-2">
          <label class="block font-display text-xs font-extrabold uppercase tracking-wider text-black">
            Ou décrivez votre objectif personnalisé à l'IA
          </label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              id="ai-custom-goal-input"
              placeholder="Ex: Prise de masse 4 jours avec focus bras et épaules..."
              class="c40-input flex-1 px-3 py-2.5 text-xs sm:text-sm"
              onkeydown="if(event.key==='Enter') generateAIRoutine(null)"
            />
            <button ${disabledAttr} onclick="generateAIRoutine(null)" class="c40-btn-cyan px-5 py-2.5 text-xs flex items-center justify-center gap-1.5 shrink-0">
              <i data-lucide="sparkles" class="w-4 h-4"></i>
              <span>${loadingText}</span>
            </button>
          </div>
        </div>

        <!-- Secondary manual/import actions -->
        <div class="flex flex-wrap items-center gap-3 pt-1 text-xs">
          <button onclick="openModal('modal-add-ai')" class="font-display font-bold uppercase underline hover:text-[#00B8F0]">
            Coller mon propre programme texte
          </button>
          <span class="text-neutral-400">|</span>
          <button onclick="openAddModalForCurrentDay()" class="font-display font-bold uppercase underline hover:text-[#00B8F0]">
            + Ajouter un exercice manuellement
          </button>
        </div>
      </div>
    </div>
  `;
}

async function generateAIRoutine(preset) {
  if (state.isGeneratingAI) return;

  const customInput = document.getElementById('ai-custom-goal-input');
  const promptText = customInput ? customInput.value.trim() : '';

  if (!preset && !promptText) {
    alert("Décrivez votre objectif (ex: '4 jours prise de masse') ou cliquez sur un des 3 programmes.");
    return;
  }

  state.isGeneratingAI = true;
  renderDayView();

  try {
    const res = await fetch(getApiUrl('/api/ai/generate'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        preset: preset || null,
        prompt: promptText,
        email: state.userEmail || null
      })
    });

    if (res.ok) {
      const data = await res.json();
      if (data.routine) {
        state.routine = data.routine;
        // Si le jour actuel est un jour de repos, basculer sur le 1er jour actif pour voir le programme généré
        const todayExs = (state.routine[state.selectedDay] && state.routine[state.selectedDay].exercises) || [];
        if (todayExs.length === 0) {
          const firstActive = DAYS_OF_WEEK.find(d => state.routine[d.key] && state.routine[d.key].exercises && state.routine[d.key].exercises.length > 0);
          if (firstActive) state.selectedDay = firstActive.key;
        }
        renderWeekPills();
        fetchProgress();
        showSaveStatus('Programme IA enregistré ✓');
        playTick(800);
      }
    } else {
      const err = await res.json();
      alert(err.detail || 'Erreur lors de la génération IA.');
    }
  } catch (err) {
    alert("Erreur réseau lors de la génération du programme.");
  } finally {
    state.isGeneratingAI = false;
    renderDayView();
  }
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
  const notesEl = document.getElementById('selected-day-notes');
  const container = document.getElementById('exercises-list-container');
  if (!container) return;

  // Si toute la routine est vide (nouveau compte), afficher les suggestions IA !
  if (isRoutineEmpty()) {
    if (titleEl) titleEl.textContent = 'Bienvenue sur GymTrack';
    if (notesEl) notesEl.textContent = "Votre planning est vide. Générez une routine avec l'IA en un clic ou ajoutez vos exercices.";
    container.innerHTML = renderEmptyAISuggestions();
    if (window.lucide) lucide.createIcons();
    return;
  }

  if (titleEl) titleEl.textContent = dayData.title || dayKey.toUpperCase();
  if (notesEl) {
    notesEl.textContent = dayData.notes || (dayData.is_rest ? 'Jour de récupération et régénération.' : "Séance d'entraînement du jour.");
  }

  const exercises = dayData.exercises || [];

  if (dayData.is_rest && exercises.length === 0) {
    container.innerHTML = `
      <div class="md:col-span-2 bg-white border-2 border-black p-8 text-center space-y-3 c40-shadow">
        <div class="inline-block px-3 py-1 bg-[#FFD600] border-2 border-black font-display text-xs font-extrabold uppercase tracking-widest">
          RÉCUPÉRATION
        </div>
        <h3 class="font-display text-2xl font-extrabold text-black">Jour de Repos</h3>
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
          + Ajouter un exercice à ce jour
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
// 8. SUIVI DU POIDS (MAINTIEN + SAISIE DIRECTE)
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

      <div class="border-t-2 border-black bg-[#F5F5F5] px-4 py-3 flex items-center justify-between gap-2">
        <span class="font-display text-[11px] font-extrabold uppercase tracking-wider text-black">Charge (kg)</span>

        <div class="flex items-stretch">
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

  // SYNCHRONISATION MULTI-JOURS dans l'état en mémoire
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

  // Sauvegarde automatique directe dans la DB en ligne
  debounceSyncWeight(dayKey, exerciseId, ex.name, newW);
}

function debounceSyncWeight(dayKey, exerciseId, exerciseName, newWeight) {
  const key = `${dayKey}_${exerciseId}`;
  if (state.syncDebounceTimers[key]) {
    clearTimeout(state.syncDebounceTimers[key]);
  }

  state.syncDebounceTimers[key] = setTimeout(async () => {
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
        showSaveStatus('Enregistré en ligne ✓');
        fetchProgress();
      } else {
        showSaveStatus('Erreur sauvegarde', true);
      }
    } catch (err) {
      console.warn('Échec de sauvegarde DB:', err);
      showSaveStatus('Erreur réseau', true);
    }
  }, 350);
}

// ==========================================
// 9. LE GRAPHIQUE DE SUIVI (C40 Chart.js)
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
    if (state.chartInstance) {
      state.chartInstance.destroy();
      state.chartInstance = null;
    }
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
    if (res.ok) {
      const data = await res.json();
      renderExerciseChartUI(data);
    }
  } catch (err) {
    console.warn('Erreur chargement graphique:', err);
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
// 10. AJOUT, MODIFICATION & SUPPRESSION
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

      closeModal('modal-add-manual');
      document.getElementById('input-manual-name').value = '';

      if (day === state.selectedDay) {
        renderDayView();
      } else {
        selectDay(day);
      }
      fetchProgress();
      showSaveStatus('Enregistré en ligne ✓');
      playTick(700);
    } else {
      const err = await res.json();
      alert(err.detail || "Erreur lors de l'ajout de l'exercice.");
    }
  } catch (err) {
    alert('Erreur réseau : impossible de sauvegarder en ligne.');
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
        closeModal('modal-add-ai');
        textInput.value = '';
        renderDayView();
        fetchProgress();
        showSaveStatus('Programme enregistré ✓');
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
      closeModal('modal-edit-exercise');
      await fetchRoutine();
      if (newDay !== state.selectedDay) {
        selectDay(newDay);
      }
      await fetchProgress();
      showSaveStatus('Modifié en ligne ✓');
      playTick(700);
    } else {
      const err = await res.json();
      alert(err.detail || 'Erreur lors de la modification.');
    }
  } catch (err) {
    alert('Erreur réseau : impossible de modifier en ligne.');
  }
}

async function deleteExercise(dayKey, exerciseId) {
  if (!confirm('Supprimer cet exercice de la routine ?')) return;

  try {
    const url = getApiUrl(`/api/routine/exercise/${dayKey}/${exerciseId}`);
    const res = await fetch(url, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    if (res.ok) {
      await fetchRoutine();
      await fetchProgress();
      showSaveStatus('Supprimé ✓');
    } else {
      showSaveStatus('Erreur suppression', true);
    }
  } catch (err) {
    alert('Erreur réseau lors de la suppression.');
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
      <p class="text-xs text-neutral-600 py-2">
        Ajoutez ou générez des exercices pour voir votre progression s'afficher ici.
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

// ==========================================
// 13. HYDRATATION — VERRE D'EAU INTERACTIF
// ==========================================

function getLocalDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function fetchWater() {
  const todayStr = getLocalDateStr();
  try {
    const res = await fetch(getApiUrl(`/api/water?date=${encodeURIComponent(todayStr)}`), {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      const data = await res.json();
      state.water = {
        glasses: data.glasses || 0,
        goal_glasses: data.goal_glasses || 10,
        date: data.date || todayStr
      };
      renderWaterCup();
    }
  } catch (err) {
    console.warn('Erreur chargement eau:', err);
  }
}

function renderWaterCup() {
  const fillRect = document.getElementById('water-fill-rect');
  const counterEl = document.getElementById('water-counter-label');
  const glassesEl = document.getElementById('water-glasses-label');
  const undoBtn = document.getElementById('btn-water-undo');

  const glasses = state.water.glasses || 0;
  const goal = state.water.goal_glasses || 10;
  const liters = ((glasses * 250) / 1000).toFixed(2).replace(/\.?0+$/, '');
  const reached = glasses >= goal;

  if (fillRect) {
    const pct = Math.min(1, glasses / goal);
    const maxH = 25; // y=4 to y=29 inside SVG cup
    const fillH = Math.round(pct * maxH * 10) / 10;
    const fillY = Math.round((29 - fillH) * 10) / 10;
    fillRect.setAttribute('y', String(fillY));
    fillRect.setAttribute('height', String(fillH));
    fillRect.setAttribute('fill', reached ? '#66D145' : '#00B8F0');
  }

  if (counterEl) {
    counterEl.textContent = reached ? `${liters}L ✓` : `${liters || '0'}L`;
  }

  if (glassesEl) {
    glassesEl.textContent = `${glasses}/${goal} verres`;
  }

  if (undoBtn) {
    if (glasses > 0) {
      undoBtn.classList.remove('hidden');
    } else {
      undoBtn.classList.add('hidden');
    }
  }
}

function animateWaterSplash() {
  const svg = document.getElementById('water-cup-svg');
  if (!svg) return;
  svg.classList.remove('water-splash');
  void svg.offsetWidth; // trigger reflow
  svg.classList.add('water-splash');
}

function addWaterGlass() {
  const goal = state.water.goal_glasses || 10;
  state.water.glasses = Math.min(40, (state.water.glasses || 0) + 1);
  animateWaterSplash();
  renderWaterCup();
  triggerHaptic(12);
  playTick(Math.min(960, 420 + state.water.glasses * 40));

  if (state.water.glasses === goal) {
    showSaveStatus('Objectif eau atteint ✓');
  }
  syncWaterToDB();
}

function removeWaterGlass() {
  if ((state.water.glasses || 0) <= 0) return;
  state.water.glasses = Math.max(0, state.water.glasses - 1);
  renderWaterCup();
  triggerHaptic(8);
  playTick(340);
  syncWaterToDB();
}

function syncWaterToDB() {
  if (state.waterDebounceTimer) clearTimeout(state.waterDebounceTimer);
  const todayStr = getLocalDateStr();
  state.waterDebounceTimer = setTimeout(async () => {
    try {
      const res = await fetch(getApiUrl('/api/water'), {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          glasses: state.water.glasses,
          goal_glasses: state.water.goal_glasses || 10,
          date: todayStr,
          email: state.userEmail || null
        })
      });
      if (res.ok && state.water.glasses !== (state.water.goal_glasses || 10)) {
        showSaveStatus('Eau enregistrée ✓');
      }
    } catch (err) {
      console.warn('Erreur sauvegarde eau:', err);
    }
  }, 300);
}

// ==========================================
// 14. PARTAGE (LIEN DIRECT) & EXPORT
// ==========================================

function openShareModal() {
  const linkBox = document.getElementById('share-link-box');
  if (linkBox) linkBox.classList.add('hidden');
  openModal('modal-share');
  if (window.lucide) lucide.createIcons();
}

async function generateShareLink() {
  const btn = document.getElementById('btn-generate-share-link');
  const btnText = document.getElementById('btn-share-link-text');
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = 'Création du lien...';

  try {
    const title = state.userEmail
      ? `Routine de ${state.userEmail.split('@')[0]}`
      : 'Programme GymTrack';

    const res = await fetch(getApiUrl('/api/share'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        title,
        email: state.userEmail || null
      })
    });

    if (res.ok) {
      const data = await res.json();
      const shareUrl = `${window.location.origin}/?share=${encodeURIComponent(data.share_id)}`;
      const input = document.getElementById('share-link-input');
      const box = document.getElementById('share-link-box');
      if (input) input.value = shareUrl;
      if (box) box.classList.remove('hidden');

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).catch(() => {});
      }
      showSaveStatus('Lien copié ✓');
      playTick(720);
    } else {
      alert('Impossible de générer le lien de partage.');
    }
  } catch (err) {
    alert('Erreur réseau lors de la création du lien.');
  } finally {
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = 'Générer un nouveau lien';
  }
}

function copyShareLink() {
  const input = document.getElementById('share-link-input');
  if (!input || !input.value) return;
  input.select();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(input.value).then(() => {
      showSaveStatus('Lien copié ✓');
      playTick(680);
    }).catch(() => {
      document.execCommand('copy');
      showSaveStatus('Lien copié ✓');
    });
  } else {
    document.execCommand('copy');
    showSaveStatus('Lien copié ✓');
  }
}

function formatRoutineAsText() {
  const lines = ['=== MON PROGRAMME GYMTRACK ===', ''];
  for (const d of DAYS_OF_WEEK) {
    const dayData = state.routine[d.key];
    if (!dayData) continue;
    lines.push((dayData.title || d.label).toUpperCase());
    if (dayData.notes) lines.push(dayData.notes);
    const exs = dayData.exercises || [];
    if (dayData.is_rest && exs.length === 0) {
      lines.push('Repos & récupération');
    } else if (exs.length === 0) {
      lines.push('Aucun exercice');
    } else {
      exs.forEach((ex, i) => {
        const w = parseFloat(ex.weight || 0);
        const wStr = w > 0 ? ` — ${w} kg` : '';
        lines.push(`${i + 1}. ${ex.name} — ${ex.sets || 3} x ${ex.reps || 10}${wStr}`);
      });
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

function copyRoutineAsText() {
  const text = formatRoutineAsText();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      showSaveStatus('Texte copié ✓');
      playTick(680);
    }).catch(() => alert('Copie impossible sur ce navigateur.'));
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showSaveStatus('Texte copié ✓');
  }
}

function triggerFileDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadRoutineTxt() {
  triggerFileDownload('gymtrack-routine.txt', formatRoutineAsText(), 'text/plain;charset=utf-8');
  showSaveStatus('Export .TXT ✓');
  playTick(680);
}

function downloadRoutineJson() {
  const payload = {
    app: 'GymTrack',
    exported_at: new Date().toISOString(),
    routine: state.routine
  };
  triggerFileDownload('gymtrack-routine.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  showSaveStatus('Export .JSON ✓');
  playTick(680);
}

async function checkSharedLinkInUrl() {
  const params = new URLSearchParams(window.location.search);
  const shareId = params.get('share');
  if (!shareId) return;

  try {
    const res = await fetch(`/api/share/${encodeURIComponent(shareId)}`);
    if (!res.ok) {
      showSaveStatus('Lien de partage invalide', true);
      return;
    }
    const data = await res.json();
    state.pendingSharedRoutine = data.routine;

    const titleEl = document.getElementById('shared-import-title');
    if (titleEl) titleEl.textContent = data.title || 'Programme partagé';

    const previewEl = document.getElementById('shared-import-preview');
    if (previewEl) {
      previewEl.innerHTML = DAYS_OF_WEEK.map(d => {
        const dObj = data.routine[d.key];
        if (!dObj) return '';
        const exs = dObj.exercises || [];
        return `
          <div class="border-2 border-black p-3 bg-white space-y-1.5">
            <div class="font-display font-extrabold uppercase text-black text-xs">${escapeHtml(dObj.title || d.label)}</div>
            ${exs.length === 0
              ? `<p class="text-[11px] text-neutral-600">${dObj.is_rest ? 'Jour de repos' : 'Aucun exercice'}</p>`
              : `<ul class="space-y-1">${exs.map(e => `
                  <li class="flex items-center justify-between text-[11px] border-t border-neutral-200 pt-1">
                    <span class="font-bold text-black">${escapeHtml(e.name)}</span>
                    <span class="font-display text-neutral-700">${e.sets || 3}×${escapeHtml(String(e.reps || 10))} · ${e.weight || 0} kg</span>
                  </li>
                `).join('')}</ul>`
            }
          </div>
        `;
      }).join('');
    }

    openModal('modal-shared-import');
    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.warn('Erreur lecture lien partagé:', err);
  }
}

function closeSharedImportModal() {
  state.pendingSharedRoutine = null;
  closeModal('modal-shared-import');
  // Nettoyer ?share=... de l'URL
  const url = new URL(window.location.href);
  url.searchParams.delete('share');
  window.history.replaceState({}, '', url.toString());
}

async function confirmImportSharedRoutine() {
  if (!state.pendingSharedRoutine) return;

  try {
    const res = await fetch(getApiUrl('/api/routine'), {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(state.pendingSharedRoutine)
    });

    if (res.ok) {
      state.routine = state.pendingSharedRoutine;
      closeSharedImportModal();
      renderDayView();
      await fetchProgress();
      showSaveStatus('Programme importé ✓');
      playTick(820);
    } else {
      alert("Erreur lors de l'importation du programme partagé.");
    }
  } catch (err) {
    alert('Erreur réseau.');
  }
}
