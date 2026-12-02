/**
 * APEX PIT WALL — Global State Manager (Single Source of Truth)
 * Prepared for localStorage offline persistence and future Steam Cloud / Tauri FS sync.
 */

const STORAGE_KEY = 'pit_wall_ddr_save_v4';

export function getDefaultState() {
  return {
    season: 1,
    currentRound: 1,
    budget: 0,
    teamPoints: 0,
    teamId: null,
    teamName: '',
    engineerName: 'Eng. Chefe',
    teamColor: '#06b6d4',
    teamSecondaryColor: '#ffffff',
    car: {
      aeroLevel: 1,
      powerLevel: 1,
      chassisLevel: 1,
      reliability: 0.85
    },
    driver: {
      id: null,
      number: null,
      name: '',
      nationality: '',
      countryName: '',
      paceRating: 75,
      consistency: 75,
      tireManagement: 75,
      rainSkill: 75,
      salary: 0
    },
    weekendModifiers: {
      setupBonusPace: 0.0,
      setupBonusTireWear: 1.0,
      telemetrySolved: false
    },
    // Auxiliary career progression metadata
    meta: {
      careerStarted: false,
      currentPhase: 1,
      lastWorkingPhase: 1,
      reliabilityUpgrades: 0,
      activePracticeIndex: 0,
      practiceSessions: [
        { solved: false, selectedOptionId: null, isCorrect: null, summary: null, optionOrder: null },
        { solved: false, selectedOptionId: null, isCorrect: null, summary: null, optionOrder: null },
        { solved: false, selectedOptionId: null, isCorrect: null, summary: null, optionOrder: null }
      ],
      qualifyingDone: false,
      qualifyingGrid: [],
      raceHistory: [],
      seasonPoints: 0,
      seasonReview: null,
      driverStandings: {},
      constructorStandings: {},
      driverWins: {},
      driverPodiums: {},
      worldTeams: null,
      worldDrivers: null,
      lastEvolutionUpdates: [],
      activeRdDept: 'aeroLevel',
      rdHistory: []
    }
  };
}

/**
 * Storage Adapter abstraction (localStorage now, Steam Cloud / Tauri FS later)
 */
const storageAdapter = {
  read(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      console.warn('[State] Falha ao ler armazenamento local:', err);
      return null;
    }
  },
  write(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      console.warn('[State] Falha ao gravar armazenamento local:', err);
      return false;
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (err) {
      console.warn('[State] Falha ao limpar armazenamento local:', err);
    }
  }
};

let gameState = loadInitialState();
const listeners = new Set();

function loadInitialState() {
  const saved = storageAdapter.read(STORAGE_KEY);
  if (!saved || typeof saved !== 'object') {
    return getDefaultState();
  }
  const def = getDefaultState();
  return {
    ...def,
    ...saved,
    car: { ...def.car, ...(saved.car || {}) },
    driver: { ...def.driver, ...(saved.driver || {}) },
    weekendModifiers: { ...def.weekendModifiers, ...(saved.weekendModifiers || {}) },
    meta: { ...def.meta, ...(saved.meta || {}) }
  };
}

export function getState() {
  return gameState;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  listeners.forEach((fn) => {
    try {
      fn(gameState);
    } catch (e) {
      console.error('[State] Erro no listener:', e);
    }
  });
}

export function saveGame() {
  const ok = storageAdapter.write(STORAGE_KEY, gameState);
  return ok;
}

export function loadGame() {
  gameState = loadInitialState();
  notify();
  return gameState;
}

export function resetGame() {
  storageAdapter.remove(STORAGE_KEY);
  gameState = getDefaultState();
  saveGame();
  notify();
  return gameState;
}

export function setPhase(phaseNumber) {
  gameState.meta.currentPhase = phaseNumber;
  saveGame();
  notify();
}

export function resetWeekendModifiers() {
  gameState.weekendModifiers = {
    setupBonusPace: 0.0,
    setupBonusTireWear: 1.0,
    telemetrySolved: false
  };
  gameState.meta.activePracticeIndex = 0;
  gameState.meta.practiceSessions = [
    { solved: false, selectedOptionId: null, isCorrect: null, summary: null, optionOrder: null },
    { solved: false, selectedOptionId: null, isCorrect: null, summary: null, optionOrder: null },
    { solved: false, selectedOptionId: null, isCorrect: null, summary: null, optionOrder: null }
  ];
  gameState.meta.qualifyingDone = false;
  gameState.meta.qualifyingGrid = [];
  saveGame();
  notify();
}
