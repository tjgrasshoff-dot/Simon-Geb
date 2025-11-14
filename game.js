// ===== Grundkonfiguration =====

const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = 720;

// Wie groß sollen die Charaktere gezeichnet werden?
const CHAR_SIZE = 190; // etwas größer, damit sie in der Kneipe besser wirken

const STATE = {
  OUTSIDE_IDLE: "outside_idle",
  OUTSIDE_WALKING_TO_DOOR: "outside_walking_to_door",
  INSIDE_IDLE: "inside_idle",
  INSIDE_WALKING_TO_BARREL: "inside_walking_to_barrel",
  DRINKING: "drinking",
  DIALOG: "dialog",
  FADE_TO_SLEEP: "fade_to_sleep",
  SLEEP_SCENE: "sleep_scene",
};

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// ===== Assets =====

const imageSources = {
  anton: "assets/anton.png",
  josch: "assets/josch.png",
  simon: "assets/simon.png",
  andre: "assets/andre.png",
  bgOutside: "assets/bg_dom_outside.png",
  bgInside: "assets/bg_dom_kneipe.png",
  barrel: "assets/big_barrel.png",
};

const images = {};
let assetsLoaded = false;

// ===== Helper: Bilder laden =====

function loadImage(name, src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      images[name] = img;
      resolve();
    };
    img.onerror = (err) => {
      console.error("Fehler beim Laden von", name, ":", err);
      reject(err);
    };
    img.src = src;
  });
}

async function loadAssets() {
  const promises = [];
  for (const [name, src] of Object.entries(imageSources)) {
    promises.push(loadImage(name, src));
  }
  await Promise.all(promises);
  assetsLoaded = true;
}

// ===== Betrunkenheits-System & Gags =====

let drunkLevel = 0; // 0–100
const DRUNK_FILL_SPEED = 40; // % pro Sekunde im DRINKING-State

const drunkPhrases = [
  "Jung, ich seh doppelt… aber nur dich.",
  "Et läuft – genau wie mir!",
  "Wer Kölsch sät, meint dich!",
  "Wat? Schon widder leer?",
  "Domkneipe > Fitnessstudio.",
  "Nur noch eins… oder fünf.",
];

let currentDrunkPhrase = null;
let drunkPhraseChar = null;
let drunkPhraseTimer = 0;
let drunkPhraseDuration = 2.5;
let nextDrunkPhraseIn = 0;

// Mini-Kölsch-Spritzer beim Fass
let barrelSplashActive = false;
let barrelSplashTimer = 0;
const BARREL_SPLASH_DURATION = 0.5;

// Influencer-Modus (Simon)
let influencerActive = false;
let influencerTimer = 0;
const INFLUENCER_DURATION = 3.0;

// Andre rutscht im Schlaf weg
let andreSlideActive = false;
let andreSlideTimer = 0;
let andreSlideDuration = 0.8;
let andreSlideCooldown = 0;
let andreSlideNextDelay = 4 + Math.random() * 3;
let andreSlideOffsetX = 0;

// ===== Klassen =====

class Character {
  constructor(name, img, x, y) {
    this.name = name;
    this.img = img;
    this.x = x;
    this.y = y;
    this.targetX = null;
    this.targetY = null;
    this.speed = 260; // Pixel pro Sekunde
    this.mode = "idle"; // "idle" | "walking" | "drinking" | "sleeping"
    this.phase = Math.random() * Math.PI * 2; // für leicht versetztes Atmen

    // für spezielle Animationen
    this.sleepAngle = 0; // für Schlussszene
    this.drinkStartOffset = Math.random() * 1000; // leicht versetztes Saufen
  }

  setTarget(x, y) {
    this.targetX = x;
    this.targetY = y;
    this.mode = "walking";
  }

  atTarget() {
    if (this.targetX === null || this.targetY === null) return true;
    const dx = this.targetX - this.x;
    const dy = this.targetY - this.y;
    const distSq = dx * dx + dy * dy;
    return distSq < 4;
  }

