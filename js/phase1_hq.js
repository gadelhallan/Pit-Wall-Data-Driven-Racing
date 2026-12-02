/**
 * APEX PIT WALL / Pit Wall: Data-Driven Racing
 * Phase 1 (Setup, HQ & Scouting), Phase 4 (Standings), Phase 5 (Data-Driven R&D Lab)
 */

import { getState, saveGame, notify, setPhase, resetWeekendModifiers } from './state.js?v=8';
import {
  formatCurrency,
  calculateCarPerformance,
  calculateDriverPaceDelta,
  teamRatingToCarLevels,
  evaluateDriverTransferInterest,
  renderPixelHelmetSVG,
  renderTeamLogoSVG,
  renderFlagSVG
} from './mathEngine.js?v=8';

let setupSelectedTeamId = null;
let setupSelectedDriverId = null;
let reviewSelectedTeamId = null;
let reviewSelectedDriverId = null;
let rndChartInstance = null;

export function destroyRnDChart() {
  if (rndChartInstance) {
    rndChartInstance.destroy();
    rndChartInstance = null;
  }
}

export function renderPhase1(container, { circuits, driversAndParts, showToast }) {
  destroyRnDChart();
  const state = getState();
  const worldTeams = state.meta.worldTeams || driversAndParts.teams;
  const worldDrivers = state.meta.worldDrivers || driversAndParts.drivers;

  if (!state.meta.careerStarted) {
    renderCareerSetup(container, state, worldTeams, worldDrivers, showToast);
    return;
  }

  if (state.meta.seasonReview) {
    renderSeasonReview(container, state, worldTeams, worldDrivers, showToast);
    return;
  }

  const circuit = circuits.find((c) => c.round === state.currentRound) || circuits[0];
  const carPerf = calculateCarPerformance(state.car, circuit);
  const driverDelta = calculateDriverPaceDelta(state.driver.paceRating);
  const combinedDelta = carPerf.carPaceDelta + driverDelta;
  const projectedLap = circuit.baseLapTime + combinedDelta;

  const currentTeam = worldTeams.find((t) => t.id === state.teamId) || worldTeams[10];
  const teammate = worldDrivers.find((d) => d.teamId === state.teamId && d.id !== state.driver.id);
  const evoUpdates = state.meta.lastEvolutionUpdates || [];
  const isMarketOpen = state.currentRound === 1;

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex flex-col gap-2.5 lg:overflow-hidden">
      <!-- Header Banner -->
      <div class="shrink-0 telemetry-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-cyan-400">
            <span>FASE 01 // HQ & ENGENHARIA</span>
            <span class="text-slate-600">|</span>
            <span>ETAPA ${state.currentRound}/${circuits.length}: ${circuit.name} (${circuit.totalLaps} voltas)</span>
          </div>
          <div class="flex items-center gap-2 mt-0.5">
            ${renderTeamLogoSVG(currentTeam.id, currentTeam.primaryColor, currentTeam.secondaryColor, 'w-6 h-6')}
            <h2 class="text-base font-bold text-white">${currentTeam.name} — ${currentTeam.tierLabel}</h2>
          </div>
        </div>

        <div class="flex items-center gap-2.5">
          <div class="hidden xl:flex items-center gap-2 bg-pit-bg/70 px-2.5 py-1 rounded-lg border border-pit-border">
            ${renderPixelHelmetSVG(state.driver.id, 'w-7 h-7')}
            <div class="text-xs">
              <div class="font-bold text-cyan-300 leading-tight flex items-center gap-1.5">
                <span class="font-mono text-amber-300">#${state.driver.number || '?'}</span>
                <span>${state.driver.name}</span>
              </div>
              <div class="text-[10px] text-slate-400 flex items-center gap-1">
                ${renderFlagSVG(state.driver.nationality, 'w-3.5 h-2.5')}
                <span>${state.driver.countryName || state.driver.nationalityLabel || state.driver.nationality || ''}</span>
                ${teammate ? `<span class="text-slate-500 ml-1">· Comp.: #${teammate.number ?? '?'} ${teammate.name}</span>` : ''}
              </div>
            </div>
          </div>
          <button id="p1-open-rnd" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/40 text-cyan-300 font-bold text-xs uppercase tracking-wider cursor-pointer">
            🔧 P&D & Melhorias
          </button>
          <button id="p1-next-phase" class="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs uppercase tracking-wider shadow-lg shadow-cyan-500/20 transition-all flex items-center gap-2 cursor-pointer">
            <span>Garagem & Telemetria</span>
            <span>→</span>
          </button>
        </div>
      </div>

      <!-- Engineer & KPI Strip -->
      <div class="shrink-0 grid grid-cols-2 md:grid-cols-6 gap-2">
        <div class="telemetry-panel rounded-lg p-2.5 col-span-2 md:col-span-2 flex items-center justify-between gap-2">
          <div class="min-w-0 flex-1">
            <label for="input-engineer-name" class="block text-[10px] font-mono uppercase text-slate-400">Engenheiro-Chefe</label>
            <div class="flex items-center gap-1.5 mt-0.5">
              <input id="input-engineer-name" type="text" maxlength="28" value="${state.engineerName || 'Eng. Chefe'}" class="px-2 py-1 rounded bg-pit-bg border border-pit-border focus:border-cyan-400 focus:outline-none text-xs font-semibold text-white w-full" />
              <button id="btn-save-engineer" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 border border-pit-border text-[10px] font-mono font-bold text-cyan-300 cursor-pointer shrink-0">
                OK
              </button>
            </div>
          </div>
          ${
            evoUpdates.length > 0
              ? `<div class="hidden sm:block text-[10px] font-mono text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-1 rounded max-w-[175px] truncate" title="${evoUpdates.map((u) => `${u.name} (${u.delta > 0 ? '+' : ''}${u.delta})`).join(', ')}">
                  📈 ${evoUpdates[0].name} ${evoUpdates[0].delta > 0 ? '+' : ''}${evoUpdates[0].delta} OVR
                </div>`
              : ''
          }
        </div>

        <div class="telemetry-panel rounded-lg p-2.5">
          <div class="text-[10px] font-mono uppercase text-slate-400">Orçamento</div>
          <div class="text-base font-mono font-bold text-emerald-400 tabular-nums">${formatCurrency(state.budget)}</div>
          <div class="text-[10px] text-slate-500">Pts Temp.: ${state.meta.seasonPoints || 0}</div>
        </div>
        <div class="telemetry-panel rounded-lg p-2.5">
          <div class="text-[10px] font-mono uppercase text-slate-400">Carro (Pista)</div>
          <div class="text-base font-mono font-bold text-cyan-300 tabular-nums">${carPerf.weightedRating}/100</div>
          <div class="text-[10px] text-slate-500">A:${(circuit.aeroSensitivity * 100).toFixed(0)}% M:${(circuit.powerSensitivity * 100).toFixed(0)}%</div>
        </div>
        <div class="telemetry-panel rounded-lg p-2.5">
          <div class="text-[10px] font-mono uppercase text-slate-400">Pace Projetado</div>
          <div class="text-base font-mono font-bold ${combinedDelta <= 0 ? 'text-emerald-400' : 'text-amber-400'} tabular-nums">
            ${combinedDelta <= 0 ? '' : '+'}${combinedDelta.toFixed(3)}s
          </div>
          <div class="text-[10px] text-slate-500">~${projectedLap.toFixed(2)}s/v</div>
        </div>
        <div class="telemetry-panel rounded-lg p-2.5">
          <div class="text-[10px] font-mono uppercase text-slate-400">Confiab. / Pneu</div>
          <div class="text-base font-mono font-bold ${state.car.reliability >= 0.92 ? 'text-emerald-400' : 'text-amber-400'} tabular-nums">
            ${(state.car.reliability * 100).toFixed(0)}% <span class="text-xs text-slate-300">· ${(carPerf.chassisTireWearFactor * 100).toFixed(0)}%</span>
          </div>
          <div class="text-[10px] ${circuit.noRain || circuit.rainProbability === 0 ? 'text-amber-300' : 'text-slate-500'}">
            ${circuit.noRain || circuit.rainProbability === 0 ? '☀️ Oriente Médio: 0% chuva' : `Chuva: ${(circuit.rainProbability * 100).toFixed(0)}%`}
          </div>
        </div>
      </div>

      <!-- Main Grid: Car Spec Summary + 22-Driver Grid -->
      <div class="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3">
        <!-- Car Overview & Link to Complex R&D Lab (5 cols) -->
        <section class="xl:col-span-5 telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-0">
          <div class="shrink-0 telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
            <div>
              <h3 class="text-xs font-bold text-white uppercase tracking-wide">Telemetria Atual do Chassi</h3>
              <p class="text-[10px] text-slate-400">Melhorias exigem análise de CFD/Dinamômetro na aba P&D</p>
            </div>
          </div>
          <div class="p-3.5 space-y-2.5 flex-1 min-h-0 overflow-y-auto flex flex-col justify-between">
            <div class="space-y-2.5">
              ${driversAndParts.upgradePackages.map((pkg) => renderUpgradeSummaryRow(pkg, state)).join('')}
            </div>

            <div class="p-3 rounded-xl bg-pit-bg/80 border border-cyan-500/30 space-y-2">
              <div class="text-[11px] font-mono text-cyan-300 font-bold uppercase">Laboratório de Engenharia Avançado</div>
              <p class="text-[11px] text-slate-400 leading-relaxed">
                Analise gráficos de CFD/Dinamômetro e escolha entre 3 conceitos técnicos com trade-offs reais para evoluir o carro.
              </p>
              <button id="btn-goto-rnd-lab" class="w-full py-2.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-slate-950 border border-cyan-400/50 font-mono text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer">
                🔧 Abrir Aba P&D & Melhorias →
              </button>
            </div>
          </div>
        </section>

        <!-- 22 Drivers Grid & Seasonal Market (7 cols) -->
        <section class="xl:col-span-7 telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-0">
          <div class="shrink-0 telemetry-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
            <div>
              <h3 class="text-xs font-bold text-white uppercase tracking-wide">Mercado & Grid Oficial (22 Pilotos)</h3>
              <p class="text-[10px] text-slate-400">
                ${
                  isMarketOpen
                    ? 'Mercado aberto apenas na Etapa 1 de cada temporada!'
                    : `Mercado fechado durante a temporada (reabre na Temporada ${state.season + 1})`
                }
              </p>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
              isMarketOpen
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
            }">
              ${isMarketOpen ? 'MERCADO ABERTO' : 'MERCADO FECHADO'}
            </span>
          </div>
          <div class="overflow-auto flex-1 min-h-0">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 bg-pit-panel z-10">
                <tr class="border-b border-pit-border text-[10px] font-mono uppercase text-slate-400">
                  <th class="py-2 px-3">Nº / Piloto / País</th>
                  <th class="py-2 px-1.5 text-center">OVR</th>
                  <th class="py-2 px-1.5 text-center">Teto</th>
                  <th class="py-2 px-1.5 text-center">Ritmo</th>
                  <th class="py-2 px-1.5 text-center">Consist.</th>
                  <th class="py-2 px-1.5 text-center">Pneu</th>
                  <th class="py-2 px-1.5 text-center">Chuva</th>
                  <th class="py-2 px-2 text-right">Passe / Salário</th>
                  <th class="py-2 px-3 text-right">Mercado</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-pit-border/60 text-xs">
                ${worldDrivers
                  .slice()
                  .sort((a, b) => b.overall - a.overall)
                  .map((drv) => renderDriverRow(drv, state, worldTeams, currentTeam, isMarketOpen))
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  `;

  // Save Engineer Name
  container.querySelector('#btn-save-engineer')?.addEventListener('click', () => {
    const engInput = container.querySelector('#input-engineer-name')?.value.trim();
    if (engInput) {
      state.engineerName = engInput;
      saveGame();
      notify();
      showToast(`Nome do engenheiro atualizado: ${state.engineerName}`, 'success');
    }
  });

  // Bind Driver Hire/Switch Buttons
  container.querySelectorAll('[data-hire-driver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!isMarketOpen) {
        showToast('O mercado de pilotos só abre no início de cada temporada (Etapa 1).', 'error');
        return;
      }
      const drvId = btn.getAttribute('data-hire-driver');
      const drv = worldDrivers.find((d) => d.id === drvId);
      if (!drv || drv.id === state.driver.id) return;

      const isTeammate = drv.teamId === state.teamId;
      const drvTeam = worldTeams.find((t) => t.id === drv.teamId);
      const interest = evaluateDriverTransferInterest({
        driver: drv,
        driverTeam: drvTeam,
        playerTeam: currentTeam,
        playerCar: state.car,
        constructorStandings: state.meta.constructorStandings
      });

      if (!isTeammate && !interest.willing) {
        showToast(`${drv.name} recusou a proposta! ${interest.reason}`, 'error');
        return;
      }

      const signingFee = isTeammate ? 0 : (drv.marketValue || drv.salary);
      if (state.budget < signingFee) {
        showToast(`Orçamento insuficiente para pagar o passe (${formatCurrency(signingFee)}).`, 'error');
        return;
      }

      state.budget -= signingFee;
      if (!isTeammate) {
        const oldDrv = worldDrivers.find((d) => d.id === state.driver.id);
        if (oldDrv) oldDrv.teamId = drv.teamId;
        drv.teamId = state.teamId;
      }

      state.driver = {
        id: drv.id,
        number: drv.number,
        name: drv.name,
        nationality: drv.nationality,
        countryName: drv.countryName,
        paceRating: drv.paceRating,
        consistency: drv.consistency,
        tireManagement: drv.tireManagement,
        rainSkill: drv.rainSkill,
        salary: drv.salary,
        marketValue: drv.marketValue,
        baseMarketValue: drv.baseMarketValue || drv.marketValue,
        marketValueDelta: drv.marketValueDelta ?? 0
      };

      saveGame();
      notify();
      showToast(
        isTeammate
          ? `#${drv.number} ${drv.name} agora é o piloto gerenciado por você!`
          : `Contratação concluída! #${drv.number} ${drv.name} assinou por ${formatCurrency(signingFee)} (Sal. ${formatCurrency(drv.salary)}/ano).`,
        'success'
      );
    });
  });

  container.querySelector('#p1-open-rnd')?.addEventListener('click', () => {
    state.meta.lastWorkingPhase = 1;
    setPhase(5);
  });
  container.querySelector('#btn-goto-rnd-lab')?.addEventListener('click', () => {
    state.meta.lastWorkingPhase = 1;
    setPhase(5);
  });
  container.querySelector('#p1-next-phase')?.addEventListener('click', () => setPhase(2));
}

