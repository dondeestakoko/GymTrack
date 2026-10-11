/**
 * GymTrack - 3 Fonctions Essentielles
 * 1. Séance du jour selon la routine hebdomadaire (Lundi à Dimanche, détection automatique d'aujourd'hui)
 * 2. Ajout d'exercices manuellement ou par texte (IA Groq / analyse automatique)
 * 3. Suivi et ajustement des charges (boutons +/- avec maintien prolongé et récapitulatif de progression)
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
  todayKey: getTodayKey(),
  selectedDay: getTodayKey(),
  routine: {},
  progressStats: null,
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

  // 1. Charger depuis le cache local pour affichage instantané
  const cachedRoutine = localStorage.getItem('gymtrack_routine');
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
// 4. API & CHARGEMENT DES DONNÉES
// ==========================================

async function fetchRoutine() {
  try {
    const res = await fetch('/api/routine');
    if (res.ok) {
      state.routine = await res.json();
      localStorage.setItem('gymtrack_routine', JSON.stringify(state.routine));
      renderDayView();
    }
  } catch (err) {
    console.warn("Mode hors-ligne ou erreur API routine:", err);
  }
}

async function fetchProgress() {
  try {
    const res = await fetch('/api/progress');
    if (res.ok) {
      state.progressStats = await res.json();
      renderProgressStats();
    }
  } catch (err) {
    console.warn("Erreur chargement progression:", err);
  }
}

// ==========================================
// 5. FONCTIONNALITÉ 1 : SÉLECTEUR DU JOUR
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

  // Badge Aujourd'hui vs Autre jour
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

  // Titre & Notes
  const titleEl = document.getElementById('selected-day-title');
  if (titleEl) titleEl.textContent = dayData.title || dayKey.toUpperCase();

  const notesEl = document.getElementById('selected-day-notes');
  if (notesEl) {
    notesEl.textContent = dayData.notes || (dayData.is_rest ? "Jour de récupération et régénération" : "Séance d'entraînement");
  }

  // Liste des exercices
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
// 6. FONCTIONNALITÉ 3 : SUIVI DU POIDS (+/- MAINTIEN)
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
      <!-- Header de l'exercice -->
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

        <!-- Bouton supprimer -->
        <button onclick="deleteExercise('${dayKey}', '${ex.id}')" class="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition" title="Supprimer">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>

      <!-- Contrôleur de poids avec MAINTIEN PROLONGÉ (+ / -) -->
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

// Logique de maintien continu sur les boutons +/-
let holdTimeout = null;
let holdInterval = null;
let currentHoldDelta = 0;

function startWeightHold(dayKey, exerciseId, delta, event) {
  if (event && event.cancelable) event.preventDefault();
  stopWeightHold();

  // 1er changement immédiat (simple clic)
  applyWeightChange(dayKey, exerciseId, delta);
  triggerHaptic(12);

  currentHoldDelta = delta;

  // Déclencher le maintien après 250ms
  holdTimeout = setTimeout(() => {
    let speed = 90; // millisecondes entre chaque incrément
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

  ex.weight = newW;
  playTick(delta > 0 ? 550 : 380);

  // Mise à jour immédiate du DOM
  const valEl = document.getElementById(`weight-val-${exerciseId}`);
  if (valEl) {
    valEl.innerHTML = `${newW} <span class="text-xs text-slate-400 font-sans font-normal">kg</span>`;
  }

  // Sauvegarder dans localStorage
  localStorage.setItem('gymtrack_routine', JSON.stringify(state.routine));

  // Débounce la synchronisation vers le backend
  debounceSyncWeight(dayKey, exerciseId, newW);
}

function debounceSyncWeight(dayKey, exerciseId, newWeight) {
  const key = `${dayKey}_${exerciseId}`;
  if (state.syncDebounceTimers[key]) {
    clearTimeout(state.syncDebounceTimers[key]);
  }

  state.syncDebounceTimers[key] = setTimeout(async () => {
    try {
      await fetch('/api/routine/weight', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          day: dayKey,
          exercise_id: exerciseId,
          weight: newWeight
        })
      });
      // Rafraîchir les stats de progression en arrière-plan
      fetchProgress();
    } catch (err) {
      console.warn("Échec de synchronisation du poids:", err);
    }
  }, 350);
}

// ==========================================
// 7. FONCTIONNALITÉ 2 : AJOUT MANUEL & PAR TEXTE IA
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
    const res = await fetch('/api/routine/exercise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day, name, sets, reps, weight })
    });

    if (res.ok) {
      const data = await res.json();
      // Ajouter dans l'état local
      if (!state.routine[day]) {
        state.routine[day] = { title: day.charAt(0).toUpperCase() + day.slice(1), is_rest: false, exercises: [] };
      }
      state.routine[day].is_rest = false;
      state.routine[day].exercises.push(data.exercise);
      localStorage.setItem('gymtrack_routine', JSON.stringify(state.routine));

      closeModal('modal-add-manual');
      document.getElementById('input-manual-name').value = '';

      // Si c'est le jour actuellement affiché, re-rendre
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
    const res = await fetch('/api/ai/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text })
    });

    if (res.ok) {
      const data = await res.json();
      if (data.routine) {
        state.routine = data.routine;
        localStorage.setItem('gymtrack_routine', JSON.stringify(state.routine));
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
    const res = await fetch(`/api/routine/exercise/${dayKey}/${exerciseId}`, {
      method: 'DELETE'
    });

    if (res.ok) {
      if (state.routine[dayKey] && state.routine[dayKey].exercises) {
        state.routine[dayKey].exercises = state.routine[dayKey].exercises.filter(
          ex => String(ex.id) !== String(exerciseId)
        );
        localStorage.setItem('gymtrack_routine', JSON.stringify(state.routine));
      }
      renderDayView();
      fetchProgress();
    }
  } catch (err) {
    console.warn("Erreur lors de la suppression:", err);
  }
}

// ==========================================
// 8. RÉCAPITULATIF PROGRESSION DES CHARGES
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

  // Filtrer ou ordonner pour mettre en valeur les exercices ayant progressé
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
          <div class="bg-[#172036] border border-[#1e2c47] rounded-xl p-2.5 flex items-center justify-between text-xs">
            <div class="truncate pr-2">
              <span class="text-[10px] uppercase font-bold text-slate-500">${r.day}</span>
              <p class="font-bold text-white truncate">${escapeHtml(r.exercise)}</p>
            </div>
            <div class="text-right whitespace-nowrap">
              <span class="font-mono font-bold text-white">${r.current_weight} kg</span>
              <p class="text-[10px] ${diffColor}">${diffStr}</p>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// ==========================================
// 9. UTILITAIRE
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
