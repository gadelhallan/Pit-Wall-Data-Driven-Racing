/**
 * APEX PIT WALL — Pure Physics & Strategy Math Engine
 * Pure functions for lap time, tire degradation, fuel load, weather, and pit stops.
 */

export const TIRE_COMPOUNDS = {
  SOFT: {
    id: 'SOFT',
    code: 'S',
    name: 'Soft',
    cssClass: 'tire-soft',
    color: '#f43f5e',
    paceDelta: -0.75,      // Faster when fresh
    baseWearPerLap: 6.2,   // % wear per lap
    cliffThreshold: 72,    // % wear where cliff begins
    idealWetnessMax: 0.15
  },
  MEDIUM: {
    id: 'MEDIUM',
    code: 'M',
    name: 'Medium',
    cssClass: 'tire-medium',
    color: '#f59e0b',
    paceDelta: -0.25,
    baseWearPerLap: 3.9,
    cliffThreshold: 78,
    idealWetnessMax: 0.15
  },
  HARD: {
    id: 'HARD',
    code: 'H',
    name: 'Hard',
    cssClass: 'tire-hard',
    color: '#e2e8f0',
    paceDelta: 0.25,
    baseWearPerLap: 2.5,
    cliffThreshold: 84,
    idealWetnessMax: 0.15
  },
  INTER: {
    id: 'INTER',
    code: 'I',
    name: 'Inter',
    cssClass: 'tire-inter',
    color: '#10b981',
    paceDelta: 1.45,
    baseWearPerLap: 3.6,
    cliffThreshold: 76,
    idealWetnessMin: 0.12,
    idealWetnessMax: 0.62
  },
  WET: {
    id: 'WET',
    code: 'W',
    name: 'Wet',
    cssClass: 'tire-wet',
    color: '#3b82f6',
    paceDelta: 2.85,
    baseWearPerLap: 2.8,
    cliffThreshold: 80,
    idealWetnessMin: 0.55
  }
};

export const ENGINE_MODES = {
  ECO: {
    id: 'ECO',
    label: 'Eco',
    paceDelta: 0.42,
    wearMultiplier: 0.84,
    reliabilityStress: 0.45
  },
  STANDARD: {
    id: 'STANDARD',
    label: 'Standard',
    paceDelta: 0.0,
    wearMultiplier: 1.0,
    reliabilityStress: 1.0
  },
  PUSH: {
    id: 'PUSH',
    label: 'Push / Overtake',
    paceDelta: -0.38,
    wearMultiplier: 1.24,
    reliabilityStress: 1.85
  }
};

export const WEATHER_STATES = {
  DRY: { id: 'DRY', label: 'Seco', icon: '☀️', wetnessTarget: 0.0 },
  CLOUDY: { id: 'CLOUDY', label: 'Nublado', icon: '☁️', wetnessTarget: 0.04 },
  LIGHT_RAIN: { id: 'LIGHT_RAIN', label: 'Chuva Fraca', icon: '🌦️', wetnessTarget: 0.32 },
  MEDIUM_RAIN: { id: 'MEDIUM_RAIN', label: 'Chuva Média', icon: '🌧️', wetnessTarget: 0.58 },
  HEAVY_RAIN: { id: 'HEAVY_RAIN', label: 'Chuva Forte', icon: '⛈️', wetnessTarget: 0.90 }
};

export const POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export function formatCurrency(amount) {
  const millions = amount / 1_000_000;
  return `$${millions.toFixed(2)}M`;
}

export function formatLapTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.---';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const secStr = secs < 10 ? `0${secs.toFixed(3)}` : secs.toFixed(3);
  return `${mins}:${secStr}`;
}

export function formatGap(seconds) {
  if (!Number.isFinite(seconds)) return '---';
  if (Math.abs(seconds) < 0.005) return 'LÍDER';
  return `+${seconds.toFixed(3)}s`;
}

/**
 * Box-Muller approximate normal distribution clamped to [-2.5, 2.5]
 */
export function gaussianRandom() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return Math.max(-2.5, Math.min(2.5, z));
}

/**
 * Computes overall car rating (70–99 scale) and seconds delta relative to reference car (rating 85).
 */
export function calculateCarPerformance(car, circuit) {
  const aeroScore = 68 + car.aeroLevel * 3.4;
  const powerScore = 68 + car.powerLevel * 3.4;
  const chassisScore = 68 + car.chassisLevel * 3.2;

  const aeroW = circuit?.aeroSensitivity ?? 0.6;
  const powerW = circuit?.powerSensitivity ?? 0.6;
  const chassisW = 0.55;
  const totalW = aeroW + powerW + chassisW;

  const weightedRating = (aeroScore * aeroW + powerScore * powerW + chassisScore * chassisW) / totalW;
  // Each rating point is worth ~0.095s per lap
  const carPaceDelta = (85 - weightedRating) * 0.095;
  const chassisTireWearFactor = Math.max(0.78, 1.0 - (car.chassisLevel - 3) * 0.025);

  return {
    weightedRating: Number(weightedRating.toFixed(1)),
    carPaceDelta,
    chassisTireWearFactor
  };
}

/**
 * Driver pace delta relative to reference rating 85 (~0.06s per rating point).
 */
export function calculateDriverPaceDelta(driverPaceRating) {
  return (85 - driverPaceRating) * 0.065;
}

