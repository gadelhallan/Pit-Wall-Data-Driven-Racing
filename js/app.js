/**
 * APEX PIT WALL — Main Application Controller & Router
 */

import { getState, subscribe, saveGame, resetGame, setPhase } from './state.js?v=8';
import { formatCurrency, renderPixelHelmetSVG, renderTeamLogoSVG } from './mathEngine.js?v=8';
import { renderPhase1, renderStandings, renderRnDLab, destroyRnDChart } from './phase1_hq.js?v=8';
import { renderPhase2, destroyPhase2Charts } from './phase2_telemetry.js?v=8';
import { renderPhase3, destroyPhase3Race, pausePhase3Race } from './phase3_race.js?v=8';

let dataStore = {
  circuits: [],
  driversAndParts: null,
  telemetryScenarios: []
};

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const colors = {
    success: 'bg-emerald-950/95 border-emerald-500/60 text-emerald-200',
    error: 'bg-rose-950/95 border-rose-500/60 text-rose-200',
    info: 'bg-slate-900/95 border-cyan-500/60 text-cyan-200'
  };

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto px-4 py-2.5 rounded-lg border shadow-xl font-mono text-xs flex items-center gap-2 transition-all duration-300 ${colors[type] || colors.info}`;
  toast.textContent = message;

  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

function updateHUD(state) {
  const circuit = dataStore.circuits.find((c) => c.round === state.currentRound) || dataStore.circuits[0];

  const identityBar = document.getElementById('hud-identity-bar');
  const roundEl = document.getElementById('hud-round');
  const circuitEl = document.getElementById('hud-circuit');
  const budgetEl = document.getElementById('hud-budget');
  const pointsEl = document.getElementById('hud-points');
  const footerEl = document.getElementById('footer-status');

  if (identityBar) {
    if (!state.meta.careerStarted || !state.teamId || !state.driver?.id) {
      identityBar.innerHTML = `<span class="text-slate-500 font-mono text-[11px]">Aguardando seleção de equipe e piloto...</span>`;
    } else {
      identityBar.innerHTML = `
        <span class="inline-flex items-center gap-1.5">
          ${renderTeamLogoSVG(state.teamId, state.teamColor, state.teamSecondaryColor, 'w-4 h-4')}
          <span class="font-semibold text-slate-200">${state.teamName}</span>
        </span>
        <span>•</span>
        <span class="text-slate-300">${state.engineerName || 'Eng. Chefe'}</span>
        <span>•</span>
        <span class="inline-flex items-center gap-1.5 font-mono text-cyan-300">
          ${renderPixelHelmetSVG(state.driver.id, 'w-4 h-4')}
          ${state.driver.number ? `<span class="text-amber-300 font-bold">#${state.driver.number}</span>` : ''}
          <span>${state.driver.name}</span>
        </span>
      `;
    }
  }

  if (roundEl) {
    const totalRounds = dataStore.circuits.length || 24;
    roundEl.textContent = `S${String(state.season).padStart(2, '0')} · R${String(state.currentRound).padStart(2, '0')}/${totalRounds}`;
  }
  if (circuitEl && circuit) circuitEl.textContent = circuit.name;
  if (budgetEl) budgetEl.textContent = state.meta.careerStarted ? formatCurrency(state.budget) : '--';
  if (pointsEl) pointsEl.textContent = `${state.teamPoints} PTS`;
  if (footerEl) {
    footerEl.textContent = `PHASE_0${state.meta.currentPhase} // TELEMETRY_${state.weekendModifiers.telemetrySolved ? 'LOCKED' : 'OPEN'}`;
  }

  // Update Phase Tabs (1, 2, 3 + 4 Standings + 5 R&D)
  const activePhase = state.meta.currentPhase;
  const workingPhase = activePhase >= 4 ? (state.meta.lastWorkingPhase || 1) : activePhase;
  [1, 2, 3, 4, 5].forEach((p) => {
    const tab = document.getElementById(`nav-phase-${p}`);
    if (!tab) return;
    tab.classList.remove('active', 'completed');
    if (p === activePhase) {
      tab.classList.add('active');
    } else if (p < 4 && p < workingPhase) {
      tab.classList.add('completed');
    }

    if (p === 4 || p === 5) {
      tab.disabled = !state.meta.careerStarted || Boolean(state.meta.seasonReview);
    } else if (p === 3 && !state.weekendModifiers.telemetrySolved && workingPhase !== 3) {
      tab.disabled = true;
    } else if (p > 1 && (!state.meta.careerStarted || state.meta.seasonReview)) {
      tab.disabled = true;
    } else {
      tab.disabled = false;
    }
  });
}

