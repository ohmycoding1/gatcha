// 3D Webcam Claw Machine — Three.js (render) + cannon-es (physics).
// Reads the shared window.HandInput bridge produced by HandControl.js:
//   x: 0..1 left->right (claw X), y: 0..1 top->bottom (claw Z / depth), pinch, active
import * as THREE from "three";
import * as CANNON from "cannon-es";

// ---- Cabinet / tuning ----------------------------------------------------
const W = 11, D = 11, H = 13;          // interior width / depth / height
const HALF_W = W / 2, HALF_D = D / 2;
const HOLE = 3.2;                       // prize chute size (front-right corner)
const FLOOR_T = 0.5;

const CLAW_RANGE_X = HALF_W - 1.3;
const CLAW_RANGE_Z = HALF_D - 1.3;
const IDLE_Y = H - 2.5;
const GRAB_Y = 1.6;
const DESCEND_SPEED = 13;
const LIFT_SPEED = 10;
const CARRY_SPEED = 9;
const FOLLOW_LERP = 0.18;
const GRAB_RADIUS = 1.5;
const SUCCESS_PROB = 0.85;              // chance the talons actually grip a doll
const SLIP_CHANCE = 0.6;               // chance a gripped doll slips out mid-travel (the classic tease)
const NUM_DOLLS = 30;
const CHUTE = new THREE.Vector3(HALF_W - HOLE / 2, IDLE_Y, HALF_D - HOLE / 2);

// "내가 뽑은 인형" basket — won dolls pile up here
const BASKET = new THREE.Vector3(-8.2, -0.3, 4.0);
const BASKET_R = 2.6;   // half-size of the basket footprint
const MAX_WON = 30;     // cap so physics stays light

const PLUSH_COLORS = [0xff5d8f, 0xffd23f, 0x4be39b, 0x5b9cff, 0xc77dff, 0xff8c42, 0x46d6d6, 0xff6b6b];

// ---- Three.js setup ------------------------------------------------------
const sceneEl = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
sceneEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e1014);

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0.5, 12.5, 16.5);
camera.lookAt(0, 4, 0.5);

scene.add(new THREE.HemisphereLight(0xffffff, 0x44424a, 0.85));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(8, 20, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 60;
sun.shadow.camera.left = -14;
sun.shadow.camera.right = 14;
sun.shadow.camera.top = 14;
sun.shadow.camera.bottom = -14;
scene.add(sun);
const fill = new THREE.PointLight(0x88aaff, 0.5, 60);
fill.position.set(-8, 8, 10);
scene.add(fill);

// ---- Physics setup -------------------------------------------------------
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -32, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.defaultContactMaterial.friction = 0.4;
world.defaultContactMaterial.restitution = 0.05;

const matStatic = new CANNON.Material("static");
const matDoll = new CANNON.Material("doll");
const matClaw = new CANNON.Material("claw");
world.addContactMaterial(new CANNON.ContactMaterial(matStatic, matDoll, { friction: 0.5, restitution: 0.04 }));
world.addContactMaterial(new CANNON.ContactMaterial(matDoll, matDoll, { friction: 0.35, restitution: 0.05 }));
world.addContactMaterial(new CANNON.ContactMaterial(matClaw, matDoll, { friction: 0.9, restitution: 0.0 }));

// ---- Cabinet -------------------------------------------------------------
function addStaticBox(cx, cy, cz, hx, hy, hz) {
	const body = new CANNON.Body({ mass: 0, material: matStatic });
	body.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
	body.position.set(cx, cy, cz);
	world.addBody(body);
	return body;
}

const baseMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.85 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0x3a4150, roughness: 0.7 });