/**
 * Fuel weight penalty: heavier car at start of race (~0.032s per remaining lap).
 */
export function calculateFuelPenalty(currentLap, totalLaps) {
  const remainingLaps = Math.max(0, totalLaps - currentLap);
  return remainingLaps * 0.032;
}

/**
 * Computes tire wear added on a single lap (% points, 0..100).
 */
export function calculateSingleLapTireWear({
  compoundId,
  driverTireMgmt,
  circuitTireStress,
  engineModeId,
  setupBonusTireWear,
  chassisTireWearFactor,
  wetness
}) {
  const compound = TIRE_COMPOUNDS[compoundId] || TIRE_COMPOUNDS.MEDIUM;
  const mode = ENGINE_MODES[engineModeId] || ENGINE_MODES.STANDARD;

  // Driver tire management reduces wear (85 is neutral)
  const driverFactor = 1.0 - (driverTireMgmt - 85) * 0.008;

  // Wet track cools slicks slightly, but dry track overheats inter/wet tires
  let surfaceFactor = 1.0;
  if ((compoundId === 'INTER' || compoundId === 'WET') && wetness < 0.12) {
    surfaceFactor = 1.65;
  } else if (wetness > 0.25 && (compoundId === 'SOFT' || compoundId === 'MEDIUM' || compoundId === 'HARD')) {
    surfaceFactor = 0.85;
  }

  const wear =
    compound.baseWearPerLap *
    circuitTireStress *
    driverFactor *
    mode.wearMultiplier *
    setupBonusTireWear *
    chassisTireWearFactor *
    surfaceFactor;

  return Math.max(0.8, wear);
}

/**
 * Time penalty from current tire wear % (non-linear cliff after threshold).
 */
export function calculateTireDegradationPenalty(compoundId, wearPercent) {
  const compound = TIRE_COMPOUNDS[compoundId] || TIRE_COMPOUNDS.MEDIUM;
  const linear = (wearPercent / 100) * 1.15;
  if (wearPercent <= compound.cliffThreshold) {
    return linear;
  }
  const overCliff = wearPercent - compound.cliffThreshold;
  return linear + Math.pow(overCliff, 1.45) * 0.085;
}

/**
 * Weather & compound mismatch penalty + driver rain skill effect.
 */
export function calculateWeatherPenalty(compoundId, wetness, rainSkill) {
  let penalty = 0;

  if (wetness <= 0.15) {
    // Dry or nearly dry track
    if (compoundId === 'INTER') penalty += 2.2 + (0.15 - wetness) * 8.0;
    if (compoundId === 'WET') penalty += 5.2 + (0.15 - wetness) * 12.0;
  } else if (wetness <= 0.58) {
    // Damp / Light rain -> Inter is optimal
    if (compoundId === 'SOFT' || compoundId === 'MEDIUM' || compoundId === 'HARD') {
      penalty += 3.5 + (wetness - 0.15) * 14.0;
    } else if (compoundId === 'WET') {
      penalty += 1.1;
    }
  } else {
    // Heavy rain -> Wet is optimal
    if (compoundId === 'SOFT' || compoundId === 'MEDIUM' || compoundId === 'HARD') {
      penalty += 10.5 + (wetness - 0.58) * 18.0;
    } else if (compoundId === 'INTER') {
      penalty += 1.6 + (wetness - 0.58) * 5.0;
    }
  }

  // Wet track slows overall pace; rainSkill mitigates it
  if (wetness > 0.1) {
    const baseWetSlowdown = wetness * 6.5;
    const skillMitigation = ((rainSkill - 80) * 0.035) * wetness;
    penalty += Math.max(0, baseWetSlowdown - skillMitigation);
  }

  return penalty;
}

/**
 * Full lap time calculation.
 */
export function calculateLapTime({
  baseLapTime,
  carPaceDelta,
  driverPaceRating,
  consistency,
  tireManagement,
  rainSkill,
  compoundId,
  tireWearPercent,
  engineModeId,
  setupBonusPace,
  currentLap,
  totalLaps,
  wetness,
  isInPit,
  pitLossTime
}) {
  const compound = TIRE_COMPOUNDS[compoundId] || TIRE_COMPOUNDS.MEDIUM;
  const mode = ENGINE_MODES[engineModeId] || ENGINE_MODES.STANDARD;

  const driverDelta = calculateDriverPaceDelta(driverPaceRating);
  const fuelPenalty = calculateFuelPenalty(currentLap, totalLaps);
  const degPenalty = calculateTireDegradationPenalty(compoundId, tireWearPercent);
  const weatherPenalty = calculateWeatherPenalty(compoundId, wetness, rainSkill);

  // Consistency determines lap-to-lap noise stdDev (95 -> ~0.06s, 75 -> ~0.30s)
  const stdDev = Math.max(0.05, (100 - consistency) * 0.012);
  const noise = gaussianRandom() * stdDev;

  let lapTime =
    baseLapTime +
    carPaceDelta +
    driverDelta +
    setupBonusPace +
    fuelPenalty +
    compound.paceDelta +
    degPenalty +
    mode.paceDelta +
    weatherPenalty +
    noise;

  if (isInPit) {
    lapTime += pitLossTime;
  }

  return Math.max(baseLapTime * 0.85, lapTime);
}