function ensureWorldData(state) {
  if (!dataStore.driversAndParts) return;
  if (!state.meta.worldTeams) {
    state.meta.worldTeams = JSON.parse(JSON.stringify(dataStore.driversAndParts.teams));
  } else {
    const teamById = new Map(dataStore.driversAndParts.teams.map((t) => [t.id, t]));
    state.meta.worldTeams.forEach((team) => {
      const base = teamById.get(team.id);
      if (base) {
        team.name = base.name;
      }
    });
  }

  if (state.teamId) {
    const refTeam =
      state.meta.worldTeams.find((t) => t.id === state.teamId) ||
      dataStore.driversAndParts.teams.find((t) => t.id === state.teamId);
    if (refTeam) {
      state.teamName = refTeam.name;
    }
  }

  if (!state.meta.worldDrivers) {
    state.meta.worldDrivers = JSON.parse(JSON.stringify(dataStore.driversAndParts.drivers));
  } else {
    // Sync names, numbers, nationality & backfill market economy metadata onto existing saved worldDrivers
    const baseById = new Map(dataStore.driversAndParts.drivers.map((d) => [d.id, d]));
    state.meta.worldDrivers.forEach((drv) => {
      const base = baseById.get(drv.id);
      if (base) {
        drv.name = base.name;
        if (drv.number !== base.number) drv.number = base.number;
        if (!drv.nationality) drv.nationality = base.nationality;
        if (!drv.nationalityLabel) drv.nationalityLabel = base.nationalityLabel;
        if (!drv.countryName) drv.countryName = base.countryName;
        if (!drv.marketValue) {
          drv.marketValue = base.marketValue;
          drv.baseMarketValue = base.baseMarketValue || base.marketValue;
          drv.salary = base.salary;
          drv.marketValueDelta = drv.marketValueDelta ?? 0;
        }
      }
    });
  }

  // Sync active player driver metadata (name, number, nationality, countryName, economy)
  if (state.driver && state.driver.id) {
    const refDrv =
      state.meta.worldDrivers.find((d) => d.id === state.driver.id) ||
      dataStore.driversAndParts.drivers.find((d) => d.id === state.driver.id);
    if (refDrv) {
      state.driver.name = refDrv.name;
      if (state.driver.number !== refDrv.number) state.driver.number = refDrv.number;
      if (!state.driver.nationality) state.driver.nationality = refDrv.nationality;
      if (!state.driver.countryName) state.driver.countryName = refDrv.countryName;
      if (!state.driver.marketValue) {
        state.driver.marketValue = refDrv.marketValue;
        state.driver.baseMarketValue = refDrv.baseMarketValue || refDrv.marketValue;
        state.driver.salary = refDrv.salary;
        state.driver.marketValueDelta = refDrv.marketValueDelta ?? 0;
      }
    }
  }

  // Sync cached qualifying grid entries if present
  if (Array.isArray(state.meta.qualifyingGrid) && state.meta.qualifyingGrid.length > 0) {
    const drvMap = new Map(state.meta.worldDrivers.map((d) => [d.id, d]));
    const teamMap = new Map(state.meta.worldTeams.map((t) => [t.id, t]));
    state.meta.qualifyingGrid.forEach((row) => {
      const ref = row.isPlayer ? state.driver : drvMap.get(row.id);
      if (ref) {
        row.driver = ref.name;
        if (row.number !== ref.number) row.number = ref.number;
        if (!row.nationality) row.nationality = ref.nationality;
        if (!row.countryName) row.countryName = ref.countryName;
        if (row.isPlayer && state.teamName) {
          row.team = state.teamName;
        } else if (!row.isPlayer && ref.teamId && teamMap.has(ref.teamId)) {
          row.team = teamMap.get(ref.teamId).name;
        }
      }
    });
  }
}

