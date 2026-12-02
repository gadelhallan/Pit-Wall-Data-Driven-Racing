/**
 * APEX PIT WALL — Phase 2: Garagem & Telemetria (TL1, TL2, TL3 + Qualificatório)
 */

import { getState, saveGame, notify, setPhase } from './state.js?v=8';
import {
  formatLapTime,
  calculateCarPerformance,
  calculateQualifyingLapTime,
  renderPixelHelmetSVG,
  renderFlagSVG
} from './mathEngine.js?v=8';

let speedChartInstance = null;
let secondaryChartInstance = null;

export function destroyPhase2Charts() {
  if (speedChartInstance) {
    speedChartInstance.destroy();
    speedChartInstance = null;
  }
  if (secondaryChartInstance) {
    secondaryChartInstance.destroy();
    secondaryChartInstance = null;
  }
}

export function renderPhase2(container, { circuits, driversAndParts, telemetryScenarios, showToast }) {
  destroyPhase2Charts();

  const state = getState();
  const circuit = circuits.find((c) => c.round === state.currentRound) || circuits[0];
  const sessions = state.meta.practiceSessions;
  const allPracticeSolved = sessions.every((s) => s.solved);
  const qualyDone = state.meta.qualifyingDone;
  const activeIdx = state.meta.activePracticeIndex ?? 0; // 0=TL1, 1=TL2, 2=TL3, 3=Qualy

  const solvedCount = sessions.filter((s) => s.solved).length;
  const correctCount = sessions.filter((s) => s.isCorrect).length;
  const isNoRainCircuit = Boolean(circuit.noRain || circuit.rainProbability === 0);

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex flex-col gap-2.5 lg:overflow-hidden">
      <!-- Header -->
      <div class="shrink-0 telemetry-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-cyan-400">
            <span>FASE 02 // GARAGEM, TREINOS LIVRES & QUALY</span>
            <span class="text-slate-600">|</span>
            <span>${circuit.name} · ${state.driver.name}</span>
            ${
              isNoRainCircuit
                ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">☀️ Oriente Médio: 0% Chuva</span>'
                : `<span class="text-slate-400 text-[10px]">· Risco Chuva: ${(circuit.rainProbability * 100).toFixed(0)}%</span>`
            }
          </div>
          <div class="flex flex-wrap items-center gap-3 mt-0.5 text-xs font-mono text-slate-300">
            <h2 class="text-base font-bold text-white font-sans">Treinos Livres (TL1–TL3) & Classificação</h2>
            <span class="text-slate-600">•</span>
            <span>Treinos: <strong class="text-cyan-300">${solvedCount}/3</strong> (${correctCount} acertos)</span>
            <span class="text-slate-600">•</span>
            <span>Setup:
              <strong class="${state.weekendModifiers.setupBonusPace <= 0 ? 'text-emerald-400' : 'text-rose-400'}">
                ${state.weekendModifiers.setupBonusPace >= 0 ? '+' : ''}${state.weekendModifiers.setupBonusPace.toFixed(2)}s/v
              </strong>
              · Desgaste <strong class="text-amber-300">${(state.weekendModifiers.setupBonusTireWear * 100).toFixed(0)}%</strong>
            </span>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button id="p2-back-hq" class="px-3 py-1.5 rounded-lg bg-pit-card hover:bg-slate-800 border border-pit-border text-xs font-semibold text-slate-300 transition-colors cursor-pointer">
            ← HQ
          </button>
          <button id="p2-next-race" ${!qualyDone ? 'disabled' : ''} class="px-4 py-2 rounded-lg font-bold text-xs uppercase tracking-wider transition-all flex items-center gap-2 ${
            qualyDone
              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 cursor-pointer'
              : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
          }">
            <span>${qualyDone ? 'Pit Wall Live (Corrida) →' : 'Complete TL1–TL3 e Qualy'}</span>
          </button>
        </div>
      </div>

      <!-- Session Sub-Navigation: TL1 | TL2 | TL3 | Qualificatório -->
      <div class="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${[0, 1, 2]
          .map((idx) => {
            const s = sessions[idx];
            const isActive = activeIdx === idx;
            return `
              <button data-session-tab="${idx}" class="px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                isActive
                  ? 'bg-cyan-500/15 border-cyan-400 text-white'
                  : s.solved
                  ? 'bg-pit-panel border-pit-border hover:border-slate-500 text-slate-200'
                  : 'bg-pit-panel border-pit-border hover:border-slate-600 text-slate-400'
              }">
                <div class="flex items-center justify-between">
                  <span class="font-mono text-xs font-bold">TREINO ${idx + 1} (TL${idx + 1})</span>
                  ${
                    s.solved
                      ? s.isCorrect
                        ? '<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">OK</span>'
                        : '<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">ERRO</span>'
                      : '<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">PENDENTE</span>'
                  }
                </div>
                <div class="text-[10px] text-slate-400 mt-0.5 truncate">
                  ${s.solved ? s.summary : 'Análise de telemetria'}
                </div>
              </button>
            `;
          })
          .join('')}

        <button data-session-tab="3" ${!allPracticeSolved ? 'disabled' : ''} class="px-3 py-2 rounded-lg border text-left transition-all ${
          activeIdx === 3
            ? 'bg-emerald-500/15 border-emerald-400 text-white cursor-pointer'
            : allPracticeSolved
            ? 'bg-pit-panel border-emerald-500/40 hover:border-emerald-400 text-slate-200 cursor-pointer'
            : 'bg-pit-bg/50 border-pit-border/60 text-slate-600 cursor-not-allowed'
        }">
          <div class="flex items-center justify-between">
            <span class="font-mono text-xs font-bold">QUALIFICATÓRIO</span>
            ${
              qualyDone
                ? `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300">P${
                    state.meta.qualifyingGrid.find((g) => g.isPlayer)?.position || '?'
                  }</span>`
                : `<span class="text-[10px] font-mono px-1.5 py-0.5 rounded ${
                    allPracticeSolved ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-500'
                  }">${allPracticeSolved ? 'LIBERADO' : 'BLOQUEADO'}</span>`
            }
          </div>
          <div class="text-[10px] text-slate-400 mt-0.5 truncate">
            ${qualyDone ? 'Grid de largada definido' : allPracticeSolved ? 'Definir posição no grid' : 'Conclua TL1, TL2 e TL3'}
          </div>
        </button>
      </div>

      <!-- Active View: Practice Session OR Qualifying -->
      <div id="p2-session-content" class="flex-1 min-h-0 flex flex-col"></div>
    </div>
  `;

  const contentEl = container.querySelector('#p2-session-content');
  if (activeIdx < 3) {
    const scenarioIdx = ((state.currentRound - 1) * 3 + activeIdx) % telemetryScenarios.length;
    const scenario = telemetryScenarios[scenarioIdx];
    renderPracticeSession(contentEl, state, activeIdx, scenario, showToast);
  } else {
    renderQualifyingView(contentEl, state, circuit, driversAndParts, showToast);
  }

  // Bind session tabs
  container.querySelectorAll('[data-session-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-session-tab'));
      if (idx === 3 && !allPracticeSolved) return;
      state.meta.activePracticeIndex = idx;
      saveGame();
      notify();
    });
  });

  // Navigation buttons
  container.querySelector('#p2-back-hq')?.addEventListener('click', () => setPhase(1));
  const nextBtn = container.querySelector('#p2-next-race');
  if (nextBtn && qualyDone) {
    nextBtn.addEventListener('click', () => setPhase(3));
  }
}

function renderPracticeSession(targetEl, state, sessionIdx, scenario, showToast) {
  const sessionState = state.meta.practiceSessions[sessionIdx];
  const solved = sessionState.solved;

  // Persist a randomized option order per session so the correct answer has no fixed pattern
  if (!sessionState.optionOrder || sessionState.optionOrder.length !== scenario.options.length) {
    const ids = scenario.options.map((o) => o.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    sessionState.optionOrder = ids;
    saveGame();
  }

  const orderedOptions = sessionState.optionOrder
    .map((id) => scenario.options.find((o) => o.id === id))
    .filter(Boolean);

  targetEl.innerHTML = `
    <div class="flex-1 min-h-0 flex flex-col gap-2.5">
      <!-- Scenario Info -->
      <div class="shrink-0 telemetry-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-[11px] font-mono text-cyan-400 uppercase">TREINO LIVRE ${sessionIdx + 1} (TL${sessionIdx + 1}) · ${scenario.sectorFocus}</div>
          <h3 class="text-sm font-bold text-white">${scenario.title}</h3>
          <p class="text-[11px] text-slate-400">${scenario.description}</p>
        </div>
        ${
          solved && sessionIdx < 2
            ? `<button id="btn-next-practice" class="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs uppercase cursor-pointer shrink-0">
                Ir para TL${sessionIdx + 2} →
              </button>`
            : solved && sessionIdx === 2
            ? `<button id="btn-go-qualy" class="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs uppercase cursor-pointer shrink-0">
                Ir para o Qualificatório →
              </button>`
            : ''
        }
      </div>

      <!-- Charts Grid -->
      <div class="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div class="telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-[190px]">
          <div class="shrink-0 telemetry-panel-header px-3.5 py-1.5 flex items-center justify-between">
            <span class="text-[11px] font-mono font-bold text-cyan-300 uppercase">${scenario.chart1.title}</span>
            <span class="text-[10px] font-mono text-slate-400">${state.driver.name} vs Ref.</span>
          </div>
          <div class="p-2.5 flex-1 min-h-0 relative">
            <canvas id="telemetry-chart-speed"></canvas>
          </div>
        </div>

        <div class="telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-[190px]">
          <div class="shrink-0 telemetry-panel-header px-3.5 py-1.5 flex items-center justify-between">
            <span class="text-[11px] font-mono font-bold text-amber-300 uppercase">${scenario.chart2.title}</span>
            <span class="text-[10px] font-mono text-slate-400">${scenario.chart2.thresholdLabel}</span>
          </div>
          <div class="p-2.5 flex-1 min-h-0 relative">
            <canvas id="telemetry-chart-secondary"></canvas>
          </div>
        </div>
      </div>

      <!-- Diagnosis Selection -->
      <div class="shrink-0 telemetry-panel rounded-xl overflow-hidden">
        <div class="telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
          <div>
            <h3 class="text-xs font-bold text-white uppercase tracking-wide">Decisão de Engenharia — TL${sessionIdx + 1} (${state.driver.name})</h3>
          </div>
          ${
            solved
              ? `<span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                  sessionState.isCorrect
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                }">
                  ${sessionState.isCorrect ? 'DIAGNÓSTICO CORRETO' : 'DIAGNÓSTICO INCORRETO'}
                </span>`
              : `<span class="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">AGUARDANDO DECISÃO</span>`
          }
        </div>

        <div class="p-2.5 grid grid-cols-1 md:grid-cols-2 gap-2">
          ${orderedOptions
            .map((opt, idx) => renderOptionCard(opt, idx, solved, sessionState.selectedOptionId))
            .join('')}
        </div>

        ${
          solved
            ? `
          <div class="mx-2.5 mb-2.5 px-3 py-2 rounded-lg border ${
            sessionState.isCorrect
              ? 'bg-emerald-950/30 border-emerald-500/40'
              : 'bg-rose-950/30 border-rose-500/40'
          }">
            <div class="text-[11px] font-mono font-bold uppercase ${
              sessionState.isCorrect ? 'text-emerald-300' : 'text-rose-300'
            }">
              RESULTADO TL${sessionIdx + 1}: ${sessionState.summary}
            </div>
            <p class="text-[11px] text-slate-300 mt-0.5">
              <strong class="text-white">Debrief:</strong> ${scenario.debrief}
            </p>
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;

  initTelemetryCharts(scenario, state.driver.name);

  if (!solved) {
    targetEl.querySelectorAll('[data-telemetry-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const optId = btn.getAttribute('data-telemetry-option');
        const selected = scenario.options.find((o) => o.id === optId);
        if (!selected) return;

        const outcome = selected.isCorrect ? scenario.reward : scenario.penalty;
        // Accumulate practice impact across TL1, TL2, TL3
        state.weekendModifiers.setupBonusPace = Number(
          (state.weekendModifiers.setupBonusPace + outcome.setupBonusPace).toFixed(3)
        );
        state.weekendModifiers.setupBonusTireWear = Number(
          (state.weekendModifiers.setupBonusTireWear * outcome.setupBonusTireWear).toFixed(3)
        );

        sessionState.solved = true;
        sessionState.selectedOptionId = optId;
        sessionState.isCorrect = selected.isCorrect;
        sessionState.summary = outcome.summary;

        saveGame();
        notify();
        showToast(
          selected.isCorrect
            ? `TL${sessionIdx + 1} acertado! ${outcome.summary}`
            : `TL${sessionIdx + 1} incorreto! ${outcome.summary}`,
          selected.isCorrect ? 'success' : 'error'
        );
      });
    });
  }

  targetEl.querySelector('#btn-next-practice')?.addEventListener('click', () => {
    state.meta.activePracticeIndex = sessionIdx + 1;
    saveGame();
    notify();
  });

  targetEl.querySelector('#btn-go-qualy')?.addEventListener('click', () => {
    state.meta.activePracticeIndex = 3;
    saveGame();
    notify();
  });
}

function renderQualifyingView(targetEl, state, circuit, driversAndParts, showToast) {
  const qualyDone = state.meta.qualifyingDone;
  const grid = state.meta.qualifyingGrid || [];
  const carPerf = calculateCarPerformance(state.car, circuit);
  const correctCount = state.meta.practiceSessions.filter((s) => s.isCorrect).length;

  targetEl.innerHTML = `
    <div class="telemetry-panel rounded-xl overflow-hidden flex-1 min-h-0 flex flex-col">
      <div class="shrink-0 telemetry-panel-header px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-[11px] font-mono uppercase text-emerald-400">SESSÃO CLASSIFICATÓRIA // VOLTA LANÇADA (PNEU MACIO)</div>
          <h3 class="text-base font-bold text-white">Qualificatório — ${circuit.name}</h3>
          <p class="text-xs text-slate-400">
            Seus acertos nos treinos (${correctCount}/3) aplicam
            <strong class="${state.weekendModifiers.setupBonusPace <= 0 ? 'text-emerald-400' : 'text-rose-400'}">
              ${state.weekendModifiers.setupBonusPace >= 0 ? '+' : ''}${state.weekendModifiers.setupBonusPace.toFixed(2)}s
            </strong>
            diretamente no ritmo de classificação.
          </p>
        </div>

        ${
          !qualyDone
            ? `<button id="btn-run-qualy" class="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-lg shadow-cyan-500/20 cursor-pointer">
                ⚡ Iniciar Classificação (Qualy)
              </button>`
            : `<span class="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-bold">
                GRID DEFINIDO: P${grid.find((g) => g.isPlayer)?.position || '?'}
              </span>`
        }
      </div>

      ${
        qualyDone
          ? `
        <div class="overflow-auto flex-1 min-h-0">
          <table class="w-full text-left border-collapse">
            <thead class="sticky top-0 bg-pit-panel z-10">
              <tr class="border-b border-pit-border text-[10px] font-mono uppercase text-slate-400">
                <th class="py-2 px-4 text-center">Grid</th>
                <th class="py-2 px-3">Piloto / Equipe</th>
                <th class="py-2 px-3 text-right">Tempo de Volta</th>
                <th class="py-2 px-4 text-right">Diferença</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-pit-border/60 text-xs">
              ${grid
                .map((row, idx) => {
                  const gap = idx === 0 ? 0 : row.lapTime - grid[0].lapTime;
                  return `
                    <tr class="${row.isPlayer ? 'bg-cyan-500/15 font-semibold' : 'hover:bg-slate-800/35'}">
                      <td class="py-1.5 px-4 text-center font-mono font-bold ${idx === 0 ? 'text-amber-300' : 'text-slate-200'}">
                        P${row.position}
                      </td>
                      <td class="py-1.5 px-3">
                        <div class="flex items-center gap-2">
                          ${renderPixelHelmetSVG(row.isPlayer ? state.driver.id : row.id, 'w-6 h-6')}
                          <div>
                            <div class="text-white flex items-center gap-1.5">
                              <span class="font-mono text-[10px] text-amber-300 font-bold">#${row.number || '?'}</span>
                              <span>${row.driver}</span>
                              ${row.isPlayer ? '<span class="text-[9px] font-mono px-1 rounded bg-cyan-500 text-slate-950 font-bold">VOCÊ</span>' : ''}
                            </div>
                            <div class="text-[10px] text-slate-400 flex items-center gap-1">
                              ${row.nationality ? renderFlagSVG(row.nationality, 'w-3 h-2') : ''}
                              <span>${row.countryName ? `${row.countryName} · ` : ''}${row.team}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td class="py-1.5 px-3 text-right font-mono text-slate-200 tabular-nums">${formatLapTime(row.lapTime)}</td>
                      <td class="py-1.5 px-4 text-right font-mono ${idx === 0 ? 'text-amber-300 font-bold' : 'text-slate-400'} tabular-nums">
                        ${idx === 0 ? 'POLE POSITION' : `+${gap.toFixed(3)}s`}
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `
          : `
        <div class="flex-1 flex items-center justify-center p-10 text-center text-slate-400 font-mono text-xs">
          Carros alinhados no pit lane com pneus Macios (Soft) e tanque vazio. Clique em "Iniciar Classificação (Qualy)" para registrar as voltas.
        </div>
      `
      }
    </div>
  `;

  targetEl.querySelector('#btn-run-qualy')?.addEventListener('click', () => {
    const entries = [];

    // Player entry
    const playerLap = calculateQualifyingLapTime({
      baseLapTime: circuit.baseLapTime,
      carPaceDelta: carPerf.carPaceDelta,
      driverPaceRating: state.driver.paceRating,
      consistency: state.driver.consistency,
      setupBonusPace: state.weekendModifiers.setupBonusPace
    });
    entries.push({
      id: 'player',
      isPlayer: true,
      number: state.driver.number,
      nationality: state.driver.nationality,
      countryName: state.driver.countryName,
      driver: state.driver.name,
      team: state.teamName,
      color: state.teamColor || '#06b6d4',
      secondaryColor: state.teamSecondaryColor || '#ffffff',
      lapTime: playerLap
    });

    // All other 21 drivers (teammate + 20 rivals across 11 teams)
    const worldTeams = state.meta.worldTeams || driversAndParts.teams;
    const worldDrivers = state.meta.worldDrivers || driversAndParts.drivers;

    worldDrivers.forEach((drv) => {
      if (drv.id === state.driver.id) return;
      const team = worldTeams.find((t) => t.id === drv.teamId);
      const isTeammate = drv.teamId === state.teamId;
      const rivCarDelta = isTeammate ? carPerf.carPaceDelta : (85 - (team?.carRating ?? 78)) * 0.095;
      const rivLap = calculateQualifyingLapTime({
        baseLapTime: circuit.baseLapTime,
        carPaceDelta: rivCarDelta,
        driverPaceRating: drv.paceRating,
        consistency: drv.consistency,
        setupBonusPace: (Math.random() - 0.5) * 0.28
      });
      entries.push({
        id: drv.id,
        isPlayer: false,
        number: drv.number,
        nationality: drv.nationality,
        countryName: drv.countryName,
        driver: drv.name,
        team: team?.name || '-',
        color: team?.primaryColor || '#64748b',
        secondaryColor: team?.secondaryColor || '#334155',
        lapTime: rivLap
      });
    });

    entries.sort((a, b) => a.lapTime - b.lapTime);
    entries.forEach((e, idx) => {
      e.position = idx + 1;
    });

    state.meta.qualifyingGrid = entries;
    state.meta.qualifyingDone = true;
    state.weekendModifiers.telemetrySolved = true;

    const playerPos = entries.find((e) => e.isPlayer)?.position || 12;
    saveGame();
    notify();
    showToast(`Classificação encerrada! ${state.driver.name} larga em P${playerPos}!`, 'success');
  });
}

function renderOptionCard(opt, idx, solved, selectedId) {
  const letters = ['A', 'B', 'C', 'D'];
  const isSelected = selectedId === opt.id;

  let styleClasses =
    'bg-pit-bg/70 border-pit-border hover:border-cyan-400/60 hover:bg-slate-800/60 cursor-pointer';

  if (solved) {
    if (opt.isCorrect) {
      styleClasses = 'bg-emerald-950/35 border-emerald-500/60 cursor-default';
    } else if (isSelected && !opt.isCorrect) {
      styleClasses = 'bg-rose-950/35 border-rose-500/60 cursor-default';
    } else {
      styleClasses = 'bg-pit-bg/40 border-pit-border/50 opacity-55 cursor-default';
    }
  }

  return `
    <button data-telemetry-option="${opt.id}" ${solved ? 'disabled' : ''} class="text-left p-2.5 rounded-lg border transition-all flex items-start gap-2.5 ${styleClasses}">
      <span class="w-6 h-6 rounded font-mono text-[11px] font-bold flex items-center justify-center shrink-0 border ${
        solved && opt.isCorrect
          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
          : solved && isSelected && !opt.isCorrect
          ? 'bg-rose-500/20 border-rose-400 text-rose-300'
          : 'bg-slate-800 border-slate-700 text-cyan-300'
      }">
        ${letters[idx]}
      </span>
      <div>
        <div class="text-xs font-bold text-white leading-snug">${opt.label}</div>
        <div class="text-[10px] text-slate-400 mt-0.5">${opt.detail}</div>
      </div>
    </button>
  `;
}

function initTelemetryCharts(scenario, driverName) {
  if (typeof window.Chart === 'undefined') return;

  const labels = scenario.distances.map((d) => `${d}m`);

  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: {
        labels: {
          color: '#cbd5e1',
          font: { family: 'JetBrains Mono', size: 11 }
        }
      },
      tooltip: {
        backgroundColor: '#0f172a',
        borderColor: '#334155',
        borderWidth: 1,
        titleFont: { family: 'JetBrains Mono' },
        bodyFont: { family: 'JetBrains Mono' }
      }
    },
    scales: {
      x: {
        ticks: { color: '#64748b', font: { family: 'JetBrains Mono', size: 10 } },
        grid: { color: 'rgba(51, 65, 85, 0.25)' }
      },
      y: {
        ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono', size: 10 } },
        grid: { color: 'rgba(51, 65, 85, 0.3)' }
      }
    }
  };

  const ctx1 = document.getElementById('telemetry-chart-speed')?.getContext('2d');
  if (ctx1) {
    speedChartInstance = new window.Chart(ctx1, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${driverName} (km/h)`,
            data: scenario.chart1.playerSpeed,
            borderColor: '#06b6d4',
            backgroundColor: 'rgba(6, 182, 212, 0.12)',
            borderWidth: 2.5,
            tension: 0.25,
            pointRadius: 3
          },
          {
            label: 'Rival de Referência (km/h)',
            data: scenario.chart1.rivalSpeed,
            borderColor: '#f59e0b',
            borderDash: [5, 4],
            borderWidth: 2,
            tension: 0.25,
            pointRadius: 2
          }
        ]
      },
      options: commonOptions
    });
  }

  const ctx2 = document.getElementById('telemetry-chart-secondary')?.getContext('2d');
  if (ctx2) {
    const thresholdArray = scenario.distances.map(() => scenario.chart2.thresholdValue);
    secondaryChartInstance = new window.Chart(ctx2, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: scenario.chart2.playerLabel.replace(/Apex Racing/gi, driverName),
            data: scenario.chart2.playerSeries,
            borderColor: '#f43f5e',
            backgroundColor: 'rgba(244, 63, 94, 0.12)',
            borderWidth: 2.5,
            tension: 0.25,
            pointRadius: 3
          },
          {
            label: scenario.chart2.referenceLabel,
            data: scenario.chart2.referenceSeries,
            borderColor: '#10b981',
            borderWidth: 2,
            tension: 0.25,
            pointRadius: 2
          },
          {
            label: scenario.chart2.thresholdLabel,
            data: thresholdArray,
            borderColor: '#94a3b8',
            borderDash: [3, 3],
            borderWidth: 1.5,
            pointRadius: 0
          }
        ]
      },
      options: commonOptions
    });
  }
}