/**
 * Qualifying flying lap simulation (low fuel, Soft compound, Push mode).
 */
export function calculateQualifyingLapTime({
  baseLapTime,
  carPaceDelta,
  driverPaceRating,
  consistency,
  setupBonusPace
}) {
  const driverDelta = calculateDriverPaceDelta(driverPaceRating);
  const stdDev = Math.max(0.04, (100 - consistency) * 0.01);
  const noise = gaussianRandom() * stdDev;
  // Soft tire + low fuel + push bonus (~ -1.35s over race base)
  return baseLapTime - 1.35 + carPaceDelta + driverDelta + setupBonusPace + noise;
}

/**
 * Calculates race points and prize money for a given finishing position (1-indexed).
 */
export function calculatePointsAndPrize(position, isDNF) {
  if (isDNF || position <= 0) {
    return { points: 0, prizeMoney: 1200000 };
  }
  const points = position <= POINTS_TABLE.length ? POINTS_TABLE[position - 1] : 0;
  // Base appearance + position bonus (22-car grid)
  const prizeMoney = 1800000 + Math.max(0, 23 - position) * 300000 + points * 140000;
  return { points, prizeMoney };
}

/**
 * Converts a team's 0-100 ratings into car upgrade levels (1-10 scale).
 */
export function teamRatingToCarLevels(team) {
  const toLvl = (rating) => Math.max(1, Math.min(10, Math.round((rating - 62) / 3.4)));
  return {
    aeroLevel: toLvl(team.aeroRating),
    powerLevel: toLvl(team.powerRating),
    chassisLevel: toLvl(team.chassisRating),
    reliability: team.reliability
  };
}

/**
 * Evolves all 22 drivers after a race (and optionally at season end) based on age, profile, and performance.
 */
export function evolveDriversAfterRace(driversList, profiles, raceResultsMap, isSeasonEnd = false) {
  const updates = [];

  driversList.forEach((drv) => {
    const prof = profiles[drv.profile] || profiles.EXPERIENCED;
    const res = raceResultsMap.get(drv.id);
    const pos = res?.position ?? 15;
    const isDNF = res?.isDNF ?? false;

    // Performance multiplier from race finish
    let perfBoost = 0.08;
    if (!isDNF && pos <= 3) perfBoost = 0.34;
    else if (!isDNF && pos <= 10) perfBoost = 0.22;
    else if (!isDNF) perfBoost = 0.12;

    const headroom = Math.max(0, drv.potentialCeiling - drv.overall);
    const growthFactor = headroom > 0 ? (prof.learningRate * perfBoost * (headroom / 12 + 0.35)) : 0;

    const prevOverall = drv.overall;

    // Apply growth toward potential ceiling
    if (growthFactor > 0) {
      drv.paceRating = Math.min(drv.potentialCeiling, Number((drv.paceRating + growthFactor * prof.paceGrowthWeight).toFixed(2)));
      drv.consistency = Math.min(98, Number((drv.consistency + growthFactor * prof.consistencyGrowthWeight).toFixed(2)));
      drv.tireManagement = Math.min(98, Number((drv.tireManagement + growthFactor * 0.85).toFixed(2)));
      drv.rainSkill = Math.min(98, Number((drv.rainSkill + growthFactor * 0.7).toFixed(2)));
    }

    // Season-end aging, veteran slow decay in raw pace, and consistency retention
    if (isSeasonEnd) {
      drv.age += 1;
      if (prof.decayRate > 0 && drv.age >= 32) {
        const ageFactor = (drv.age - 31) * 0.12;
        const paceDrop = prof.decayRate * (0.65 + ageFactor);
        drv.paceRating = Math.max(66, Number((drv.paceRating - paceDrop).toFixed(2)));
        // Veterans retain consistency & tire management
        drv.consistency = Math.min(98, Number((drv.consistency + 0.15).toFixed(2)));
      }
    }

    drv.overall = Math.round(
      drv.paceRating * 0.38 +
      drv.consistency * 0.27 +
      drv.tireManagement * 0.20 +
      drv.rainSkill * 0.15
    );

    if (drv.overall !== prevOverall) {
      updates.push({
        id: drv.id,
        name: drv.name,
        delta: drv.overall - prevOverall,
        newOverall: drv.overall
      });
    }
  });

  return updates;
}

/**
 * Evolves AI teams' R&D ratings after each race according to Tier and rdRate.
 */
export function evolveTeamsAfterRace(teamsList, playerTeamId, isSeasonEnd = false) {
  teamsList.forEach((team) => {
    if (team.id === playerTeamId) return;

    const tierCap = team.tier === 1 ? 97 : team.tier === 2 ? 89 : team.tier === 3 ? 84 : 79;
    const baseGain = team.rdRate * (isSeasonEnd ? 1.15 : 0.22);

    if (team.carRating < tierCap) {
      team.aeroRating = Math.min(tierCap, Number((team.aeroRating + baseGain * (0.8 + Math.random() * 0.4)).toFixed(2)));
      team.powerRating = Math.min(tierCap, Number((team.powerRating + baseGain * (0.8 + Math.random() * 0.4)).toFixed(2)));
      team.chassisRating = Math.min(tierCap, Number((team.chassisRating + baseGain * (0.8 + Math.random() * 0.4)).toFixed(2)));
      team.carRating = Number(((team.aeroRating + team.powerRating + team.chassisRating) / 3).toFixed(1));
    }
  });
}