  update(dt) {
    if (this.mode === "walking" && this.targetX != null && this.targetY != null) {
      const dx = this.targetX - this.x;
      const dy = this.targetY - this.y;
      const dist = Math.hypot(dx, dy);

      // Überschießen verhindern -> kein Zittern mehr
      const maxStep = this.speed * dt;

      if (dist <= maxStep) {
        this.x = this.targetX;
        this.y = this.targetY;
        this.targetX = null;
        this.targetY = null;
        this.mode = "idle";
      } else {
        const vx = (dx / dist) * this.speed;
        const vy = (dy / dist) * this.speed;
        this.x += vx * dt;
        this.y += vy * dt;
      }
    }
  }

  draw(ctx, time) {
    if (!this.img) return;

    // Proportional auf CHAR_SIZE skalieren
    const srcW = this.img.width;
    const srcH = this.img.height;
    const maxSide = Math.max(srcW, srcH);
    const scale = CHAR_SIZE / maxSide;

    const drawW = srcW * scale;
    const drawH = srcH * scale;

    // Basisbewegung (Atmen / Trinken / Schlafen)
    let bob = 0;
    let swayX = 0;
    let angle = 0;

    if (this.mode === "drinking") {
      // Witzige Trink-Animation mit Kippeffekt
      const t = time + this.drinkStartOffset;
      bob = Math.sin(t * 7) * 14;
      swayX = Math.sin(t * 4) * 10;

      const maxTilt = 0.40; // ~23°
      const tilt = (drunkLevel / 100) * maxTilt;
      angle = tilt + Math.sin(t * 5) * 0.12;
    } else if (this.mode === "sleeping") {
      // Ruhiges Schlafen, leichtes Atmen
      bob = Math.sin(time * 1.2) * 3;
      angle = this.sleepAngle + Math.sin(time * 0.7 + this.phase) * 0.03;
    } else if (this.mode === "idle") {
      bob = Math.sin(time * 2 + this.phase) * 2;

      // Josch winkt im Idle-Modus weiterhin leicht
      if (this.name === "Josch") {
        angle = Math.sin(time * 3) * 0.08; // ca. +/- 4.5°
      }
    }

    ctx.save();

    let centerX = this.x + swayX;
    let centerY = this.y + bob;

    // Andre rutscht in der Schlafszene
    if (this.name === "Andre" && state === STATE.SLEEP_SCENE) {
      centerX += andreSlideOffsetX;
    }

    ctx.translate(centerX, centerY);
    ctx.rotate(angle);

    const drawX = -drawW / 2;
    const drawY = -drawH / 2;

    ctx.drawImage(this.img, 0, 0, srcW, srcH, drawX, drawY, drawW, drawH);

    ctx.restore();
  }
}

class Hotspot {
  constructor(x, y, w, h) {
    this.rect = { x, y, w, h };
  }

  contains(px, py) {
    return (
      px >= this.rect.x &&
      px <= this.rect.x + this.rect.w &&
      py >= this.rect.y &&
      py <= this.rect.y + this.rect.h
    );
  }

  drawDebug(ctx) {
    // Zum Debuggen einkommentieren:
    // ctx.save();
    // ctx.strokeStyle = "rgba(255,255,0,0.5)";
    // ctx.strokeRect(this.rect.x, this.rect.y, this.rect.w, this.rect.h);
    // ctx.restore();
  }
}

// Klick auf Charakter erkennen (für Influencer-Modus)
function isClickOnCharacter(char, x, y) {
  const dx = x - char.x;
  const dy = y - char.y;
  const dist = Math.hypot(dx, dy);
  return dist < CHAR_SIZE * 0.45;
}

// ===== Spielzustand =====

let state = STATE.OUTSIDE_IDLE;

let anton, josch, simon, andre;
let characters = [];

let entranceHotspot;
let barrelHotspot;

let dialogLines = [
  'Anton: "Boah, dat ist aber ein durstiger Dom."',
  'Josch: "Nur echt mit Fässcher voller Kölsch."',
  'Simon: "Geburtstag in der Domkneipe – besser geht’s nicht."',
  'Andre: "Et hätt noch immer joot jejange. Prost!"',
];

let dialogIndex = 0;

let fadeAlpha = 0;
const fadeSpeed = 0.8;

let lastTimestamp = 0;
let birthdayAnimTime = 0; // für das animierte HAPPY BIRTHDAY

// Position & Größe des Fass-Sprites
const BARREL_DRAW_W = 260;
const BARREL_DRAW_H = 260;
const BARREL_CENTER_X = 980;
const BARREL_CENTER_Y = 420;

// ===== Initialisierung =====

