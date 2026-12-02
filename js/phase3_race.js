/**
 * APEX PIT WALL — Phase 3: Pit Wall Live
 * (22-Car Grid, Live SVG Track Map, Tire Allocation, Engineer Decisions, SC/Red Flag, Weather)
 */

import { getState, saveGame, notify, setPhase, resetWeekendModifiers } from './state.js?v=8';
import {
  TIRE_COMPOUNDS,
  ENGINE_MODES,
  WEATHER_STATES,
  POINTS_TABLE,
  formatCurrency,
  formatLapTime,
  formatGap,
  calculateCarPerformance,
  calculateSingleLapTireWear,
  calculateLapTime,
  calculatePointsAndPrize,
  evolveDriversAfterRace,
  evolveTeamsAfterRace,
  updateDriverMarketValues,
  evaluateSeasonAndGenerateOffers,
  renderPixelHelmetSVG,
  renderTeamLogoSVG,
  renderFlagSVG
} from './mathEngine.js?v=8';

let raceTimer = null;
let trackAnimFrame = null;
let liveChartInstance = null;
let raceSim = null;

const INITIAL_TIRE_ALLOCATION = {
  SOFT: 3,
  MEDIUM: 3,
  HARD: 2,
  INTER: 3,
  WET: 3
};

const MECHANICAL_FAILURES = [
  { code: 'MOTOR', label: 'Quebra de Motor (PU)' },
  { code: 'CÂMBIO', label: 'Falha de Câmbio' },
  { code: 'HIDRÁULICA', label: 'Falha Hidráulica' },
  { code: 'FREIOS', label: 'Falha nos Freios' },
  { code: 'ERS', label: 'Pane Elétrica (ERS)' }
];

const CRASH_REASONS = [
  { code: 'ACIDENTE', label: 'Acidente no Muro' },
  { code: 'COLISÃO', label: 'Toque / Quebra de Suspensão' }
];

export function pausePhase3Race() {
  if (raceTimer) {
    clearInterval(raceTimer);
    raceTimer = null;
  }
  if (trackAnimFrame) {
    cancelAnimationFrame(trackAnimFrame);
    trackAnimFrame = null;
  }
  if (raceSim) {
    raceSim.speedMultiplier = 0;
  }
}

export function destroyPhase3Race() {
  if (raceTimer) {
    clearInterval(raceTimer);
    raceTimer = null;
  }
  if (trackAnimFrame) {
    cancelAnimationFrame(trackAnimFrame);
    trackAnimFrame = null;
  }
  if (liveChartInstance) {
    liveChartInstance.destroy();
    liveChartInstance = null;
  }
  raceSim = null;
}

function getShortCode(name) {
  const parts = String(name || 'DRV').trim().split(/\s+/);
  const last = parts[parts.length - 1] || parts[0];
  return last.slice(0, 3).toUpperCase();
}

