/* ==========================================================
   Racer Car - game logic
   ----------------------------------------------------------
   Table of contents:
    1. Configuration
    2. Car data (garage styles & colors)
    3. Storage
    4. Page elements
    5. Game state & helper functions
    6. Input (keyboard & touch)
    7. Menu screens
    8. Garage
    9. Game flow (start, pause, finish)
   10. Spawning objects (enemy cars & coins)
   11. Per-frame logic updates
   12. Drawing to the canvas
   13. HUD
   14. Game loop
   ========================================================== */


/* ==========================================================
   1. CONFIGURATION
   Change the numbers here to tune the difficulty.
   ========================================================== */
const CONFIG = {
  canvas: { width: 400, height: 640 },

  road: { x: 40, width: 320, laneCount: 4 },

  car: { width: 48, height: 84, playerY: 500 },

  speed: {
    start: 5,              // starting speed of the race
    max: 13,               // top speed limit
    min: 3,                // slowest speed when braking
    gainPerSecond: 0.12,   // speed increases automatically every second
    recover: 0.05,         // how fast speed returns to normal after braking/crashing
    brake: 0.2,
  },

  steering: { maxSpeed: 5.2, smoothing: 0.2 },

  durability: {
    start: 100,
    max: 100,
    crashBase: 8,          // base crash damage
    crashPerSpeed: 1.8,    // extra damage per unit of speed
    repairPerCheckpoint: 25,
    invincibleSeconds: 1,  // brief invincibility after a crash
  },

  coin: { score: 25, bonusSeconds: 0.5 },

  countdown: {
    seconds: 3,            // "3, 2, 1" before the race starts
    goSeconds: 0.7,        // how long "GO!" stays on screen (the race is already running)
  },

  checkpoint: {
    baseDistance: 4000,     // first checkpoint distance = base + stage * step
    distanceStep: 1200,
    expectedSpeedRatio: 0.9, // time limit is based on 90% of the current speed (smaller = more lenient)
    bonusScore: 200,
    bonusPerSecondLeft: 20,
  },

  traffic: {
    minSpeed: 2.5,
    maxSpeed: 4.5,
    speedPerStage: 0.15,    // enemy cars get faster with every checkpoint
    spawnMin: 170,          // distance between spawns (smaller = busier)
    spawnMax: 300,
    densityPerSecond: 0.012, // traffic density increases every second
    maxDensity: 2,
    secondsPerExtraCar: 40,  // every 40 seconds, a wave can bring 1 more car
    maxCarsPerWave: 3,       // at most 3 cars at once (there is always 1 free lane)

    // NPC driving behavior
    followDistance: 160,     // a car starts matching the speed of the car ahead within this gap
    minGap: 105,             // comfortable gap; closer than this the follower drops below the leader's speed
    accel: 0.03,             // how fast an NPC speeds back up (per frame)
    brake: 0.12,             // how fast an NPC slows down (per frame)
    laneChangeSpeed: 2.2,    // sideways speed while changing lanes
    laneChangeCooldown: 240, // frames before the same car may change lanes again
    laneChangeClearance: 150,// the target lane must be empty this far ahead and behind
    overtakeMaxY: 300,       // NPCs only change lanes in the upper part of the screen (fair to the player)
  },
};

// Derived values
const LANE_WIDTH = CONFIG.road.width / CONFIG.road.laneCount;
const ROAD_RIGHT = CONFIG.road.x + CONFIG.road.width;


/* ==========================================================
   2. CAR DATA
   Each style has its own price, and each color within it
   also has its own price (paid with coins).
   The first color of every style is free once the style is bought.
   ========================================================== */
const CAR_STYLES = [
  {
    id: "mobil1", name: "Carrera GT", price: 0, radius: 8,     // price 0 = mobil starter (langsung dimiliki)
    colors: [
      // body = warna kotak pilihan di garasi, src = file gambar mobil
      // Warna pertama (index 0) = warna starter, gratis
      { name: "Grey", body: "#b39698", src: "Asset/Mobil player/Mobil 1/mobil stater.png", price: 0 },
      { name: "Red",  body: "#d82143", src: "Asset/Mobil player/Mobil 1/mobil 1 merah.png",  price: 30 },
      { name: "Pink", body: "#ff96ce", src: "Asset/Mobil player/Mobil 1/mobil 1 pink.png", price: 50 },
    ],
  },
  {
    id: "mobil2", name: "Aero Blade", price: 300, radius: 8,
    colors: [
      { name: "Blue", body: "#3d32dc", src: "Asset/Mobil player/Mobil 2/mobil 2 biru.png", price: 60 },
      { name: "Orange",  body: "#ea9e47", src: "Asset/Mobil player/Mobil 2/mobil 2 orange.png",  price: 70 },
    ],
  },
  {
    id: "mobil3", name: "Mirage Cabrio", price: 700, radius: 8,
    colors: [
      { name: "Black",  body: "#2b2f33", src: "Asset/Mobil player/Mobil 3/mobil 3 hitam.png", price: 80 },
      { name: "White",   body: "#ffffff", src: "Asset/Mobil player/Mobil 3/mobil 3 putih.png",  price: 100 },
    ],
  },
];

// Muat semua gambar mobil. Preview menu/garasi digambar ulang saat gambar selesai termuat.
for (const style of CAR_STYLES) {
  for (const color of style.colors) {
    color.img = new Image();
    color.img.addEventListener("load", () => refreshPreviews());
    color.img.src = color.src;
  }
}

function findStyle(styleId) {
  return CAR_STYLES.find((style) => style.id === styleId) || CAR_STYLES[0];
}


/* ==========================================================
   3. STORAGE
   Data is saved in localStorage so it is not lost when the
   page is closed.
   ========================================================== */
const SAVE_KEY = "racer_car_save";

function loadSave() {
  const data = {
    coins: 0,                              // total coins available to spend
    best: 0,                               // best score
    owned: { classic: [0] },               // style -> list of owned color indexes
    equipped: { style: "classic", color: 0 },
  };

  try {
    const stored = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (stored) {
      Object.assign(data, stored);
    } else {
      // Pick up the best score from the previous version of the game, if any
      data.best = Number(localStorage.getItem("turbo_best")) || 0;
    }
  } catch (error) {
    /* data is corrupted or storage is unavailable, use the defaults */
  }

  // Rapikan data simpan lama (dari versi mobil sebelumnya) supaya tidak error
  const starter = CAR_STYLES[0];
  if (!data.owned || typeof data.owned !== "object") data.owned = {};
  if (!Array.isArray(data.owned[starter.id])) data.owned[starter.id] = [0];

  const eq = data.equipped || {};
  const eqStyle = CAR_STYLES.find((st) => st.id === eq.style);
  const eqValid =
    eqStyle && Array.isArray(data.owned[eqStyle.id]) &&
    data.owned[eqStyle.id].includes(eq.color) && eqStyle.colors[eq.color];
  if (!eqValid) data.equipped = { style: starter.id, color: 0 };

  return data;
}

function persistSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch (error) {
    /* storage is unavailable, ignore */
  }
}

const save = loadSave();

function ownsStyle(styleId) {
  return Array.isArray(save.owned[styleId]);
}

function ownsColor(styleId, colorIndex) {
  return ownsStyle(styleId) && save.owned[styleId].includes(colorIndex);
}

// The car style and color the player is currently using
function getEquippedLook() {
  const style = findStyle(save.equipped.style);
  const color = style.colors[save.equipped.color] || style.colors[0];
  return { style, color };
}


/* ==========================================================
   4. PAGE ELEMENTS
   ========================================================== */
const $ = (id) => document.getElementById(id);