function renderUpgradeSummaryRow(pkg, state) {
  const currentLvl = pkg.key === 'reliability' ? state.meta.reliabilityUpgrades : state.car[pkg.key];
  const pct = Math.round((currentLvl / pkg.maxLevel) * 100);
  const nextCost = pkg.baseCost + currentLvl * pkg.costStep;

  return `
    <div class="p-2.5 rounded-lg bg-pit-bg/70 border border-pit-border">
      <div class="flex items-center justify-between text-xs">
        <div class="flex items-center gap-2">
          <span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">${pkg.shortName}</span>
          <span class="font-bold text-white">${pkg.name.split(' (')[0]}</span>
        </div>
        <span class="font-mono font-bold text-cyan-300">LVL ${currentLvl}/${pkg.maxLevel}</span>
      </div>
      <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden my-1.5">
        <div class="h-full bg-gradient-to-r from-cyan-500 to-emerald-400" style="width: ${pct}%"></div>
      </div>
      <div class="flex justify-between text-[10px] font-mono text-slate-400">
        <span>Ganho ideal: -${pkg.paceGainPerLevel.toFixed(2)}s/v</span>
        <span>${currentLvl >= pkg.maxLevel ? 'NÍVEL MÁXIMO' : `Próx. Estudo: ~${formatCurrency(nextCost)}`}</span>
      </div>
    </div>
  `;
}