function shuffleArray(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createRaceSimulation(state, circuit, driversAndParts) {
  const carPerf = calculateCarPerformance(state.car, circuit);
  const isNoRainCircuit = Boolean(circuit.noRain || circuit.rainProbability === 0);
  const startRainRoll = Math.random();
  let initialWeather = 'DRY';
  if (!isNoRainCircuit) {
    if (startRainRoll < circuit.rainProbability * 0.25) initialWeather = 'MEDIUM_RAIN';
    else if (startRainRoll < circuit.rainProbability * 0.5) initialWeather = 'LIGHT_RAIN';
    else if (startRainRoll < 0.45) initialWeather = 'CLOUDY';
  }

  const initialWetness = WEATHER_STATES[initialWeather].wetnessTarget;
  const defaultCompound = initialWetness > 0.2 ? 'INTER' : 'MEDIUM';

  const cars = [];
  const worldTeams = state.meta.worldTeams || driversAndParts.teams;
  const worldDrivers = state.meta.worldDrivers || driversAndParts.drivers;
  const playerTeamObj = worldTeams.find((t) => t.id === state.teamId);

  // Player Car
  cars.push({
    id: 'player',
    isPlayer: true,
    number: state.driver.number,
    nationality: state.driver.nationality,
    countryName: state.driver.countryName,
    driver: state.driver.name,
    shortCode: getShortCode(state.driver.name),
    teamId: state.teamId,
    team: state.teamName,
    color: state.teamColor || playerTeamObj?.primaryColor || '#06b6d4',
    secondaryColor: state.teamSecondaryColor || playerTeamObj?.secondaryColor || '#ffffff',
    carPaceDelta: carPerf.carPaceDelta,
    chassisTireWearFactor: carPerf.chassisTireWearFactor,
    driverPaceRating: state.driver.paceRating,
    consistency: state.driver.consistency,
    tireManagement: state.driver.tireManagement,
    rainSkill: state.driver.rainSkill || 82,
    reliability: state.car.reliability,
    setupBonusPace: state.weekendModifiers.setupBonusPace,
    setupBonusTireWear: state.weekendModifiers.setupBonusTireWear,
    compound: defaultCompound,
    nextCompound: defaultCompound,
    engineMode: 'STANDARD',
    boxThisLap: false,
    extraPitTime: 0,
    tireAge: 0,
    tireWear: 0,
    totalTime: 0,
    lastLapTime: 0,
    bestLapTime: Infinity,
    pitStops: 0,
    isDNF: false,
    dnfCode: null,
    dnfReason: null,
    lapHistory: [],
    position: 1
  });

  // All other 21 drivers (teammate + 20 rivals across 11 teams)
  worldDrivers.forEach((drv) => {
    if (drv.id === state.driver.id) return;
    const team = worldTeams.find((t) => t.id === drv.teamId);
    const isTeammate = drv.teamId === state.teamId;
    const aiPaceDelta = isTeammate ? carPerf.carPaceDelta : (85 - (team?.carRating ?? 78)) * 0.095;
    const aiComp =
      initialWetness > 0.55
        ? 'WET'
        : initialWetness > 0.2
        ? 'INTER'
        : Math.random() < 0.35
        ? 'SOFT'
        : Math.random() < 0.72
        ? 'MEDIUM'
        : 'HARD';

    cars.push({
      id: drv.id,
      isPlayer: false,
      number: drv.number,
      nationality: drv.nationality,
      countryName: drv.countryName,
      driver: drv.name,
      shortCode: getShortCode(drv.name),
      teamId: drv.teamId,
      team: team?.name || '-',
      color: team?.primaryColor || '#64748b',
      secondaryColor: team?.secondaryColor || '#0f172a',
      carPaceDelta: aiPaceDelta,
      chassisTireWearFactor: isTeammate ? carPerf.chassisTireWearFactor : 1.0,
      driverPaceRating: drv.paceRating,
      consistency: drv.consistency,
      tireManagement: drv.tireManagement,
      rainSkill: drv.rainSkill,
      reliability: isTeammate ? state.car.reliability : (team?.reliability ?? 0.91),
      setupBonusPace: (Math.random() - 0.5) * 0.16,
      setupBonusTireWear: 1.0,
      compound: aiComp,
      nextCompound: aiComp,
      engineMode: 'STANDARD',
      boxThisLap: false,
      extraPitTime: 0,
      tireAge: 0,
      tireWear: 0,
      totalTime: 0,
      lastLapTime: 0,
      bestLapTime: Infinity,
      pitStops: 0,
      isDNF: false,
      dnfCode: null,
      dnfReason: null,
      lapHistory: [],
      position: 1
    });
  });

  // Sort using Qualifying Grid from Phase 2 if available
  const qualyGrid = state.meta.qualifyingGrid || [];
  if (qualyGrid.length > 0) {
    const posMap = new Map(qualyGrid.map((g) => [g.id, g.position]));
    cars.sort((a, b) => (posMap.get(a.id) ?? 99) - (posMap.get(b.id) ?? 99));
  }

  cars.forEach((c, idx) => {
    c.position = idx + 1;
    c.totalTime = idx * 0.35;
  });

  // Schedule 1-2 in-race Engineer Decision situations for this circuit
  const situations = circuit.raceSituations || [];
  const scheduledSituations = [];
  if (situations.length >= 1) {
    const lap1 = Math.max(4, Math.round(circuit.totalLaps * (0.24 + Math.random() * 0.12)));
    scheduledSituations.push({ triggerLap: lap1, scenario: situations[0], triggered: false });
  }
  if (situations.length >= 2) {
    const lap2 = Math.min(circuit.totalLaps - 4, Math.round(circuit.totalLaps * (0.58 + Math.random() * 0.14)));
    scheduledSituations.push({ triggerLap: lap2, scenario: situations[1], triggered: false });
  }

  return {
    circuit,
    currentLap: 0,
    totalLaps: circuit.totalLaps,
    speedMultiplier: 0,
    lastLapTimestamp: performance.now(),
    lapDurationMs: 3000,
    trackFlag: 'GREEN', // 'GREEN', 'SC', 'RED_FLAG'
    scLapsRemaining: 0,
    activeIncidentModal: null,
    activeDecisionModal: null,
    activeDNFModal: null,
    redFlagInitialCompound: null,
    redFlagTireChanged: false,
    startingTireCommitted: false,
    tireAllocation: { ...INITIAL_TIRE_ALLOCATION },
    scheduledSituations,
    weather: initialWeather,
    wetness: initialWetness,
    rainAlert: null,
    nextWeatherEventLap: Math.floor(Math.random() * 6) + 5,
    cars,
    chartMode: 'GAP',
    finished: false,
    resultsApplied: false,
    logs: [
      {
        lap: 0,
        type: 'INFO',
        text: `Grid de 22 carros alinhado em ${circuit.name} (${circuit.totalLaps} voltas). Alocação: 3S / 3M / 2H / 3I / 3W.`
      }
    ]
  };
}

export function renderPhase3(container, { circuits, driversAndParts, showToast }) {
  const state = getState();
  const circuit = circuits.find((c) => c.round === state.currentRound) || circuits[0];

  if (!raceSim || raceSim.circuit.id !== circuit.id) {
    destroyPhase3Race();
    raceSim = createRaceSimulation(state, circuit, driversAndParts);
  }

  renderRaceUI(container, state, circuits, driversAndParts, showToast);
}

function renderRaceUI(container, state, circuits, driversAndParts, showToast) {
  const sim = raceSim;
  const player = sim.cars.find((c) => c.isPlayer);
  const weatherInfo = WEATHER_STATES[sim.weather];
  const progressPct = Math.round((sim.currentLap / sim.totalLaps) * 100);
  const isRedFlag = sim.trackFlag === 'RED_FLAG';
  const isSC = sim.trackFlag === 'SC';
  const hasModal = Boolean(sim.activeIncidentModal || sim.activeDecisionModal);

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex flex-col gap-2.5 lg:overflow-hidden">
      <!-- Top Race Control Bar -->
      <div class="shrink-0 telemetry-panel rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 ${
        isRedFlag ? 'border-rose-500/70 bg-rose-950/20' : isSC ? 'border-amber-500/70 bg-amber-950/15' : ''
      }">
        <div class="flex flex-wrap items-center gap-4">
          <div class="flex items-center gap-2">
            <span class="w-2.5 h-2.5 rounded-full ${
              sim.finished
                ? 'bg-slate-400'
                : isRedFlag
                ? 'bg-rose-500 live-dot'
                : isSC
                ? 'bg-amber-400 live-dot'
                : sim.speedMultiplier > 0
                ? 'bg-emerald-400 live-dot'
                : 'bg-cyan-400'
            }"></span>
            <span class="font-mono text-xs font-bold uppercase tracking-wider ${
              isRedFlag ? 'text-rose-400' : isSC ? 'text-amber-300' : 'text-white'
            }">
              ${
                sim.finished
                  ? 'BANDEIRA QUADRICULADA'
                  : isRedFlag
                  ? 'BANDEIRA VERMELHA'
                  : isSC
                  ? `SAFETY CAR (${sim.scLapsRemaining}v)`
                  : sim.speedMultiplier === 0
                  ? 'PAUSADO'
                  : `AO VIVO (${sim.speedMultiplier}x)`
              }
            </span>
          </div>

          <div class="h-5 w-px bg-pit-border"></div>

          <div class="font-mono text-sm font-bold text-cyan-300 tabular-nums">
            VOLTA ${sim.currentLap} / ${sim.totalLaps}
          </div>
          <div class="hidden sm:block w-24 h-2 bg-slate-800 rounded-full overflow-hidden">
            <div class="h-full bg-cyan-500 transition-all duration-300" style="width: ${progressPct}%"></div>
          </div>

          <div class="h-5 w-px bg-pit-border"></div>

          <div class="flex items-center gap-2 text-xs">
            <span class="text-base">${weatherInfo.icon}</span>
            <div>
              <div class="font-semibold text-white">${weatherInfo.label} <span class="font-mono text-[10px] text-slate-400">(${(sim.wetness * 100).toFixed(0)}% água)</span></div>
              ${
                sim.circuit.noRain || sim.circuit.rainProbability === 0
                  ? `<div class="font-mono text-[10px] text-amber-300">☀️ Clima árido (Oriente Médio): 0% chance de chuva</div>`
                  : sim.rainAlert
                  ? `<div class="font-mono text-[10px] text-amber-300 font-bold">⚠️ AVISO: ${WEATHER_STATES[sim.rainAlert.targetWeather].label} em ~${sim.rainAlert.lapsAway}v</div>`
                  : `<div class="font-mono text-[10px] text-slate-500">Radar: Sem alertas imediatos</div>`
              }
            </div>
          </div>
        </div>

        <!-- Speed Controls: Iniciar, Pausar, 1x, 2x, 3x -->
        <div class="flex items-center gap-1.5 bg-pit-bg p-1 rounded-lg border border-pit-border">
          <button id="btn-race-start" ${sim.finished || isRedFlag || hasModal || sim.speedMultiplier > 0 ? 'disabled' : ''} class="px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
            sim.finished || isRedFlag || hasModal || sim.speedMultiplier > 0
              ? 'bg-emerald-500/15 text-emerald-600 opacity-50 cursor-not-allowed'
              : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
          }">
            ▶ Iniciar Corrida
          </button>
          <button data-race-speed="0" ${sim.finished || isRedFlag || hasModal || sim.speedMultiplier === 0 ? 'disabled' : ''} class="px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
            sim.speedMultiplier === 0
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer'
          }">
            ❚❚ Pausar
          </button>
          <div class="h-4 w-px bg-pit-border mx-0.5"></div>
          ${[
            { val: 1, label: '1x' },
            { val: 2, label: '2x' },
            { val: 3, label: '3x' }
          ]
            .map(
              (spd) => `
            <button data-race-speed="${spd.val}" ${sim.finished || isRedFlag || hasModal ? 'disabled' : ''} class="px-2.5 py-1 rounded text-xs font-mono font-bold transition-all ${
                sim.speedMultiplier === spd.val
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              } ${sim.finished || isRedFlag || hasModal ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}">
              ${spd.label}
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      ${sim.activeDNFModal ? renderDNFModal(sim, player) : ''}
      ${sim.activeIncidentModal && !sim.finished ? renderIncidentModal(sim, player) : ''}
      ${sim.activeDecisionModal && !sim.finished ? renderDecisionModal(sim, player) : ''}
      ${isRedFlag && !sim.finished && !sim.activeIncidentModal ? renderRedFlagBanner(player) : ''}
      ${sim.finished && !sim.activeDNFModal ? renderFinishBanner(sim, state, circuits) : ''}

      <!-- Main Pit Wall Grid (100% viewport fit) -->
      <div class="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3">
        <!-- Left: Live Track Map + Leaderboard (7 cols) -->
        <div class="xl:col-span-7 flex flex-col gap-2.5 min-h-0 h-full">
          <!-- Interactive Broadcast Track Map -->
          <section class="shrink-0 telemetry-panel rounded-xl overflow-hidden">
            <div class="telemetry-panel-header px-3.5 py-1.5 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-cyan-400 ${sim.speedMultiplier > 0 ? 'live-dot' : ''}"></span>
                <span class="text-[11px] font-mono font-bold text-white uppercase">Mapa Ao Vivo — ${sim.circuit.trackName}</span>
              </div>
              <span class="text-[10px] font-mono text-slate-400">${sim.circuit.trackLengthKm.toFixed(3)} km · 22 CARROS</span>
            </div>
            <div class="p-2 bg-pit-bg/60 flex flex-col sm:flex-row items-center gap-2.5">
              <div class="w-full max-w-[360px] mx-auto">
                <svg id="live-track-svg" viewBox="0 0 400 245" class="w-full h-auto max-h-[175px] drop-shadow">
                  <!-- Subtle grid -->
                  <defs>
                    <pattern id="track-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(51,65,85,0.22)" stroke-width="0.6" />
                    </pattern>
                  </defs>
                  <rect width="400" height="245" fill="url(#track-grid)" rx="8" />

                  <!-- Outer asphalt border -->
                  <path d="${sim.circuit.trackPath}" fill="none" stroke="#1e293b" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
                  <!-- Inner racing surface -->
                  <path id="track-main-path" d="${sim.circuit.trackPath}" fill="none" stroke="#334155" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" />
                  <!-- Center dashed racing line -->
                  <path d="${sim.circuit.trackPath}" fill="none" stroke="rgba(148,163,184,0.35)" stroke-width="1" stroke-dasharray="4 4" />

                  <!-- Start/Finish line marker -->
                  ${
                    sim.circuit.startPoint
                      ? `
                    <g transform="translate(${sim.circuit.startPoint.x}, ${sim.circuit.startPoint.y})">
                      <rect x="-3" y="-10" width="6" height="20" fill="#f8fafc" stroke="#0f172a" stroke-width="1" rx="1" />
                      <rect x="-3" y="-10" width="3" height="5" fill="#0f172a" />
                      <rect x="0" y="-5" width="3" height="5" fill="#0f172a" />
                      <rect x="-3" y="0" width="3" height="5" fill="#0f172a" />
                      <rect x="0" y="5" width="3" height="5" fill="#0f172a" />
                    </g>
                  `
                      : ''
                  }

                  <!-- 22 Car Markers Layer -->
                  <g id="track-cars-layer">
                    ${sim.cars
                      .slice()
                      .reverse()
                      .map((car) => renderTrackCarMarker(car))
                      .join('')}
                  </g>
                </svg>
              </div>

              <!-- Map Legend / Mini Telemetry -->
              <div class="w-full sm:w-44 shrink-0 space-y-2 text-[11px] font-mono bg-pit-panel/80 p-2.5 rounded-lg border border-pit-border">
                <div class="text-[10px] uppercase text-slate-400 border-b border-pit-border pb-1">Legenda Ao Vivo</div>
                <div class="flex items-center gap-2">
                  <span class="w-3 h-3 rounded-full shrink-0" style="background-color: ${player.color}; border: 2px solid #22d3ee"></span>
                  <span class="text-cyan-300 font-bold truncate">${player.shortCode} (P${player.position})</span>
                </div>
                <div class="flex items-center gap-2">
                  <span class="w-3 h-3 rounded-full shrink-0" style="background-color: ${sim.cars[0].color}; border: 2px solid #fbbf24"></span>
                  <span class="text-amber-300 truncate">P1: ${sim.cars[0].shortCode}</span>
                </div>
                <div class="text-[10px] text-slate-400 pt-1 border-t border-pit-border">
                  Bandeira: <strong class="${isRedFlag ? 'text-rose-400' : isSC ? 'text-amber-300' : 'text-emerald-400'}">${isRedFlag ? 'VERMELHA' : isSC ? 'SAFETY CAR' : 'VERDE'}</strong>
                </div>
                <div class="text-[10px] text-slate-400">
                  Ativos: <strong class="text-white">${sim.cars.filter((c) => !c.isDNF).length}/22</strong>
                </div>
              </div>
            </div>
          </section>

          <!-- Live Timing Leaderboard -->
          <section class="telemetry-panel rounded-xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div class="shrink-0 telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
              <span class="text-[11px] font-mono font-bold text-white uppercase">Classificação em Tempo Real (Foco: ${player.driver})</span>
              <span class="text-[10px] font-mono text-slate-400">
                ${isSC ? 'PIT LOSS SC: ~' + (sim.circuit.pitLossTime * 0.55).toFixed(1) + 's' : 'PIT LOSS: ~' + sim.circuit.pitLossTime.toFixed(1) + 's'}
              </span>
            </div>
            <div id="leaderboard-scroll-container" class="relative overflow-auto flex-1 min-h-0">
              <table class="w-full text-left border-collapse">
                <thead class="sticky top-0 bg-pit-panel z-10">
                  <tr class="border-b border-pit-border text-[10px] font-mono uppercase text-slate-400">
                    <th class="py-2 px-2.5 text-center">Pos</th>
                    <th class="py-2 px-2">Piloto / Equipe</th>
                    <th class="py-2 px-2 text-center">Pneu</th>
                    <th class="py-2 px-2 text-center">Idade</th>
                    <th class="py-2 px-2 text-right">Última Volta</th>
                    <th class="py-2 px-2 text-right">Gap</th>
                    <th class="py-2 px-2.5 text-right">Int</th>
                  </tr>
                </thead>
                <tbody id="race-leaderboard-body" class="divide-y divide-pit-border/50 text-xs">
                  ${renderLeaderboardRows(sim)}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <!-- Right: Command Panel + Live Chart + Radio (5 cols) -->
        <div class="xl:col-span-5 flex flex-col gap-2.5 min-h-0">
          <!-- Pit Wall Command Panel -->
          <section class="shrink-0 telemetry-panel rounded-xl overflow-hidden ${isRedFlag ? 'border-rose-500/60' : ''}">
            <div class="telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
              <div class="flex items-center gap-2">
                ${renderPixelHelmetSVG(state.driver.id, 'w-6 h-6')}
                <span class="text-xs font-mono font-bold text-cyan-300 uppercase">Comando — ${player.driver}</span>
              </div>
              <span class="text-[11px] font-mono text-slate-300">P${player.position} · Desgaste: <strong class="${player.tireWear > 70 ? 'text-rose-400' : 'text-emerald-400'}">${player.tireWear.toFixed(0)}%</strong></span>
            </div>
            <div class="p-2.5 space-y-2">
              <!-- Tire Allocation & Selection -->
              <div>
                <div class="flex items-center justify-between text-[10px] font-mono uppercase mb-1.5">
                  <span class="${isRedFlag ? 'text-rose-300 font-bold' : 'text-slate-400'}">
                    ${
                      isRedFlag
                        ? '🔴 BANDEIRA VERMELHA: Troca livre (consome 1 jogo se trocar)'
                        : sim.currentLap === 0
                        ? 'Composto de Largada (Regra: 3S · 3M · 2H · 3I · 3W)'
                        : 'Próximo Composto (Pit Stop)'
                    }
                  </span>
                </div>
                <div class="grid grid-cols-5 gap-1.5">
                  ${Object.values(TIRE_COMPOUNDS)
                    .map((comp) => {
                      const remainingSets = sim.tireAllocation[comp.id] ?? 0;
                      const isCurrentSelected =
                        sim.currentLap === 0 || isRedFlag
                          ? player.compound === comp.id
                          : player.nextCompound === comp.id;
                      const outOfStock = remainingSets <= 0 && !(sim.currentLap === 0 && isCurrentSelected);

                      return `
                        <button data-select-tire="${comp.id}" ${sim.finished || player.isDNF || outOfStock ? 'disabled' : ''} class="py-1.5 px-1 rounded border text-center transition-all ${
                          outOfStock
                            ? 'bg-pit-bg/30 border-pit-border/40 text-slate-600 opacity-45 cursor-not-allowed'
                            : isCurrentSelected
                            ? 'bg-slate-800 border-cyan-400 text-white shadow-sm shadow-cyan-500/20 cursor-pointer'
                            : 'bg-pit-bg/60 border-pit-border text-slate-400 hover:border-slate-500 cursor-pointer'
                        }">
                          <div class="tire-badge ${comp.cssClass} mx-auto mb-0.5">${comp.code}</div>
                          <div class="text-[10px] font-mono">${comp.name}</div>
                          <div class="text-[9px] font-mono ${remainingSets === 0 ? 'text-rose-400 font-bold' : 'text-emerald-400'}">
                            ${remainingSets}x
                          </div>
                        </button>
                      `;
                    })
                    .join('')}
                </div>
              </div>

              <!-- Engine Mode + BOX THIS LAP -->
              <div class="grid grid-cols-12 gap-2 pt-1">
                <div class="col-span-7">
                  <div class="text-[10px] font-mono uppercase text-slate-400 mb-1.5">Modo de Motor</div>
                  <div class="grid grid-cols-3 gap-1">
                    ${Object.values(ENGINE_MODES)
                      .map((mode) => {
                        const isAct = player.engineMode === mode.id;
                        return `
                          <button data-engine-mode="${mode.id}" ${sim.finished || player.isDNF ? 'disabled' : ''} class="py-2 px-1 rounded border text-[11px] font-mono font-bold transition-all cursor-pointer ${
                            isAct
                              ? mode.id === 'PUSH'
                                ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                                : mode.id === 'ECO'
                                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                                : 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                              : 'bg-pit-bg/60 border-pit-border text-slate-400 hover:text-white'
                          }">
                            ${mode.id === 'PUSH' ? 'PUSH' : mode.label}
                          </button>
                        `;
                      })
                      .join('')}
                  </div>
                </div>

                <div class="col-span-5 flex flex-col justify-end">
                  <button id="btn-box-this-lap" ${sim.currentLap === 0 || sim.finished || player.isDNF || isRedFlag || (sim.tireAllocation[player.nextCompound] <= 0 && !player.boxThisLap) ? 'disabled' : ''} class="w-full py-2.5 px-3 rounded-lg font-mono text-xs font-extrabold uppercase tracking-wider border transition-all ${
                    player.boxThisLap
                      ? 'bg-amber-500 text-slate-950 border-amber-300 box-armed-pulse cursor-pointer'
                      : 'bg-pit-bg hover:bg-amber-500/15 text-amber-400 border-amber-500/40 cursor-pointer'
                  } ${sim.currentLap === 0 || sim.finished || player.isDNF || isRedFlag ? 'opacity-40 cursor-not-allowed' : ''}">
                    ${player.boxThisLap ? 'BOX CONFIRMADO!' : 'BOX THIS LAP'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- Live Strategy Chart (Last 10 Laps) -->
          <section class="shrink-0 telemetry-panel rounded-xl overflow-hidden">
            <div class="telemetry-panel-header px-3.5 py-1.5 flex items-center justify-between">
              <span class="text-[11px] font-mono font-bold text-white uppercase">Telemetria Ao Vivo (Últimas 10 Voltas)</span>
              <div class="flex items-center gap-1 bg-pit-bg p-0.5 rounded border border-pit-border">
                <button data-chart-mode="GAP" class="px-2 py-0.5 rounded text-[10px] font-mono ${sim.chartMode === 'GAP' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-400'}">GAP</button>
                <button data-chart-mode="LAPTIME" class="px-2 py-0.5 rounded text-[10px] font-mono ${sim.chartMode === 'LAPTIME' ? 'bg-cyan-500 text-slate-950 font-bold' : 'text-slate-400'}">TEMPO</button>
              </div>
            </div>
            <div class="p-2.5 h-[165px]">
              <canvas id="race-live-chart"></canvas>
            </div>
          </section>

          <!-- Race Engineer Radio Log -->
          <section class="telemetry-panel rounded-xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div class="shrink-0 telemetry-panel-header px-3.5 py-1.5 flex items-center justify-between">
              <span class="text-[11px] font-mono font-bold text-emerald-400 uppercase">Rádio do Engenheiro</span>
              <span class="text-[10px] font-mono text-slate-500">PIT_COMMS</span>
            </div>
            <div id="race-radio-log" class="p-2.5 space-y-1 flex-1 min-h-0 overflow-y-auto font-mono text-[11px]">
              ${sim.logs
                .slice()
                .reverse()
                .map(
                  (log) => `
                <div class="flex items-start gap-2 ${
                  log.type === 'ALERT'
                    ? 'text-amber-300'
                    : log.type === 'SUCCESS'
                    ? 'text-emerald-300'
                    : log.type === 'DANGER'
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }">
                  <span class="text-slate-500 shrink-0">[V${String(log.lap).padStart(2, '0')}]</span>
                  <span>${log.text}</span>
                </div>
              `
                )
                .join('')}
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  initLiveChart(sim);
  startTrackMapAnimation();
  focusLeaderboardOnPlayer();
  bindPhase3Events(container, state, circuits, driversAndParts, showToast);
}

function focusLeaderboardOnPlayer() {
  const scrollBox = document.getElementById('leaderboard-scroll-container');
  const playerRow = document.getElementById('player-leaderboard-row');
  if (!scrollBox || !playerRow) return;
  const targetTop = playerRow.offsetTop - scrollBox.clientHeight / 2 + playerRow.clientHeight / 2;
  scrollBox.scrollTop = Math.max(0, targetTop);
}

function renderTrackCarMarker(car) {
  const strokeColor = car.isPlayer ? '#22d3ee' : car.position === 1 ? '#fbbf24' : car.secondaryColor;
  const radius = car.isPlayer ? 6.5 : car.position === 1 ? 5.5 : 4.2;
  const opacity = car.isDNF ? '0.22' : '1';

  return `
    <g id="map-car-${car.id}" opacity="${opacity}" transform="translate(0,0)">
      ${
        car.isPlayer
          ? `<circle r="10.5" fill="rgba(6, 182, 212, 0.28)" stroke="#22d3ee" stroke-width="1" />`
          : ''
      }
      <circle r="${radius}" fill="${car.color}" stroke="${strokeColor}" stroke-width="${car.isPlayer ? '2' : '1.3'}" />
      ${
        car.isPlayer || car.position <= 3
          ? `<text x="0" y="${car.isPlayer ? -11 : -8}" text-anchor="middle" fill="${car.isPlayer ? '#67e8f9' : '#e2e8f0'}" font-family="JetBrains Mono, monospace" font-size="${car.isPlayer ? '8.5' : '7'}" font-weight="700">${
              car.isPlayer ? `P${car.position} ${car.shortCode}` : car.shortCode
            }</text>`
          : ''
      }
    </g>
  `;
}

function startTrackMapAnimation() {
  if (trackAnimFrame) {
    cancelAnimationFrame(trackAnimFrame);
    trackAnimFrame = null;
  }

  const updatePositions = () => {
    const sim = raceSim;
    const pathEl = document.getElementById('track-main-path');
    if (!sim || !pathEl || typeof pathEl.getTotalLength !== 'function') return;

    const totalLen = pathEl.getTotalLength();
    if (!totalLen) return;

    const leader = sim.cars[0];
    let lapFraction = 0;

    if (sim.currentLap === 0) {
      lapFraction = 0;
    } else if (sim.speedMultiplier > 0 && !sim.finished && sim.trackFlag !== 'RED_FLAG') {
      const elapsed = performance.now() - sim.lastLapTimestamp;
      lapFraction = Math.min(0.99, Math.max(0, elapsed / sim.lapDurationMs));
    } else {
      lapFraction = 0.05;
    }

    sim.cars.forEach((car) => {
      const marker = document.getElementById(`map-car-${car.id}`);
      if (!marker) return;

      let progress;
      if (sim.currentLap === 0) {
        // Staggered on starting grid before lights out
        progress = (1 - (car.position - 1) * 0.008 + 1) % 1;
      } else if (car.isDNF) {
        progress = (car.position * 0.07) % 1;
      } else {
        const gapSec = Math.max(0, car.totalTime - leader.totalTime);
        const gapFrac = gapSec / sim.circuit.baseLapTime;
        progress = (((lapFraction - gapFrac) % 1) + 1) % 1;
      }

      const pt = pathEl.getPointAtLength(progress * totalLen);
      marker.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
    });

    if (sim.speedMultiplier > 0 && !sim.finished && sim.trackFlag !== 'RED_FLAG') {
      trackAnimFrame = requestAnimationFrame(updatePositions);
    }
  };

  updatePositions();
}

function renderDecisionModal(sim, player) {
  const modal = sim.activeDecisionModal;
  const scenario = modal.scenario;
  const solved = modal.solved;
  const comp = TIRE_COMPOUNDS[player.compound];
  const letters = ['A', 'B', 'C', 'D'];

  return `
    <div class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="telemetry-panel rounded-2xl max-w-2xl w-full overflow-hidden border-2 border-cyan-400 shadow-2xl shadow-cyan-500/20">
        <div class="px-5 py-4 border-b border-pit-border bg-cyan-950/50 flex items-center justify-between gap-3">
          <div>
            <div class="text-xs font-mono font-bold uppercase tracking-wider text-cyan-300">
              🎧 RÁDIO DO PILOTO // ${scenario.category} — VOLTA ${sim.currentLap}/${sim.totalLaps}
            </div>
            <h3 class="text-lg font-extrabold text-white mt-0.5">${scenario.title}</h3>
          </div>
          <div class="text-right font-mono text-xs shrink-0">
            <div class="text-cyan-300 font-bold">P${player.position}</div>
            <div class="text-slate-400">${comp.name} (${player.tireWear.toFixed(0)}%)</div>
          </div>
        </div>

        <div class="p-5 space-y-4">
          <div class="p-3.5 rounded-lg bg-pit-bg border border-pit-border text-xs text-slate-200 leading-relaxed">
            ${scenario.description}
          </div>

          <div class="grid grid-cols-1 gap-2.5">
            ${modal.options
              .map((opt, idx) => {
                const isSel = modal.selectedOptionId === opt.id;
                let cls = 'bg-pit-bg/70 border-pit-border hover:border-cyan-400/70 hover:bg-slate-800/70 cursor-pointer';
                if (solved) {
                  if (opt.isCorrect) cls = 'bg-emerald-950/40 border-emerald-500/70 cursor-default';
                  else if (isSel && !opt.isCorrect) cls = 'bg-rose-950/40 border-rose-500/70 cursor-default';
                  else cls = 'bg-pit-bg/40 border-pit-border/50 opacity-50 cursor-default';
                }
                return `
                  <button data-decision-option="${opt.id}" ${solved ? 'disabled' : ''} class="text-left p-3 rounded-lg border transition-all flex items-start gap-3 ${cls}">
                    <span class="w-7 h-7 rounded font-mono text-xs font-bold flex items-center justify-center shrink-0 border ${
                      solved && opt.isCorrect
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : solved && isSel && !opt.isCorrect
                        ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                        : 'bg-slate-800 border-slate-700 text-cyan-300'
                    }">${letters[idx]}</span>
                    <div>
                      <div class="text-xs font-bold text-white">${opt.label}</div>
                      <div class="text-[11px] text-slate-400 mt-0.5">${opt.detail}</div>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>

          ${
            solved
              ? `
            <div class="p-3.5 rounded-lg border ${modal.isCorrect ? 'bg-emerald-950/35 border-emerald-500/50 text-emerald-200' : 'bg-rose-950/35 border-rose-500/50 text-rose-200'} text-xs font-mono">
              ${modal.resultSummary}
            </div>
            <div class="flex justify-end">
              <button id="btn-decision-resume" class="px-6 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-mono text-xs font-extrabold uppercase tracking-wider cursor-pointer">
                ▶ Retomar Corrida
              </button>
            </div>
          `
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

function renderDNFModal(sim, player) {
  const modal = sim.activeDNFModal;
  const podium = modal.podium || [];
  return `
    <div class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="telemetry-panel rounded-2xl max-w-xl w-full overflow-hidden border-2 border-rose-500 shadow-2xl shadow-rose-500/25">
        <div class="px-5 py-4 border-b border-pit-border bg-rose-950/70 flex items-center justify-between gap-3">
          <div>
            <div class="text-xs font-mono font-bold uppercase tracking-wider text-rose-300">
              💥 ABANDONO DE PROVA (DNF) // VOLTA ${modal.lap}/${sim.totalLaps}
            </div>
            <h3 class="text-lg font-extrabold text-white mt-0.5">${player.driver} ficou fora da corrida</h3>
          </div>
          <span class="px-2.5 py-1 rounded font-mono text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-400/40">
            ${modal.code || 'DNF'}
          </span>
        </div>

        <div class="p-5 space-y-4">
          <div class="p-3.5 rounded-lg bg-pit-bg border border-rose-500/35 text-xs text-slate-200">
            <strong class="text-rose-300">Motivo do abandono:</strong> ${modal.reason}.
            <div class="text-slate-400 mt-1">A corrida foi simulada automaticamente até a bandeira quadriculada (Volta ${sim.totalLaps}/${sim.totalLaps}).</div>
          </div>

          <div class="p-3.5 rounded-lg bg-pit-bg/80 border border-pit-border space-y-2">
            <div class="text-[11px] font-mono uppercase text-amber-300 font-bold">Pódio Final Simulado — ${sim.circuit.name}</div>
            ${podium
              .map(
                (car, i) => `
              <div class="flex items-center justify-between text-xs py-1 ${i < 2 ? 'border-b border-pit-border/50' : ''}">
                <div class="flex items-center gap-2">
                  <span class="font-mono font-bold ${i === 0 ? 'text-amber-300' : 'text-slate-300'} w-6">P${i + 1}</span>
                  ${renderPixelHelmetSVG(car.isPlayer ? getState().driver.id : car.id, 'w-5 h-5')}
                  <span class="text-white font-semibold">${car.driver}</span>
                  <span class="text-[10px] text-slate-400">(${car.team})</span>
                </div>
                <span class="font-mono text-[11px] text-emerald-400">+${POINTS_TABLE[i]} PTS</span>
              </div>
            `
              )
              .join('')}
          </div>

          <div class="flex items-center justify-between text-xs font-mono text-slate-300 bg-pit-bg/50 px-3 py-2 rounded-lg border border-pit-border">
            <span>Pontos ganhos: <strong class="text-rose-400">0 PTS</strong></span>
            <span>Premiação base: <strong class="text-emerald-400">+$1.20M</strong></span>
          </div>

          <div class="flex justify-end">
            <button id="btn-dnf-confirm" class="px-6 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-mono text-xs font-extrabold uppercase tracking-wider cursor-pointer">
              Ver Classificação Final →
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderIncidentModal(sim, player) {
  const modal = sim.activeIncidentModal;
  const isRed = modal.type === 'RED_FLAG';
  const remaining = sim.totalLaps - sim.currentLap;
  const comp = TIRE_COMPOUNDS[player.compound];
  const weatherInfo = WEATHER_STATES[sim.weather];
  const leader = sim.cars[0];
  const gapToLeader = player.isDNF ? 'DNF' : player.position === 1 ? 'LÍDER' : formatGap(player.totalTime - leader.totalTime);

  return `
    <div class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div class="telemetry-panel rounded-2xl max-w-2xl w-full overflow-hidden border-2 ${
        isRed ? 'border-rose-500 shadow-2xl shadow-rose-500/20' : 'border-amber-400 shadow-2xl shadow-amber-500/20'
      }">
        <div class="px-5 py-4 border-b border-pit-border ${isRed ? 'bg-rose-950/60' : 'bg-amber-950/50'} flex items-center justify-between">
          <div>
            <div class="text-xs font-mono font-bold uppercase tracking-wider ${isRed ? 'text-rose-300' : 'text-amber-300'}">
              ${isRed ? '🔴 BANDEIRA VERMELHA — CORRIDA INTERROMPIDA' : '🟡 SAFETY CAR NA PISTA — JOGO PAUSADO'}
            </div>
            <h3 class="text-lg font-extrabold text-white mt-0.5">Aviso de Acidente / Incidente — Volta ${sim.currentLap}/${sim.totalLaps}</h3>
          </div>
          <span class="px-2.5 py-1 rounded font-mono text-xs font-bold bg-black/40 text-white border border-white/15">
            ${remaining} voltas restantes
          </span>
        </div>

        <div class="p-5 space-y-4">
          <div class="p-3.5 rounded-lg bg-pit-bg border border-pit-border text-xs text-slate-200 leading-relaxed">
            <strong class="text-white">Ocorrência:</strong> ${modal.incidentText}
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div class="p-2.5 rounded-lg bg-pit-bg/70 border border-pit-border">
              <div class="text-[10px] font-mono uppercase text-slate-400">Sua Posição</div>
              <div class="font-mono text-base font-bold text-cyan-300">P${player.position} <span class="text-[11px] text-slate-400">(${gapToLeader})</span></div>
            </div>
            <div class="p-2.5 rounded-lg bg-pit-bg/70 border border-pit-border">
              <div class="text-[10px] font-mono uppercase text-slate-400">Pneu Atual</div>
              <div class="font-mono text-base font-bold text-white">${comp.name} <span class="text-[11px] ${player.tireWear > 65 ? 'text-rose-400' : 'text-emerald-400'}">(${player.tireWear.toFixed(0)}%)</span></div>
            </div>
            <div class="p-2.5 rounded-lg bg-pit-bg/70 border border-pit-border">
              <div class="text-[10px] font-mono uppercase text-slate-400">Clima & Radar</div>
              <div class="text-xs font-semibold text-white mt-0.5">${weatherInfo.icon} ${weatherInfo.label}</div>
              <div class="text-[10px] font-mono text-amber-300">${sim.rainAlert ? `${WEATHER_STATES[sim.rainAlert.targetWeather].label} em ${sim.rainAlert.lapsAway}v` : 'Estável'}</div>
            </div>
            <div class="p-2.5 rounded-lg bg-pit-bg/70 border border-pit-border">
              <div class="text-[10px] font-mono uppercase text-slate-400">${isRed ? 'Custo Pit (Red Flag)' : 'Custo Pit (SC)'}</div>
              <div class="font-mono text-base font-bold text-emerald-400">${isRed ? '0.0s (GRÁTIS)' : `~${(sim.circuit.pitLossTime * 0.55).toFixed(1)}s`}</div>
            </div>
          </div>

          <div class="p-3.5 rounded-lg bg-pit-bg/80 border border-pit-border space-y-2.5">
            <div class="text-xs font-mono font-bold uppercase ${isRed ? 'text-rose-300' : 'text-amber-300'}">
              ${
                isRed
                  ? 'Decisão de Bandeira Vermelha: Escolha o composto para a relargada (troca gratuita)'
                  : 'Decisão de Safety Car: Deseja aproveitar o pit stop reduzido ou ficar na pista?'
              }
            </div>
            <div class="grid grid-cols-5 gap-2">
              ${Object.values(TIRE_COMPOUNDS)
                .map((c) => {
                  const rem = sim.tireAllocation[c.id] ?? 0;
                  const isActive = isRed ? player.nextCompound === c.id : player.nextCompound === c.id;
                  const disabled = rem <= 0 && !(isRed && c.id === sim.redFlagInitialCompound);
                  return `
                    <button data-modal-tire="${c.id}" ${disabled ? 'disabled' : ''} class="py-2 px-1 rounded-lg border text-center transition-all ${
                      disabled
                        ? 'bg-pit-panel/40 border-pit-border/40 text-slate-600 opacity-45 cursor-not-allowed'
                        : isActive
                        ? 'bg-slate-800 border-cyan-400 text-white cursor-pointer'
                        : 'bg-pit-panel border-pit-border text-slate-400 hover:border-slate-500 cursor-pointer'
                    }">
                      <div class="tire-badge ${c.cssClass} mx-auto mb-1">${c.code}</div>
                      <div class="text-[10px] font-mono font-semibold">${c.name}</div>
                      <div class="text-[9px] font-mono ${rem === 0 ? 'text-rose-400' : 'text-emerald-400'}">${rem}x</div>
                    </button>
                  `;
                })
                .join('')}
            </div>

            ${
              !isRed
                ? `
              <div class="flex flex-wrap items-center gap-2 pt-1">
                <button id="btn-modal-sc-box" ${sim.tireAllocation[player.nextCompound] <= 0 ? 'disabled' : ''} class="flex-1 py-2 px-3 rounded-lg font-mono text-xs font-bold border transition-all cursor-pointer ${
                  player.boxThisLap
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : 'bg-pit-panel hover:bg-amber-500/20 text-amber-300 border-amber-500/40'
                }">
                  ${player.boxThisLap ? '✓ BOX CONFIRMADO NESTA VOLTA' : 'CHAMAR PARA O BOX NESTA VOLTA'}
                </button>
                <button id="btn-modal-sc-stay" class="flex-1 py-2 px-3 rounded-lg font-mono text-xs font-bold border transition-all cursor-pointer ${
                  !player.boxThisLap
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400'
                    : 'bg-pit-panel hover:bg-slate-800 text-slate-300 border-pit-border'
                }">
                  ${!player.boxThisLap ? '✓ MANTER NA PISTA' : 'CANCELAR BOX E FICAR NA PISTA'}
                </button>
              </div>
            `
                : ''
            }
          </div>

          <div class="flex justify-end">
            <button id="btn-modal-resume" class="px-6 py-2.5 rounded-lg font-mono text-xs font-extrabold uppercase tracking-wider cursor-pointer ${
              isRed
                ? 'bg-rose-500 hover:bg-rose-400 text-white'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
            }">
              ${isRed ? '▶ Confirmar Pneu & Relargar Corrida' : '▶ Confirmar Decisão & Retomar Corrida'}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderRedFlagBanner(player) {
  const comp = TIRE_COMPOUNDS[player.compound];
  return `
    <div class="telemetry-panel rounded-xl p-4 border-rose-500/70 bg-rose-950/35 flex flex-wrap items-center justify-between gap-4">
      <div>
        <div class="text-xs font-mono font-bold uppercase text-rose-400">🔴 BANDEIRA VERMELHA — SESSÃO INTERROMPIDA</div>
        <h3 class="text-base font-bold text-white mt-0.5">Carros no Pit Lane — Troca de Pneus Liberada (Regra F1)</h3>
        <p class="text-xs text-slate-300 mt-0.5">
          Composto atual: <strong class="text-cyan-300">${comp.name}</strong>.
        </p>
      </div>
      <button id="btn-resume-redflag" class="px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-rose-500/25 cursor-pointer">
        ▶ Relargar Corrida
      </button>
    </div>
  `;
}

function renderLeaderboardRows(sim) {
  const leader = sim.cars[0];
  return sim.cars
    .map((car, idx) => {
      const comp = TIRE_COMPOUNDS[car.compound];
      const gap = idx === 0 ? 0 : car.totalTime - leader.totalTime;
      const interval = idx === 0 ? 0 : car.totalTime - sim.cars[idx - 1].totalTime;

      return `
        <tr id="${car.isPlayer ? 'player-leaderboard-row' : ''}" class="${car.isPlayer ? 'bg-cyan-500/20 font-semibold ring-1 ring-inset ring-cyan-400/50' : 'hover:bg-slate-800/35'} ${car.isDNF ? 'opacity-45' : ''}">
          <td class="py-1.5 px-2.5 text-center font-mono font-bold ${idx < 3 && !car.isDNF ? 'text-amber-300' : 'text-slate-300'} tabular-nums">
            ${car.isDNF ? 'DNF' : car.position}
          </td>
          <td class="py-1.5 px-2">
            <div class="flex items-center gap-2">
              ${renderPixelHelmetSVG(car.isPlayer ? getState().driver.id : car.id, 'w-5 h-5')}
              <div>
                <div class="text-white leading-tight flex items-center gap-1.5">
                  <span class="font-mono text-[10px] text-amber-300 font-bold">#${car.number || '?'}</span>
                  <span>${car.driver}</span>
                  ${car.isPlayer ? '<span class="text-[9px] font-mono px-1 rounded bg-cyan-500 text-slate-950 font-bold">VOCÊ</span>' : ''}
                  ${car.boxThisLap && !car.isDNF ? '<span class="text-[9px] font-mono px-1 rounded bg-amber-500 text-slate-950 font-bold">IN PIT</span>' : ''}
                </div>
                <div class="text-[10px] text-slate-400 flex items-center gap-1">
                  ${car.nationality ? renderFlagSVG(car.nationality, 'w-3.5 h-2.5') : ''}
                  <span>${car.countryName ? `${car.countryName} · ` : ''}${car.team}</span>
                </div>
              </div>
            </div>
          </td>
          <td class="py-1.5 px-2 text-center">
            <span class="tire-badge ${comp.cssClass}" title="${comp.name}">${comp.code}</span>
          </td>
          <td class="py-1.5 px-2 text-center font-mono tabular-nums">
            <div class="text-slate-200">${car.tireAge}v</div>
            <div class="w-10 h-1 bg-slate-800 rounded-full mx-auto mt-0.5 overflow-hidden">
              <div class="h-full ${car.tireWear > 70 ? 'bg-rose-500' : car.tireWear > 45 ? 'bg-amber-400' : 'bg-emerald-400'}" style="width: ${Math.max(5, 100 - car.tireWear)}%"></div>
            </div>
          </td>
          <td class="py-1.5 px-2 text-right font-mono text-slate-200 tabular-nums">
            ${car.isDNF ? `<span class="text-rose-400 font-bold">${car.dnfCode || 'DNF'}</span>` : formatLapTime(car.lastLapTime)}
          </td>
          <td class="py-1.5 px-2 text-right font-mono text-slate-300 tabular-nums">
            ${car.isDNF ? '---' : idx === 0 ? '<span class="text-cyan-400 font-bold">LÍDER</span>' : formatGap(gap)}
          </td>
          <td class="py-1.5 px-2.5 text-right font-mono text-slate-400 tabular-nums">
            ${car.isDNF || idx === 0 ? '-' : `+${interval.toFixed(2)}s`}
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderFinishBanner(sim, state, circuits) {
  const player = sim.cars.find((c) => c.isPlayer);
  const { points, prizeMoney } = calculatePointsAndPrize(player.position, player.isDNF);
  const totalRounds = circuits.length || 24;
  const isFinalRound = state.currentRound >= totalRounds;

  return `
    <div class="shrink-0 telemetry-panel rounded-xl p-3 border-emerald-500/40 bg-emerald-950/20 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        ${renderTeamLogoSVG(state.teamId, player.color, player.secondaryColor, 'w-10 h-10 hidden sm:block')}
        <div>
          <div class="text-[11px] font-mono font-bold uppercase text-emerald-400">FIM DE PROVA // ${sim.circuit.name}</div>
          <h3 class="text-base font-bold text-white">
            ${player.isDNF ? `Abandono (${player.dnfReason})` : `${player.driver} cruzou em P${player.position}!`}
          </h3>
          <div class="flex items-center gap-4 text-[11px] font-mono text-slate-300">
            <span>Pontos: <strong class="text-amber-300">+${points} PTS</strong></span>
            <span>Premiação: <strong class="text-emerald-400">+${formatCurrency(prizeMoney)}</strong></span>
            <span>Pit Stops: <strong>${player.pitStops}</strong></span>
          </div>
        </div>
      </div>
      <button id="btn-finish-round" class="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/20 cursor-pointer">
        ${isFinalRound ? 'Ver Propostas de Contrato & Nova Temporada →' : 'Avançar para Próxima Etapa (HQ) →'}
      </button>
    </div>
  `;
}

function bindPhase3Events(container, state, circuits, driversAndParts, showToast) {
  const sim = raceSim;
  const player = sim.cars.find((c) => c.isPlayer);
  const totalRounds = circuits.length || 24;

  // Start Race button
  container.querySelector('#btn-race-start')?.addEventListener('click', () => {
    if (sim.finished || sim.trackFlag === 'RED_FLAG' || sim.activeIncidentModal || sim.activeDecisionModal) return;
    setRaceSpeed(1, container, state, circuits, driversAndParts, showToast);
  });

  // Speed controls (0 = Pause, 1 = 1x, 2 = 2x, 3 = 3x)
  container.querySelectorAll('[data-race-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (sim.finished || sim.trackFlag === 'RED_FLAG' || sim.activeIncidentModal || sim.activeDecisionModal) return;
      const spd = Number(btn.getAttribute('data-race-speed'));
      setRaceSpeed(spd, container, state, circuits, driversAndParts, showToast);
    });
  });

  // Engineer Decision Modal option clicks
  container.querySelectorAll('[data-decision-option]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modal = sim.activeDecisionModal;
      if (!modal || modal.solved) return;
      const optId = btn.getAttribute('data-decision-option');
      const selected = modal.options.find((o) => o.id === optId);
      if (!selected) return;

      const outcome = selected.isCorrect ? modal.scenario.reward : modal.scenario.penalty;
      modal.solved = true;
      modal.selectedOptionId = optId;
      modal.isCorrect = selected.isCorrect;
      modal.resultSummary = outcome.summary;

      player.totalTime = Math.max(0, player.totalTime + (outcome.timeGain || 0));
      player.tireWear = Math.max(0, Math.min(100, player.tireWear + (outcome.wearDelta || 0)));

      sim.logs.push({
        lap: sim.currentLap,
        type: selected.isCorrect ? 'SUCCESS' : 'DANGER',
        text: `DECISÃO DE CORRIDA: ${outcome.summary}`
      });

      renderRaceUI(container, state, circuits, driversAndParts, showToast);
    });
  });

  container.querySelector('#btn-decision-resume')?.addEventListener('click', () => {
    sim.activeDecisionModal = null;
    setRaceSpeed(1, container, state, circuits, driversAndParts, showToast);
  });

  // Incident Modal events (SC & Red Flag)
  container.querySelectorAll('[data-modal-tire]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const compId = btn.getAttribute('data-modal-tire');
      if (sim.trackFlag === 'RED_FLAG') {
        player.nextCompound = compId;
        sim.redFlagTireChanged = compId !== sim.redFlagInitialCompound;
      } else {
        player.nextCompound = compId;
      }
      renderRaceUI(container, state, circuits, driversAndParts, showToast);
    });
  });

  container.querySelector('#btn-modal-sc-box')?.addEventListener('click', () => {
    if (player.isDNF || sim.tireAllocation[player.nextCompound] <= 0) return;
    player.boxThisLap = true;
    renderRaceUI(container, state, circuits, driversAndParts, showToast);
  });

  container.querySelector('#btn-modal-sc-stay')?.addEventListener('click', () => {
    player.boxThisLap = false;
    renderRaceUI(container, state, circuits, driversAndParts, showToast);
  });

  container.querySelector('#btn-modal-resume')?.addEventListener('click', () => {
    const wasRed = sim.trackFlag === 'RED_FLAG';
    sim.activeIncidentModal = null;
    if (wasRed) {
      const chosen = player.nextCompound;
      if (chosen !== sim.redFlagInitialCompound && sim.tireAllocation[chosen] > 0) {
        sim.tireAllocation[chosen] -= 1;
        player.compound = chosen;
        player.tireWear = 0;
        player.tireAge = 0;
        showToast(`Pneu ${TIRE_COMPOUNDS[chosen].name} equipado na Bandeira Vermelha! (${sim.tireAllocation[chosen]}x restantes)`, 'success');
      }
      sim.trackFlag = 'GREEN';
      sim.logs.push({
        lap: sim.currentLap,
        type: 'SUCCESS',
        text: `RELARGADA AUTORIZADA! Bandeira verde agitada em ${sim.circuit.name}.`
      });
    }
    setRaceSpeed(1, container, state, circuits, driversAndParts, showToast);
  });

  // Tire selection on Command Panel
  container.querySelectorAll('[data-select-tire]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const compId = btn.getAttribute('data-select-tire');
      if (sim.tireAllocation[compId] <= 0 && !(sim.currentLap === 0 && player.compound === compId)) {
        showToast(`Sem jogos disponíveis de ${TIRE_COMPOUNDS[compId].name}!`, 'error');
        return;
      }
      if (sim.currentLap === 0) {
        player.compound = compId;
        player.nextCompound = compId;
      } else {
        player.nextCompound = compId;
      }
      renderRaceUI(container, state, circuits, driversAndParts, showToast);
    });
  });

  // Engine mode
  container.querySelectorAll('[data-engine-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      player.engineMode = btn.getAttribute('data-engine-mode');
      renderRaceUI(container, state, circuits, driversAndParts, showToast);
    });
  });

  // BOX THIS LAP
  container.querySelector('#btn-box-this-lap')?.addEventListener('click', () => {
    if (sim.currentLap === 0 || sim.finished || player.isDNF || sim.trackFlag === 'RED_FLAG') return;
    if (!player.boxThisLap && sim.tireAllocation[player.nextCompound] <= 0) {
      showToast(`Sem jogos disponíveis de ${TIRE_COMPOUNDS[player.nextCompound].name}! Escolha outro composto.`, 'error');
      return;
    }
    player.boxThisLap = !player.boxThisLap;
    if (player.boxThisLap) {
      sim.logs.push({
        lap: sim.currentLap,
        type: 'ALERT',
        text: `Box confirmado para o fim da volta! Próximo pneu: ${TIRE_COMPOUNDS[player.nextCompound].name}.`
      });
    }
    renderRaceUI(container, state, circuits, driversAndParts, showToast);
  });

  // Resume from Red Flag banner
  container.querySelector('#btn-resume-redflag')?.addEventListener('click', () => {
    sim.trackFlag = 'GREEN';
    sim.logs.push({
      lap: sim.currentLap,
      type: 'SUCCESS',
      text: `RELARGADA AUTORIZADA! Bandeira verde agitada em ${sim.circuit.name}.`
    });
    setRaceSpeed(1, container, state, circuits, driversAndParts, showToast);
  });

  // Chart mode toggle
  container.querySelectorAll('[data-chart-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sim.chartMode = btn.getAttribute('data-chart-mode');
      renderRaceUI(container, state, circuits, driversAndParts, showToast);
    });
  });

  container.querySelector('#btn-dnf-confirm')?.addEventListener('click', () => {
    sim.activeDNFModal = null;
    renderRaceUI(container, state, circuits, driversAndParts, showToast);
  });

  // Finish Round CTA
  container.querySelector('#btn-finish-round')?.addEventListener('click', () => {
    if (state.currentRound >= totalRounds) {
      const worldTeams = state.meta.worldTeams || driversAndParts.teams;
      const currentTeam = worldTeams.find((t) => t.id === state.teamId) || worldTeams[10];
      state.meta.seasonReview = evaluateSeasonAndGenerateOffers({
        seasonPoints: state.meta.seasonPoints || 0,
        raceHistory: state.meta.raceHistory || [],
        currentTeam,
        allTeams: worldTeams
      });
      saveGame();
      destroyPhase3Race();
      setPhase(1);
      return;
    }
    state.currentRound += 1;
    destroyPhase3Race();
    resetWeekendModifiers();
    setPhase(1);
  });
}