function initGame() {
  // leicht versetzte Startpositionen außen, weiter links
  anton = new Character("Anton", images.anton, 160, 520);
  josch = new Character("Josch", images.josch, 260, 515);
  simon = new Character("Simon", images.simon, 370, 525);
  andre = new Character("Andre", images.andre, 480, 515);

  characters = [anton, josch, simon, andre];

  // Eingang auf der Dom-Kneipe rechts (an dein Außenbild angepasst)
  entranceHotspot = new Hotspot(930, 380, 260, 260);

  // Hotspot über dem Fass innen
  barrelHotspot = new Hotspot(
    BARREL_CENTER_X - BARREL_DRAW_W / 2,
    BARREL_CENTER_Y - BARREL_DRAW_H / 2,
    BARREL_DRAW_W,
    BARREL_DRAW_H
  );

  state = STATE.OUTSIDE_IDLE;
  dialogIndex = 0;
  fadeAlpha = 0;
  lastTimestamp = 0;
  birthdayAnimTime = 0;

  // Reset Gag-States
  drunkLevel = 0;
  currentDrunkPhrase = null;
  drunkPhraseChar = null;
  drunkPhraseTimer = 0;
  nextDrunkPhraseIn = 0;

  barrelSplashActive = false;
  barrelSplashTimer = 0;

  influencerActive = false;
  influencerTimer = 0;

  andreSlideActive = false;
  andreSlideTimer = 0;
  andreSlideCooldown = 0;
  andreSlideNextDelay = 4 + Math.random() * 3;
  andreSlideOffsetX = 0;

  canvas.addEventListener("mousedown", handlePointerDown);
  canvas.addEventListener("touchstart", handleTouchStart, { passive: false });
  window.addEventListener("keydown", handleKeyDown);

  window.requestAnimationFrame(gameLoop);
}

// ===== Input =====

function getCanvasCoords(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

function handlePointerDown(e) {
  const { x, y } = getCanvasCoords(e.clientX, e.clientY);
  handleClick(x, y);
}

function handleTouchStart(e) {
  e.preventDefault();
  if (e.touches.length > 0) {
    const touch = e.touches[0];
    const { x, y } = getCanvasCoords(touch.clientX, touch.clientY);
    handleClick(x, y);
  }
}

function handleKeyDown(e) {
  if (e.key === " " || e.key === "Enter") {
    handleClick(null, null);
  } else if (e.key === "Escape") {
    // location.reload();
  }
}

// ===== Klick-Logik =====

function handleClick(x, y) {
  if (!assetsLoaded) return;

  // Influencer-Modus: Klick auf Simon (egal in welcher Szene außer Schlaf)
  if (
    x !== null &&
    y !== null &&
    state !== STATE.SLEEP_SCENE &&
    isClickOnCharacter(simon, x, y)
  ) {
    influencerActive = true;
    influencerTimer = 0;
    // wir lassen den Klick trotzdem weiterlaufen (Fass/Eingang kann zusätzlich reagieren)
  }

  if (state === STATE.OUTSIDE_IDLE) {
    if (x !== null && y !== null && entranceHotspot.contains(x, y)) {
      // Figuren laufen von links rüber zur Dom-Kneipe
      const targetY = 520;
      const xs = [880, 960, 1040, 1120];
      characters.forEach((c, idx) => {
        c.setTarget(xs[idx], targetY);
      });
      state = STATE.OUTSIDE_WALKING_TO_DOOR;
    }
  } else if (state === STATE.INSIDE_IDLE) {
    if (x !== null && y !== null && barrelHotspot.contains(x, y)) {
      // Mini-Kölsch-Spritzer
      barrelSplashActive = true;
      barrelSplashTimer = 0;

      // Figuren laufen in der Kneipe Richtung Fass
      const targetY = 540;
      const xs = [650, 760, 870, 980];
      characters.forEach((c, idx) => {
        c.setTarget(xs[idx], targetY);
      });
      state = STATE.INSIDE_WALKING_TO_BARREL;
    }
  } else if (state === STATE.DRINKING) {
    // Klick startet Dialog
    state = STATE.DIALOG;
    dialogIndex = 0;
  } else if (state === STATE.DIALOG) {
    dialogIndex++;
    if (dialogIndex >= dialogLines.length) {
      state = STATE.FADE_TO_SLEEP;
      fadeAlpha = 0; // Start des Fades
    }
  } else if (state === STATE.SLEEP_SCENE) {
    // optional: neu starten
    // location.reload();
  }
}

// ===== Game Loop =====

function gameLoop(timestamp) {
  if (!assetsLoaded) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = "#f00";
    ctx.font = "24px sans-serif";
    ctx.fillText("Lade Domkneipe…", 40, 60);
    window.requestAnimationFrame(gameLoop);
    return;
  }

  if (!lastTimestamp) lastTimestamp = timestamp;
  const dt = (timestamp - lastTimestamp) / 1000;
  const time = timestamp / 1000;
  lastTimestamp = timestamp;

  update(dt, time);
  draw(time);

  window.requestAnimationFrame(gameLoop);
}