export function renderRnDLab(container, { circuits, driversAndParts, showToast }) {
  destroyRnDChart();
  const state = getState();
  const circuit = circuits.find((c) => c.round === state.currentRound) || circuits[0];
  const packages = driversAndParts.upgradePackages;
  const activeKey = state.meta.activeRdDept || 'aeroLevel';
  const pkg = packages.find((p) => p.key === activeKey) || packages[0];

  const currentLvl = pkg.key === 'reliability' ? state.meta.reliabilityUpgrades : state.car[pkg.key];
  const isMax = currentLvl >= pkg.maxLevel;
  const baseCost = pkg.baseCost + currentLvl * pkg.costStep;
  const rdHistory = (state.meta.rdHistory || []).slice(-4).reverse();

  // Deterministic per-level shuffled order of the 3 concepts so optimal isn't always first
  const rawConcepts = Array.isArray(pkg.concepts) ? pkg.concepts : [];
  const seed = rawConcepts.length > 0 ? (state.season * 17 + currentLvl * 7 + pkg.key.length) % rawConcepts.length : 0;
  const concepts = rawConcepts.slice(seed).concat(rawConcepts.slice(0, seed));
  const isNoRainCircuit = Boolean(circuit.noRain || circuit.rainProbability === 0);

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex flex-col gap-2.5 lg:overflow-hidden">
      <!-- Header -->
      <div class="shrink-0 telemetry-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-[11px] font-mono uppercase tracking-wider text-amber-300">
            🔧 LABORATÓRIO DE P&D // ANÁLISE DE TÚNEL DE VENTO & DINAMÔMETRO
          </div>
          <h2 class="text-base font-bold text-white mt-0.5">
            Engenharia Avançada do Carro — Orçamento: <span class="font-mono text-emerald-400">${formatCurrency(state.budget)}</span>
          </h2>
        </div>
        <button id="btn-rnd-back" class="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer">
          ← Voltar ao HQ
        </button>
      </div>

      <!-- Department Selector Tabs -->
      <div class="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-2">
        ${packages
          .map((p) => {
            const lvl = p.key === 'reliability' ? state.meta.reliabilityUpgrades : state.car[p.key];
            const isAct = p.key === pkg.key;
            return `
              <button data-rnd-dept="${p.key}" class="p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                isAct
                  ? 'bg-cyan-500/15 border-cyan-400 text-white'
                  : 'bg-pit-panel border-pit-border hover:border-slate-500 text-slate-300'
              }">
                <div class="flex items-center justify-between">
                  <span class="font-mono text-xs font-bold text-cyan-300">${p.shortName}</span>
                  <span class="font-mono text-[11px] font-bold">LVL ${lvl}/${p.maxLevel}</span>
                </div>
                <div class="text-[11px] font-semibold truncate mt-0.5">${p.name.split(' (')[0]}</div>
              </button>
            `;
          })
          .join('')}
      </div>

      <!-- Main R&D Grid -->
      <div class="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3">
        <!-- Left: Telemetry Comparison Chart + Circuit Demand + History (5 cols) -->
        <div class="xl:col-span-5 flex flex-col gap-2.5 min-h-0">
          <section class="telemetry-panel rounded-xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div class="shrink-0 telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
              <span class="text-xs font-mono font-bold text-cyan-300 uppercase">Benchmark de Bancada (${pkg.shortName})</span>
              <span class="text-[10px] font-mono text-slate-400">SUA EQUIPE vs GRID vs LÍDER</span>
            </div>
            <div class="p-3 flex-1 min-h-[180px] relative">
              <canvas id="rnd-benchmark-chart"></canvas>
            </div>
          </section>

          <section class="shrink-0 telemetry-panel rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="text-[11px] font-mono uppercase text-amber-300 font-bold">Demanda da Próxima Etapa: ${circuit.name}</div>
              ${
                isNoRainCircuit
                  ? '<span class="text-[10px] font-mono text-amber-300">☀️ Oriente Médio (0% Chuva)</span>'
                  : `<span class="text-[10px] font-mono text-slate-400">Chuva ${(circuit.rainProbability * 100).toFixed(0)}%</span>`
              }
            </div>
            <div class="grid grid-cols-3 gap-2 font-mono text-xs">
              <div class="p-2 rounded bg-pit-bg border border-pit-border text-center">
                <span class="text-[9px] text-slate-400 block">AERO</span>
                <strong class="text-cyan-300">${(circuit.aeroSensitivity * 100).toFixed(0)}%</strong>
              </div>
              <div class="p-2 rounded bg-pit-bg border border-pit-border text-center">
                <span class="text-[9px] text-slate-400 block">MOTOR</span>
                <strong class="text-rose-300">${(circuit.powerSensitivity * 100).toFixed(0)}%</strong>
              </div>
              <div class="p-2 rounded bg-pit-bg border border-pit-border text-center">
                <span class="text-[9px] text-slate-400 block">STRESS PNEU</span>
                <strong class="text-amber-300">${circuit.tireStress.toFixed(2)}x</strong>
              </div>
            </div>
            ${
              rdHistory.length > 0
                ? `<div class="pt-1 border-t border-pit-border space-y-1 max-h-[84px] overflow-y-auto">
                    <div class="text-[10px] font-mono text-slate-400 uppercase">Últimos Projetos:</div>
                    ${rdHistory
                      .map(
                        (h) => `
                      <div class="text-[10px] font-mono flex justify-between ${h.optimal ? 'text-emerald-300' : 'text-amber-300'}">
                        <span class="truncate">${h.dept}: ${h.conceptName}</span>
                        <span class="shrink-0 ml-2">${h.summary}</span>
                      </div>
                    `
                      )
                      .join('')}
                  </div>`
                : ''
            }
          </section>
        </div>

        <!-- Right: CFD/Dyno Anomaly Report & 3 Technical Choices (7 cols) -->
        <section class="xl:col-span-7 telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-0">
          <div class="shrink-0 telemetry-panel-header px-4 py-2.5 flex items-center justify-between">
            <div>
              <h3 class="text-sm font-bold text-white">${pkg.name}</h3>
              <p class="text-[11px] text-slate-400">${pkg.description}</p>
            </div>
            <span class="px-2.5 py-1 rounded font-mono text-xs font-bold ${isMax ? 'bg-emerald-500/20 text-emerald-300' : 'bg-cyan-500/15 text-cyan-300'}">
              ${isMax ? 'NÍVEL MÁXIMO' : `LVL ${currentLvl} → ${currentLvl + 1}`}
            </span>
          </div>

          <div class="p-4 flex-1 min-h-0 overflow-y-auto space-y-3">
            <!-- Data Anomaly Prompt -->
            <div class="p-3.5 rounded-xl bg-pit-bg border border-amber-500/40">
              <div class="text-[11px] font-mono font-bold uppercase text-amber-300 mb-1">
                📊 Laudo Técnico de Bancada / CFD
              </div>
              <p class="text-xs text-slate-200 leading-relaxed">${pkg.cfdPrompt || pkg.description || ''}</p>
            </div>

            ${
              isMax
                ? `<div class="p-8 text-center font-mono text-xs text-emerald-300 bg-emerald-950/20 rounded-xl border border-emerald-500/30">
                    Departamento desenvolvido ao nível máximo regulamentar (${pkg.maxLevel}/${pkg.maxLevel}).
                  </div>`
                : `
              <div class="text-[11px] font-mono uppercase text-slate-300">
                Analise as métricas abaixo e escolha qual especificação fabricar:
              </div>
              <div class="space-y-2.5">
                ${concepts
                  .map((c, idx) => {
                    const specCost = Math.round(baseCost * (c.costMult || 1));
                    const canAfford = state.budget >= specCost;
                    const letters = ['SPEC A', 'SPEC B', 'SPEC C'];
                    return `
                      <div class="p-3.5 rounded-xl bg-pit-bg/75 border border-pit-border hover:border-cyan-400/50 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div class="space-y-1">
                          <div class="flex items-center gap-2">
                            <span class="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-800 text-cyan-300 border border-slate-700">${letters[idx]}</span>
                            <h4 class="text-xs font-bold text-white">${c.name}</h4>
                          </div>
                          <div class="text-[11px] font-mono text-amber-300">${c.metrics}</div>
                          <p class="text-[11px] text-slate-400">${c.tradeoff}</p>
                        </div>
                        <button data-build-spec="${c.id}" ${!canAfford ? 'disabled' : ''} class="px-4 py-2 rounded-lg font-mono text-xs font-bold shrink-0 transition-all ${
                          canAfford
                            ? 'bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-500/40 cursor-pointer'
                            : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                        }">
                          ${canAfford ? 'FABRICAR' : 'ORÇ. INSUF.'}<br/>(${formatCurrency(specCost)})
                        </button>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
            }
          </div>
        </section>
      </div>
    </div>
  `;

  initRnDBenchmarkChart(pkg, currentLvl);

  container.querySelector('#btn-rnd-back')?.addEventListener('click', () => {
    const ret = state.meta.lastWorkingPhase || 1;
    setPhase(ret >= 4 ? 1 : ret);
  });

  container.querySelectorAll('[data-rnd-dept]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.meta.activeRdDept = btn.getAttribute('data-rnd-dept');
      saveGame();
      renderRnDLab(container, { circuits, driversAndParts, showToast });
    });
  });

  container.querySelectorAll('[data-build-spec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isMax) return;
      const specId = btn.getAttribute('data-build-spec');
      const spec = rawConcepts.find((c) => c.id === specId);
      if (!spec) return;

      const specCost = Math.round(baseCost * (spec.costMult || 1));
      if (state.budget < specCost) {
        showToast('Orçamento insuficiente para fabricar esta especificação.', 'error');
        return;
      }

      state.budget -= specCost;
      if (pkg.key === 'reliability') {
        state.meta.reliabilityUpgrades += 1;
        state.car.reliability = Math.min(0.99, Number((state.car.reliability + spec.relDelta).toFixed(3)));
      } else {
        state.car[pkg.key] += 1;
        state.car.reliability = Math.max(0.75, Math.min(0.99, Number((state.car.reliability + spec.relDelta).toFixed(3))));
      }

      // Apply suboptimal pace trade-off into weekend setup if flawed spec chosen!
      const paceAchieved = Number((pkg.paceGainPerLevel * spec.paceMult).toFixed(2));
      const pacePenaltyFromBadSpec = Number((pkg.paceGainPerLevel - paceAchieved).toFixed(2));
      if (pacePenaltyFromBadSpec !== 0) {
        state.weekendModifiers.setupBonusPace = Number((state.weekendModifiers.setupBonusPace + pacePenaltyFromBadSpec).toFixed(3));
      }

      if (!state.meta.rdHistory) state.meta.rdHistory = [];
      const summary = spec.isOptimal
        ? `Ótimo! -${paceAchieved.toFixed(2)}s`
        : `Trade-off: ${paceAchieved >= 0 ? `-${paceAchieved.toFixed(2)}s` : `+${Math.abs(paceAchieved).toFixed(2)}s`}`;

      state.meta.rdHistory.push({
        dept: pkg.shortName,
        conceptName: spec.name,
        optimal: spec.isOptimal,
        summary
      });

      saveGame();
      notify();
      showToast(
        spec.isOptimal
          ? `Especificação ideal validada! ${pkg.shortName} LVL ${currentLvl + 1} (${summary})`
          : `Peça instalada com compromisso técnico (${summary})`,
        spec.isOptimal ? 'success' : 'info'
      );
    });
  });
}

function initRnDBenchmarkChart(pkg, currentLvl) {
  if (typeof window.Chart === 'undefined') return;
  const ctx = document.getElementById('rnd-benchmark-chart')?.getContext('2d');
  if (!ctx) return;

  const base = pkg.telemetryData?.baseline || [62, 60, 64, 58];
  const labels = pkg.telemetryData?.metrics || ['M1', 'M2', 'M3', 'M4'];
  const yourData = base.map((v, i) => Math.min(98, v + currentLvl * (3.2 + (i % 2) * 0.4)));
  const gridAvg = base.map((v) => Math.min(95, v + 14));
  const leaderData = base.map((v) => Math.min(99, v + 28));

  rndChartInstance = new window.Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Seu Carro',
          data: yourData,
          backgroundColor: 'rgba(6, 182, 212, 0.75)',
          borderColor: '#22d3ee',
          borderWidth: 1
        },
        {
          label: 'Média Grid',
          data: gridAvg,
          backgroundColor: 'rgba(148, 163, 184, 0.45)',
          borderColor: '#94a3b8',
          borderWidth: 1
        },
        {
          label: 'Líder Tier 1',
          data: leaderData,
          backgroundColor: 'rgba(245, 158, 11, 0.55)',
          borderColor: '#fbbf24',
          borderWidth: 1
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#cbd5e1', font: { family: 'JetBrains Mono', size: 10 } } }
      },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono', size: 10 } },
          grid: { color: 'rgba(51, 65, 85, 0.2)' }
        },
        y: {
          min: 40,
          max: 100,
          ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono', size: 10 } },
          grid: { color: 'rgba(51, 65, 85, 0.3)' }
        }
      }
    }
  });
}

function renderCareerSetup(container, state, worldTeams, worldDrivers, showToast) {
  const playableTeams = worldTeams.filter((t) => t.playable);
  const selectedTeam = setupSelectedTeamId ? playableTeams.find((t) => t.id === setupSelectedTeamId) || null : null;
  const teamDrivers = selectedTeam ? worldDrivers.filter((d) => d.teamId === selectedTeam.id) : [];
  if (!selectedTeam || !teamDrivers.some((d) => d.id === setupSelectedDriverId)) {
    setupSelectedDriverId = null;
  }
  const canStart = Boolean(selectedTeam && setupSelectedDriverId);

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex items-center justify-center overflow-y-auto">
      <div class="telemetry-panel rounded-2xl p-5 border-cyan-500/30 max-w-5xl w-full space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-[11px] font-mono uppercase tracking-wider text-cyan-400">INÍCIO DE CARREIRA // CONTRATO DE ENGENHARIA</div>
            <h2 class="text-xl font-extrabold text-white">Configure Sua Carreira no Pit Wall</h2>
            <p class="text-xs text-slate-400">Informe seu nome, escolha uma das 4 equipes iniciais e selecione qual piloto deseja gerenciar.</p>
          </div>
          <div class="w-full sm:w-64">
            <label for="setup-engineer-name" class="block text-[10px] font-mono uppercase text-slate-300 mb-1">1. Seu Nome (Engenheiro-Chefe)</label>
            <input id="setup-engineer-name" type="text" maxlength="28" value="${state.engineerName || 'Eng. Chefe'}" class="w-full px-3 py-1.5 rounded-lg bg-pit-bg border border-pit-border focus:border-cyan-400 focus:outline-none text-xs font-semibold text-white" />
          </div>
        </div>

        <div>
          <div class="text-[11px] font-mono uppercase text-slate-300 mb-2">2. Escolha Sua Equipe (4 Opções de Carreira)</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            ${playableTeams
              .map((team) => {
                const isSel = selectedTeam && team.id === selectedTeam.id;
                return `
                  <button type="button" data-setup-team="${team.id}" class="text-left p-3 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                    isSel
                      ? 'bg-slate-800/85 border-cyan-400 shadow-lg shadow-cyan-500/10'
                      : 'bg-pit-bg/70 border-pit-border hover:border-slate-500'
                  }">
                    <div>
                      <div class="flex items-center justify-between gap-2 mb-2">
                        <div class="flex items-center gap-2 min-w-0">
                          ${renderTeamLogoSVG(team.id, team.primaryColor, team.secondaryColor, 'w-7 h-7')}
                          <span class="text-sm font-extrabold text-white truncate">${team.name}</span>
                        </div>
                        <span class="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-900 text-cyan-300 border border-slate-700 shrink-0">${team.carRating} OVR</span>
                      </div>
                      <div class="text-[10px] font-mono text-amber-300">${team.tierLabel}</div>
                      <p class="text-[11px] text-slate-400 mt-1 line-clamp-2">${team.description}</p>
                    </div>
                    <div class="flex items-center justify-between mt-2 pt-2 border-t border-pit-border/60 text-[10px] font-mono text-slate-300">
                      <span>Caixa: <strong class="text-emerald-400">${formatCurrency(team.startingBudget)}</strong></span>
                      <span>P&D: <strong class="text-cyan-300">${Math.round(team.rdRate * 100)}%</strong></span>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <div>
          <div class="text-[11px] font-mono uppercase text-slate-300 mb-2">
            ${
              selectedTeam
                ? `3. Escolha Qual Piloto da ${selectedTeam.name} Você Vai Gerenciar`
                : '3. Escolha Seu Piloto (selecione uma equipe acima primeiro)'
            }
          </div>
          ${
            selectedTeam
              ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${teamDrivers
                .map((drv) => {
                  const isSel = drv.id === setupSelectedDriverId;
                  return `
                    <button type="button" data-setup-driver="${drv.id}" class="text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer ${
                      isSel
                        ? 'bg-cyan-500/15 border-cyan-400'
                        : 'bg-pit-bg/70 border-pit-border hover:border-slate-500'
                    }">
                      <div class="flex items-center justify-between gap-3">
                        <div class="flex items-center gap-3">
                          ${renderPixelHelmetSVG(drv.id, 'w-11 h-11')}
                          <div>
                            <div class="text-sm font-bold text-white flex items-center gap-1.5">
                              <span class="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[11px] border border-slate-700">#${drv.number}</span>
                              <span>${drv.name}</span>
                            </div>
                            <div class="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                              ${renderFlagSVG(drv.nationality, 'w-4 h-3')}
                              <span>${drv.countryName} · ${drv.age}a · ${drv.profileLabel}</span>
                            </div>
                          </div>
                        </div>
                        <div class="text-right shrink-0">
                          <div class="font-mono text-base font-extrabold text-cyan-300">${drv.overall} <span class="text-[10px] text-slate-400">OVR</span></div>
                          <div class="font-mono text-[10px] text-emerald-400">Teto: ${drv.potentialCeiling}</div>
                        </div>
                      </div>
                      <div class="grid grid-cols-4 gap-2 mt-2.5 pt-2 border-t border-pit-border/70 text-center font-mono text-[11px]">
                        <div><span class="text-slate-400 block text-[9px]">Ritmo</span><strong class="text-white">${Math.round(drv.paceRating)}</strong></div>
                        <div><span class="text-slate-400 block text-[9px]">Consist.</span><strong class="text-cyan-300">${Math.round(drv.consistency)}</strong></div>
                        <div><span class="text-slate-400 block text-[9px]">Pneu</span><strong class="text-emerald-300">${Math.round(drv.tireManagement)}</strong></div>
                        <div><span class="text-slate-400 block text-[9px]">Chuva</span><strong class="text-blue-300">${Math.round(drv.rainSkill)}</strong></div>
                      </div>
                      <div class="mt-2 pt-1.5 border-t border-pit-border/50 flex items-center justify-between text-[10px] font-mono">
                        <span class="text-amber-300">Passe: <strong>${formatCurrency(drv.marketValue || drv.salary)}</strong></span>
                        <span class="text-slate-400">Salário: <strong class="text-slate-200">${formatCurrency(drv.salary)}/ano</strong></span>
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
              : `
            <div class="p-6 rounded-xl border border-dashed border-pit-border bg-pit-bg/40 text-center font-mono text-xs text-slate-500">
              Clique em uma das 4 equipes acima para revelar seus pilotos, números e capacetes 8-bits.
            </div>
          `
          }
        </div>

        <div class="flex justify-end pt-1">
          <button id="btn-start-career" ${!canStart ? 'disabled' : ''} class="px-6 py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all ${
            canStart
              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 cursor-pointer'
              : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
          }">
            ${canStart ? 'Assinar Contrato & Iniciar Temporada →' : 'Selecione Equipe e Piloto para Iniciar'}
          </button>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-setup-team]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const engVal = container.querySelector('#setup-engineer-name')?.value.trim();
      if (engVal) state.engineerName = engVal;
      setupSelectedTeamId = btn.getAttribute('data-setup-team');
      setupSelectedDriverId = null;
      renderCareerSetup(container, state, worldTeams, worldDrivers, showToast);
    });
  });

  container.querySelectorAll('[data-setup-driver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const engVal = container.querySelector('#setup-engineer-name')?.value.trim();
      if (engVal) state.engineerName = engVal;
      setupSelectedDriverId = btn.getAttribute('data-setup-driver');
      renderCareerSetup(container, state, worldTeams, worldDrivers, showToast);
    });
  });

  container.querySelector('#btn-start-career')?.addEventListener('click', () => {
    if (!selectedTeam || !setupSelectedDriverId) return;
    const engName = container.querySelector('#setup-engineer-name')?.value.trim() || 'Eng. Chefe';
    const chosenDriver = teamDrivers.find((d) => d.id === setupSelectedDriverId);
    if (!chosenDriver) return;

    state.engineerName = engName;
    state.teamId = selectedTeam.id;
    state.teamName = selectedTeam.name;
    state.teamColor = selectedTeam.primaryColor;
    state.teamSecondaryColor = selectedTeam.secondaryColor;
    state.budget = selectedTeam.startingBudget;
    state.car = teamRatingToCarLevels(selectedTeam);
    state.driver = {
      id: chosenDriver.id,
      number: chosenDriver.number,
      name: chosenDriver.name,
      nationality: chosenDriver.nationality,
      countryName: chosenDriver.countryName,
      paceRating: chosenDriver.paceRating,
      consistency: chosenDriver.consistency,
      tireManagement: chosenDriver.tireManagement,
      rainSkill: chosenDriver.rainSkill,
      salary: chosenDriver.salary,
      marketValue: chosenDriver.marketValue,
      baseMarketValue: chosenDriver.baseMarketValue || chosenDriver.marketValue,
      marketValueDelta: chosenDriver.marketValueDelta ?? 0
    };
    state.meta.careerStarted = true;
    setupSelectedTeamId = null;
    setupSelectedDriverId = null;

    saveGame();
    notify();
    showToast(`Bem-vindo à ${selectedTeam.name}, ${engName}! Gerenciando #${chosenDriver.number} ${chosenDriver.name}.`, 'success');
  });
}

function renderSeasonReview(container, state, worldTeams, worldDrivers, showToast) {
  const review = state.meta.seasonReview;
  const offers = review.offers || [];
  if (!offers.some((t) => t.id === reviewSelectedTeamId)) {
    reviewSelectedTeamId = offers[0]?.id || state.teamId;
  }
  const chosenTeam = worldTeams.find((t) => t.id === reviewSelectedTeamId) || offers[0];
  const teamDrivers = worldDrivers.filter((d) => d.teamId === chosenTeam.id);
  if (!teamDrivers.some((d) => d.id === reviewSelectedDriverId)) {
    reviewSelectedDriverId = teamDrivers[0]?.id || null;
  }

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex items-center justify-center overflow-y-auto">
      <div class="telemetry-panel rounded-2xl p-5 max-w-5xl w-full space-y-4 ${
        review.dismissed ? 'border-rose-500/60' : 'border-emerald-500/40'
      }">
        <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-pit-border">
          <div>
            <div class="text-xs font-mono uppercase ${review.dismissed ? 'text-rose-400' : 'text-emerald-400'}">
              FIM DA TEMPORADA ${state.season} // PROPOSTAS DE CONTRATO
            </div>
            <h2 class="text-xl font-extrabold text-white mt-0.5">${review.ratingLabel}</h2>
            <p class="text-xs text-slate-400 mt-0.5">
              ${
                review.dismissed
                  ? `A diretoria da ${state.teamName} decidiu dispensá-lo após os resultados abaixo do esperado. Escolha uma das equipes interessadas abaixo.`
                  : `Com base no seu desempenho nas ${(state.meta.raceHistory || []).length || 24} etapas, as equipes abaixo enviaram propostas para a próxima temporada.`
              }
            </p>
          </div>
          <div class="flex items-center gap-3 bg-pit-bg px-3.5 py-2 rounded-xl border border-pit-border font-mono text-xs">
            <div class="text-center"><span class="text-[10px] text-slate-400 block">PONTOS</span><strong class="text-amber-300 text-sm">${review.seasonPoints}</strong></div>
            <div class="h-6 w-px bg-pit-border"></div>
            <div class="text-center"><span class="text-[10px] text-slate-400 block">MÉDIA</span><strong class="text-cyan-300 text-sm">P${review.avgPos}</strong></div>
            <div class="h-6 w-px bg-pit-border"></div>
            <div class="text-center"><span class="text-[10px] text-slate-400 block">PÓDIOS</span><strong class="text-emerald-400 text-sm">${review.podiums}</strong></div>
            <div class="h-6 w-px bg-pit-border"></div>
            <div class="text-center"><span class="text-[10px] text-slate-400 block">VITÓRIAS</span><strong class="text-white text-sm">${review.wins}</strong></div>
          </div>
        </div>

        <div>
          <div class="text-[11px] font-mono uppercase text-slate-300 mb-2">1. Propostas Recebidas (${offers.length} Equipes)</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-${Math.min(4, Math.max(2, offers.length))} gap-2.5">
            ${offers
              .map((team) => {
                const isSel = team.id === chosenTeam.id;
                const isCurrent = team.id === state.teamId;
                return `
                  <button type="button" data-offer-team="${team.id}" class="text-left p-3 rounded-xl border-2 transition-all cursor-pointer ${
                    isSel
                      ? 'bg-slate-800/85 border-cyan-400'
                      : 'bg-pit-bg/70 border-pit-border hover:border-slate-500'
                  }">
                    <div class="flex items-center justify-between gap-2 mb-1.5">
                      <div class="flex items-center gap-2 min-w-0">
                        ${renderTeamLogoSVG(team.id, team.primaryColor, team.secondaryColor, 'w-7 h-7')}
                        <span class="text-sm font-extrabold text-white truncate">${team.name}</span>
                      </div>
                      <span class="text-[9px] font-mono px-1.5 py-0.5 rounded ${
                        isCurrent ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      }">${isCurrent ? 'RENOVAÇÃO' : 'PROPOSTA'}</span>
                    </div>
                    <div class="text-[10px] font-mono text-cyan-300">${team.tierLabel} · Carro ${team.carRating} OVR</div>
                    <div class="text-[10px] font-mono text-emerald-400 mt-0.5">Orçamento: ${formatCurrency(team.startingBudget)}</div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <div>
          <div class="text-[11px] font-mono uppercase text-slate-300 mb-2">2. Escolha o Piloto da ${chosenTeam.name} para Gerenciar</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${teamDrivers
              .map((drv) => {
                const isSel = drv.id === reviewSelectedDriverId;
                return `
                  <button type="button" data-offer-driver="${drv.id}" class="text-left p-3 rounded-xl border-2 transition-all cursor-pointer ${
                    isSel ? 'bg-cyan-500/15 border-cyan-400' : 'bg-pit-bg/70 border-pit-border hover:border-slate-500'
                  }">
                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2.5">
                        ${renderPixelHelmetSVG(drv.id, 'w-10 h-10')}
                        <div>
                          <div class="text-sm font-bold text-white flex items-center gap-1.5">
                            <span class="font-mono text-amber-300 text-xs">#${drv.number}</span>
                            <span>${drv.name}</span>
                          </div>
                          <div class="text-[11px] text-slate-400 flex items-center gap-1.5">
                            ${renderFlagSVG(drv.nationality, 'w-3.5 h-2.5')}
                            <span>${drv.countryName} · ${drv.age}a · ${drv.profileLabel}</span>
                          </div>
                        </div>
                      </div>
                      <div class="text-right font-mono">
                        <div class="text-base font-extrabold text-cyan-300">${drv.overall} OVR</div>
                        <div class="text-[10px] text-emerald-400">Teto ${drv.potentialCeiling}</div>
                      </div>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="flex justify-end">
          <button id="btn-accept-offer" class="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider cursor-pointer">
            Assinar Contrato & Iniciar Temporada ${state.season + 1} →
          </button>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-offer-team]').forEach((btn) => {
    btn.addEventListener('click', () => {
      reviewSelectedTeamId = btn.getAttribute('data-offer-team');
      reviewSelectedDriverId = null;
      renderSeasonReview(container, state, worldTeams, worldDrivers, showToast);
    });
  });

  container.querySelectorAll('[data-offer-driver]').forEach((btn) => {
    btn.addEventListener('click', () => {
      reviewSelectedDriverId = btn.getAttribute('data-offer-driver');
      renderSeasonReview(container, state, worldTeams, worldDrivers, showToast);
    });
  });

  container.querySelector('#btn-accept-offer')?.addEventListener('click', () => {
    const chosenDriver = teamDrivers.find((d) => d.id === reviewSelectedDriverId) || teamDrivers[0];
    const switchedTeam = chosenTeam.id !== state.teamId;

    state.season += 1;
    state.currentRound = 1;
    state.meta.seasonPoints = 0;
    state.meta.raceHistory = [];
    state.meta.seasonReview = null;
    state.meta.driverStandings = {};
    state.meta.constructorStandings = {};
    state.meta.driverWins = {};
    state.meta.driverPodiums = {};
    state.meta.rdHistory = [];

    if (switchedTeam) {
      state.teamId = chosenTeam.id;
      state.teamName = chosenTeam.name;
      state.teamColor = chosenTeam.primaryColor;
      state.teamSecondaryColor = chosenTeam.secondaryColor;
      state.budget = chosenTeam.startingBudget;
      state.car = teamRatingToCarLevels(chosenTeam);
      state.meta.reliabilityUpgrades = 0;
    } else {
      state.budget = Math.max(state.budget, chosenTeam.startingBudget);
    }

    state.driver = {
      id: chosenDriver.id,
      number: chosenDriver.number,
      name: chosenDriver.name,
      nationality: chosenDriver.nationality,
      countryName: chosenDriver.countryName,
      paceRating: chosenDriver.paceRating,
      consistency: chosenDriver.consistency,
      tireManagement: chosenDriver.tireManagement,
      rainSkill: chosenDriver.rainSkill,
      salary: chosenDriver.salary,
      marketValue: chosenDriver.marketValue,
      baseMarketValue: chosenDriver.baseMarketValue || chosenDriver.marketValue,
      marketValueDelta: chosenDriver.marketValueDelta ?? 0
    };

    resetWeekendModifiers();
    saveGame();
    notify();
    showToast(`Contrato assinado com ${chosenTeam.name} (#${chosenDriver.number} ${chosenDriver.name}) para a Temporada ${state.season}!`, 'success');
  });
}