/**
 * 22 F1-inspired 8-bit helmet colorways & motifs for each driver.
 * base = dome, top = crown/spoiler, stripe = signature stripe, chin = chin guard, visor = visor tint
 */
const DRIVER_HELMET_PALETTES = {
  drv_01: { base: '#1e2540', top: '#facc15', stripe: '#dc2626', chin: '#facc15', visor: '#f97316' }, // Max Verstappen
  drv_02: { base: '#a3e635', top: '#111827', stripe: '#a3e635', chin: '#111827', visor: '#22d3ee' }, // Lando Norris
  drv_03: { base: '#dc2626', top: '#f8fafc', stripe: '#f8fafc', chin: '#dc2626', visor: '#ef4444' }, // Charles Leclerc
  drv_04: { base: '#facc15', top: '#9333ea', stripe: '#dc2626', chin: '#9333ea', visor: '#a855f7' }, // Lewis Hamilton
  drv_05: { base: '#1e3a8a', top: '#06b6d4', stripe: '#cbd5e1', chin: '#06b6d4', visor: '#38bdf8' }, // George Russell
  drv_06: { base: '#38bdf8', top: '#00A19B', stripe: '#16a34a', chin: '#dc2626', visor: '#0ea5e9' }, // Kimi Antonelli
  drv_07: { base: '#ff8000', top: '#1e3a8a', stripe: '#facc15', chin: '#1e3a8a', visor: '#fb923c' }, // Oscar Piastri
  drv_08: { base: '#2563eb', top: '#facc15', stripe: '#dc2626', chin: '#006F62', visor: '#3b82f6' }, // Fernando Alonso
  drv_09: { base: '#002366', top: '#dc2626', stripe: '#facc15', chin: '#dc2626', visor: '#f59e0b' }, // Carlos Sainz
  drv_10: { base: '#f8fafc', top: '#1e2540', stripe: '#cc1e4a', chin: '#2563eb', visor: '#f43f5e' }, // Isack Hadjar
  drv_11: { base: '#1e3a8a', top: '#e6002b', stripe: '#ffffff', chin: '#e6002b', visor: '#ef4444' }, // Oliver Bearman
  drv_12: { base: '#0090ff', top: '#ff69b4', stripe: '#f8fafc', chin: '#ff69b4', visor: '#ec4899' }, // Pierre Gasly
  drv_13: { base: '#002366', top: '#f8fafc', stripe: '#00a3e0', chin: '#dc2626', visor: '#38bdf8' }, // Alexander Albon
  drv_14: { base: '#64748b', top: '#84cc16', stripe: '#f50537', chin: '#111827', visor: '#a3e635' }, // Nico Hülkenberg
  drv_15: { base: '#16a34a', top: '#facc15', stripe: '#1d4ed8', chin: '#facc15', visor: '#22c55e' }, // Gabriel Bortoleto
  drv_16: { base: '#111827', top: '#f43f5e', stripe: '#f8fafc', chin: '#1434cb', visor: '#fb7185' }, // Liam Lawson
  drv_17: { base: '#38bdf8', top: '#f8fafc', stripe: '#d4af37', chin: '#111827', visor: '#60a5fa' }, // Valtteri Bottas
  drv_18: { base: '#16a34a', top: '#d4af37', stripe: '#dc2626', chin: '#f8fafc', visor: '#eab308' }, // Sergio Pérez
  drv_19: { base: '#facc15', top: '#16a34a', stripe: '#e6002b', chin: '#1e40af', visor: '#10b981' }, // Rafael Câmara
  drv_20: { base: '#1434cb', top: '#fbbf24', stripe: '#f8fafc', chin: '#dc2626', visor: '#38bdf8' }, // Arvid Lindblad
  drv_21: { base: '#38bdf8', top: '#f8fafc', stripe: '#facc15', chin: '#ff69b4', visor: '#0ea5e9' }, // Franco Colapinto
  drv_22: { base: '#006f62', top: '#cedc00', stripe: '#dc2626', chin: '#f8fafc', visor: '#84cc16' }  // Lance Stroll
};

/**
 * Generates a crisp 16x16 8-bit pixel-art F1 helmet SVG for a given driverId.
 */
export function renderPixelHelmetSVG(driverId = 'drv_01', className = 'w-8 h-8') {
  const pal = DRIVER_HELMET_PALETTES[driverId] || DRIVER_HELMET_PALETTES.drv_01;
  const o = '#090b10'; // crisp dark 8-bit outline
  const g = '#e2e8f0'; // visor pixel glare

  // 16x16 pixel bitmap (facing right, classic 8-bit F1 helmet silhouette)
  const rows = [
    '......oooo......',
    '....oottttoo....',
    '...otttttttto...',
    '..obbbssssssbo..',
    '..obbbssssssbo..',
    '.obbbboooooooo..',
    '.obbbovvvvvvvvo.',
    '.obbboovgvvvgvo.',
    '.obssovvvvvvvvo.',
    '.obbbooooooooo..',
    '.obbbcccccccbbo.',
    '..obbbccccccbo..',
    '..oobbccccccoo..',
    '...oooooooooo...',
    '................',
    '................'
  ];

  const colorMap = {
    o,
    b: pal.base,
    t: pal.top,
    s: pal.stripe,
    c: pal.chin,
    v: pal.visor,
    g
  };

  let rects = '';
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch !== '.' && colorMap[ch]) {
        rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${colorMap[ch]}" />`;
      }
    }
  }

  return `
    <svg viewBox="0 0 16 15" shape-rendering="crispEdges" class="${className} shrink-0" aria-hidden="true">
      ${rects}
    </svg>
  `;
}

