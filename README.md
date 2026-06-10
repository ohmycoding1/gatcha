# ✋ 웹캠 인형뽑기 (Webcam Claw Machine)

웹캠으로 손을 움직여 집게를 조종하고, **엄지+검지를 오므려(핀치 🤏)** 인형을 뽑는 브라우저 게임.
손 추적은 브라우저 안에서 100% 로컬로 동작합니다(영상이 서버로 전송되지 않음).

두 가지 버전이 있습니다:

| 버전 | 진입 | 엔진 |
|------|------|------|
| **3D (기본)** | `index.html` | Three.js + cannon-es 물리 |
| 2D (보존본) | `claw2d.html` | Phaser 2.6.2 (P2 물리) |

## 빠른 시작

웹캠은 보안 컨텍스트(`localhost` 또는 `https`)에서만 동작하므로 정적 서버로 띄워야 합니다.

```bash
cd /Users/go/develop/gatcha
python3 -m http.server 8123      # 또는: npx serve -l 8123
```

브라우저에서 <http://localhost:8123> 접속 → **"📷 웹캠으로 조작 시작"** 클릭 → 카메라 권한 허용.
(2D 버전은 <http://localhost:8123/claw2d.html>)

## 조작 (3D)

| 동작 | 입력 |
|------|------|
| 집게 좌우 | 손을 좌우로 |
| 집게 앞뒤(깊이) | 손을 카메라 쪽으로 **가까이(→ 안쪽) / 멀리(→ 앞쪽)** |
| 내려서 잡기 | 엄지+검지 오므리기 (🤏) |
| (폴백) 이동 | 마우스 이동 (상하 = 앞뒤) |
| (폴백) 잡기 | 마우스 클릭 |

집게가 인형을 잡으면 자동으로 들어 올려 우측 앞 **배출구**로 옮긴 뒤 떨어뜨립니다 → 점수 +1,
뽑은 인형은 좌측 **바구니**에 차곡차곡 쌓입니다. 단, 잘 잡아도 이동 중 `SLIP_CHANCE` 확률로 툭 떨어집니다(인형뽑기의 그 약오름).
> 웹캠이 없거나 권한을 거부해도 마우스로 그대로 플레이됩니다. 3D 깊이 조작은 손바닥 크기로 카메라와의 거리를 추정하며, 사람/거리에 맞춰 자동 보정됩니다.

## 기술 스택

- **3D 렌더**: [Three.js](https://threejs.org) `0.160.0` (ESM, CDN import map)
- **3D 물리**: [cannon-es](https://github.com/pmndrs/cannon-es) `0.20.0` — 인형 더미(dynamic body), 집게(kinematic body), 잡기 = `PointToPointConstraint`
- **손 추적**: [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) — HandLandmarker, 21개 관절 실시간 추론
- **입력 브리지**: `window.HandInput = { x, y, near, pinch, active }` 로 손 추적 → 게임 연결 (`near`=손-카메라 거리, 2D/3D 공용)

## 구조

```
index.html          3D 진입 (import map + HUD + 웹캠 패널)
src/claw3d.js       3D 게임 전체: 캐비닛/배출구, 인형, 집게, 물리, 상태머신
src/HandControl.js  웹캠 → MediaPipe → window.HandInput 브리지 (x/y/pinch)
css/three.css       3D 레이아웃 + 미러링 프리뷰

claw2d.html         2D 진입 (보존본)
src/Game.js         2D 클로 머신 (자유 위치 + 핀치 드롭)
src/Boot/Preloader/MainMenu.js, lib/phaser.js, assets/   2D 전용
css/stylesheet.css  2D 레이아웃
```

3D 상태머신 (`src/claw3d.js`): `idle`(손 따라 이동) → `descend`(핀치 시 하강) → `grab`(집게 닫고 가장 가까운 인형 잡기 시도) → `lift` → `carry`(배출구로) → `release`(떨어뜨려 득점) → `idle`.

## 튜닝

`src/claw3d.js` 상단 상수:
- `SUCCESS_PROB` 잡기 성공 확률 (0.85, 실력 기반)
- `SLIP_CHANCE` 잘 잡아도 이동 중 떨어질 확률 (현재 0.6)
- `GRAB_RADIUS` 잡기 인정 반경, `NUM_DOLLS` 시작 인형 수(현재 30), `MAX_WON` 바구니 보관 한도, 캐비닛 `W/D/H` 등
- 캐릭터: 저폴리 동물 + 왕눈깔(googly eyes) — 현재 🦆오리 🐱고양이 🐸개구리 🐷돼지 🐙문어 🐧펭귄.
  `BUILDERS` 배열에 `buildXxx(r)` 함수를 추가하면 새 동물이 랜덤 등장. 물리는 구(球) body라 비주얼만 바꾸면 됨

`src/HandControl.js` 상단:
- `EMA` 위치 스무딩, `PINCH_ON`/`PINCH_OFF` 핀치 감도(히스테리시스)

## 배포 메모

- `getUserMedia`는 **HTTPS 또는 localhost** 에서만 동작 → 배포 시 HTTPS 필요.
- Three.js / cannon-es / MediaPipe 를 CDN(jsdelivr, googleapis)에서 로드 → **인터넷 연결 필요**.
  완전 오프라인이 필요하면 라이브러리/모델을 로컬에 vendoring 하세요.

## 크레딧 / 라이선스

- 2D 베이스 게임: **HexPang/Crane-Machine-Game** (MIT) — 원본 라이선스 전문은 `LICENSE.hexpang`
- Three.js (MIT), cannon-es (MIT), MediaPipe (Apache-2.0)

## 다음 단계 — 병맛 모드 (선택)

지금은 "정직 모드"입니다. 조사했던 병맛 아이디어를 토글로 얹을 수 있어요:
- **조작 폭로 모드**: `SUCCESS_PROB`/`SLIP_PER_SEC` 를 화면 슬라이더로 노출 + "당첨까지 N판" 카운터
- **경품 도망**: 집게가 다가오면 인형이 통통 도망 (cannon impulse)
- **저승사자 모드**: 집게가 뽑는 게 인형이 아니라… (Death claw 밈)
```