// ===== Update =====

function allCharactersAtTarget() {
  return characters.every((c) => c.atTarget());
}

function setupSleepPositions() {
  // Anton: am Tresen links
  anton.x = 260;
  anton.y = 540;
  anton.mode = "sleeping";
  anton.sleepAngle = -0.05;

  // Josch: lehnt am Fass
  josch.x = BARREL_CENTER_X - 80;
  josch.y = BARREL_CENTER_Y + 60;
  josch.mode = "sleeping";
  josch.sleepAngle = -0.18;

  // Simon: Geburtstagskind, pennt direkt am Fass
  simon.x = BARREL_CENTER_X + 20;
  simon.y = BARREL_CENTER_Y + 80;
  simon.mode = "sleeping";
  simon.sleepAngle = 0.12;

  // Andre: auf dem Boden davor
  andre.x = 600;
  andre.y = 600;
  andre.mode = "sleeping";
  andre.sleepAngle = -0.35;
}

function updateDrunkSystem(dt) {
  if (state === STATE.DRINKING) {
    drunkLevel = Math.min(100, drunkLevel + DRUNK_FILL_SPEED * dt);
  }

  // Drunk-Sprüche nur im DRINKING-State
  if (state === STATE.DRINKING) {
    if (currentDrunkPhrase) {
      drunkPhraseTimer += dt;
      if (drunkPhraseTimer > drunkPhraseDuration) {
        currentDrunkPhrase = null;
        drunkPhraseChar = null;
        drunkPhraseTimer = 0;
        nextDrunkPhraseIn = 1 + Math.random() * 2;
      }
    } else {
      nextDrunkPhraseIn -= dt;
      if (nextDrunkPhraseIn <= 0) {
        drunkPhraseChar = characters[Math.floor(Math.random() * characters.length)];
        currentDrunkPhrase =
          drunkPhrases[Math.floor(Math.random() * drunkPhrases.length)];
        drunkPhraseTimer = 0;
        nextDrunkPhraseIn = 999; // wird neu gesetzt, wenn Spruch fertig
      }
    }
  } else {
    // außerhalb vom DRINKING-State keine neuen Sprüche
    currentDrunkPhrase = null;
    drunkPhraseChar = null;
  }
}

function updateBarrelSplash(dt) {
  if (!barrelSplashActive) return;
  barrelSplashTimer += dt;
  if (barrelSplashTimer >= BARREL_SPLASH_DURATION) {
    barrelSplashActive = false;
  }
}

function updateInfluencer(dt) {
  if (!influencerActive) return;
  influencerTimer += dt;
  if (influencerTimer >= INFLUENCER_DURATION) {
    influencerActive = false;
  }
}

function updateAndreSlide(dt) {
  if (state !== STATE.SLEEP_SCENE) {
    andreSlideActive = false;
    andreSlideOffsetX = 0;
    andreSlideCooldown = 0;
    return;
  }

  if (!andreSlideActive) {
    andreSlideCooldown += dt;
    if (andreSlideCooldown >= andreSlideNextDelay) {
      andreSlideActive = true;
      andreSlideTimer = 0;
      andreSlideCooldown = 0;
      andreSlideNextDelay = 4 + Math.random() * 3;
    }
  } else {
    andreSlideTimer += dt;
    const t = Math.min(andreSlideTimer / andreSlideDuration, 1);
    // sanfte Hin- und Herbewegung
    andreSlideOffsetX = Math.sin(t * Math.PI) * -20;

    if (t >= 1) {
      andreSlideActive = false;
      andreSlideOffsetX = 0;
    }
  }
}