/**
 * Generates recognizable geometric team logos inspired by the 11 F1 teams.
 */
export function renderTeamLogoSVG(teamId, primaryColor = '#06b6d4', secondaryColor = '#ffffff', className = 'w-8 h-8') {
  const emblems = {
    team_silvery_star: `
      <circle cx="24" cy="24" r="19" fill="#0f172a" stroke="${primaryColor}" stroke-width="3"/>
      <circle cx="24" cy="24" r="14" fill="none" stroke="${secondaryColor}" stroke-width="1.5"/>
      <polygon points="24,8 27,22 39,32 24,26 9,32 21,22" fill="${secondaryColor}"/>
    `,
    team_benassi: `
      <path d="M 10,6 H 38 V 26 C 38,36 24,43 24,43 C 24,43 10,36 10,26 Z" fill="${secondaryColor}" stroke="${primaryColor}" stroke-width="2.5"/>
      <rect x="12" y="8" width="8" height="4" fill="#16a34a"/>
      <rect x="20" y="8" width="8" height="4" fill="#f8fafc"/>
      <rect x="28" y="8" width="8" height="4" fill="${primaryColor}"/>
      <path d="M 18,34 L 22,23 L 18,19 L 25,15 L 29,21 L 26,27 L 30,34 Z" fill="#111827"/>
    `,
    team_taurus_rosso: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2"/>
      <circle cx="24" cy="24" r="9" fill="#facc15"/>
      <path d="M 9,26 L 18,22 L 22,25 L 15,31 Z M 39,26 L 30,22 L 26,25 L 33,31 Z" fill="${secondaryColor}"/>
    `,
    team_papaya: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="${secondaryColor}" stroke="${primaryColor}" stroke-width="2"/>
      <path d="M 10,31 C 18,16 32,12 40,17 C 32,20 25,25 22,31 Z" fill="${primaryColor}"/>
    `,
    team_young_taurus: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2"/>
      <path d="M 10,28 L 21,20 L 24,24 L 27,20 L 38,28 L 31,30 L 24,26 L 17,30 Z" fill="${secondaryColor}"/>
    `,
    team_alpes_bleues: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="#0f172a" stroke="${primaryColor}" stroke-width="2"/>
      <path d="M 10,36 L 24,10 L 38,36 H 30 L 24,23 L 18,36 Z" fill="${primaryColor}"/>
      <path d="M 12,30 L 36,20" stroke="${secondaryColor}" stroke-width="3.5" stroke-linecap="round"/>
    `,
    team_american_eagles: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2.5"/>
      <path d="M 12,16 H 34 L 28,22 H 16 L 12,26 H 36 L 30,33 H 10 Z" fill="${secondaryColor}"/>
    `,
    team_quattro: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="#18181b" stroke="${primaryColor}" stroke-width="2"/>
      <circle cx="13" cy="24" r="5.5" fill="none" stroke="${primaryColor}" stroke-width="2.2"/>
      <circle cx="20.5" cy="24" r="5.5" fill="none" stroke="${primaryColor}" stroke-width="2.2"/>
      <circle cx="28" cy="24" r="5.5" fill="none" stroke="${primaryColor}" stroke-width="2.2"/>
      <circle cx="35.5" cy="24" r="5.5" fill="none" stroke="${secondaryColor}" stroke-width="2.2"/>
    `,
    team_forward_w: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2"/>
      <path d="M 9,15 L 16,33 L 24,20 L 32,33 L 39,15" fill="none" stroke="${secondaryColor}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    `,
    team_british_green: `
      <rect x="4" y="4" width="40" height="40" rx="8" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2"/>
      <path d="M 7,20 L 24,26 L 41,20 L 36,29 L 24,33 L 12,29 Z" fill="${secondaryColor}"/>
      <path d="M 12,17 L 24,21 L 36,17" fill="none" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>
    `,
    team_general_racing: `
      <path d="M 10,8 H 38 L 42,20 L 24,41 L 6,20 Z" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2.5"/>
      <path d="M 16,18 H 32 M 18,25 H 30 M 24,13 V 34" stroke="${secondaryColor}" stroke-width="3" stroke-linecap="round"/>
    `
  };

  const inner = emblems[teamId] || `
    <rect x="4" y="4" width="40" height="40" rx="8" fill="${primaryColor}" stroke="${secondaryColor}" stroke-width="2.5"/>
    <circle cx="24" cy="24" r="8" fill="${secondaryColor}"/>
  `;

  return `
    <svg viewBox="0 0 48 48" class="${className} shrink-0" aria-hidden="true">
      ${inner}
    </svg>
  `;
}

/**
 * Generates crisp miniature country flag SVGs (renders reliably on all OSes).
 */