// floor in two pieces leaving the front-right corner open as the chute hole
// piece A: full width, z from -HALF_D .. HALF_D-HOLE
const aLenZ = D - HOLE, aCenterZ = -HOLE / 2;
const floorA = new THREE.Mesh(new THREE.BoxGeometry(W, FLOOR_T, aLenZ), floorMat);
floorA.position.set(0, -FLOOR_T / 2, aCenterZ);
floorA.receiveShadow = true; scene.add(floorA);
addStaticBox(0, -FLOOR_T / 2, aCenterZ, W / 2, FLOOR_T / 2, aLenZ / 2);
// piece B: z from HALF_D-HOLE .. HALF_D, x from -HALF_W .. HALF_W-HOLE
const bLenX = W - HOLE, bCenterX = -HOLE / 2, bCenterZ = HALF_D - HOLE / 2;
const floorB = new THREE.Mesh(new THREE.BoxGeometry(bLenX, FLOOR_T, HOLE), floorMat);
floorB.position.set(bCenterX, -FLOOR_T / 2, bCenterZ);
floorB.receiveShadow = true; scene.add(floorB);
addStaticBox(bCenterX, -FLOOR_T / 2, bCenterZ, bLenX / 2, FLOOR_T / 2, HOLE / 2);

// dark pit + glowing rim around the chute
const pit = new THREE.Mesh(new THREE.BoxGeometry(HOLE, 0.1, HOLE),
	new THREE.MeshBasicMaterial({ color: 0x05070a }));
pit.position.set(CHUTE.x, -2.6, CHUTE.z); scene.add(pit);
const rimMat = new THREE.MeshStandardMaterial({ color: 0x4be39b, emissive: 0x1f7a55, emissiveIntensity: 0.8, roughness: 0.4 });
const rim = new THREE.Mesh(new THREE.TorusGeometry(HOLE * 0.62, 0.12, 12, 32), rimMat);
rim.rotation.x = Math.PI / 2;
rim.position.set(CHUTE.x, 0.06, CHUTE.z); scene.add(rim);

// low lips on the two interior edges of the chute: dolls can't roll in at floor
// level, but a claw-delivered doll drops from above and clears them.
const lipMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.7 });
const LIP_H = 1.2, LIP_T = 0.18;
const lipX = HALF_W - HOLE, lipZ = HALF_D - HOLE;
const lip1 = new THREE.Mesh(new THREE.BoxGeometry(LIP_T, LIP_H, HOLE), lipMat);
lip1.position.set(lipX, LIP_H / 2, HALF_D - HOLE / 2); lip1.castShadow = true; scene.add(lip1);
addStaticBox(lipX, LIP_H / 2, HALF_D - HOLE / 2, LIP_T / 2, LIP_H / 2, HOLE / 2);
const lip2 = new THREE.Mesh(new THREE.BoxGeometry(HOLE, LIP_H, LIP_T), lipMat);
lip2.position.set(HALF_W - HOLE / 2, LIP_H / 2, lipZ); lip2.castShadow = true; scene.add(lip2);
addStaticBox(HALF_W - HOLE / 2, LIP_H / 2, lipZ, HOLE / 2, LIP_H / 2, LIP_T / 2);

// base platform under everything
const base = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, 1.4, D + 1.2), baseMat);
base.position.set(0, -FLOOR_T - 0.7, 0); base.receiveShadow = true; scene.add(base);

// ---- "내가 뽑은 인형" basket: 뽑은 인형이 여기에 쌓입니다 -----------------
const basketMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 });
const BR = BASKET_R, BWALL = 2.8;
const mkBasketWall = (ox, oy, oz, sx, sy, sz) => {
	const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), basketMat);
	m.position.set(BASKET.x + ox, BASKET.y + oy, BASKET.z + oz);
	m.castShadow = true; m.receiveShadow = true; scene.add(m);
	addStaticBox(BASKET.x + ox, BASKET.y + oy, BASKET.z + oz, sx / 2, sy / 2, sz / 2);
};
mkBasketWall(0, 0, 0, BR * 2, 0.3, BR * 2);          // floor
mkBasketWall(-BR, BWALL / 2, 0, 0.3, BWALL, BR * 2); // left
mkBasketWall(BR, BWALL / 2, 0, 0.3, BWALL, BR * 2);  // right
mkBasketWall(0, BWALL / 2, -BR, BR * 2, BWALL, 0.3); // back
mkBasketWall(0, BWALL / 2, BR, BR * 2, BWALL, 0.3);  // front
const won = []; // delivered dolls living in the basket