function update(dt, time) {
  switch (state) {
    case STATE.OUTSIDE_WALKING_TO_DOOR:
      characters.forEach((c) => c.update(dt));
      if (allCharactersAtTarget()) {
        // Wechsel nach innen – Figuren vorne in Kneipe platzieren
        const yInside = 540;
        const xsInside = [260, 460, 660, 860];
        characters.forEach((c, idx) => {
          c.x = xsInside[idx];
          c.y = yInside;
          c.targetX = null;
          c.targetY = null;
          c.mode = "idle";
        });
        state = STATE.INSIDE_IDLE;
      }
      break;

    case STATE.INSIDE_WALKING_TO_BARREL:
      characters.forEach((c) => c.update(dt));
      if (allCharactersAtTarget()) {
        characters.forEach((c) => {
          c.mode = "drinking";
        });
        state = STATE.DRINKING;
      }
      break;

    case STATE.FADE_TO_SLEEP:
      // Bildschirm abdunkeln, aber Schluss-Szene etwas heller lassen
      fadeAlpha += fadeSpeed * dt;
      if (fadeAlpha >= 0.65) {
        fadeAlpha = 0.65;
        setupSleepPositions();
        birthdayAnimTime = 0;
        state = STATE.SLEEP_SCENE;
      }
      break;

    default:
      characters.forEach((c) => c.update(dt));
  }

  // globale Systeme
  updateDrunkSystem(dt);
  updateBarrelSplash(dt);
  updateInfluencer(dt);
  updateAndreSlide(dt);

  // Zeit für die Geburtstags-Animation mitzählen
  if (state === STATE.SLEEP_SCENE) {
    birthdayAnimTime += dt;
  }
}

// ===== Zeichnen =====

