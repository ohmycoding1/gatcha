// Webcam hand control -> window.HandInput bridge, using MediaPipe Hand Landmarker.
// The game (Game.js) reads window.HandInput each frame:
//   { x: 0..1 (claw target across game width) | null, pinch: bool, active: bool }
import {
	HandLandmarker,
	FilesetResolver
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";

const TASKS_VERSION = "0.10.18";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VERSION}/wasm`;
const MODEL_URL =
	"https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// Tunables -----------------------------------------------------------------
const EMA = 0.4;        // position smoothing (0..1, higher = snappier)
const PINCH_ON = 0.45;  // enter pinch when dist(thumb,index)/handSize < this
const PINCH_OFF = 0.65; // exit pinch above this (hysteresis to avoid flicker)

// Shared input bridge ------------------------------------------------------
// x: 0..1 across width (mirrored), y: 0..1 top->bottom,
// near: 0..1 hand distance to camera (1 = hand close), pinch, active
window.HandInput = { x: null, y: null, near: null, pinch: false, active: false };

const video = document.getElementById("cam-video");
const overlay = document.getElementById("cam-overlay");
const octx = overlay ? overlay.getContext("2d") : null;
const statusEl = document.getElementById("cam-status");
const startBtn = document.getElementById("cam-start");

let handLandmarker = null;
let running = false;
let smoothX = null;
let smoothY = null;
let smoothNear = null;
let sizeLo = null, sizeHi = null; // adaptive palm-size range -> hand distance
let pinched = false;
let lastVideoTime = -1;

function setStatus(msg) {
	if (statusEl) statusEl.textContent = msg;
}

function dist(a, b) {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

async function createLandmarker(vision, delegate) {
	return HandLandmarker.createFromOptions(vision, {
		baseOptions: { modelAssetPath: MODEL_URL, delegate },
		runningMode: "VIDEO",
		numHands: 1
	});
}

async function initLandmarker() {
	setStatus("AI 모델 로딩 중…");
	const vision = await FilesetResolver.forVisionTasks(WASM_URL);
	try {
		handLandmarker = await createLandmarker(vision, "GPU");
	} catch (e) {
		console.warn("GPU delegate failed, falling back to CPU", e);
		handLandmarker = await createLandmarker(vision, "CPU");
	}
}

async function startCamera() {
	if (startBtn) startBtn.disabled = true;
	try {
		if (!handLandmarker) await initLandmarker();
		setStatus("카메라 권한을 허용해 주세요…");
		const stream = await navigator.mediaDevices.getUserMedia({
			video: { width: 640, height: 480, facingMode: "user" },
			audio: false
		});
		video.srcObject = stream;
		await video.play();
		running = true;
		if (startBtn) startBtn.style.display = "none";
		setStatus("손을 카메라에 보여주세요 ✋");
		requestAnimationFrame(loop);
	} catch (e) {
		console.error("startCamera failed:", e);
		setStatus("카메라를 쓸 수 없어요 — 마우스로 플레이하세요 (" + e.name + ")");
		if (startBtn) startBtn.disabled = false;
	}
}

function loop() {
	if (!running) return;
	if (overlay && video.videoWidth && overlay.width !== video.videoWidth) {
		overlay.width = video.videoWidth;
		overlay.height = video.videoHeight;
	}
	if (handLandmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
		lastVideoTime = video.currentTime;
		let res = null;
		try {
			res = handLandmarker.detectForVideo(video, performance.now());
		} catch (e) {
			console.warn("detect error", e);
		}
		processResult(res);
	}
	requestAnimationFrame(loop);
}

function processResult(res) {
	if (octx) octx.clearRect(0, 0, overlay.width, overlay.height);

	const hands = res && res.landmarks ? res.landmarks : [];
	if (hands.length === 0) {
		window.HandInput.active = false;
		window.HandInput.pinch = false;
		smoothX = null;
		smoothY = null;
		smoothNear = null;
		setStatus("손이 안 보여요 — 카메라 앞에 손을 들어주세요 🖐");
		return;
	}

	const lm = hands[0];
	// Anchor on the middle-finger MCP (landmark 9): stable hand centre.
	// Camera frame is un-mirrored; flip X so moving your hand right moves the claw right.
	// Y is not mirrored (the selfie flip is horizontal only): 0 = top of frame, 1 = bottom.
	const mirroredX = 1 - lm[9].x;
	const rawY = lm[9].y;
	smoothX = smoothX === null ? mirroredX : smoothX + (mirroredX - smoothX) * EMA;
	smoothY = smoothY === null ? rawY : smoothY + (rawY - smoothY) * EMA;

	// hand distance to camera, from palm width (index MCP 5 <-> pinky MCP 17).
	// closer hand = larger palm. self-calibrating range so it adapts to the user.
	const palm = dist(lm[5], lm[17]);
	if (sizeLo === null) { sizeLo = sizeHi = palm; }
	sizeLo = Math.min(palm, sizeLo + (sizeHi - sizeLo) * 0.0015); // creep/contract slowly
	sizeHi = Math.max(palm, sizeHi - (sizeHi - sizeLo) * 0.0015);
	const span = Math.max(0.03, sizeHi - sizeLo);
	let nearRaw = (palm - sizeLo) / span;
	nearRaw = nearRaw < 0 ? 0 : nearRaw > 1 ? 1 : nearRaw;
	smoothNear = smoothNear === null ? nearRaw : smoothNear + (nearRaw - smoothNear) * EMA;

	// Pinch: thumb tip (4) to index tip (8), normalised by hand size (wrist 0 -> MCP 9).
	const handScale = dist(lm[0], lm[9]) || 0.0001;
	const pinchRatio = dist(lm[4], lm[8]) / handScale;
	if (!pinched && pinchRatio < PINCH_ON) pinched = true;
	else if (pinched && pinchRatio > PINCH_OFF) pinched = false;

	window.HandInput.active = true;
	window.HandInput.x = smoothX;
	window.HandInput.y = smoothY;
	window.HandInput.near = smoothNear;
	window.HandInput.pinch = pinched;

	drawHand(lm, pinched);
	setStatus(pinched ? "집게 발사! 🤏" : "손 추적 중 ✋  (엄지+검지로 집기)");
}

const CONNECTIONS = [
	[0,1],[1,2],[2,3],[3,4],
	[0,5],[5,6],[6,7],[7,8],
	[5,9],[9,10],[10,11],[11,12],
	[9,13],[13,14],[14,15],[15,16],
	[13,17],[17,18],[18,19],[19,20],
	[0,17]
];

function drawHand(lm, isPinch) {
	if (!octx) return;
	const W = overlay.width, H = overlay.height;
	octx.lineWidth = 3;
	octx.strokeStyle = "rgba(255,255,255,0.55)";
	for (const [a, b] of CONNECTIONS) {
		octx.beginPath();
		octx.moveTo(lm[a].x * W, lm[a].y * H);
		octx.lineTo(lm[b].x * W, lm[b].y * H);
		octx.stroke();
	}
	octx.fillStyle = isPinch ? "#ff3b3b" : "#28e0a0";
	for (const p of lm) {
		octx.beginPath();
		octx.arc(p.x * W, p.y * H, 4, 0, Math.PI * 2);
		octx.fill();
	}
	// highlight the pinch line (thumb tip <-> index tip)
	octx.strokeStyle = isPinch ? "#ff3b3b" : "#ffd23f";
	octx.lineWidth = 4;
	octx.beginPath();
	octx.moveTo(lm[4].x * W, lm[4].y * H);
	octx.lineTo(lm[8].x * W, lm[8].y * H);
	octx.stroke();
}

if (startBtn) {
	startBtn.addEventListener("click", startCamera);
} else {
	console.warn("HandControl: #cam-start button not found");
}