const canvas = $("game-canvas");
const ctx = canvas.getContext("2d");
const garageCtx = $("garage-canvas").getContext("2d");
const menuCtx = $("menu-car").getContext("2d");

const bgImage = new Image();
bgImage.src = "Asset/Jalan/area.png";

const coinImage = new Image();
coinImage.src = "Asset/Coin/Koin.png";

// Gambar mobil NPC (hanya 2 tipe)
const npcImages = ["Asset/Mobil npc/Npc1.png", "Asset/Mobil npc/Npc2.png"].map((src) => {
  const img = new Image();
  img.src = src;
  return img;
});

// ----- EFEK SUARA: KLIK TOMBOL & KOIN -----
// Dibuat dari kode juga (tidak butuh file suara).
const SFX_VOLUME = 0.6;   // 0 (sunyi) sampai 1 (keras), berlaku untuk klik dan koin
let sfxCtx = null;

function getSfxContext() {
  if (!sfxCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      sfxCtx = new AudioCtx();
    } catch (error) {
      return null;
    }
  }
  return sfxCtx;
}

// Satu bunyi "tit": nada freq (Hz) selama duration (detik), mulai setelah start detik
function playTone(freq, start, duration, type, volume, slideTo) {
  const ac = getSfxContext();
  if (!ac) return;

  const schedule = () => {
    const t = ac.currentTime + start;
    const osc = ac.createOscillator();
    const gain = ac.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);   // nada meluncur naik/turun

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume * SFX_VOLUME, t + 0.003);   // naik cepat
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);             // lalu menghilang

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  };

  // Kalau audio browser belum "bangun" (biasanya klik pertama), tunggu sampai siap baru bunyi
  if (ac.state === "running") schedule();
  else ac.resume().then(schedule).catch(() => {});
}

// Klik tombol: "tik" pendek
function playClickSound() {
  playTone(650, 0, 0.04, "sine", 0.22, 480);
}

// Ambil koin: dua nada naik "ting-ting" ala game klasik
function playCoinSound() {
  playTone(988, 0, 0.07, "square", 0.12);
  playTone(1319, 0.07, 0.28, "square", 0.12);
}

// Lewat checkpoint: tiga nada naik "ta-da-daa" yang ceria
function playCheckpointSound() {
  playTone(659, 0, 0.1, "triangle", 0.3);      // E5
  playTone(784, 0.1, 0.1, "triangle", 0.3);    // G5
  playTone(1047, 0.2, 0.4, "triangle", 0.3);   // C6 (nada akhir lebih panjang)
}

// Game over ala arcade racer era 2000-an: tiga "dar-dar-dar" turun, lalu nada panjang yang melorot
function playGameOverSound() {
  // Tiga hentakan akor yang turun (suara synth tebal ala mesin arcade)
  playTone(440, 0, 0.14, "sawtooth", 0.16);      playTone(523, 0, 0.14, "square", 0.1);
  playTone(392, 0.16, 0.14, "sawtooth", 0.16);   playTone(466, 0.16, 0.14, "square", 0.1);
  playTone(349, 0.32, 0.14, "sawtooth", 0.16);   playTone(415, 0.32, 0.14, "square", 0.1);

  // Nada penutup panjang yang melorot turun ("wuuuoooh")
  playTone(247, 0.5, 1.0, "sawtooth", 0.2, 82);
  playTone(330, 0.5, 1.0, "square", 0.08, 110);
}

// Semua tombol menu berbunyi begitu ditekan (tanpa menunggu dilepas, jadi tidak terasa delay).
// Tombol kemudi sentuh tidak ikut, supaya tidak berisik.
function isSoundButton(target) {
  const button = target.closest && target.closest("button");
  return button && !button.disabled && !button.matches(".touch-btn[data-key]");
}

document.addEventListener("pointerdown", (event) => {
  if (isSoundButton(event.target)) playClickSound();
});

// Tombol ditekan lewat keyboard (Enter/Spasi saat tombol terfokus): detail === 0
document.addEventListener("click", (event) => {
  if (event.detail === 0 && isSoundButton(event.target)) playClickSound();
});

// ----- SUARA MESIN MOBIL -----
// Suaranya dibuat langsung dari kode (tidak butuh file suara).
// Terdiri dari: denyut pembakaran (nada mesin) + desis knalpot (noise) + distorsi + getaran acak
// + perpindahan gigi halus, dibuat kalem supaya tidak lebay.
const ENGINE_VOLUME = 0.5;                  // 0 (sunyi) sampai 1 (keras)
const GEAR_SHIFTS = [7.5, 10];              // batas kecepatan pindah gigi 1 -> 2 -> 3 (lebih sedikit = lebih kalem)
const engineAudio = { ctx: null, gear: 0, shiftUntil: 0 };

// Dipanggil saat game dimulai (harus dari klik / tekan tombol, aturan browser)
function initEngineAudio() {
  engineAudio.gear = 0;
  engineAudio.shiftUntil = 0;

  if (engineAudio.ctx) {
    if (engineAudio.ctx.state === "suspended") engineAudio.ctx.resume();
    return;
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ac = new AudioCtx();

    // --- Sumber suara ---
    const oscMain = ac.createOscillator();  oscMain.type = "sawtooth";   // denyut utama
    const oscHarm = ac.createOscillator();  oscHarm.type = "sawtooth";   // harmonik (lebih tinggi)
    const oscSub  = ac.createOscillator();  oscSub.type = "triangle";    // geraman bawah

    const gMain = ac.createGain();  gMain.gain.value = 0.55;
    const gHarm = ac.createGain();  gHarm.gain.value = 0.1;
    const gSub  = ac.createGain();  gSub.gain.value = 0.5;

    // Noise (desis knalpot / hembusan udara)
    const noiseBuffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;
    const noise = ac.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const noiseBand = ac.createBiquadFilter();
    noiseBand.type = "bandpass";
    noiseBand.Q.value = 0.8;
    const gNoise = ac.createGain();  gNoise.gain.value = 0.05;

    // --- Pengolah suara ---
    const bus = ac.createGain();  bus.gain.value = 0.7;

    // Distorsi lembut: bikin suara kasar/berisi, tidak seperti nada murni
    const shaper = ac.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 1.3);
    }
    shaper.curve = curve;
    shaper.oversample = "2x";

    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.9;

    const master = ac.createGain();  master.gain.value = 0;   // mulai dari sunyi

    // --- Getaran acak halus (dua pelan-pelan beda kecepatan) supaya nada tidak kaku ---
    const lfoA = ac.createOscillator();  lfoA.type = "sine";  lfoA.frequency.value = 6.7;
    const lfoB = ac.createOscillator();  lfoB.type = "sine";  lfoB.frequency.value = 11.3;
    const depthA = ac.createGain();  depthA.gain.value = 5;   // satuan cent
    const depthB = ac.createGain();  depthB.gain.value = 3;
    lfoA.connect(depthA);
    lfoB.connect(depthB);
    [oscMain, oscHarm, oscSub].forEach((o) => {
      depthA.connect(o.detune);
      depthB.connect(o.detune);
    });

    // --- Sambungan ---
    oscMain.connect(gMain);  gMain.connect(bus);
    oscHarm.connect(gHarm);  gHarm.connect(bus);
    oscSub.connect(gSub);    gSub.connect(bus);
    noise.connect(noiseBand);  noiseBand.connect(gNoise);  gNoise.connect(bus);
    bus.connect(shaper);
    shaper.connect(filter);
    filter.connect(master);
    master.connect(ac.destination);

    [oscMain, oscHarm, oscSub, noise, lfoA, lfoB].forEach((n) => n.start());
    Object.assign(engineAudio, { ctx: ac, oscMain, oscHarm, oscSub, noiseBand, gNoise, filter, master });
  } catch (error) {
    engineAudio.ctx = null;   // browser tidak mendukung, game tetap jalan tanpa suara
  }
}