function setRaceSpeed(spd, container, state, circuits, driversAndParts, showToast) {
  raceSim.speedMultiplier = spd;
  if (raceTimer) {
    clearInterval(raceTimer);
    raceTimer = null;
  }
  if (spd > 0) {
    // Commit starting tire set once the lights go out
    if (!raceSim.startingTireCommitted) {
      const player = raceSim.cars.find((c) => c.isPlayer);
      if (player && raceSim.tireAllocation[player.compound] > 0) {
        raceSim.tireAllocation[player.compound] -= 1;
      }
      raceSim.startingTireCommitted = true;
    }
    // 2x slower lap pacing: 1x = 3000ms, 2x = 1500ms, 3x = 1000ms
    const intervalMs = spd === 1 ? 3000 : spd === 2 ? 1500 : 1000;
    raceSim.lapDurationMs = intervalMs;
    raceSim.lastLapTimestamp = performance.now();
    raceTimer = setInterval(() => {
      stepRaceLap(container, state, circuits, driversAndParts, showToast);
    }, intervalMs);
  }
  renderRaceUI(container, state, circuits, driversAndParts, showToast);
}

function simulateLapStep(sim) {
  sim.currentLap += 1;
  sim.lastLapTimestamp = performance.now();

  handleWeatherEvolution(sim);

  if (sim.trackFlag === 'SC') {
    sim.scLapsRemaining -= 1;
    if (sim.scLapsRemaining <= 0) {
      sim.trackFlag = 'GREEN';
      sim.logs.push({
        lap: sim.currentLap,
        type: 'SUCCESS',
        text: 'SAFETY CAR RECOLHEU! Bandeira verde — corrida retomada!'
      });
    }
  }

  let incidentTriggeredThisLap = null;
  let incidentTextThisLap = '';

  sim.cars.forEach((car) => {
    if (car.isDNF) return;

    const isSC = sim.trackFlag === 'SC';
    const modeStress = ENGINE_MODES[car.engineMode].reliabilityStress;

    if (!isSC && sim.currentLap > 1) {
      const mechProb = ((1 - car.reliability) / sim.totalLaps) * 0.85 * modeStress;
      const wetRisk = sim.wetness > 0.45 ? 0.0025 : 0.0007;
      const wornTireRisk = car.tireWear > 80 ? 0.003 : 0;
      const crashProb = wetRisk + wornTireRisk + (car.engineMode === 'PUSH' ? 0.0006 : 0);

      const roll = Math.random();
      if (roll < mechProb) {
        const fail = MECHANICAL_FAILURES[Math.floor(Math.random() * MECHANICAL_FAILURES.length)];
        car.isDNF = true;
        car.dnfCode = fail.code;
        car.dnfReason = fail.label;
        car.totalTime += 99999;
        incidentTriggeredThisLap = incidentTriggeredThisLap || 'MECHANICAL';
        incidentTextThisLap = `${car.driver} (${car.team}) abandonou em trecho perigoso: ${fail.label}.`;
        sim.logs.push({
          lap: sim.currentLap,
          type: car.isPlayer ? 'DANGER' : 'ALERT',
          text: `${car.driver} (${car.team}) abandonou: ${fail.label}!`
        });
        return;
      } else if (roll < mechProb + crashProb) {
        const crash = CRASH_REASONS[Math.floor(Math.random() * CRASH_REASONS.length)];
        car.isDNF = true;
        car.dnfCode = crash.code;
        car.dnfReason = crash.label;
        car.totalTime += 99999;
        incidentTriggeredThisLap = 'CRASH';
        incidentTextThisLap = `${car.driver} (${car.team}) sofreu ${crash.label}!`;
        sim.logs.push({
          lap: sim.currentLap,
          type: 'DANGER',
          text: `INCIDENTE! ${car.driver} (${car.team}) sofreu ${crash.label}!`
        });
        return;
      }

      if (!car.boxThisLap && Math.random() < 0.0018) {
        car.boxThisLap = true;
        car.extraPitTime = 5.5;
        if (car.isPlayer) {
          sim.logs.push({
            lap: sim.currentLap,
            type: 'DANGER',
            text: `DANO NA ASA DIANTEIRA! Box obrigatório nesta volta (+5.5s de reparo).`
          });
        }
      }
    }

    if (!car.isPlayer) {
      evaluateAIStrategy(car, sim);
    }

    let isPitting = car.boxThisLap;
    if (car.isPlayer && isPitting) {
      if (sim.tireAllocation[car.nextCompound] <= 0) {
        const fallback = Object.keys(sim.tireAllocation).find((k) => sim.tireAllocation[k] > 0);
        if (fallback) {
          car.nextCompound = fallback;
        } else {
          isPitting = false;
          car.boxThisLap = false;
        }
      }
    }

    const effectivePitLoss = isSC ? sim.circuit.pitLossTime * 0.55 : sim.circuit.pitLossTime;

    let lapTime = calculateLapTime({
      baseLapTime: sim.circuit.baseLapTime,
      carPaceDelta: car.carPaceDelta,
      driverPaceRating: car.driverPaceRating,
      consistency: car.consistency,
      tireManagement: car.tireManagement,
      rainSkill: car.rainSkill,
      compoundId: car.compound,
      tireWearPercent: car.tireWear,
      engineModeId: car.engineMode,
      setupBonusPace: car.setupBonusPace,
      currentLap: sim.currentLap,
      totalLaps: sim.totalLaps,
      wetness: sim.wetness,
      isInPit: isPitting,
      pitLossTime: effectivePitLoss + car.extraPitTime
    });

    if (isSC) {
      lapTime = sim.circuit.baseLapTime * 1.35 + (isPitting ? effectivePitLoss : 0);
    }

    car.lastLapTime = lapTime;
    if (!isPitting && !isSC && lapTime < car.bestLapTime) {
      car.bestLapTime = lapTime;
    }
    car.totalTime += lapTime;

    if (isPitting) {
      if (car.isPlayer && sim.tireAllocation[car.nextCompound] > 0) {
        sim.tireAllocation[car.nextCompound] -= 1;
      }
      car.compound = car.nextCompound;
      car.tireAge = 0;
      car.tireWear = 0;
      car.extraPitTime = 0;
      car.pitStops += 1;
      car.boxThisLap = false;
      if (car.isPlayer) {
        sim.logs.push({
          lap: sim.currentLap,
          type: 'SUCCESS',
          text: `Pit stop concluído! ${car.driver} voltou de ${TIRE_COMPOUNDS[car.compound].name} (${sim.tireAllocation[car.compound]}x restantes).`
        });
      }
    } else {
      car.tireAge += 1;
      const scWearFactor = isSC ? 0.35 : 1.0;
      const wearAdded =
        calculateSingleLapTireWear({
          compoundId: car.compound,
          driverTireMgmt: car.tireManagement,
          circuitTireStress: sim.circuit.tireStress,
          engineModeId: car.engineMode,
          setupBonusTireWear: car.setupBonusTireWear,
          chassisTireWearFactor: car.chassisTireWearFactor,
          wetness: sim.wetness
        }) * scWearFactor;

      car.tireWear = Math.min(100, car.tireWear + wearAdded);

      if (car.isPlayer && car.tireWear >= 74 && car.tireAge > 3 && sim.currentLap < sim.totalLaps - 2) {
        sim.logs.push({
          lap: sim.currentLap,
          type: 'ALERT',
          text: `ALERTA DE PNEU: Desgaste em ${car.tireWear.toFixed(0)}%! Janela de box aberta.`
        });
      }
    }
  });

  sim.cars.sort((a, b) => {
    if (a.isDNF !== b.isDNF) return a.isDNF ? 1 : -1;
    return a.totalTime - b.totalTime;
  });

  const leaderTime = sim.cars[0].totalTime;

  if (sim.trackFlag === 'SC') {
    sim.cars.forEach((car, idx) => {
      if (!car.isDNF && idx > 0) {
        const targetGap = idx * 0.55;
        const currentGap = car.totalTime - leaderTime;
        if (currentGap > targetGap) {
          car.totalTime = leaderTime + targetGap + (currentGap - targetGap) * 0.25;
        }
      }
    });
  }

  sim.cars.forEach((car, idx) => {
    car.position = idx + 1;
    if (!car.isDNF) {
      car.lapHistory.push({
        lap: sim.currentLap,
        lapTime: car.lastLapTime,
        gapToLeader: Number((car.totalTime - leaderTime).toFixed(2)),
        pos: car.position
      });
    }
  });

  return { incidentTriggeredThisLap, incidentTextThisLap };
}