// glass walls (visual transparent) + physics
const glassMat = new THREE.MeshPhysicalMaterial({
	color: 0x9fd0e6, transparent: true, opacity: 0.10, roughness: 0.05,
	metalness: 0, transmission: 0.6, side: THREE.DoubleSide
});
const frontGlass = glassMat.clone(); frontGlass.opacity = 0.045;
function addWall(mat, cx, cy, cz, sx, sy, sz) {
	const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
	m.position.set(cx, cy, cz); scene.add(m);
}
const WT = 0.18;
addWall(glassMat, -HALF_W, H / 2, 0, WT, H, D);              // left
addWall(glassMat, HALF_W, H / 2, 0, WT, H, D);               // right
addWall(glassMat, 0, H / 2, -HALF_D, W, H, WT);             // back
addWall(frontGlass, 0, H / 2, HALF_D, W, H, WT);            // front (clearest)
// physics walls (slightly inside so dolls stay contained)
addStaticBox(-HALF_W, H / 2, 0, WT, H / 2, D / 2);
addStaticBox(HALF_W, H / 2, 0, WT, H / 2, D / 2);
addStaticBox(0, H / 2, -HALF_D, W / 2, H / 2, WT);
addStaticBox(0, H / 2, HALF_D, W / 2, H / 2, WT);

// top frame + gantry rail
const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.6, metalness: 0.3 });
const topCap = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.6, D + 0.6), frameMat);
topCap.position.set(0, H + 0.3, 0); topCap.castShadow = true; scene.add(topCap);

// ---- Claw ----------------------------------------------------------------
const clawGroup = new THREE.Group();      // hub position is the "claw position"
scene.add(clawGroup);
const metalMat = new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.3, metalness: 0.85 });

const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.5, 16), metalMat);
hub.castShadow = true; clawGroup.add(hub);
const topKnob = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), metalMat);
topKnob.position.y = 0.45; clawGroup.add(topKnob);
const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 16), metalMat);
collar.position.y = -0.18; collar.castShadow = true; clawGroup.add(collar);

// thin curved talon fingers (real claw shape) — a tube swept along a hooked curve
const fingerCurve = new THREE.CatmullRomCurve3([
	new THREE.Vector3(0,  0.00, 0.08),
	new THREE.Vector3(0, -0.70, 0.40),
	new THREE.Vector3(0, -1.50, 0.46),
	new THREE.Vector3(0, -2.05, 0.30),
	new THREE.Vector3(0, -2.38, 0.03)
]);
const fingerGeo = new THREE.TubeGeometry(fingerCurve, 28, 0.075, 8, false);
const tipGeo = new THREE.SphereGeometry(0.10, 10, 8);

const PRONG_L = 2.4;
const prongPivots = [];
for (let i = 0; i < 3; i++) {
	const holder = new THREE.Group();
	holder.rotation.y = (i * 2 * Math.PI) / 3;
	const pivot = new THREE.Group();
	pivot.position.y = -0.26;
	const finger = new THREE.Mesh(fingerGeo, metalMat);
	finger.castShadow = true; pivot.add(finger);
	const tip = new THREE.Mesh(tipGeo, metalMat);
	tip.position.set(0, -2.38, 0.03); tip.castShadow = true; pivot.add(tip);
	holder.add(pivot); clawGroup.add(holder);
	prongPivots.push(pivot);
}

// cable from top of cabinet down to the hub
const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 8),
	new THREE.MeshStandardMaterial({ color: 0x888d96, roughness: 0.5, metalness: 0.6 }));
scene.add(cable);

// claw physics body (kinematic) — plows into the pile
const clawBody = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, material: matClaw });
clawBody.addShape(new CANNON.Sphere(0.7));
world.addBody(clawBody);