// Dipanggil tiap frame: atur nada & keras suara mengikuti kecepatan, gas, rem, dan gigi
function updateEngineSound() {
  const e = engineAudio;
  if (!e.ctx) return;

  const t = e.ctx.currentTime;

  // Mesin baru bunyi saat mobil mulai jalan (hitungan 3-2-1 selesai, muncul "GO!")
  const racing = game.status === "playing" && game.countdown <= CONFIG.countdown.goSeconds;
  if (!racing) {
    e.master.gain.setTargetAtTime(0, t, 0.05);
    return;
  }
  if (e.ctx.state === "suspended") e.ctx.resume();

  // --- Gigi & putaran mesin (rpm) ---
  const s = CONFIG.speed;
  let gear = 0;
  for (const limit of GEAR_SHIFTS) if (player.speed >= limit) gear++;

  const low = gear === 0 ? s.min : GEAR_SHIFTS[gear - 1];
  const high = gear < GEAR_SHIFTS.length ? GEAR_SHIFTS[gear] : s.max;
  const inGear = clamp((player.speed - low) / (high - low), 0, 1);
  const rpm = 0.35 + inGear * 0.45;         // 0.35 = putaran rendah, 0.8 = tinggi (rentang sempit = kalem)

  // Pindah gigi naik: gas terputus sebentar (suara "tek" lalu turun nadanya)
  if (gear > e.gear) e.shiftUntil = t + 0.12;
  e.gear = gear;

  // --- Gas: 1 = menggeber, 0.7 = santai, 0.15 = rem / pindah gigi ---
  let throttle = 0.6;
  if (input.down) throttle = 0.35;                                        // ngerem: gas dilepas
  else if (t < e.shiftUntil) throttle = 0.45;                              // lagi pindah gigi
  else if (player.speed < getTargetSpeed() - 0.05) throttle = 0.9;          // habis ngerem / tabrakan: menggeber lagi
  else if (game.elapsed < 1) throttle = 0.9;                                // start: raungan awal

  // --- Terapkan ke suara ---
  let freq = 45 + rpm * 70;                // frekuensi denyut mesin (Hz)
  if (input.down) freq *= 0.96;             // ngerem: nada turun

  e.oscMain.frequency.setTargetAtTime(freq, t, 0.1);
  e.oscHarm.frequency.setTargetAtTime(freq * 2, t, 0.1);
  e.oscSub.frequency.setTargetAtTime(freq * 0.5, t, 0.1);
  e.noiseBand.frequency.setTargetAtTime(250 + rpm * 400, t, 0.12);
  e.gNoise.gain.setTargetAtTime(0.04 + throttle * 0.08, t, 0.12);
  e.filter.frequency.setTargetAtTime(350 + rpm * 500 + throttle * 350, t, 0.12);   // makin gas makin "terang"
  e.master.gain.setTargetAtTime((0.2 + throttle * 0.15) * ENGINE_VOLUME, t, 0.12);
}

// ----- BGM (musik latar) -----
// Mulai & looping saat hitungan mundur sampai angka "1", berhenti di menu / game over.
const BGM_VOLUME = 0.2;   // 0 (sunyi) sampai 1 (keras)
const bgm = new Audio("Sound/BGM.mp3");
bgm.loop = true;
bgm.volume = BGM_VOLUME;
bgm.preload = "auto";
bgm.load();               // muat lagu dari awal halaman supaya langsung bunyi saat dipanggil

// Lagu dimulai sedikit LEBIH AWAL dari angka "1" untuk menutup jeda bawaan browser.
// Masih terasa telat? Naikkan (misal 0.4). Terlalu cepat? Turunkan (misal 0.1 atau 0).
const BGM_LEAD = 1;       // detik (1 = mulai 1 detik lebih awal, 2 = 2 detik lebih awal)

function stopBgm() {
  bgm.pause();
  bgm.currentTime = 0;
}

// Dipanggil tiap frame
function updateBgm() {
  // Hitungan "1" tampil saat game.countdown <= goSeconds + 1
  const reachedOne = game.status === "playing" &&
    game.countdown <= CONFIG.countdown.goSeconds + 1 + BGM_LEAD;

  if (reachedOne) {
    if (bgm.paused) bgm.play().catch(() => {});   // mulai, atau lanjut dari posisi terakhir setelah pause
  } else if (game.status === "paused") {
    if (!bgm.paused) bgm.pause();                 // pause: musik berhenti, posisi lagu TETAP disimpan
  } else if (!bgm.paused || bgm.currentTime > 0) {
    stopBgm();   // menu / game over / hitungan 3-2: mati dan diulang dari awal
  }
}

const ui = {
  // HUD
  time: $("hud-time"),
  coins: $("hud-coins"),
  score: $("hud-score"),
  stage: $("hud-stage"),
  progressFill: $("progress-fill"),

  // Menu screens
  overlay: $("overlay"),
  panels: {
    menu: $("panel-menu"),
    garage: $("panel-garage"),
    pause: $("panel-pause"),
    over: $("panel-over"),
  },

  // Main menu
  menuBest: $("menu-best"),
  menuCoins: $("menu-coins"),

  // Garage
  garageCoins: $("garage-coins"),
  styleName: $("style-name"),
  styleStatus: $("style-status"),
  swatches: $("swatches"),
  colorName: $("color-name"),
  garageAction: $("garage-action"),

  // Game over
  overTitle: $("over-title"),
  overMessage: $("over-message"),
  resultScore: $("result-score"),
  resultBest: $("result-best"),
};

// Hapus teks keterangan di layar Game Over dan layar Pause
ui.overMessage.remove();                         // "Durability ran out. +x coins added..."
ui.panels.pause.querySelector("p")?.remove();    // "The race is stopped. The road and all cars..."


/* ==========================================================
   5. GAME STATE & HELPER FUNCTIONS
   ========================================================== */
const game = {
  status: "menu",          // "menu" | "playing" | "paused" | "over"
  lastFrameTime: 0,
  elapsed: 0,              // how long the race has run (seconds): sets speed & traffic density

  stage: 1,
  score: 0,
  coins: 0,                // coins collected in this race
  durability: CONFIG.durability.start,

  timeLeft: 0,             // time remaining (seconds)
  distanceLeft: 0,         // distance remaining to the checkpoint
  stageDistance: 1,        // total distance of the current checkpoint

  roadOffset: 0,           // for the road line animation
  scroll: 0,               // total distance scrolled (for the city skyline)
  countdown: 0,            // start countdown left (seconds); the race runs once only the "GO!" part is left
  invincible: 0,           // remaining invincibility time (seconds)
  shakeFrames: 0,
  flashFrames: 0,
  message: "",
  messageTimer: 0,

  spawnTrafficIn: 0,       // countdown before a new car appears
  spawnCoinsIn: 0,

  enemies: [],
  coinItems: [],
};

const player = {
  x: laneCenter(1),
  velocityX: 0,
  speed: CONFIG.speed.start,
};

let roadColor = readRoadColor();
let currentPanel = "menu";   // "menu" | "garage" | "pause" | "over" | null (playing)

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function laneCenter(laneIndex) {
  return CONFIG.road.x + LANE_WIDTH * laneIndex + LANE_WIDTH / 2;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// The "normal" speed right now: keeps rising the longer the race goes
function getTargetSpeed() {
  const s = CONFIG.speed;
  return Math.min(s.max, s.start + game.elapsed * s.gainPerSecond);
}

// Do two boxes (centered at points a and b) collide?
function isColliding(a, b, width, height) {
  return Math.abs(a.x - b.x) < width && Math.abs(a.y - b.y) < height;
}

// Is the hex color light? (used to pick the decorative stripe color)
function isLightColor(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

function readRoadColor() {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--road");
  return value.trim() || "#3a4448";
}

// Update the road color when the light/dark theme changes
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  roadColor = readRoadColor();
});