function drawBackground() {
  if (state === STATE.OUTSIDE_IDLE || state === STATE.OUTSIDE_WALKING_TO_DOOR) {
    if (images.bgOutside) {
      ctx.drawImage(images.bgOutside, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    } else {
      ctx.fillStyle = "#1a2340";
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }
  } else {
    if (images.bgInside) {
      ctx.drawImage(images.bgInside, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    } else {
      ctx.fillStyle = "#3b2320";
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }
  }
}

function drawBarrel() {
  if (
    state === STATE.INSIDE_IDLE ||
    state === STATE.INSIDE_WALKING_TO_BARREL ||
    state === STATE.DRINKING ||
    state === STATE.DIALOG ||
    state === STATE.FADE_TO_SLEEP ||
    state === STATE.SLEEP_SCENE
  ) {
    if (!images.barrel) return;
    const img = images.barrel;
    const srcW = img.width;
    const srcH = img.height;

    const drawX = BARREL_CENTER_X - BARREL_DRAW_W / 2;
    const drawY = BARREL_CENTER_Y - BARREL_DRAW_H / 2;

    ctx.drawImage(img, 0, 0, srcW, srcH, drawX, drawY, BARREL_DRAW_W, BARREL_DRAW_H);
  }
}

function drawBarrelSplash() {
  if (!barrelSplashActive) return;

  const t = barrelSplashTimer / BARREL_SPLASH_DURATION;
  const alpha = 1 - t;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#ffd54f";

  const cx = BARREL_CENTER_X;
  const cy = BARREL_CENTER_Y - BARREL_DRAW_H / 2;

  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const radius = 20 + t * 40;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawTextBox(lines) {
  const boxHeight = 120;
  const y = CANVAS_HEIGHT - boxHeight;

  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
  ctx.fillRect(0, y, CANVAS_WIDTH, boxHeight);

  ctx.fillStyle = "#fff";
  ctx.font = "24px sans-serif";

  let lineY = y + 32;
  for (const line of lines) {
    ctx.fillText(line, 24, lineY);
    lineY += 30;
  }
  ctx.restore();
}

// Betrunkenheitsleiste
function drawDrunkMeter() {
  const x = 20;
  const y = 20;
  const w = 260;
  const h = 24;

  ctx.save();

  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x - 3, y - 3, w + 6, h + 6);

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  const fill = (drunkLevel / 100) * w;
  // Grün -> Gelb -> Rot Übergang
  let r = 0,
    g = 0;
  if (drunkLevel < 50) {
    g = 255;
    r = Math.floor((drunkLevel / 50) * 255);
  } else {
    r = 255;
    g = Math.floor((1 - (drunkLevel - 50) / 50) * 255);
  }
  ctx.fillStyle = `rgb(${r},${g},0)`;
  ctx.fillRect(x, y, fill, h);

  ctx.fillStyle = "#ffffff";
  ctx.font = "14px sans-serif";
  ctx.fillText(`Kölsch-Level: ${Math.round(drunkLevel)}%`, x + 6, y + 17);

  ctx.restore();
}

// Deutliche Schlaf-„Zzz“ + leere Kölsch + Kreuz-Augen
function drawSleepZs() {
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.font = "28px sans-serif";

  function zzzAbove(char, offsetX = 0, offsetY = -80) {
    ctx.fillText("Zzz", char.x + offsetX, char.y + offsetY);
  }

  zzzAbove(anton, -20, -90);
  zzzAbove(josch, 0, -90);
  zzzAbove(simon, 10, -90);
  zzzAbove(andre, -10, -100);

  // Kreuz-Augen über allen vier Charakteren
  ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
  ctx.lineWidth = 3;

  function crossEyes(char, extraOffsetX = 0, extraOffsetY = 0) {
    // Kopf im oberen Drittel
    const baseX = char.x + extraOffsetX;
    const baseY = char.y - CHAR_SIZE * 0.25 + extraOffsetY;

    const eyeOffsetX = CHAR_SIZE * 0.12;
    const eyeHalf = CHAR_SIZE * 0.035;

    // linkes Auge
    ctx.beginPath();
    ctx.moveTo(baseX - eyeOffsetX - eyeHalf, baseY - eyeHalf);
    ctx.lineTo(baseX - eyeOffsetX + eyeHalf, baseY + eyeHalf);
    ctx.moveTo(baseX - eyeOffsetX + eyeHalf, baseY - eyeHalf);
    ctx.lineTo(baseX - eyeOffsetX - eyeHalf, baseY + eyeHalf);
    ctx.stroke();

    // rechtes Auge
    ctx.beginPath();
    ctx.moveTo(baseX + eyeOffsetX - eyeHalf, baseY - eyeHalf);
    ctx.lineTo(baseX + eyeOffsetX + eyeHalf, baseY + eyeHalf);
    ctx.moveTo(baseX + eyeOffsetX + eyeHalf, baseY - eyeHalf);
    ctx.lineTo(baseX + eyeOffsetX - eyeHalf, baseY + eyeHalf);
    ctx.stroke();
  }

  crossEyes(anton, 0, 0);
  crossEyes(josch, -5, 0);
  crossEyes(simon, 0, 3);
  crossEyes(andre, 0, 5);

  // Leere Kölsch-Gläser / Fläschchen, damit klar ist: im Arsch
  ctx.font = "26px sans-serif";
  ctx.fillText("🍺", anton.x - 10, anton.y + 25);
  ctx.fillText("🍺", josch.x - 5, josch.y + 30);
  ctx.fillText("🍺", simon.x + 5, simon.y + 30);
  ctx.fillText("🍺", andre.x - 15, andre.y + 25);

  ctx.restore();
}

// Random betrunkene Sprüche als Sprechblase
function drawDrunkSpeechBubble() {
  if (!currentDrunkPhrase || !drunkPhraseChar) return;

  const char = drunkPhraseChar;
  const text = currentDrunkPhrase;

  const padding = 10;
  ctx.save();

  ctx.font = "20px sans-serif";
  const textWidth = ctx.measureText(text).width;
  const boxWidth = textWidth + padding * 2;
  const boxHeight = 40;

  const x = char.x - boxWidth / 2;
  const y = char.y - CHAR_SIZE * 0.9;

  ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
  ctx.fillRect(x, y, boxWidth, boxHeight);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, boxWidth, boxHeight);

  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x + padding, y + 26);

  ctx.restore();
}