function applyFinalRaceResults(sim, state, circuits, driversAndParts, showToast) {
  if (sim.resultsApplied) return;

  const player = sim.cars.find((c) => c.isPlayer);
  const { points, prizeMoney } = calculatePointsAndPrize(player.position, player.isDNF);
  state.teamPoints += points;
  state.meta.seasonPoints = (state.meta.seasonPoints || 0) + points;
  state.budget += prizeMoney;
  state.meta.raceHistory.push({
    round: state.currentRound,
    circuit: sim.circuit.name,
    position: player.isDNF ? 'DNF' : player.position,
    points,
    prizeMoney
  });

  // Update Driver & Constructor Championship Standings for all 22 drivers / 11 teams
  if (!state.meta.driverStandings) state.meta.driverStandings = {};
  if (!state.meta.constructorStandings) state.meta.constructorStandings = {};
  if (!state.meta.driverWins) state.meta.driverWins = {};
  if (!state.meta.driverPodiums) state.meta.driverPodiums = {};

  sim.cars.forEach((c) => {
    if (c.isDNF) return;
    const drvId = c.isPlayer ? state.driver.id : c.id;
    const pts = c.position <= POINTS_TABLE.length ? POINTS_TABLE[c.position - 1] : 0;
    if (pts > 0) {
      state.meta.driverStandings[drvId] = (state.meta.driverStandings[drvId] || 0) + pts;
      if (c.teamId) {
        state.meta.constructorStandings[c.teamId] = (state.meta.constructorStandings[c.teamId] || 0) + pts;
      }
    }
    if (c.position === 1) {
      state.meta.driverWins[drvId] = (state.meta.driverWins[drvId] || 0) + 1;
    }
    if (c.position <= 3) {
      state.meta.driverPodiums[drvId] = (state.meta.driverPodiums[drvId] || 0) + 1;
    }
  });

  const totalRounds = circuits.length || 24;
  if (state.meta.worldDrivers && state.meta.worldTeams) {
    const resultsMap = new Map();
    sim.cars.forEach((c) => {
      const drvId = c.isPlayer ? state.driver.id : c.id;
      resultsMap.set(drvId, { position: c.position, isDNF: c.isDNF });
    });
    const isSeasonEnd = state.currentRound >= totalRounds;
    const updates = evolveDriversAfterRace(
      state.meta.worldDrivers,
      driversAndParts.developmentProfiles,
      resultsMap,
      isSeasonEnd
    );
    updateDriverMarketValues({
      driversList: state.meta.worldDrivers,
      driverStandings: state.meta.driverStandings,
      raceResultsMap: resultsMap,
      evolutionUpdates: updates,
      isSeasonEnd
    });
    evolveTeamsAfterRace(state.meta.worldTeams, state.teamId, isSeasonEnd);
    state.meta.lastEvolutionUpdates = updates;

    const evolvedPlayerDrv = state.meta.worldDrivers.find((d) => d.id === state.driver.id);
    if (evolvedPlayerDrv) {
      state.driver.paceRating = evolvedPlayerDrv.paceRating;
      state.driver.consistency = evolvedPlayerDrv.consistency;
      state.driver.tireManagement = evolvedPlayerDrv.tireManagement;
      state.driver.rainSkill = evolvedPlayerDrv.rainSkill;
      state.driver.marketValue = evolvedPlayerDrv.marketValue;
      state.driver.marketValueDelta = evolvedPlayerDrv.marketValueDelta;
      state.driver.salary = evolvedPlayerDrv.salary;
    }
  }

  sim.resultsApplied = true;
  saveGame();
  notify();
  if (!player.isDNF) {
    showToast(`Corrida finalizada! P${player.position} (+${points} PTS, +${formatCurrency(prizeMoney)})`, 'success');
  }
}