/* ==========================================================
   6. INPUT (keyboard & touch)
   ========================================================== */
const input = { left: false, right: false, down: false };   // down = brake

// Steer: left/right arrows or A/D. Brake: S or Alt (the down arrow does nothing).
// There is no gas: speed rises on its own over time.
// Keys are lowercase because event.key is lowercased first.
const KEY_MAP = {
  arrowleft: "left",   a: "left",
  arrowright: "right", d: "right",
  s: "down",   alt: "down",
};

function releaseAllKeys() {
  input.left = input.right = input.down = false;
}

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();

  // In the garage, the left/right arrows change the car style
  if (currentPanel === "garage") {
    if (key === "arrowleft") changeStyle(-1);
    if (key === "arrowright") changeStyle(1);
    return;
  }

  // Esc or P: pause / resume
  if (key === "escape" || key === "p") {
    if (game.status === "playing") pauseGame();
    else if (game.status === "paused") resumeGame();
    return;
  }

  const action = KEY_MAP[key];
  if (action) {
    input[action] = true;
    event.preventDefault();
  }
  if (key === "arrowdown") event.preventDefault();   // unused key: don't scroll the page either

  // Enter / Space to Play, Play again, or Resume
  const isStartKey = key === "enter" || key === " ";
  const buttonFocused = document.activeElement instanceof HTMLButtonElement;
  if (isStartKey && !buttonFocused) {
    if (currentPanel === "menu" || currentPanel === "over") {
      event.preventDefault();
      startGame();
    } else if (currentPanel === "pause") {
      event.preventDefault();
      resumeGame();
    }
  }
});

window.addEventListener("keyup", (event) => {
  const action = KEY_MAP[event.key.toLowerCase()];
  if (action) input[action] = false;
});

// Release all keys when the window loses focus (e.g. Alt+Tab)
window.addEventListener("blur", () => {
  releaseAllKeys();
  pauseGame();   // also pause automatically so the player never crashes while away
});

// Pause when the tab or app goes to the background
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseGame();
});

// Touch buttons
document.querySelectorAll(".touch-btn[data-key]").forEach((button) => {
  const action = button.dataset.key;

  const release = () => {
    input[action] = false;
    button.classList.remove("pressed");
  };

  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    input[action] = true;
    button.classList.add("pressed");
  });
  button.addEventListener("pointerup", release);
  button.addEventListener("pointerleave", release);
  button.addEventListener("pointercancel", release);
});

// Menu buttons
$("play-button").addEventListener("click", startGame);
$("restart-button").addEventListener("click", startGame);
$("garage-button").addEventListener("click", openGarage);
$("garage-back").addEventListener("click", showMenu);
$("over-menu-button").addEventListener("click", showMenu);
$("pause-menu-button").addEventListener("click", showMenu);
$("resume-button").addEventListener("click", resumeGame);
$("touch-pause").addEventListener("click", pauseGame);
$("style-prev").addEventListener("click", () => changeStyle(-1));
$("style-next").addEventListener("click", () => changeStyle(1));
ui.garageAction.addEventListener("click", onGarageAction);


/* ==========================================================
   7. MENU SCREENS
   ========================================================== */

// Show only one screen. Pass null to hide them all.
function showPanel(name) {
  currentPanel = name;

  for (const [key, element] of Object.entries(ui.panels)) {
    element.hidden = key !== name;
  }

  ui.overlay.style.display = name ? "flex" : "none";
  document.body.dataset.screen = name || "play";   // used by CSS to control the HUD in menus
}

function showMenu() {
  game.status = "menu";
  stopBgm();   // BGM langsung mati di menu utama
  releaseAllKeys();
  ui.menuBest.textContent = save.best;
  ui.menuCoins.textContent = save.coins;

  const { style, color } = getEquippedLook();
  drawCarPreview(menuCtx, 2.2, style, color);
  showPanel("menu");
}


/* ==========================================================
   8. GARAGE
   ========================================================== */
const garage = { styleIndex: 0, colorIndex: 0 };

// Gambar ulang preview mobil saat gambar baru selesai termuat
function refreshPreviews() {
  if (currentPanel === "menu") {
    const { style, color } = getEquippedLook();
    drawCarPreview(menuCtx, 2.2, style, color);
  } else if (currentPanel === "garage") {
    renderGarage();
  }
}

function openGarage() {
  garage.styleIndex = CAR_STYLES.indexOf(findStyle(save.equipped.style));
  garage.colorIndex = save.equipped.color;
  showPanel("garage");
  renderGarage();
}

function changeStyle(step) {
  const total = CAR_STYLES.length;
  garage.styleIndex = (garage.styleIndex + step + total) % total;

  // Show the equipped color if it is the same style, otherwise start from the first color
  const style = CAR_STYLES[garage.styleIndex];
  garage.colorIndex = style.id === save.equipped.style ? save.equipped.color : 0;
  renderGarage();
}

function equipCar(style, colorIndex) {
  save.equipped = { style: style.id, color: colorIndex };
}

// Garage action button: buy a style, buy a color, or equip
function onGarageAction() {
  const style = CAR_STYLES[garage.styleIndex];
  const color = style.colors[garage.colorIndex];

  if (!ownsStyle(style.id)) {
    if (save.coins < style.price) return;
    save.coins -= style.price;
    save.owned[style.id] = [0];
    garage.colorIndex = 0;
  } else if (!ownsColor(style.id, garage.colorIndex)) {
    if (save.coins < color.price) return;
    save.coins -= color.price;
    save.owned[style.id].push(garage.colorIndex);
  }

  equipCar(style, garage.colorIndex);
  persistSave();
  renderGarage();
}

function renderGarage() {
  const style = CAR_STYLES[garage.styleIndex];
  const styleOwned = ownsStyle(style.id);

  // A style that is not owned always shows its first color
  if (!styleOwned) garage.colorIndex = 0;
  const color = style.colors[garage.colorIndex];
  const colorOwned = ownsColor(style.id, garage.colorIndex);
  const isEquipped =
    save.equipped.style === style.id && save.equipped.color === garage.colorIndex;

  ui.garageCoins.textContent = save.coins;
  ui.styleName.textContent = style.name;
  ui.styleStatus.textContent = styleOwned ? "Owned" : `Locked · ${style.price} coins`;

  renderSwatches(style, styleOwned);
  drawCarPreview(garageCtx, 2.4, style, color);

  // A locked style is darkened and shown with a padlock
  if (!styleOwned) {
    const { width, height } = garageCtx.canvas;
    garageCtx.fillStyle = "rgba(0, 0, 0, 0.5)";
    garageCtx.fillRect(0, 0, width, height);
    garageCtx.font = "40px sans-serif";
    garageCtx.textAlign = "center";
    garageCtx.fillText("🔒", width / 2, height / 2 + 14);
  }

  // Action button text and state
  const button = ui.garageAction;
  if (!styleOwned) {
    ui.colorName.textContent = color.name;
    button.textContent = `Unlock style · ${style.price} coins`;
    button.disabled = save.coins < style.price;
  } else if (!colorOwned) {
    ui.colorName.textContent = `${color.name} · locked`;
    button.textContent = `Unlock color · ${color.price} coins`;
    button.disabled = save.coins < color.price;
  } else if (isEquipped) {
    ui.colorName.textContent = `${color.name} · equipped`;
    button.textContent = "Equipped";
    button.disabled = true;
  } else {
    ui.colorName.textContent = color.name;
    button.textContent = "Equip";
    button.disabled = false;
  }
}