let clawPos = new THREE.Vector3(0, IDLE_Y, 0);
let targetXZ = new THREE.Vector2(0, 0);
let grip = 0; // 0 = open, 1 = closed

function setGripVisual(g) {
	// open (g=0) splays talons out; closed (g=1) curls tips inward to grip
	const tilt = THREE.MathUtils.lerp(-0.32, 0.28, g);
	for (const p of prongPivots) p.rotation.x = tilt;
}

// ---- Plushies ------------------------------------------------------------
const dolls = []; // { mesh, body, radius }

// ---- Cute (and dumb) low-poly characters --------------------------------
function mat(color, rough = 0.85) { return new THREE.MeshStandardMaterial({ color, roughness: rough }); }
function ball(r, m, sx = 1, sy = 1, sz = 1) {
	const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), m);
	mesh.scale.set(sx, sy, sz);
	mesh.castShadow = true; mesh.receiveShadow = true;
	return mesh;
}
function cone(rBase, h, m) { const c = new THREE.Mesh(new THREE.ConeGeometry(rBase, h, 12), m); c.castShadow = true; return c; }
const EYE_WHITE = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
const EYE_BLACK = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.2 });

// big derpy googly eyes; pupils randomly offset => cross-eyed
function googlyEyes(group, r, opts = {}) {
	const er = (opts.size || 0.26) * r, sep = (opts.sep || 0.42) * r;
	const ey = (opts.y || 0.25) * r, ez = (opts.z || 0.9) * r;
	for (const sx of [-1, 1]) {
		const eye = new THREE.Group();
		eye.add(new THREE.Mesh(new THREE.SphereGeometry(er, 14, 12), EYE_WHITE));
		const pupil = new THREE.Mesh(new THREE.SphereGeometry(er * 0.55, 12, 10), EYE_BLACK);
		pupil.position.set((Math.random() * 0.5 - 0.25) * er, (Math.random() * 0.4 - 0.1) * er, er * 0.72);
		eye.add(pupil);
		eye.position.set(sx * sep, ey, ez);
		group.add(eye);
	}
}