function renderDriverRow(drv, state, worldTeams, currentTeam, isMarketOpen) {
  const isCurrent = drv.id === state.driver.id;
  const isTeammate = drv.teamId === state.teamId && !isCurrent;
  const team = worldTeams.find((t) => t.id === drv.teamId);
  const marketVal = drv.marketValue || drv.salary;
  const deltaVal = drv.marketValueDelta || 0;
  const signingFee = isTeammate ? 0 : marketVal;
  const canAfford = state.budget >= signingFee;
  const interest = evaluateDriverTransferInterest({
    driver: drv,
    driverTeam: team,
    playerTeam: currentTeam,
    playerCar: state.car,
    constructorStandings: state.meta.constructorStandings
  });

  const deltaBadge =
    deltaVal > 0
      ? `<span class="text-[9px] font-mono text-emerald-400">▲+${formatCurrency(deltaVal)}</span>`
      : deltaVal < 0
      ? `<span class="text-[9px] font-mono text-rose-400">▼-${formatCurrency(Math.abs(deltaVal))}</span>`
      : '';

  return `
    <tr class="${isCurrent ? 'bg-cyan-500/15' : 'hover:bg-slate-800/40'} transition-colors">
      <td class="py-1.5 px-3">
        <div class="flex items-center gap-2">
          ${renderPixelHelmetSVG(drv.id, 'w-6 h-6')}
          <div>
            <div class="font-semibold text-white flex items-center gap-1.5 leading-tight">
              <span class="font-mono text-[10px] text-amber-300 font-bold">#${drv.number}</span>
              <span>${drv.name}</span>
              ${isCurrent ? '<span class="text-[9px] font-mono px-1 rounded bg-cyan-500 text-slate-950 font-bold">ATIVO</span>' : ''}
              ${isTeammate ? '<span class="text-[9px] font-mono px-1 rounded bg-slate-700 text-slate-200">EQUIPE</span>' : ''}
            </div>
            <div class="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
              ${renderFlagSVG(drv.nationality, 'w-3.5 h-2.5')}
              <span>${drv.countryName}</span>
              <span class="text-slate-600">·</span>
              <span>${team?.name || '-'} (${drv.age}a)</span>
            </div>
          </div>
        </div>
      </td>
      <td class="py-1.5 px-1.5 text-center font-mono font-bold text-white tabular-nums">${drv.overall}</td>
      <td class="py-1.5 px-1.5 text-center font-mono text-emerald-400 tabular-nums">${drv.potentialCeiling}</td>
      <td class="py-1.5 px-1.5 text-center font-mono text-slate-200 tabular-nums">${Math.round(drv.paceRating)}</td>
      <td class="py-1.5 px-1.5 text-center font-mono text-cyan-300 tabular-nums">${Math.round(drv.consistency)}</td>
      <td class="py-1.5 px-1.5 text-center font-mono text-emerald-300 tabular-nums">${Math.round(drv.tireManagement)}</td>
      <td class="py-1.5 px-1.5 text-center font-mono text-blue-300 tabular-nums">${Math.round(drv.rainSkill)}</td>
      <td class="py-1.5 px-2 text-right font-mono tabular-nums">
        <div class="text-[11px] font-bold text-amber-300 flex items-center justify-end gap-1">
          ${deltaBadge}
          <span>${formatCurrency(marketVal)}</span>
        </div>
        <div class="text-[9px] text-slate-400">Sal. ${formatCurrency(drv.salary)}/a</div>
      </td>
      <td class="py-1.5 px-3 text-right">
        ${
          isCurrent
            ? `<span class="font-mono text-[10px] text-cyan-400 font-semibold">GERENCIADO</span>`
            : !isMarketOpen
            ? `<span class="font-mono text-[10px] text-slate-500">FECHADO</span>`
            : isTeammate
            ? `<button data-hire-driver="${drv.id}" class="px-2 py-1 rounded font-mono text-[10px] font-bold bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-slate-950 border border-cyan-500/40 cursor-pointer transition-all">
                GERENCIAR
              </button>`
            : !interest.willing
            ? `<button data-hire-driver="${drv.id}" title="${interest.reason}" class="px-2 py-1 rounded font-mono text-[10px] font-bold bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 cursor-pointer transition-all">
                RECUSA (${formatCurrency(signingFee)})
              </button>`
            : `<button data-hire-driver="${drv.id}" ${!canAfford ? 'disabled' : ''} class="px-2 py-1 rounded font-mono text-[10px] font-bold transition-all ${
                canAfford
                  ? 'bg-cyan-500/20 hover:bg-cyan-500 text-cyan-300 hover:text-slate-950 border border-cyan-500/40 cursor-pointer'
                  : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
              }">
                ${canAfford ? `CONTRATAR (${formatCurrency(signingFee)})` : `SEM VERBA (${formatCurrency(signingFee)})`}
              </button>`
        }
      </td>
    </tr>
  `;
}