export function renderFlagSVG(nationality = 'BRA', className = 'w-4 h-3') {
  const flags = {
    NED: `<rect width="24" height="6" fill="#ae1c28"/><rect y="6" width="24" height="6" fill="#ffffff"/><rect y="12" width="24" height="6" fill="#21468b"/>`,
    GBR: `<rect width="24" height="18" fill="#012169"/><path d="M0,0 L24,18 M24,0 L0,18" stroke="#ffffff" stroke-width="3"/><path d="M0,0 L24,18 M24,0 L0,18" stroke="#c8102e" stroke-width="1.5"/><path d="M12,0 V18 M0,9 H24" stroke="#ffffff" stroke-width="5"/><path d="M12,0 V18 M0,9 H24" stroke="#c8102e" stroke-width="3"/>`,
    MON: `<rect width="24" height="9" fill="#ce1126"/><rect y="9" width="24" height="9" fill="#ffffff"/>`,
    ITA: `<rect width="8" height="18" fill="#009246"/><rect x="8" width="8" height="18" fill="#ffffff"/><rect x="16" width="8" height="18" fill="#ce2b37"/>`,
    AUS: `<rect width="24" height="18" fill="#00008b"/><rect width="11" height="9" fill="#012169"/><path d="M5.5,0 V9 M0,4.5 H11" stroke="#ffffff" stroke-width="2"/><path d="M5.5,0 V9 M0,4.5 H11" stroke="#e4002b" stroke-width="1"/><circle cx="18" cy="5" r="1.3" fill="#ffffff"/><circle cx="15" cy="11" r="1.1" fill="#ffffff"/><circle cx="20" cy="12" r="1.1" fill="#ffffff"/><circle cx="6" cy="14" r="1.8" fill="#ffffff"/>`,
    ESP: `<rect width="24" height="4.5" fill="#aa151b"/><rect y="4.5" width="24" height="9" fill="#f1bf00"/><rect y="13.5" width="24" height="4.5" fill="#aa151b"/><rect x="5" y="6.5" width="3" height="5" fill="#aa151b"/>`,
    FRA: `<rect width="8" height="18" fill="#0055a4"/><rect x="8" width="8" height="18" fill="#ffffff"/><rect x="16" width="8" height="18" fill="#ef4135"/>`,
    THA: `<rect width="24" height="3" fill="#a51931"/><rect y="3" width="24" height="3" fill="#f4f5f8"/><rect y="6" width="24" height="6" fill="#2d2a4a"/><rect y="12" width="24" height="3" fill="#f4f5f8"/><rect y="15" width="24" height="3" fill="#a51931"/>`,
    GER: `<rect width="24" height="6" fill="#000000"/><rect y="6" width="24" height="6" fill="#dd0000"/><rect y="12" width="24" height="6" fill="#ffce00"/>`,
    BRA: `<rect width="24" height="18" fill="#009c3b"/><polygon points="12,2 22,9 12,16 2,9" fill="#ffdf00"/><circle cx="12" cy="9" r="3.6" fill="#002776"/><path d="M9,8.5 Q12,9.8 15,8.5" fill="none" stroke="#ffffff" stroke-width="0.8"/>`,
    NZL: `<rect width="24" height="18" fill="#00247d"/><rect width="11" height="9" fill="#012169"/><path d="M5.5,0 V9 M0,4.5 H11" stroke="#ffffff" stroke-width="2"/><path d="M5.5,0 V9 M0,4.5 H11" stroke="#cc142b" stroke-width="1"/><circle cx="18" cy="4.5" r="1.2" fill="#cc142b" stroke="#ffffff" stroke-width="0.4"/><circle cx="16" cy="10" r="1.2" fill="#cc142b" stroke="#ffffff" stroke-width="0.4"/><circle cx="20.5" cy="9.5" r="1.1" fill="#cc142b" stroke="#ffffff" stroke-width="0.4"/><circle cx="18" cy="14" r="1.3" fill="#cc142b" stroke="#ffffff" stroke-width="0.4"/>`,
    FIN: `<rect width="24" height="18" fill="#ffffff"/><rect x="6" width="4" height="18" fill="#003580"/><rect y="7" width="24" height="4" fill="#003580"/>`,
    MEX: `<rect width="8" height="18" fill="#006847"/><rect x="8" width="8" height="18" fill="#ffffff"/><rect x="16" width="8" height="18" fill="#ce1126"/><circle cx="12" cy="9" r="2" fill="#8b5a2b"/>`,
    ARG: `<rect width="24" height="6" fill="#74acdf"/><rect y="6" width="24" height="6" fill="#ffffff"/><rect y="12" width="24" height="6" fill="#74acdf"/><circle cx="12" cy="9" r="2.2" fill="#f6b40e"/>`,
    CAN: `<rect width="6" height="18" fill="#ff0000"/><rect x="6" width="12" height="18" fill="#ffffff"/><rect x="18" width="6" height="18" fill="#ff0000"/><polygon points="12,4 13.5,8 16,7.5 14,10 15,12 12,11 9,12 10,10 8,7.5 10.5,8" fill="#ff0000"/>`
  };
  const body = flags[nationality] || `<rect width="24" height="18" fill="#334155"/>`;
  return `<svg viewBox="0 0 24 18" class="${className} rounded-[2px] border border-white/20 shrink-0 inline-block" aria-hidden="true">${body}</svg>`;
}

