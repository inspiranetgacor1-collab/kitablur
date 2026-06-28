const videoElement = document.getElementById("inputVideo");
const canvasElement = document.getElementById("outputCanvas");
const canvasCtx = canvasElement.getContext("2d", { willReadFrequently: true });
const startPanel = document.getElementById("startPanel");
const startButton = document.getElementById("startButton");
const modeLabel = document.getElementById("modeLabel");
const statusPill = document.getElementById("statusPill");
const vsignAudio = document.getElementById("vsignAudio");
const fistAudio = document.getElementById("fistAudio");

const FINGER_TIPS = [8, 12, 16, 20];
const FINGER_PIPS = [6, 10, 14, 18];
const MODES = {
  NORMAL: "NORMAL",
  V_SIGN: "V_SIGN",
  THUMBS_UP: "THUMBS_UP",
  FIST: "FIST",
};

let hands;
let camera;
let currentMode = MODES.NORMAL;
let stableMode = MODES.NORMAL;
let debounce = [];
let typewriterStart = 0;
let audioUnlocked = false;

function resizeCanvas() {
  const rect = canvasElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvasElement.width = Math.max(1, Math.floor(rect.width * dpr));
  canvasElement.height = Math.max(1, Math.floor(rect.height * dpr));
  canvasCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function fingerUp(landmarks, tip, pip) {
  return landmarks[tip].y < landmarks[pip].y;
}

function isThumbsUp(landmarks, fingersUp) {
  if (fingersUp.some(Boolean)) return false;
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const wrist = landmarks[0];
  const handHeight = Math.abs(wrist.y - indexMcp.y);
  if (handHeight < 0.01) return false;
  return indexMcp.y - thumbTip.y > handHeight * 0.3;
}

function isFist(landmarks, fingersUp) {
  if (fingersUp.some(Boolean)) return false;
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const wrist = landmarks[0];
  const handHeight = Math.abs(wrist.y - indexMcp.y);
  if (handHeight < 0.01) return false;
  return indexMcp.y - thumbTip.y <= handHeight * 0.3;
}

function detectGesture(landmarks) {
  const fingersUp = FINGER_TIPS.map((tip, index) => fingerUp(landmarks, tip, FINGER_PIPS[index]));
  const [indexUp, middleUp, ringUp, pinkyUp] = fingersUp;

  let rawMode = MODES.NORMAL;
  if (indexUp && middleUp && !ringUp && !pinkyUp) rawMode = MODES.V_SIGN;
  else if (isThumbsUp(landmarks, fingersUp)) rawMode = MODES.THUMBS_UP;
  else if (isFist(landmarks, fingersUp)) rawMode = MODES.FIST;

  debounce.push(rawMode);
  if (debounce.length > 3) debounce.shift();
  if (debounce.length === 3 && debounce.every((mode) => mode === rawMode)) {
    stableMode = rawMode;
  }
  return stableMode;
}

function setMode(nextMode) {
  if (nextMode === currentMode) return;

  if (currentMode === MODES.V_SIGN) vsignAudio.pause();
  if (currentMode === MODES.FIST) fistAudio.pause();

  currentMode = nextMode;
  if (currentMode === MODES.V_SIGN) {
    typewriterStart = performance.now();
    playLoop(vsignAudio);
  }
  if (currentMode === MODES.FIST) playLoop(fistAudio);
}

function playLoop(audio) {
  if (!audioUnlocked) return;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

async function unlockAudio() {
  audioUnlocked = true;
  for (const audio of [vsignAudio, fistAudio]) {
    audio.volume = 0.78;
    try {
      await audio.play();
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Browser may still block audio until a later user gesture.
    }
  }
}

function drawBase(results) {
  const w = canvasElement.clientWidth;
  const h = canvasElement.clientHeight;
  canvasCtx.save();
  canvasCtx.clearRect(0, 0, w, h);
  canvasCtx.translate(w, 0);
  canvasCtx.scale(-1, 1);
  canvasCtx.drawImage(results.image, 0, 0, w, h);
  canvasCtx.restore();
}

function drawHandLandmarks(landmarks) {
  const w = canvasElement.clientWidth;
  const h = canvasElement.clientHeight;
  const mirrored = landmarks.map((point) => ({ x: 1 - point.x, y: point.y, z: point.z }));
  window.drawConnectors(canvasCtx, mirrored, HAND_CONNECTIONS, { color: "#38d5ff", lineWidth: 3 });
  window.drawLandmarks(canvasCtx, mirrored, { color: "#ffffff", lineWidth: 1, radius: 4 });
}

function applyBlur() {
  const w = canvasElement.clientWidth;
  const h = canvasElement.clientHeight;
  canvasCtx.save();
  canvasCtx.globalAlpha = 0.72;
  canvasCtx.filter = "blur(12px) saturate(1.2)";
  canvasCtx.drawImage(canvasElement, 0, 0, w, h);
  canvasCtx.restore();
}

function applyEdgeEffect() {
  const w = canvasElement.width;
  const h = canvasElement.height;
  const image = canvasCtx.getImageData(0, 0, w, h);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
    const edge = avg > 120 ? 255 : 24;
    data[i] = Math.min(255, edge * 0.25);
    data[i + 1] = Math.min(255, edge * 1.1);
    data[i + 2] = Math.min(255, edge * 0.55);
  }
  canvasCtx.putImageData(image, 0, 0);
}

function applyFistEffect() {
  const w = canvasElement.clientWidth;
  const h = canvasElement.clientHeight;
  canvasCtx.fillStyle = "rgba(255, 0, 40, 0.34)";
  canvasCtx.fillRect(0, 0, w, h);
  canvasCtx.fillStyle = "rgba(0, 0, 0, 0.22)";
  canvasCtx.fillRect(0, 0, w, h);
}

function drawOverlayText() {
  const w = canvasElement.clientWidth;
  const h = canvasElement.clientHeight;
  let label = "NORMAL MODE";
  let color = "#d8d8d8";

  if (currentMode === MODES.V_SIGN) {
    label = "V SIGN DETECTED";
    color = "#38d5ff";
  } else if (currentMode === MODES.THUMBS_UP) {
    label = "THUMBS UP DETECTED";
    color = "#64ff9f";
  } else if (currentMode === MODES.FIST) {
    label = "FIST DETECTED";
    color = "#ff4e68";
  }

  modeLabel.textContent = label;
  canvasCtx.fillStyle = "rgba(0, 0, 0, 0.46)";
  canvasCtx.fillRect(0, 0, 360, 46);
  canvasCtx.font = "700 20px ui-sans-serif, system-ui";
  canvasCtx.fillStyle = color;
  canvasCtx.fillText(label, 14, 30);

  if (currentMode === MODES.V_SIGN) {
    const text = "Foto kita blur";
    const elapsed = (performance.now() - typewriterStart) / 90;
    const shown = text.slice(0, Math.max(1, Math.floor(elapsed) % (text.length + 1)));
    canvasCtx.font = "900 58px ui-sans-serif, system-ui";
    canvasCtx.textAlign = "center";
    canvasCtx.fillStyle = "#ffffff";
    canvasCtx.shadowColor = "rgba(56, 213, 255, 0.8)";
    canvasCtx.shadowBlur = 22;
    canvasCtx.fillText(shown, w / 2, h / 2);
    canvasCtx.textAlign = "left";
    canvasCtx.shadowBlur = 0;
  }

  if (currentMode === MODES.FIST) {
    canvasCtx.font = "900 52px ui-sans-serif, system-ui";
    canvasCtx.textAlign = "center";
    canvasCtx.fillStyle = "#ffffff";
    canvasCtx.fillText("HIDUP JOKOWI!!!", w / 2, h / 2);
    canvasCtx.textAlign = "left";
  }
}

function onResults(results) {
  drawBase(results);

  let detectedMode = MODES.NORMAL;
  if (results.multiHandLandmarks && results.multiHandLandmarks.length) {
    detectedMode = detectGesture(results.multiHandLandmarks[0]);
    if (detectedMode === MODES.NORMAL) drawHandLandmarks(results.multiHandLandmarks[0]);
  }

  setMode(detectedMode);

  if (currentMode === MODES.V_SIGN) applyBlur();
  if (currentMode === MODES.THUMBS_UP) applyEdgeEffect();
  if (currentMode === MODES.FIST) applyFistEffect();

  drawOverlayText();
}

async function startApp() {
  startButton.disabled = true;
  startButton.textContent = "Membuka kamera...";
  statusPill.textContent = "Loading model";
  await unlockAudio();
  resizeCanvas();

  hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
  });

  hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.7,
  });
  hands.onResults(onResults);

  camera = new Camera(videoElement, {
    onFrame: async () => {
      await hands.send({ image: videoElement });
    },
    width: 640,
    height: 480,
  });

  try {
    await camera.start();
    startPanel.classList.add("is-hidden");
    statusPill.textContent = "Camera running";
  } catch (error) {
    startButton.disabled = false;
    startButton.textContent = "Coba Lagi";
    statusPill.textContent = "Camera blocked";
    startPanel.querySelector("p").textContent = "Kamera gagal dibuka. Izinkan camera permission dan pastikan halaman dibuka via HTTPS atau localhost.";
  }
}

window.addEventListener("resize", resizeCanvas);
startButton.addEventListener("click", startApp);
resizeCanvas();