function buildDuck(r) {
	const g = new THREE.Group();
	const body = mat(0xffe14d);
	g.add(ball(r * 0.95, body, 1, 0.82, 1.12));
	const head = ball(r * 0.58, body); head.position.set(0, r * 0.6, r * 0.42); g.add(head);
	const bill = new THREE.Mesh(new THREE.BoxGeometry(r * 0.55, r * 0.16, r * 0.5), mat(0xff9f1c, 0.6));
	bill.position.set(0, r * 0.5, r * 1.02); bill.castShadow = true; g.add(bill);
	for (const sx of [-1, 1]) { const w = ball(r * 0.4, body, 0.35, 0.8, 1.0); w.position.set(sx * r * 0.85, r * 0.05, 0); g.add(w); }
	const tail = cone(r * 0.3, r * 0.5, body); tail.position.set(0, r * 0.25, -r * 0.95); tail.rotation.x = -Math.PI * 0.6; g.add(tail);
	googlyEyes(g, r, { size: 0.22, sep: 0.3, y: 0.78, z: 0.78 });
	return g;
}
function buildCat(r) {
	const g = new THREE.Group();
	const body = mat([0x9aa0a6, 0xff9f5a, 0x4a4a4a, 0xf2e8d5][(Math.random() * 4) | 0]);
	g.add(ball(r * 0.92, body, 1, 0.95, 1.05));
	const head = ball(r * 0.66, body); head.position.set(0, r * 0.62, r * 0.18); g.add(head);
	for (const sx of [-1, 1]) { const e = cone(r * 0.26, r * 0.5, body); e.position.set(sx * r * 0.42, r * 1.05, r * 0.18); g.add(e); }
	const nose = new THREE.Mesh(new THREE.SphereGeometry(r * 0.1, 10, 8), mat(0xff6f91, 0.5));
	nose.position.set(0, r * 0.5, r * 0.82); g.add(nose);
	const tail = new THREE.Mesh(new THREE.TorusGeometry(r * 0.45, r * 0.1, 8, 16, Math.PI * 1.2), body);
	tail.position.set(r * 0.2, r * 0.15, -r * 0.85); tail.rotation.set(Math.PI / 2, 0, 0.6); tail.castShadow = true; g.add(tail);
	googlyEyes(g, r, { size: 0.2, sep: 0.3, y: 0.66, z: 0.74 });
	return g;
}
function buildFrog(r) {
	const g = new THREE.Group();
	const body = mat(0x66cc55);
	g.add(ball(r * 0.98, body, 1.12, 0.78, 1.0));
	for (const sx of [-1, 1]) {
		const stalk = new THREE.Group();
		stalk.add(new THREE.Mesh(new THREE.SphereGeometry(r * 0.34, 14, 12), EYE_WHITE));
		const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.16, 12, 10), EYE_BLACK); pupil.position.set(0, r * 0.04, r * 0.28);
		stalk.add(pupil); stalk.position.set(sx * r * 0.42, r * 0.72, r * 0.15); g.add(stalk);
	}
	const mouth = new THREE.Mesh(new THREE.TorusGeometry(r * 0.45, r * 0.06, 8, 20, Math.PI), EYE_BLACK);
	mouth.position.set(0, r * 0.02, r * 0.78); mouth.rotation.set(0, 0, Math.PI); g.add(mouth);
	for (const sx of [-1, 1]) { const f = ball(r * 0.28, body, 1.2, 0.5, 1.0); f.position.set(sx * r * 0.7, -r * 0.7, r * 0.5); g.add(f); }
	return g;
}
function buildPig(r) {
	const g = new THREE.Group();
	const body = mat(0xff9ec4);
	g.add(ball(r * 0.95, body, 1.05, 0.95, 1.05));
	const snout = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.28, r * 0.3, r * 0.22, 16), mat(0xff7faa, 0.6));
	snout.rotation.x = Math.PI / 2; snout.position.set(0, r * 0.05, r * 0.95); snout.castShadow = true; g.add(snout);
	for (const sx of [-1, 1]) { const n = new THREE.Mesh(new THREE.SphereGeometry(r * 0.05, 8, 6), EYE_BLACK); n.position.set(sx * r * 0.1, r * 0.05, r * 1.06); g.add(n); }
	for (const sx of [-1, 1]) { const e = cone(r * 0.24, r * 0.34, body); e.position.set(sx * r * 0.45, r * 0.75, r * 0.3); e.rotation.set(0.5, 0, sx * 0.2); g.add(e); }
	const tail = new THREE.Mesh(new THREE.TorusGeometry(r * 0.18, r * 0.05, 8, 16), body);
	tail.position.set(0, r * 0.2, -r * 0.95); tail.castShadow = true; g.add(tail);
	googlyEyes(g, r, { size: 0.2, sep: 0.34, y: 0.4, z: 0.86 });
	return g;
}
function buildOctopus(r) {
	const g = new THREE.Group();
	const body = mat([0xb15dff, 0xff6b9d, 0x5bd1ff][(Math.random() * 3) | 0]);
	const head = ball(r * 1.0, body, 1, 1.05, 1); head.position.y = r * 0.25; g.add(head);
	const n = 7;
	for (let i = 0; i < n; i++) {
		const a = (i / n) * Math.PI * 2;
		const t = cone(r * 0.16, r * 0.7, body);
		t.position.set(Math.cos(a) * r * 0.6, -r * 0.55, Math.sin(a) * r * 0.6); t.rotation.x = Math.PI; g.add(t);
	}
	googlyEyes(g, r, { size: 0.3, sep: 0.4, y: 0.5, z: 0.78 });
	return g;
}
function buildPenguin(r) {
	const g = new THREE.Group();
	const blk = mat(0x2b2f36);
	g.add(ball(r * 0.92, blk, 0.95, 1.1, 0.95));
	const belly = ball(r * 0.7, mat(0xf4f4f0), 0.8, 1.0, 0.5); belly.position.set(0, -r * 0.05, r * 0.55); g.add(belly);
	const head = ball(r * 0.6, blk); head.position.set(0, r * 0.7, r * 0.05); g.add(head);
	const beak = cone(r * 0.18, r * 0.35, mat(0xff9f1c, 0.6)); beak.position.set(0, r * 0.62, r * 0.6); beak.rotation.x = Math.PI / 2; g.add(beak);
	for (const sx of [-1, 1]) { const fl = ball(r * 0.45, blk, 0.3, 0.9, 0.7); fl.position.set(sx * r * 0.85, 0, r * 0.1); g.add(fl); }
	googlyEyes(g, r, { size: 0.18, sep: 0.26, y: 0.8, z: 0.55 });
	return g;
}
const BUILDERS = [buildDuck, buildCat, buildFrog, buildPig, buildOctopus, buildPenguin];