function stepRaceLap(container, state, circuits, driversAndParts, showToast) {
  const sim = raceSim;
  if (!sim || sim.finished || sim.trackFlag === 'RED_FLAG' || sim.activeIncidentModal || sim.activeDecisionModal || sim.activeDNFModal) return;

  const { incidentTriggeredThisLap, incidentTextThisLap } = simulateLapStep(sim);
  const playerCar = sim.cars.find((c) => c.isPlayer);

  // If Player suffered a DNF, immediately stop, fast-forward remaining laps, and show DNF pop-up!
  if (playerCar && playerCar.isDNF) {
    const dnfLap = sim.currentLap;
    if (raceTimer) {
      clearInterval(raceTimer);
      raceTimer = null;
    }
    sim.speedMultiplier = 0;
    sim.trackFlag = 'GREEN';
    sim.activeIncidentModal = null;
    sim.activeDecisionModal = null;

    while (sim.currentLap < sim.totalLaps) {
      simulateLapStep(sim);
    }

    sim.finished = true;
    applyFinalRaceResults(sim, state, circuits, driversAndParts, showToast);

    sim.activeDNFModal = {
      reason: playerCar.dnfReason,
      code: playerCar.dnfCode,
      lap: dnfLap,
      podium: sim.cars.filter((c) => !c.isDNF).slice(0, 3)
    };
    showToast(`${playerCar.driver} abandonou a prova (${playerCar.dnfCode})!`, 'error');
    renderRaceUI(container, state, circuits, driversAndParts, showToast);
    return;
  }

  // 5. Trigger Safety Car or Red Flag after incident
  let flagTriggeredThisLap = false;
  if (sim.currentLap < sim.totalLaps - 1 && incidentTriggeredThisLap && sim.trackFlag === 'GREEN') {
    const flagRoll = Math.random();
    if (incidentTriggeredThisLap === 'CRASH' && flagRoll < 0.28) {
      triggerRedFlag(sim, showToast, incidentTextThisLap);
      flagTriggeredThisLap = true;
    } else if (flagRoll < 0.75) {
      sim.trackFlag = 'SC';
      sim.scLapsRemaining = 3;
      sim.speedMultiplier = 0;
      if (raceTimer) {
        clearInterval(raceTimer);
        raceTimer = null;
      }
      sim.activeIncidentModal = {
        type: 'SC',
        incidentText: incidentTextThisLap
      };
      sim.logs.push({
        lap: sim.currentLap,
        type: 'ALERT',
        text: '🟡 SAFETY CAR NA PISTA! Jogo pausado aguardando decisão de estratégia.'
      });
      showToast('Safety Car acionado! Decida sua estratégia.', 'info');
      flagTriggeredThisLap = true;
    }
  } else if (
    sim.currentLap < sim.totalLaps - 2 &&
    sim.weather === 'HEAVY_RAIN' &&
    sim.trackFlag === 'GREEN' &&
    Math.random() < 0.08
  ) {
    triggerRedFlag(sim, showToast, 'Chuva torrencial e visibilidade zero na pista!');
    flagTriggeredThisLap = true;
  }

  // 6. Trigger Scheduled Engineer Decision (if no SC/Red Flag and player active)
  if (!flagTriggeredThisLap && sim.currentLap < sim.totalLaps - 1 && playerCar && !playerCar.isDNF) {
    const pendingSit = sim.scheduledSituations.find((s) => !s.triggered && sim.currentLap >= s.triggerLap);
    if (pendingSit) {
      pendingSit.triggered = true;
      sim.speedMultiplier = 0;
      if (raceTimer) {
        clearInterval(raceTimer);
        raceTimer = null;
      }
      sim.activeDecisionModal = {
        scenario: pendingSit.scenario,
        options: shuffleArray(pendingSit.scenario.options),
        solved: false,
        selectedOptionId: null,
        isCorrect: null,
        resultSummary: null
      };
      showToast(`Rádio de ${playerCar.driver}: Decisão estratégica necessária!`, 'info');
    }
  }

  // 7. Check race finish
  if (sim.currentLap >= sim.totalLaps) {
    sim.finished = true;
    sim.speedMultiplier = 0;
    if (raceTimer) {
      clearInterval(raceTimer);
      raceTimer = null;
    }
    applyFinalRaceResults(sim, state, circuits, driversAndParts, showToast);
  }

  renderRaceUI(container, state, circuits, driversAndParts, showToast);
}