function renderSwatches(style, styleOwned) {
  ui.swatches.replaceChildren();

  style.colors.forEach((color, index) => {
    const swatch = document.createElement("button");
    swatch.className = "swatch";
    swatch.style.background = color.body;
    swatch.setAttribute("aria-label", color.name);

    if (index === garage.colorIndex) swatch.classList.add("selected");
    if (styleOwned && !ownsColor(style.id, index)) swatch.classList.add("locked");

    // Colors can't be selected until the style is bought
    swatch.disabled = !styleOwned;
    swatch.addEventListener("click", () => {
      garage.colorIndex = index;
      renderGarage();
    });

    ui.swatches.appendChild(swatch);
  });
}


/* ==========================================================
   9. GAME FLOW
   ========================================================== */

// Set up a new checkpoint (distance, time, and objects on the road)
function setupStage() {
  const cp = CONFIG.checkpoint;

  game.stageDistance = cp.baseDistance + game.stage * cp.distanceStep;
  game.distanceLeft = game.stageDistance;
  game.timeLeft = Math.ceil(
    game.stageDistance / (60 * getTargetSpeed() * cp.expectedSpeedRatio)
  );

  game.enemies = [];
  game.coinItems = [];
  game.spawnTrafficIn = 150;
  game.spawnCoinsIn = 100;
}

function startGame() {
  Object.assign(game, {
    stage: 1,
    score: 0,
    coins: 0,
    elapsed: 0,
    durability: CONFIG.durability.start,
    roadOffset: 0,
    scroll: 0,
    countdown: CONFIG.countdown.seconds + CONFIG.countdown.goSeconds,
    invincible: 0,
    shakeFrames: 0,
    flashFrames: 0,
    message: "",
    messageTimer: 0,
  });

  player.x = laneCenter(1);
  player.velocityX = 0;
  player.speed = CONFIG.speed.start;

  setupStage();

  initEngineAudio();   // nyalakan suara mesin (aman dipanggil berulang)
  game.status = "playing";
  game.lastFrameTime = performance.now();
  showPanel(null);
}

// Pause: the whole scene (road, cars, coins) stops completely
function pauseGame() {
  if (game.status !== "playing") return;

  game.status = "paused";
  bgm.pause();   // BGM berhenti saat pause, posisi lagu disimpan (lanjut saat Resume)
  releaseAllKeys();
  showPanel("pause");
}

function resumeGame() {
  if (game.status !== "paused") return;

  game.status = "playing";
  game.lastFrameTime = performance.now();   // so the paused time is not counted
  showPanel(null);
}

function endGame(title, reason) {
  game.status = "over";
  playGameOverSound();

  const isNewRecord = game.score > save.best;
  if (isNewRecord) save.best = game.score;
  persistSave();

  ui.overTitle.textContent = title;
  ui.resultScore.textContent = game.score;
  ui.resultBest.textContent = save.best;
  showPanel("over");
}

function reachCheckpoint() {
  const cp = CONFIG.checkpoint;
  const bonus = Math.round(game.timeLeft * cp.bonusPerSecondLeft) + cp.bonusScore;

  game.score += bonus;
  game.durability = Math.min(
    CONFIG.durability.max,
    game.durability + CONFIG.durability.repairPerCheckpoint
  );
  showMessage(`Checkpoint ${game.stage} reached! +${bonus}`, 2.2);
  playCheckpointSound();

  game.stage += 1;
  setupStage();
}

function showMessage(text, seconds) {
  game.message = text;
  game.messageTimer = seconds;
}


/* ==========================================================
   10. SPAWNING OBJECTS
   ========================================================== */

// Spawn one wave of enemy cars. The longer the race, the more cars
// per wave, but at least one lane is always left free.
function spawnTrafficWave() {
  const t = CONFIG.traffic;
  const laneCount = CONFIG.road.laneCount;

  // Lanes that still have a car near the top of the screen
  const busyLanes = new Set(game.enemies.filter((e) => e.y < 200).map((e) => e.lane));
  const freeLanes = [];
  for (let lane = 0; lane < laneCount; lane++) {
    if (!busyLanes.has(lane)) freeLanes.push(lane);
  }

  const maxByTime = Math.min(
    t.maxCarsPerWave,
    1 + Math.floor(game.elapsed / t.secondsPerExtraCar)
  );
  const maxByRoad = laneCount - 1 - busyLanes.size;   // keep one lane free
  const count = Math.min(1 + Math.floor(Math.random() * maxByTime), maxByRoad);
  if (count <= 0) return;

  // Shuffle the lanes, then take as many as needed
  freeLanes.sort(() => Math.random() - 0.5);
  for (const lane of freeLanes.slice(0, count)) {
    const cruiseSpeed = randomBetween(t.minSpeed, t.maxSpeed) + game.stage * t.speedPerStage;
    game.enemies.push({
      lane,
      x: laneCenter(lane),
      y: -90,
      speed: cruiseSpeed,       // current speed
      baseSpeed: cruiseSpeed,   // the speed this driver wants to travel at
      laneCooldown: 0,
      type: Math.floor(Math.random() * npcImages.length),   // 0 atau 1
      crashed: false,
    });
  }
}

function spawnCoinRow() {
  const lane = Math.floor(Math.random() * CONFIG.road.laneCount);
  const count = 3 + Math.floor(Math.random() * 3);

  // Avoid placing coins right in front of an enemy car
  if (game.enemies.some((e) => e.lane === lane && e.y < 250)) return;

  for (let i = 0; i < count; i++) {
    game.coinItems.push({ x: laneCenter(lane), y: -20 - i * 45, collected: false });
  }
}


/* ==========================================================
   11. PER-FRAME LOGIC UPDATES
   frames  = frame units (1 = 1/60 second), for movement
   seconds = real seconds, for timers
   ========================================================== */

function updatePlayer(frames) {
  const s = CONFIG.speed;

  // Speed rises on its own. Braking lowers it, then the car returns to normal speed.
  const target = getTargetSpeed();
  if (input.down) {
    player.speed -= s.brake * frames;
  } else if (player.speed < target) {
    player.speed = Math.min(target, player.speed + s.recover * frames);
  } else {
    player.speed = target;
  }
  player.speed = clamp(player.speed, s.min, s.max);

  // Smooth steering
  const direction = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const targetVelocity = direction * CONFIG.steering.maxSpeed;
  player.velocityX += (targetVelocity - player.velocityX) * CONFIG.steering.smoothing * frames;
  player.x += player.velocityX * frames;

  // Hitting the road edge: sideways movement stops and the car slows slightly
  const halfWidth = CONFIG.car.width / 2 + 2;
  const leftLimit = CONFIG.road.x + halfWidth;
  const rightLimit = ROAD_RIGHT - halfWidth;

  if (player.x < leftLimit || player.x > rightLimit) {
    player.x = clamp(player.x, leftLimit, rightLimit);
    player.velocityX = 0;
    player.speed = Math.max(s.min, player.speed - 0.3 * frames);
  }
}

function updateProgress(frames, seconds) {
  game.roadOffset = (game.roadOffset + player.speed * frames) % 80;
  game.scroll += player.speed * frames;
  game.distanceLeft -= player.speed * frames;
  game.timeLeft -= seconds;
  game.elapsed += seconds;
  game.score += Math.round(player.speed * frames * 0.2);

  game.invincible = Math.max(0, game.invincible - seconds);
  game.shakeFrames = Math.max(0, game.shakeFrames - frames);
  game.flashFrames = Math.max(0, game.flashFrames - frames);
  game.messageTimer = Math.max(0, game.messageTimer - seconds);
}