function makePlushie() {
	const r = 0.72 + Math.random() * 0.26;
	const group = BUILDERS[(Math.random() * BUILDERS.length) | 0](r);
	group.rotation.y = (Math.random() - 0.5) * 0.7; // slightly off so they look dumb
	scene.add(group);
	const body = new CANNON.Body({
		mass: 1.1, material: matDoll,
		shape: new CANNON.Sphere(r),
		linearDamping: 0.25, angularDamping: 0.4,
		allowSleep: true, sleepSpeedLimit: 0.4, sleepTimeLimit: 0.6
	});
	world.addBody(body);
	return { mesh: group, body, radius: r };
}

function spawnDoll(initial) {
	const d = makePlushie();
	const x = -3.8 + Math.random() * 4.8; // [-3.8, 1.0] — well clear of the front-right hole
	const z = -3.8 + Math.random() * 4.8;
	const y = initial ? 1 + Math.random() * 11 : H - 2;
	d.body.position.set(x, y, z);
	dolls.push(d);
	return d;
}
for (let i = 0; i < NUM_DOLLS; i++) spawnDoll(true);

function removeDoll(d) {
	world.removeBody(d.body);
	scene.remove(d.mesh);
	const i = dolls.indexOf(d);
	if (i >= 0) dolls.splice(i, 1);
}

// ---- Game state ----------------------------------------------------------
let state = "idle"; // idle | descend | grab | lift | carry | release
let score = 0; // dolls caught
let held = null, holdConstraint = null, slipTimer = 0;
let pinchPrev = false, releaseTimer = 0, settleGrace = 3.0;

const caughtEl = document.getElementById("caught");
const toastEl = document.getElementById("toast");
let toastUntil = 0;
function toast(msg) { toastEl.textContent = msg; toastUntil = performance.now() + 1600; }
function updateHUD() {
	caughtEl.textContent = score;
	if (performance.now() > toastUntil) toastEl.textContent = "";
}

function startDrop() {
	if (state === "idle") {
		state = "descend";
	}
}

function attemptGrab() {
	// nearest doll within grab radius (XZ) of the claw
	let best = null, bestD = Infinity;
	for (const d of dolls) {
		const dx = d.body.position.x - clawPos.x;
		const dz = d.body.position.z - clawPos.z;
		const dist = Math.hypot(dx, dz);
		if (dist < GRAB_RADIUS && d.body.position.y < GRAB_Y + 1.6 && dist < bestD) {
			bestD = dist; best = d;
		}
	}
	if (best && Math.random() < SUCCESS_PROB) {
		held = best;
		best.body.wakeUp();
		best.body.collisionResponse = false; // ignore claw/others while gripped (no jitter)
		// anchor high up so the doll is pulled INTO the talons, not dangling below them.
		// clawBody centre sits 1.6 below the hub; anchor at +0.1 => ~1.5 below the hub.
		holdConstraint = new CANNON.PointToPointConstraint(
			clawBody, new CANNON.Vec3(0, 0.1, 0),
			best.body, new CANNON.Vec3(0, best.radius * 0.55, 0), 1e6
		);
		world.addConstraint(holdConstraint);
		// even a clean grab drops mid-travel with SLIP_CHANCE probability
		slipTimer = (Math.random() < SLIP_CHANCE) ? (0.4 + Math.random() * 0.8) : 0;
		toast("잡았다! 🎯");
	} else {
		toast(best ? "앗, 놓쳤다 😵" : "허공… 🤏");
	}
}