function triggerRedFlag(sim, showToast, customMsg) {
  sim.trackFlag = 'RED_FLAG';
  sim.speedMultiplier = 0;
  if (raceTimer) {
    clearInterval(raceTimer);
    raceTimer = null;
  }

  const player = sim.cars.find((c) => c.isPlayer);
  if (player) {
    sim.redFlagInitialCompound = player.compound;
    player.nextCompound = player.compound;
    sim.redFlagTireChanged = false;
  }

  const leaderTime = sim.cars[0].totalTime;
  sim.cars.forEach((car, idx) => {
    if (!car.isDNF) {
      car.totalTime = leaderTime + idx * 0.4;
      car.boxThisLap = false;
      if (!car.isPlayer) {
        const remaining = sim.totalLaps - sim.currentLap;
        let optComp = 'MEDIUM';
        if (sim.wetness > 0.6) optComp = 'WET';
        else if (sim.wetness > 0.2) optComp = 'INTER';
        else optComp = remaining <= 14 ? 'SOFT' : remaining <= 28 ? 'MEDIUM' : 'HARD';
        car.compound = optComp;
        car.nextCompound = optComp;
        car.tireAge = 0;
        car.tireWear = 0;
      }
    }
  });

  sim.activeIncidentModal = {
    type: 'RED_FLAG',
    incidentText: customMsg || 'Acidente bloqueando a pista.'
  };

  sim.logs.push({
    lap: sim.currentLap,
    type: 'DANGER',
    text: `🔴 BANDEIRA VERMELHA! ${customMsg || 'Acidente bloqueando a pista.'} Troca de pneus liberada nos boxes!`
  });
  showToast('Bandeira Vermelha! Troca de pneus liberada.', 'error');
}