function updateSpawning(frames) {
  const t = CONFIG.traffic;

  game.spawnTrafficIn -= player.speed * frames;
  game.spawnCoinsIn -= player.speed * frames;

  if (game.spawnTrafficIn <= 0) {
    spawnTrafficWave();
    const density = Math.min(t.maxDensity, 1 + game.elapsed * t.densityPerSecond);
    game.spawnTrafficIn = randomBetween(t.spawnMin, t.spawnMax) / density;
  }

  if (game.spawnCoinsIn <= 0) {
    spawnCoinRow();
    game.spawnCoinsIn = randomBetween(300, 500);
  }
}

// The closest car directly ahead of this one in the same lane (smaller y = further ahead)
function findLeader(enemy) {
  let leader = null;
  for (const other of game.enemies) {
    if (other === enemy || other.crashed || other.lane !== enemy.lane || other.y >= enemy.y) continue;
    if (!leader || other.y > leader.y) leader = other;
  }
  return leader;
}

// Is it safe to move into this lane? It must be empty nearby, and at least one lane must stay free.
function canMoveToLane(enemy, lane) {
  const t = CONFIG.traffic;
  const occupied = new Set();

  for (const other of game.enemies) {
    if (other === enemy || other.crashed) continue;
    if (Math.abs(other.y - enemy.y) > t.laneChangeClearance) continue;
    if (other.lane === lane) return false;
    occupied.add(other.lane);
  }
  return occupied.size <= CONFIG.road.laneCount - 2;
}

// NPC driver: keep a safe distance, slow down behind slower cars, overtake when the next lane is clear
function driveEnemy(enemy, frames) {
  const t = CONFIG.traffic;
  const leader = findLeader(enemy);
  let target = enemy.baseSpeed;

  enemy.laneCooldown = Math.max(0, enemy.laneCooldown - frames);

  if (leader) {
    const gap = enemy.y - leader.y;

    if (gap < t.followDistance) {
      target = Math.min(target, leader.speed);
      if (gap < t.minGap) target = Math.min(target, leader.speed - 0.4);   // open the gap again

      const wantsToPass = enemy.baseSpeed > leader.speed + 0.3;
      if (wantsToPass && enemy.laneCooldown <= 0 && enemy.y < t.overtakeMaxY) {
        const options = [enemy.lane - 1, enemy.lane + 1]
          .filter((lane) => lane >= 0 && lane < CONFIG.road.laneCount)
          .sort(() => Math.random() - 0.5);
        const freeLane = options.find((lane) => canMoveToLane(enemy, lane));

        if (freeLane !== undefined) {
          enemy.lane = freeLane;
          enemy.laneCooldown = t.laneChangeCooldown;
        }
      }
    }
  }

  // Smooth acceleration and braking
  target = Math.max(1, target);
  if (target < enemy.speed) {
    enemy.speed -= Math.min(t.brake * frames, enemy.speed - target);
  } else {
    enemy.speed += Math.min(t.accel * frames, target - enemy.speed);
  }

  // Drift smoothly toward the center of the lane
  const dx = laneCenter(enemy.lane) - enemy.x;
  const maxStep = t.laneChangeSpeed * frames;
  enemy.x += clamp(dx, -maxStep, maxStep);
}

function updateTraffic(frames) {
  const car = CONFIG.car;
  const playerPos = { x: player.x, y: car.playerY };

  // Front-most cars first, so followers react to the leader's updated speed and position
  game.enemies.sort((a, b) => a.y - b.y);

  for (const enemy of game.enemies) {
    driveEnemy(enemy, frames);
    enemy.y += (player.speed - enemy.speed) * frames;

    // Safety net: NPCs in the same lane can never overlap
    const leader = findLeader(enemy);
    if (leader) {
      const minY = leader.y + car.height + 10;
      if (enemy.y < minY) {
        enemy.y = minY;
        enemy.speed = Math.min(enemy.speed, leader.speed);
      }
    }

    const canCrash = game.invincible <= 0 && !enemy.crashed;
    if (canCrash && isColliding(playerPos, enemy, car.width - 6, car.height - 8)) {
      handleCrash(enemy);
    }
  }

  // Remove cars that are destroyed or far off screen
  game.enemies = game.enemies.filter(
    (e) => !e.crashed && e.y < CONFIG.canvas.height + 120 && e.y > -300
  );
}

function handleCrash(enemy) {
  const d = CONFIG.durability;
  const damage = Math.round(d.crashBase + player.speed * d.crashPerSpeed);

  game.durability = Math.max(0, game.durability - damage);
  game.invincible = d.invincibleSeconds;
  game.shakeFrames = 14;
  game.flashFrames = 8;
  enemy.crashed = true;

  player.speed = Math.max(CONFIG.speed.min, player.speed * 0.55);
  player.velocityX += (player.x < enemy.x ? -1 : 1) * 4;

  showMessage(`Crash! -${damage}`, 1);
}

function updateCoins(frames) {
  const playerPos = { x: player.x, y: CONFIG.car.playerY };

  for (const coin of game.coinItems) {
    coin.y += player.speed * frames;

    if (isColliding(playerPos, coin, 52, 76)) {
      coin.collected = true;
      playCoinSound();
      game.coins += 1;
      game.score += CONFIG.coin.score;
      game.timeLeft += CONFIG.coin.bonusSeconds;

      // Coins go straight into the garage wallet
      save.coins += 1;
      persistSave();
    }
  }

  game.coinItems = game.coinItems.filter(
    (c) => !c.collected && c.y < CONFIG.canvas.height + 30
  );
}

// Check win/lose conditions
function checkGameState() {
  if (game.durability <= 0) {
    endGame("Car destroyed", "Durability ran out.");
  } else if (game.timeLeft <= 0) {
    game.timeLeft = 0;
    endGame("Time's up", "You didn't reach the checkpoint.");
  } else if (game.distanceLeft <= 0) {
    reachCheckpoint();
  }
}

function update(frames, seconds) {
  updatePlayer(frames);
  updateProgress(frames, seconds);
  updateSpawning(frames);
  updateTraffic(frames);
  updateCoins(frames);
  checkGameState();
}


/* ==========================================================
   12. DRAWING TO THE CANVAS
   ========================================================== */

// (Tidak dipakai lagi: gedung neon bawaan. Boleh dibiarkan atau dihapus.)
function drawSkyline(side) {
  const { width, height } = CONFIG.canvas;
  const edge = CONFIG.road.x - 6;                 // free space beside the road
  const step = 80;
  const first = Math.floor((game.scroll - height) / step) - 1;
  const last = Math.ceil(game.scroll / step) + 1;

  for (let b = first; b <= last; b++) {
    const y = game.scroll - (b + 1) * step;
    if (y > height || y < -step) continue;

    const h = Math.abs(Math.sin(b * 12.9898 + side * 78.233) * 43758.5453) % 1;
    const bw = 12 + h * (edge - 12);
    const x = side < 0 ? 0 : width - bw;
    const neon = h > 0.5 ? "#ff2d95" : "#00e5ff";

    ctx.fillStyle = "#140c33";
    ctx.fillRect(x, y + 6, bw, step - 12);

    // Neon strip on the side facing the road
    ctx.fillStyle = neon;
    ctx.fillRect(side < 0 ? x + bw - 2 : x, y + 6, 2, step - 12);

    // Lit windows
    ctx.fillStyle = h > 0.25 ? "rgba(255, 212, 0, 0.85)" : "rgba(0, 229, 255, 0.7)";
    ctx.fillRect(x + 4, y + 16, 3, 3);
    ctx.fillRect(x + 4, y + 36, 3, 3);
    if (bw > 22) ctx.fillRect(x + 13, y + 26, 3, 3);
  }
}