// Fetzige HAPPY BIRTHDAY SIMON Animation
function drawBirthdayTitle() {
  if (state !== STATE.SLEEP_SCENE) return;

  const t = birthdayAnimTime;
  const appearTime = 2.0;
  const progress = Math.min(t / appearTime, 1);

  const alpha = 0.2 + 0.8 * progress;
  const scale = 0.6 + 0.5 * Math.sin(progress * Math.PI / 2);
  const wiggle = Math.sin(t * 4) * 8;

  ctx.save();
  ctx.translate(CANVAS_WIDTH / 2 + wiggle, 160);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const line1 = "HAPPY BIRTHDAY";
  const line2 = "SIMON";

  ctx.font = "bold 64px sans-serif";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 6;
  ctx.strokeText(line1, 0, 0);
  ctx.fillStyle = "#ffeb3b";
  ctx.fillText(line1, 0, 0);

  ctx.font = "bold 56px sans-serif";
  ctx.strokeText(line2, 0, 70);
  ctx.fillStyle = "#ff9800";
  ctx.fillText(line2, 0, 70);

  ctx.restore();
}

// Influencer-Overlay
function drawInfluencerOverlay() {
  if (!influencerActive) return;

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "22px sans-serif";

  let line = "";
  if (influencerTimer < 1.5) {
    line = "Boah, mein Insta explodiert gleich!! 📸";
  } else {
    line = "...oh, Akku leer.";
  }

  const x = simon.x;
  const y = simon.y - CHAR_SIZE * 0.9;

  const padding = 12;
  const textWidth = ctx.measureText(line).width;
  const boxWidth = textWidth + padding * 2;
  const boxHeight = 40;

  ctx.fillStyle = "rgba(0, 0, 0, 0.8)";
  ctx.fillRect(x - boxWidth / 2, y, boxWidth, boxHeight);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.strokeRect(x - boxWidth / 2, y, boxWidth, boxHeight);

  ctx.fillStyle = "#ffffff";
  ctx.fillText(line, x, y + 24);

  // Kamera-Flash am Anfang
  if (influencerTimer < 0.25) {
    const flashAlpha = 0.8 * (1 - influencerTimer / 0.25);
    ctx.fillStyle = `rgba(255,255,255,${flashAlpha})`;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  ctx.restore();
}

function draw(time) {
  drawBackground();
  drawBarrel();
  drawBarrelSplash();

  // Debug-Hotspots:
  // entranceHotspot.drawDebug(ctx);
  // barrelHotspot.drawDebug(ctx);

  characters.forEach((c) => c.draw(ctx, time));

  // HUD
  drawDrunkMeter();

  if (state === STATE.OUTSIDE_IDLE) {
    drawTextBox([
      "Finde den Eingang der Dom-Kneipe und klicke dort hin.",
    ]);
  } else if (state === STATE.INSIDE_IDLE) {
    drawTextBox([
      "Ihr seid in der Dom-Kneipe.",
      "Finde das Riesenfass und klicke darauf.",
    ]);
  } else if (state === STATE.INSIDE_WALKING_TO_BARREL) {
    drawTextBox([
      "Ihr geht zum Fass...",
    ]);
  } else if (state === STATE.DRINKING) {
    drawTextBox([
      "Kölsch-Zeit!",
      "Klicke, um den Dialog zu starten.",
    ]);
  } else if (state === STATE.DIALOG) {
    drawTextBox([
      dialogLines[dialogIndex] || "",
      "(Klick oder SPACE für weiter)",
    ]);
  } else if (state === STATE.FADE_TO_SLEEP) {
    drawTextBox([
      "Kölsch-Level: kritisch hoch...",
    ]);
  } else if (state === STATE.SLEEP_SCENE) {
    drawTextBox([
      "Happy Birthday, Simon! 🎉",
      "Alle vier: komplett im Kölsch-Koma. 😴",
      "(Klick oder SPACE zum Beenden / ggf. Reload)",
    ]);
  }

  // Overlays für Fade & Schlafszene (leicht bläulicher, nicht zu dunkel)
  if (state === STATE.FADE_TO_SLEEP || state === STATE.SLEEP_SCENE) {
    ctx.save();
    ctx.fillStyle = `rgba(5, 5, 40, ${fadeAlpha})`;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.restore();
  }

  // Specials
  if (state === STATE.DRINKING) {
    drawDrunkSpeechBubble();
  }

  if (state === STATE.SLEEP_SCENE) {
    drawSleepZs();
    drawBirthdayTitle();
  }

  drawInfluencerOverlay();
}

// ===== Start =====

loadAssets()
  .then(initGame)
  .catch((err) => {
    console.error("Fehler beim Laden der Assets:", err);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = "#f00";
    ctx.font = "24px sans-serif";
    ctx.fillText("Fehler beim Laden der Assets. Schau in die Konsole.", 40, 60);
  });