function renderActivePhase(state) {
  const root = document.getElementById('app-root');
  if (!root) return;

  ensureWorldData(state);

  const phase = state.meta.currentPhase;
  if (phase !== 2) destroyPhase2Charts();
  if (phase !== 5) destroyRnDChart();
  if (phase >= 4) {
    pausePhase3Race();
  } else if (phase !== 3) {
    destroyPhase3Race();
  }

  const ctx = {
    circuits: dataStore.circuits,
    driversAndParts: dataStore.driversAndParts,
    telemetryScenarios: dataStore.telemetryScenarios,
    showToast
  };

  try {
    if (phase === 1) {
      renderPhase1(root, ctx);
    } else if (phase === 2) {
      renderPhase2(root, ctx);
    } else if (phase === 3) {
      renderPhase3(root, ctx);
    } else if (phase === 4) {
      renderStandings(root, ctx);
    } else if (phase === 5) {
      renderRnDLab(root, ctx);
    }
  } catch (err) {
    console.error('[App] Erro ao renderizar fase:', err);
    root.innerHTML = `
      <div class="telemetry-panel rounded-xl p-6 max-w-xl mx-auto mt-10 border-rose-500/50">
        <h2 class="text-lg font-bold text-rose-400">Erro ao carregar a interface</h2>
        <p class="text-xs text-slate-300 mt-2 font-mono">${err.message}</p>
        <button id="btn-recover-reset" class="mt-4 px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-mono font-bold cursor-pointer">
          Resetar Save e Recarregar
        </button>
      </div>
    `;
    document.getElementById('btn-recover-reset')?.addEventListener('click', () => {
      resetGame();
    });
  }
}

async function bootstrap() {
  try {
    const [circuitsRes, partsRes, telemetryRes] = await Promise.all([
      fetch('./data/circuits.json?v=8', { cache: 'no-store' }),
      fetch('./data/drivers_and_parts.json?v=8', { cache: 'no-store' }),
      fetch('./data/telemetry_scenarios.json?v=8', { cache: 'no-store' })
    ]);

    if (!circuitsRes.ok || !partsRes.ok || !telemetryRes.ok) {
      throw new Error('Falha ao carregar arquivos JSON de configuração.');
    }

    dataStore.circuits = await circuitsRes.json();
    dataStore.driversAndParts = await partsRes.json();
    dataStore.telemetryScenarios = await telemetryRes.json();

    // Bind Top Navigation (1, 2, 3 + 4 Standings + 5 R&D)
    [1, 2, 3, 4, 5].forEach((p) => {
      const btn = document.getElementById(`nav-phase-${p}`);
      if (btn) {
        btn.addEventListener('click', () => {
          const st = getState();
          if (p === 3 && !st.weekendModifiers.telemetrySolved) {
            showToast('Conclua TL1, TL2, TL3 e o Qualificatório na Fase 2 antes da corrida.', 'error');
            return;
          }
          if (p >= 4 && st.meta.currentPhase < 4) {
            st.meta.lastWorkingPhase = st.meta.currentPhase;
          } else if (p < 4) {
            st.meta.lastWorkingPhase = p;
          }
          setPhase(p);
        });
      }
    });

    // Save & Reset Buttons
    document.getElementById('btn-save-game')?.addEventListener('click', () => {
      if (saveGame()) {
        showToast('Progresso salvo no LocalStorage!', 'success');
      } else {
        showToast('Erro ao salvar progresso.', 'error');
      }
    });

    document.getElementById('btn-reset-game')?.addEventListener('click', () => {
      if (window.confirm('Reiniciar toda a carreira do zero?')) {
        destroyPhase2Charts();
        destroyPhase3Race();
        resetGame();
        showToast('Carreira reiniciada para Temporada 1, Etapa 1.', 'info');
      }
    });

    // Subscribe to state changes
    subscribe((state) => {
      updateHUD(state);
      renderActivePhase(state);
    });

    const initialState = getState();
    updateHUD(initialState);
    renderActivePhase(initialState);
  } catch (err) {
    console.error('[App] Erro na inicialização:', err);
    const root = document.getElementById('app-root');
    if (root) {
      root.innerHTML = `
        <div class="telemetry-panel rounded-xl p-6 max-w-xl mx-auto mt-10 border-rose-500/50">
          <h2 class="text-lg font-bold text-rose-400">Erro ao inicializar APEX PIT WALL</h2>
          <p class="text-xs text-slate-300 mt-2">${err.message}</p>
          <p class="text-xs text-slate-400 mt-2 font-mono">Dica: Sirva a pasta via servidor HTTP local (ex: npx serve . ou python -m http.server) para permitir carregamento dos módulos ES6+ e JSON.</p>
        </div>
      `;
    }
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