// Latar gambar sendiri: bergerak ke bawah dan looping tanpa putus
function drawScrollingBackground() {
  const { width, height } = CONFIG.canvas;

  // Cadangan kalau gambar belum termuat
  if (!(bgImage.complete && bgImage.naturalWidth)) {
    ctx.fillStyle = "#07041a";
    ctx.fillRect(-10, -10, width + 20, height + 20);
    return;
  }

  // Gambar disesuaikan ke lebar canvas, tinggi mengikuti rasio aslinya
  const tileH = bgImage.naturalHeight * (width / bgImage.naturalWidth);
  const offset = game.scroll % tileH;   // sama cepat dengan jalan (game.scroll = jarak yang sama dengan garis jalan)

  for (let y = offset - tileH; y < height; y += tileH) {
    ctx.drawImage(bgImage, 0, Math.floor(y), width, Math.ceil(tileH) + 1);
  }
}

function drawRoad() {
  const { width, height } = CONFIG.canvas;
  const road = CONFIG.road;

  // Latar gambar sendiri (looping)
  drawScrollingBackground();

  // Asphalt
  ctx.fillStyle = roadColor;
  ctx.fillRect(road.x, 0, road.width, height);

  // Glowing neon edge lines (magenta left, cyan right)
  ctx.save();
  ctx.shadowBlur = 14;
  ctx.shadowColor = "#ff2d95";
  ctx.fillStyle = "#ff2d95";
  ctx.fillRect(road.x - 4, 0, 4, height);
  ctx.shadowColor = "#00e5ff";
  ctx.fillStyle = "#00e5ff";
  ctx.fillRect(ROAD_RIGHT, 0, 4, height);
  ctx.restore();

  // Dashed lines between lanes
  ctx.fillStyle = "#ffffff";
  for (let lane = 1; lane < road.laneCount; lane++) {
    for (let y = -80 + game.roadOffset; y < height; y += 80) {
      ctx.fillRect(road.x + lane * LANE_WIDTH - 2, y, 4, 40);
    }
  }
}

function drawFinishLine() {
  const y = CONFIG.car.playerY - game.distanceLeft;
  if (y < -30 || y > CONFIG.canvas.height) return;

  // Black and white checkered pattern
  for (let col = 0; col < 16; col++) {
    for (let row = 0; row < 2; row++) {
      ctx.fillStyle = (col + row) % 2 ? "#111" : "#fff";
      ctx.fillRect(CONFIG.road.x + col * 20, y + row * 12 - 12, 20, 12);
    }
  }

  ctx.fillStyle = "#00e5ff";
  ctx.font = 'italic 900 14px Orbitron, "Trebuchet MS", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("CHECKPOINT", CONFIG.canvas.width / 2, y - 20);
}