export function renderStandings(container, { circuits, driversAndParts }) {
  destroyRnDChart();
  const state = getState();
  const worldTeams = state.meta.worldTeams || driversAndParts.teams;
  const worldDrivers = state.meta.worldDrivers || driversAndParts.drivers;
  const driverStandings = state.meta.driverStandings || {};
  const constructorStandings = state.meta.constructorStandings || {};
  const driverWins = state.meta.driverWins || {};
  const driverPodiums = state.meta.driverPodiums || {};

  const sortedDrivers = worldDrivers
    .map((d) => ({
      ...d,
      pts: driverStandings[d.id] || 0,
      wins: driverWins[d.id] || 0,
      podiums: driverPodiums[d.id] || 0,
      team: worldTeams.find((t) => t.id === d.teamId)
    }))
    .sort((a, b) => b.pts - a.pts || b.wins - a.wins || b.podiums - a.podiums || b.overall - a.overall);

  const sortedTeams = worldTeams
    .map((t) => ({
      ...t,
      pts: constructorStandings[t.id] || 0,
      drivers: worldDrivers.filter((d) => d.teamId === t.id)
    }))
    .sort((a, b) => b.pts - a.pts || b.carRating - a.carRating);

  const racesCompleted = (state.meta.raceHistory || []).length;

  container.innerHTML = `
    <div class="flex-1 min-h-0 flex flex-col gap-2.5 lg:overflow-hidden">
      <div class="shrink-0 telemetry-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-[11px] font-mono uppercase tracking-wider text-amber-400">
            🏆 CAMPEONATO MUNDIAL // TEMPORADA ${state.season} (${racesCompleted}/${circuits.length} ETAPAS DISPUTADAS)
          </div>
          <h2 class="text-base font-bold text-white mt-0.5">Classificação Oficial de Pilotos & Construtores</h2>
        </div>
        <button id="btn-standings-back" class="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs uppercase tracking-wider cursor-pointer">
          ← Voltar para Etapa Atual
        </button>
      </div>

      <div class="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3">
        <!-- Drivers Championship (7 cols) -->
        <section class="xl:col-span-7 telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-0">
          <div class="shrink-0 telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
            <span class="text-xs font-bold text-white uppercase tracking-wide">Classificação de Pilotos (22 Pilotos)</span>
            <span class="text-[10px] font-mono text-cyan-300">PONTUAÇÃO F1: 25-18-15-12-10-8-6-4-2-1</span>
          </div>
          <div class="overflow-auto flex-1 min-h-0">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 bg-pit-panel z-10">
                <tr class="border-b border-pit-border text-[10px] font-mono uppercase text-slate-400">
                  <th class="py-2 px-3 text-center">Pos</th>
                  <th class="py-2 px-2">Nº / Piloto / País</th>
                  <th class="py-2 px-2">Equipe</th>
                  <th class="py-2 px-2 text-center">Vit</th>
                  <th class="py-2 px-2 text-center">Pód</th>
                  <th class="py-2 px-3 text-right">Pontos</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-pit-border/60 text-xs">
                ${sortedDrivers
                  .map((drv, idx) => {
                    const isPlayer = drv.id === state.driver.id;
                    const isTeammate = drv.teamId === state.teamId && !isPlayer;
                    return `
                      <tr class="${isPlayer ? 'bg-cyan-500/20 font-semibold' : isTeammate ? 'bg-slate-800/40' : 'hover:bg-slate-800/35'}">
                        <td class="py-1.5 px-3 text-center font-mono font-bold ${idx === 0 ? 'text-amber-300' : idx < 3 ? 'text-emerald-300' : 'text-slate-300'} tabular-nums">
                          ${idx + 1}
                        </td>
                        <td class="py-1.5 px-2">
                          <div class="flex items-center gap-2">
                            ${renderPixelHelmetSVG(drv.id, 'w-6 h-6')}
                            <div>
                              <div class="text-white flex items-center gap-1.5">
                                <span class="font-mono text-[10px] text-amber-300 font-bold">#${drv.number}</span>
                                <span>${drv.name}</span>
                                ${isPlayer ? '<span class="text-[9px] font-mono px-1 rounded bg-cyan-500 text-slate-950 font-bold">VOCÊ</span>' : ''}
                                ${isTeammate ? '<span class="text-[9px] font-mono px-1 rounded bg-slate-700 text-slate-200">EQUIPE</span>' : ''}
                              </div>
                              <div class="text-[10px] text-slate-400 flex items-center gap-1">
                                ${renderFlagSVG(drv.nationality, 'w-3.5 h-2.5')}
                                <span>${drv.countryName} · OVR ${drv.overall}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td class="py-1.5 px-2">
                          <div class="flex items-center gap-1.5">
                            ${drv.team ? renderTeamLogoSVG(drv.team.id, drv.team.primaryColor, drv.team.secondaryColor, 'w-4 h-4') : ''}
                            <span class="text-[11px] text-slate-300">${drv.team?.name || '-'}</span>
                          </div>
                        </td>
                        <td class="py-1.5 px-2 text-center font-mono text-slate-300 tabular-nums">${drv.wins}</td>
                        <td class="py-1.5 px-2 text-center font-mono text-slate-300 tabular-nums">${drv.podiums}</td>
                        <td class="py-1.5 px-3 text-right font-mono font-extrabold text-amber-300 tabular-nums">${drv.pts}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Constructors Championship (5 cols) -->
        <section class="xl:col-span-5 telemetry-panel rounded-xl overflow-hidden flex flex-col min-h-0">
          <div class="shrink-0 telemetry-panel-header px-3.5 py-2 flex items-center justify-between">
            <span class="text-xs font-bold text-white uppercase tracking-wide">Classificação por Equipe (11 Equipes)</span>
            <span class="text-[10px] font-mono text-emerald-300">CONSTRUTORES</span>
          </div>
          <div class="overflow-auto flex-1 min-h-0">
            <table class="w-full text-left border-collapse">
              <thead class="sticky top-0 bg-pit-panel z-10">
                <tr class="border-b border-pit-border text-[10px] font-mono uppercase text-slate-400">
                  <th class="py-2 px-3 text-center">Pos</th>
                  <th class="py-2 px-2">Equipe</th>
                  <th class="py-2 px-2">Pilotos</th>
                  <th class="py-2 px-3 text-right">Pontos</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-pit-border/60 text-xs">
                ${sortedTeams
                  .map((team, idx) => {
                    const isPlayerTeam = team.id === state.teamId;
                    return `
                      <tr class="${isPlayerTeam ? 'bg-cyan-500/20 font-semibold' : 'hover:bg-slate-800/35'}">
                        <td class="py-2 px-3 text-center font-mono font-bold ${idx === 0 ? 'text-amber-300' : idx < 3 ? 'text-emerald-300' : 'text-slate-300'} tabular-nums">
                          ${idx + 1}
                        </td>
                        <td class="py-2 px-2">
                          <div class="flex items-center gap-2.5">
                            ${renderTeamLogoSVG(team.id, team.primaryColor, team.secondaryColor, 'w-7 h-7')}
                            <div>
                              <div class="text-white flex items-center gap-1.5">
                                <span>${team.name}</span>
                                ${isPlayerTeam ? '<span class="text-[9px] font-mono px-1 rounded bg-cyan-500 text-slate-950 font-bold">SUA</span>' : ''}
                              </div>
                              <div class="text-[10px] text-slate-400">${team.tierLabel}</div>
                            </div>
                          </div>
                        </td>
                        <td class="py-2 px-2 text-[10px] text-slate-300">
                          ${team.drivers.map((d) => `#${d.number} ${d.name}`).join(' / ')}
                        </td>
                        <td class="py-2 px-3 text-right font-mono text-sm font-extrabold text-amber-300 tabular-nums">${team.pts}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  `;

  container.querySelector('#btn-standings-back')?.addEventListener('click', () => {
    const ret = state.meta.lastWorkingPhase || 1;
    setPhase(ret >= 4 ? 1 : ret);
  });
}