/**
 * Evaluates end-of-season performance and generates contract renewal / new team offers or dismissal.
 */
export function evaluateSeasonAndGenerateOffers({
  seasonPoints,
  raceHistory,
  currentTeam,
  allTeams
}) {
  const races = raceHistory.length || 1;
  const numericPositions = raceHistory.map((r) => (typeof r.position === 'number' ? r.position : 22));
  const avgPos = numericPositions.reduce((a, b) => a + b, 0) / races;
  const podiums = numericPositions.filter((p) => p <= 3).length;
  const wins = numericPositions.filter((p) => p === 1).length;

  const tier = currentTeam.tier; // 1 (Top 4) to 4 (Estreante)
  let rating = 'AVERAGE';

  if (tier === 1) {
    if (avgPos <= 5.5 || seasonPoints >= 180) rating = 'EXCELLENT';
    else if (avgPos <= 8.5 || seasonPoints >= 110) rating = 'GOOD';
    else if (avgPos <= 11.5 || seasonPoints >= 65) rating = 'AVERAGE';
    else rating = 'POOR';
  } else if (tier === 2) {
    if (avgPos <= 8.0 || seasonPoints >= 115) rating = 'EXCELLENT';
    else if (avgPos <= 11.0 || seasonPoints >= 55) rating = 'GOOD';
    else if (avgPos <= 14.5 || seasonPoints >= 18) rating = 'AVERAGE';
    else rating = 'POOR';
  } else if (tier === 3) {
    if (avgPos <= 10.5 || seasonPoints >= 55) rating = 'EXCELLENT';
    else if (avgPos <= 13.0 || seasonPoints >= 20) rating = 'GOOD';
    else if (avgPos <= 16.5) rating = 'AVERAGE';
    else rating = 'POOR';
  } else {
    // Tier 4
    if (avgPos <= 12.5 || seasonPoints >= 25) rating = 'EXCELLENT';
    else if (avgPos <= 15.0 || seasonPoints >= 6) rating = 'GOOD';
    else if (avgPos <= 18.0) rating = 'AVERAGE';
    else rating = 'POOR';
  }

  const dismissed = tier === 1 && rating === 'POOR';

  const offers = [];
  const otherTeams = allTeams.filter((t) => t.id !== currentTeam.id);

  if (dismissed) {
    // Dismissed by Top 4 team -> only smaller teams (Tier 2/3/4) send offers
    const smaller = otherTeams
      .filter((t) => t.tier >= 2)
      .sort((a, b) => a.tier - b.tier || b.carRating - a.carRating);
    offers.push(...smaller.slice(0, 3));
  } else if (rating === 'EXCELLENT') {
    // Current team renews + stronger/Top 4 teams try to poach
    offers.push(currentTeam);
    const betterTeams = otherTeams
      .filter((t) => t.rank < currentTeam.rank || t.tier === 1)
      .sort((a, b) => b.carRating - a.carRating);
    offers.push(...betterTeams.slice(0, 3));
  } else if (rating === 'GOOD') {
    offers.push(currentTeam);
    const stepUpTeams = otherTeams
      .filter((t) => t.tier <= currentTeam.tier && t.rank <= Math.max(1, currentTeam.rank))
      .sort((a, b) => Math.abs(a.carRating - (currentTeam.carRating + 6)) - Math.abs(b.carRating - (currentTeam.carRating + 6)));
    offers.push(...stepUpTeams.slice(0, 2));
  } else {
    // AVERAGE or POOR (non-Tier-1): current team + same/lower tier teams
    offers.push(currentTeam);
    const lateralOrLower = otherTeams
      .filter((t) => t.tier >= currentTeam.tier)
      .sort((a, b) => b.carRating - a.carRating);
    offers.push(...lateralOrLower.slice(0, 2));
  }

  // Deduplicate by id
  const uniqueOffers = [];
  const seen = new Set();
  offers.forEach((t) => {
    if (t && !seen.has(t.id)) {
      seen.add(t.id);
      uniqueOffers.push(t);
    }
  });

  const labels = {
    EXCELLENT: 'Excepcional — Valorização Máxima no Paddock',
    GOOD: 'Acima das Expectativas — Equipes Maiores Interessadas',
    AVERAGE: 'Dentro do Esperado — Renovação Disponível',
    POOR: dismissed
      ? 'Abaixo da Meta — Dispensado pela Diretoria Top 4'
      : 'Temporada Difícil — Interesse de Equipes Menores'
  };

  return {
    rating,
    ratingLabel: labels[rating],
    dismissed,
    avgPos: Number(avgPos.toFixed(1)),
    podiums,
    wins,
    seasonPoints,
    offers: uniqueOffers
  };
}

/**
 * Computes effective car OVR rating on the same scale as team.carRating (68–100) from upgrade levels.
 */
export function computeEffectivePlayerCarRating(car) {
  if (!car) return 75;
  const aeroScore = 68 + (car.aeroLevel || 1) * 3.4;
  const powerScore = 68 + (car.powerLevel || 1) * 3.4;
  const chassisScore = 68 + (car.chassisLevel || 1) * 3.2;
  return Number(((aeroScore + powerScore + chassisScore) / 3).toFixed(1));
}