function drawCoin(coin) {
  // Pakai gambar koin sendiri kalau sudah termuat
  if (coinImage.complete && coinImage.naturalWidth) {
    const size = 25;
    ctx.drawImage(coinImage, coin.x - size / 2, coin.y - size / 2, size, size);
    return;
  }

  // Cadangan: koin gambar bawaan kalau gambar belum termuat / tidak ketemu
  ctx.fillStyle = "#f2b705";
  ctx.beginPath();
  ctx.arc(coin.x, coin.y, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#a87800";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#a87800";
  ctx.font = "bold 13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("$", coin.x, coin.y + 5);
}

// Gambar mobil NPC dari asset.
// Gambar aslinya menghadap ke KANAN, jadi diputar supaya menghadap ke ATAS.
// Kalau hasilnya terbalik (depan mobil malah di bawah), ganti -Math.PI / 2 menjadi Math.PI / 2.
const NPC_ROTATION = -Math.PI / 2;

function drawEnemy(enemy) {
  const img = npcImages[enemy.type];

  if (img && img.complete && img.naturalWidth) {
    const length = 70;                                                  // panjang mobil di layar (ubah kalau kurang pas)
    const thickness = length * (img.naturalHeight / img.naturalWidth);  // lebar mobil mengikuti rasio gambar

    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    ctx.rotate(NPC_ROTATION);
    ctx.drawImage(img, -length / 2, -thickness / 2, length, thickness);
    ctx.restore();
    return;
  }

  // Cadangan kalau gambar belum termuat / tidak ketemu
  drawCar(enemy.x, enemy.y, ["#ff2d95", "#00b8ff"][enemy.type]);
}

/*
  Draws one car centered at (x, y).
  styleId determines the decorations: racing stripes, spoiler, wing, and so on.
  c is the target canvas (game arena, menu, or garage preview).
*/
function drawCar(x, y, bodyColor, roofColor = "rgba(0, 0, 0, 0.2)", styleId = "classic", c = ctx) {
  const w = CONFIG.car.width;
  const h = CONFIG.car.height;
  const stripe = isLightColor(bodyColor) ? "rgba(0, 0, 0, 0.35)" : "rgba(255, 255, 255, 0.85)";

  // Shadow
  c.fillStyle = "rgba(0, 0, 0, 0.25)";
  c.fillRect(x - w / 2 + 3, y - h / 2 + 4, w, h);

  // Body
  c.fillStyle = bodyColor;
  c.beginPath();
  c.roundRect(x - w / 2, y - h / 2, w, h, findStyle(styleId).radius);
  c.fill();

  // Style-specific decorations (the parts under the glass)
  if (styleId === "sport") {
    c.fillStyle = stripe;
    c.fillRect(x - 2, y - h / 2 + 4, 4, h - 8);           // center racing stripe
  } else if (styleId === "muscle") {
    c.fillStyle = stripe;
    c.fillRect(x - 7, y - h / 2 + 3, 4, h - 6);           // two hood stripes
    c.fillRect(x + 3, y - h / 2 + 3, 4, h - 6);
    c.fillStyle = "#1b1f22";
    c.fillRect(x - 5, y - h / 2 + 8, 10, 5);             // air intake
  } else if (styleId === "hyper") {
    c.fillStyle = stripe;
    c.fillRect(x - w / 2 + 1, y - h / 2 + 12, 2, h - 24); // side lights
    c.fillRect(x + w / 2 - 3, y - h / 2 + 12, 2, h - 24);
  }

  // Front and rear windows
  c.fillStyle = "rgba(255, 255, 255, 0.75)";
  c.beginPath();
  c.roundRect(x - w / 2 + 5, y - h / 2 + 16, w - 10, 15, 3);
  c.fill();
  c.beginPath();
  c.roundRect(x - w / 2 + 5, y + h / 2 - 20, w - 10, 10, 3);
  c.fill();

  // Roof
  c.fillStyle = roofColor;
  c.fillRect(x - w / 2 + 7, y - h / 2 + 32, w - 14, h / 2 - 22);

  // Headlights
  c.fillStyle = "#ffe9a8";
  c.fillRect(x - w / 2 + 3, y - h / 2 + 1, 7, 4);
  c.fillRect(x + w / 2 - 10, y - h / 2 + 1, 7, 4);

  // Rear spoiler / wing
  c.fillStyle = "#1b1f22";
  if (styleId === "sport") {
    c.fillRect(x - w / 2 - 3, y + h / 2 - 8, w + 6, 5);
  } else if (styleId === "hyper") {
    c.fillRect(x - w / 2 - 6, y + h / 2 - 8, w + 12, 6);
    c.fillRect(x - w / 2 + 2, y - h / 2 - 2, w - 4, 3);   // front splitter
  }
}

// Arah depan mobil pada gambar ASLI Anda: "right" | "left" | "up" | "down"
// Kalau mobil di game terlihat miring/terbalik, ganti nilai ini.
const CAR_FACING = "right";
const CAR_ROTATION = { right: -Math.PI / 2, left: Math.PI / 2, up: 0, down: Math.PI }[CAR_FACING];
const CAR_SIDEWAYS = CAR_FACING === "right" || CAR_FACING === "left";
const PLAYER_LENGTH = 80;   // panjang mobil pemain di layar (px)

function isImageReady(img) {
  return img && img.complete && img.naturalWidth > 0;
}

// Perbandingan lebar : panjang mobil, dihitung otomatis dari gambar
function carAspect(img) {
  return CAR_SIDEWAYS ? img.naturalHeight / img.naturalWidth : img.naturalWidth / img.naturalHeight;
}

// Gambar mobil dari asset (sudah diputar menghadap ke atas), titik tengah di (x, y)
function drawCarImage(c, img, x, y, length) {
  const thickness = length * carAspect(img);

  c.save();
  c.translate(x, y);
  c.rotate(CAR_ROTATION);
  if (CAR_SIDEWAYS) c.drawImage(img, -length / 2, -thickness / 2, length, thickness);
  else c.drawImage(img, -thickness / 2, -length / 2, thickness, length);
  c.restore();
}

// A large car in the center of a small canvas (main menu and garage)
function drawCarPreview(c, scale, style, color) {
  const { width, height } = c.canvas;

  c.clearRect(0, 0, width, height);

  if (isImageReady(color.img)) {
    const length = Math.min(height * 0.8, (width * 0.85) / carAspect(color.img));
    drawCarImage(c, color.img, width / 2, height / 2, length);
    return;
  }

  // Cadangan kalau gambar belum termuat / tidak ketemu
  c.save();
  c.translate(width / 2, height / 2);
  c.scale(scale, scale);
  drawCar(0, 0, color.body, color.roof, style.id, c);
  c.restore();
}

function drawPlayer() {
  // Blink while invincible
  const blinkHidden = game.invincible > 0 && Math.floor(game.invincible * 12) % 2 === 1;
  if (blinkHidden) return;

  const { style, color } = getEquippedLook();
  if (isImageReady(color.img)) {
    drawCarImage(ctx, color.img, player.x, CONFIG.car.playerY, PLAYER_LENGTH);
  } else {
    drawCar(player.x, CONFIG.car.playerY, color.body, color.roof, style.id);   // cadangan
  }
}

// White text with a black outline so it is readable over the road
function drawOutlinedText(text, x, y, size, align, outline) {
  ctx.font = `italic 900 ${size}px Orbitron, "Trebuchet MS", sans-serif`;
  ctx.textAlign = align;
  ctx.lineWidth = outline;
  ctx.strokeStyle = "#05030f";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = "#fff";
  ctx.fillText(text, x, y);
}

function drawMessage() {
  if (game.messageTimer <= 0 || game.status !== "playing") return;
  drawOutlinedText(game.message, CONFIG.canvas.width / 2, 160, 16, "center", 5);
}

// Speed readout at the bottom left of the road
function drawSpeed() {
  if (game.status !== "playing") return;
  drawOutlinedText(`${Math.round(player.speed * 20)} km/h`, CONFIG.road.x + 10, CONFIG.canvas.height - 14, 14, "left", 4);
}

// Car health (durability) bar on the right side of the road: green, yellow, then red
function drawDurabilityBar() {
  const barHeight = 200;
  const x = ROAD_RIGHT - 8;
  const bottom = CONFIG.canvas.height - 10;
  const ratio = game.status === "menu"
    ? 1
    : clamp(game.durability / CONFIG.durability.max, 0, 1);

  let color = "#39ff14";
  if (game.durability <= 25) color = "#ff1744";
  else if (game.durability <= 55) color = "#ffd400";

  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(x, bottom - barHeight, 6, barHeight);

  ctx.save();
  ctx.shadowBlur = 8;
  ctx.shadowColor = color;
  ctx.fillStyle = color;
  ctx.fillRect(x, bottom - barHeight * ratio, 6, barHeight * ratio);
  ctx.restore();

  drawOutlinedText("HP", x + 3, bottom - barHeight - 8, 9, "center", 3);
}

// Big "3, 2, 1, GO!" in the middle of the road, popping in with each number
function drawCountdown() {
  if (game.status === "menu" || game.countdown <= 0) return;

  const go = CONFIG.countdown.goSeconds;
  const remaining = game.countdown - go;
  let text, color, phase;

  if (remaining > 0) {
    const n = Math.ceil(remaining);
    text = String(n);
    color = "#ffffff";
    phase = n - remaining;                 // 0 -> 1 during each second
  } else {
    text = "GO!";
    color = "#39ff14";
    phase = 1 - game.countdown / go;       // 0 -> 1 during "GO!"
  }

  const scale = 1.5 - 0.5 * Math.min(1, phase * 4);              // pops in big, settles to normal
  const alpha = phase > 0.8 ? 1 - (phase - 0.8) / 0.2 : 1;       // fades out at the end

  ctx.save();
  ctx.translate(CONFIG.canvas.width / 2, CONFIG.canvas.height / 2 - 40);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = 'italic 900 110px Orbitron, "Trebuchet MS", sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = "#05030f";
  ctx.strokeText(text, 0, 0);
  ctx.shadowColor = text === "GO!" ? "#39ff14" : "#ff2d95";
  ctx.shadowBlur = 28;
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawFrame() {
  const { width, height } = CONFIG.canvas;
  ctx.clearRect(0, 0, width, height);

  ctx.save();
  if (game.status === "playing" && game.shakeFrames > 0) {
    ctx.translate(randomBetween(-3, 3), randomBetween(-3, 3));
  }

  drawRoad();

  if (game.status !== "menu") {
    drawFinishLine();
    game.coinItems.forEach(drawCoin);
    game.enemies.forEach(drawEnemy);
    drawPlayer();
  }

  ctx.restore();

  // Red flash on crash
  if (game.status === "playing" && game.flashFrames > 0) {
    ctx.fillStyle = `rgba(214, 47, 59, ${game.flashFrames / 20})`;
    ctx.fillRect(0, 0, width, height);
  }

  drawMessage();
  drawCountdown();
  drawDurabilityBar();
  drawSpeed();
}


/* ==========================================================
   13. HUD
   ========================================================== */

function updateHud() {
  if (game.status === "menu") return;

  ui.time.textContent = `${Math.max(0, game.timeLeft).toFixed(1)}s`;
  ui.time.classList.toggle("low", game.timeLeft < 5);
  ui.coins.textContent = game.coins;
  ui.score.textContent = game.score;
  ui.stage.textContent = game.stage - 1;   // checkpoints reached so far (starts at 0)

  // Top bar: how close the car is to the next checkpoint
  const progress = clamp(1 - game.distanceLeft / game.stageDistance, 0, 1);
  ui.progressFill.style.width = `${(progress * 100).toFixed(1)}%`;
}


/* ==========================================================
   14. GAME LOOP
   ========================================================== */

function gameLoop(now) {
  if (game.status === "playing") {
    // Cap the time step so the game doesn't "jump" when the tab is inactive
    const seconds = Math.min(0.05, (now - game.lastFrameTime) / 1000);
    game.lastFrameTime = now;

    // Start countdown: the scene stays frozen until "GO!" appears
    if (game.countdown > 0) game.countdown = Math.max(0, game.countdown - seconds);
    const racing = game.countdown <= CONFIG.countdown.goSeconds;

    if (racing) update(seconds * 60, seconds);
  }

  drawFrame();
  updateHud();
  updateEngineSound();
  updateBgm();          // BGM: mulai di hitungan "1", looping sampai game over / menu
  requestAnimationFrame(gameLoop);
}

showMenu();
requestAnimationFrame(gameLoop);