function handleWeatherEvolution(sim) {
  if (sim.circuit.noRain || sim.circuit.rainProbability === 0) {
    sim.weather = 'DRY';
    sim.wetness = 0;
    sim.rainAlert = null;
    return;
  }

  if (sim.rainAlert) {
    sim.rainAlert.lapsAway -= 1;
    if (sim.rainAlert.lapsAway <= 0) {
      const target = sim.rainAlert.targetWeather;
      sim.rainAlert = null;
      if (Math.random() < 0.82) {
        sim.weather = target;
        sim.logs.push({
          lap: sim.currentLap,
          type: 'ALERT',
          text: `🌧️ MUDANÇA CLIMÁTICA: ${WEATHER_STATES[target].label} começou a cair na pista!`
        });
      } else {
        sim.logs.push({
          lap: sim.currentLap,
          type: 'INFO',
          text: `RADAR: A célula de chuva desviou do circuito. Pista permanece ${WEATHER_STATES[sim.weather].label}.`
        });
      }
    }
  } else if (sim.currentLap >= sim.nextWeatherEventLap && sim.currentLap < sim.totalLaps - 3) {
    sim.nextWeatherEventLap = sim.currentLap + Math.floor(Math.random() * 7) + 6;
    const roll = Math.random();

    if (sim.weather === 'DRY' || sim.weather === 'CLOUDY') {
      if (roll < sim.circuit.rainProbability + 0.15) {
        const rainTypes = ['LIGHT_RAIN', 'MEDIUM_RAIN', 'HEAVY_RAIN'];
        const weights = [0.48, 0.34, 0.18];
        const r = Math.random();
        const chosen = r < weights[0] ? rainTypes[0] : r < weights[0] + weights[1] ? rainTypes[1] : rainTypes[2];
        const lapsAway = Math.floor(Math.random() * 3) + 2;
        sim.rainAlert = { targetWeather: chosen, lapsAway };
        sim.logs.push({
          lap: sim.currentLap,
          type: 'ALERT',
          text: `⚠️ AVISO DE CHUVA: ${WEATHER_STATES[chosen].label} prevista para daqui a ~${lapsAway} voltas!`
        });
      } else if (sim.weather === 'DRY') {
        sim.weather = 'CLOUDY';
      }
    } else {
      if (roll < 0.45) {
        sim.weather = 'CLOUDY';
        sim.logs.push({
          lap: sim.currentLap,
          type: 'SUCCESS',
          text: 'CLIMA: A chuva parou! A pista começará a secar gradualmente.'
        });
      } else if (roll < 0.72 && sim.weather === 'LIGHT_RAIN') {
        sim.weather = 'MEDIUM_RAIN';
        sim.logs.push({ lap: sim.currentLap, type: 'ALERT', text: 'CLIMA: Chuva apertou para Chuva Média!' });
      } else if (roll < 0.85 && sim.weather === 'MEDIUM_RAIN') {
        sim.weather = 'HEAVY_RAIN';
        sim.logs.push({ lap: sim.currentLap, type: 'DANGER', text: 'CLIMA: Tempestade! Chuva Forte na pista!' });
      }
    }
  }

  const targetWet = WEATHER_STATES[sim.weather].wetnessTarget;
  sim.wetness = sim.wetness + (targetWet - sim.wetness) * 0.35;
}