/**
 * Evaluates whether a rival driver is willing to transfer to the player's team.
 * Drivers refuse if they consider their current team / car stronger than the player's team.
 */
export function evaluateDriverTransferInterest({
  driver,
  driverTeam,
  playerTeam,
  playerCar,
  constructorStandings
}) {
  if (!driver || !driverTeam || !playerTeam || driver.teamId === playerTeam.id) {
    return {
      willing: true,
      reason: 'Já faz parte da sua equipe.',
      driverTeamRating: driverTeam?.carRating ?? 75,
      playerCarRating: computeEffectivePlayerCarRating(playerCar)
    };
  }

  const playerCarRating = computeEffectivePlayerCarRating(playerCar);
  const playerTeamBase = Math.max(playerTeam.carRating || 70, playerCarRating);
  const drvPts = constructorStandings?.[driverTeam.id] || 0;
  const plyPts = constructorStandings?.[playerTeam.id] || 0;

  const driverTeamStrength = driverTeam.carRating + Math.min(4, drvPts / 40);
  const playerTeamStrength = playerTeamBase + Math.min(4, plyPts / 40);
  const strengthGap = driverTeamStrength - playerTeamStrength;

  // Elite/Prodigy drivers in top teams are stricter about leaving a competitive seat
  const isHighAmbition = driver.overall >= 86 || (driver.profile === 'PRODIGY' && driver.overall >= 82);
  const maxTolerableGap = isHighAmbition ? 0.5 : 1.5;

  if (strengthGap > maxTolerableGap) {
    return {
      willing: false,
      reason: `Considera a ${driverTeam.name} (${driverTeam.carRating} OVR) superior à ${playerTeam.name} (${playerCarRating} OVR). Evolua seu carro no P&D ou supere-os no campeonato!`,
      driverTeamRating: driverTeam.carRating,
      playerCarRating
    };
  }

  return {
    willing: true,
    reason: 'Interessado no projeto da sua equipe.',
    driverTeamRating: driverTeam.carRating,
    playerCarRating
  };
}

/**
 * Dynamic formula for driver market value appreciation/depreciation throughout the season
 * based on points scored, age, and overall rating evolution.
 */
export function updateDriverMarketValues({
  driversList,
  driverStandings,
  raceResultsMap,
  evolutionUpdates,
  isSeasonEnd = false
}) {
  if (!Array.isArray(driversList)) return [];

  const evoById = new Map((evolutionUpdates || []).map((u) => [u.id, u]));
  const marketUpdates = [];

  driversList.forEach((drv) => {
    const prevVal = drv.marketValue || drv.baseMarketValue || 6000000;
    if (!drv.baseMarketValue) drv.baseMarketValue = prevVal;

    const res = raceResultsMap?.get(drv.id);
    const pos = res?.position ?? 15;
    const isDNF = res?.isDNF ?? false;
    const racePts = !isDNF && pos > 0 && pos <= POINTS_TABLE.length ? POINTS_TABLE[pos - 1] : 0;
    const seasonPts = driverStandings?.[drv.id] || 0;

    // 1. Points scored component (beats or misses rank expectations)
    const expectedRacePts = Math.max(0.2, (13 - (drv.rank || 12)) * 0.85);
    const ptsDelta = racePts - expectedRacePts;
    let ptsPct = Math.max(-0.015, Math.min(0.032, ptsDelta * 0.0022));
    if (racePts >= 18) ptsPct += 0.008;

    if (isSeasonEnd) {
      const expectedSeasonPts = Math.max(4, (14 - (drv.rank || 12)) * 12);
      const seasonDiff = seasonPts - expectedSeasonPts;
      ptsPct += Math.max(-0.06, Math.min(0.10, seasonDiff * 0.0008));
    }

    // 2. Age curve component (youngsters appreciate in resale value; veterans gradually depreciate)
    let agePct = 0;
    if (drv.age <= 21) {
      agePct = isSeasonEnd ? 0.04 : 0.004;
    } else if (drv.age <= 25) {
      agePct = isSeasonEnd ? 0.02 : 0.002;
    } else if (drv.age >= 32) {
      const yearsOver = drv.age - 31;
      agePct = isSeasonEnd ? -(0.03 + yearsOver * 0.007) : -(0.002 + yearsOver * 0.0012);
    }

    // 3. Overall evolution component
    const evo = evoById.get(drv.id);
    const ovrDelta = evo ? evo.delta : 0;
    let ovrPct = 0;
    if (ovrDelta > 0) {
      ovrPct = ovrDelta * (drv.age <= 24 ? 0.085 : 0.06);
    } else if (ovrDelta < 0) {
      ovrPct = ovrDelta * 0.075;
    }

    const totalPct = Math.max(-0.14, Math.min(0.18, ptsPct + agePct + ovrPct));
    const rawNew = prevVal * (1 + totalPct);
    const newVal = Math.max(2000000, Math.min(70000000, Math.round(rawNew / 100000) * 100000));

    drv.marketValue = newVal;
    drv.marketValueDelta = newVal - prevVal;

    if (drv.marketValueDelta !== 0) {
      marketUpdates.push({
        id: drv.id,
        name: drv.name,
        delta: drv.marketValueDelta,
        newValue: newVal
      });
    }
  });

  return marketUpdates;
}