function releaseHeld() {
	if (holdConstraint) { world.removeConstraint(holdConstraint); holdConstraint = null; }
	held = null;
}

// ---- Input (hand bridge or mouse fallback) -------------------------------
let mouseN = null; // {x,y} normalized 0..1
window.addEventListener("pointermove", (e) => {
	mouseN = { x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight };
});
window.addEventListener("pointerdown", () => { startDrop(); });

function readInput() {
	const HI = window.HandInput;
	let nx = null, depth = 0.5, pinch = false; // depth: 0 = front(+Z, near player), 1 = back(-Z)
	if (HI && HI.active && HI.x !== null) {
		nx = HI.x;
		// hand close to camera (near=1) => claw reaches deeper into the machine (back)
		depth = (HI.near === null || HI.near === undefined) ? 0.5 : HI.near;
		pinch = HI.pinch;
	} else if (mouseN) {
		nx = mouseN.x;
		depth = 1 - mouseN.y; // mouse up => back
	}
	return { nx, depth, pinch };
}

// ---- Main loop -----------------------------------------------------------
const clock = new THREE.Clock();

function update(dt) {
	if (settleGrace > 0) settleGrace -= dt;
	const { nx, depth, pinch } = readInput();

	// target XZ from input while idle
	if (nx !== null) {
		targetXZ.x = THREE.MathUtils.clamp((nx * 2 - 1) * CLAW_RANGE_X, -CLAW_RANGE_X, CLAW_RANGE_X);
		// depth 0 => front (+Z, toward player), 1 => back (-Z, deep in machine)
		targetXZ.y = THREE.MathUtils.clamp(1 - 2 * depth, -1, 1) * CLAW_RANGE_Z;
	}

	// pinch rising-edge => drop
	const pinchNow = !!(window.HandInput && window.HandInput.active && pinch);
	if (pinchNow && !pinchPrev) startDrop();
	pinchPrev = pinchNow;

	// state machine
	if (state === "idle") {
		clawPos.x += (targetXZ.x - clawPos.x) * FOLLOW_LERP;
		clawPos.z += (targetXZ.y - clawPos.z) * FOLLOW_LERP;
		clawPos.y = IDLE_Y;
		grip += (0 - grip) * 0.2;
	} else if (state === "descend") {
		grip += (0 - grip) * 0.2;
		clawPos.y -= DESCEND_SPEED * dt;
		if (clawPos.y <= GRAB_Y) { clawPos.y = GRAB_Y; state = "grab"; }
	} else if (state === "grab") {
		grip += (1 - grip) * 0.25;
		if (grip > 0.85) { attemptGrab(); state = "lift"; }
	} else if (state === "lift") {
		grip += (1 - grip) * 0.2;
		clawPos.y += LIFT_SPEED * dt;
		if (clawPos.y >= IDLE_Y) { clawPos.y = IDLE_Y; state = "carry"; }
	} else if (state === "carry") {
		const dx = CHUTE.x - clawPos.x, dz = CHUTE.z - clawPos.z;
		const dist = Math.hypot(dx, dz);
		const step = CARRY_SPEED * dt;
		if (dist <= step) { clawPos.x = CHUTE.x; clawPos.z = CHUTE.z; state = "release"; releaseTimer = 0.35; }
		else { clawPos.x += (dx / dist) * step; clawPos.z += (dz / dist) * step; }
	} else if (state === "release") {
		grip += (0 - grip) * 0.25;
		releaseTimer -= dt;
		if (releaseTimer <= 0) { releaseHeld(); state = "idle"; }
	}

	// scheduled slip: a gripped doll drops mid-travel (the classic claw-machine tease)
	if (held && slipTimer > 0 && (state === "lift" || state === "carry")) {
		slipTimer -= dt;
		if (slipTimer <= 0) { slipTimer = 0; releaseHeld(); toast("으악, 옮기다 놓쳤다! 💸"); }
	}

	setGripVisual(grip);

	// drive claw transforms + kinematic body
	clawGroup.position.copy(clawPos);
	clawBody.position.set(clawPos.x, clawPos.y - 1.6, clawPos.z);

	// step physics
	world.step(1 / 60, dt, 4);

	// sync dolls + score (fell through the chute -> y below floor)
	for (let i = dolls.length - 1; i >= 0; i--) {
		const d = dolls[i];
		d.mesh.position.copy(d.body.position);
		d.mesh.quaternion.copy(d.body.quaternion);
		if (d.body.position.y < -2.2) {
			if (d === held) releaseHeld();
			if (settleGrace > 0) {
				// initial settling: no freebie scoring — bounce it back into the bin
				d.body.collisionResponse = true;
				d.body.position.set(-3.8 + Math.random() * 4.8, H - 2, -3.8 + Math.random() * 4.8);
				d.body.velocity.set(0, 0, 0); d.body.angularVelocity.set(0, 0, 0); d.body.wakeUp();
				continue;
			}
			dolls.splice(i, 1);
			// teleport the won doll into the basket, where it piles up
			d.body.collisionResponse = true;
			d.body.position.set(BASKET.x + (Math.random() - 0.5) * 2.6, BASKET.y + 5 + Math.random() * 1.5, BASKET.z + (Math.random() - 0.5) * 2.6);
			d.body.velocity.set(0, 0, 0); d.body.angularVelocity.set(0, 0, 0); d.body.wakeUp();
			won.push(d);
			if (won.length > MAX_WON) { const old = won.shift(); world.removeBody(old.body); scene.remove(old.mesh); }
			score++;
			toast("🎉 인형 뽑았다! +1");
			spawnDoll(false);
		}
	}
	// keep won dolls (in the basket) rendered
	for (const d of won) {
		d.mesh.position.copy(d.body.position);
		d.mesh.quaternion.copy(d.body.quaternion);
	}

	// cable: connect cabinet top to hub
	const topY = H + 0.6;
	const len = Math.max(0.1, topY - (clawPos.y + 0.5));
	cable.position.set(clawPos.x, (topY + clawPos.y + 0.5) / 2, clawPos.z);
	cable.scale.y = len;

	// gentle rim glow pulse
	rim.material.emissiveIntensity = 0.6 + Math.sin(performance.now() * 0.004) * 0.25;
}

function animate() {
	const dt = Math.min(clock.getDelta(), 1 / 30);
	update(dt);
	updateHUD();
	renderer.render(scene, camera);
	requestAnimationFrame(animate);
}

window.addEventListener("resize", () => {
	camera.aspect = window.innerWidth / window.innerHeight;
	camera.updateProjectionMatrix();
	renderer.setSize(window.innerWidth, window.innerHeight);
});

setGripVisual(0);
clawGroup.position.copy(clawPos);
document.getElementById("loading").style.display = "none";
animate();

// debug / test hook
window.GAME = {
	info() {
		return {
			state, score, held: !!held, dolls: dolls.length, won: won.length, slipTimer: +slipTimer.toFixed(2),
			claw: { x: +clawPos.x.toFixed(2), y: +clawPos.y.toFixed(2), z: +clawPos.z.toFixed(2) }
		};
	},
	dollPositions() {
		return dolls.map(d => ({ x: +d.body.position.x.toFixed(2), y: +d.body.position.y.toFixed(2), z: +d.body.position.z.toFixed(2) }));
	},
	ranges: { X: CLAW_RANGE_X, Z: CLAW_RANGE_Z },
	drop: startDrop
};