function evaluateAIStrategy(car, sim) {
  const remainingLaps = sim.totalLaps - sim.currentLap;
  if (remainingLaps <= 1 || car.boxThisLap) return;

  const isDryTire = ['SOFT', 'MEDIUM', 'HARD'].includes(car.compound);
  const needsWet = sim.wetness > 0.62 && car.compound !== 'WET';
  const needsInter = sim.wetness > 0.22 && sim.wetness <= 0.62 && car.compound !== 'INTER';
  const needsDry = sim.wetness < 0.12 && !isDryTire;

  if (needsWet) {
    car.nextCompound = 'WET';
    car.boxThisLap = true;
    return;
  }
  if (needsInter) {
    car.nextCompound = 'INTER';
    car.boxThisLap = true;
    return;
  }
  if (needsDry) {
    car.nextCompound = remainingLaps <= 14 ? 'SOFT' : remainingLaps <= 28 ? 'MEDIUM' : 'HARD';
    car.boxThisLap = true;
    return;
  }

  const threshold = TIRE_COMPOUNDS[car.compound].cliffThreshold - 4;
  if (car.tireWear >= threshold && remainingLaps >= 4) {
    if (sim.wetness > 0.62) car.nextCompound = 'WET';
    else if (sim.wetness > 0.22) car.nextCompound = 'INTER';
    else car.nextCompound = remainingLaps <= 14 ? 'SOFT' : remainingLaps <= 28 ? 'MEDIUM' : 'HARD';
    car.boxThisLap = true;
  }
}

function initLiveChart(sim) {
  if (typeof window.Chart === 'undefined') return;
  const ctx = document.getElementById('race-live-chart')?.getContext('2d');
  if (!ctx) return;

  if (liveChartInstance) {
    liveChartInstance.destroy();
    liveChartInstance = null;
  }

  const player = sim.cars.find((c) => c.isPlayer);
  const topRivals = sim.cars.filter((c) => !c.isPlayer && !c.isDNF).slice(0, 2);
  const trackedCars = [player, ...topRivals].filter(Boolean);

  const maxLap = sim.currentLap;
  const startLap = Math.max(1, maxLap - 9);
  const labels = [];
  for (let l = startLap; l <= maxLap; l++) {
    labels.push(`V${l}`);
  }

  const datasets = trackedCars.map((car) => {
    const data = labels.map((_, idx) => {
      const targetLap = startLap + idx;
      const rec = car.lapHistory.find((h) => h.lap === targetLap);
      if (!rec) return null;
      return sim.chartMode === 'GAP' ? rec.gapToLeader : Number(rec.lapTime.toFixed(3));
    });

    return {
      label: car.isPlayer ? `${car.driver} (Você)` : car.driver,
      data,
      borderColor: car.color,
      backgroundColor: car.color,
      borderWidth: car.isPlayer ? 2.5 : 1.7,
      borderDash: car.isPlayer ? [] : [4, 3],
      tension: 0.25,
      pointRadius: 2.5
    };
  });

  liveChartInstance = new window.Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: {
          labels: { color: '#cbd5e1', font: { family: 'JetBrains Mono', size: 10 } }
        }
      },
      scales: {
        x: {
          ticks: { color: '#64748b', font: { family: 'JetBrains Mono', size: 10 } },
          grid: { color: 'rgba(51, 65, 85, 0.25)' }
        },
        y: {
          reverse: sim.chartMode === 'GAP',
          ticks: {
            color: '#94a3b8',
            font: { family: 'JetBrains Mono', size: 10 },
            callback: (val) => (sim.chartMode === 'GAP' ? `+${val}s` : `${val}s`)
          },
          grid: { color: 'rgba(51, 65, 85, 0.3)' }
        }
      }
    }
  });
}
