// =============================================================
// warp-field.js — 변형장: "사진의 각 지점이 얼마나, 어느 쪽으로 움직이는가"
// -------------------------------------------------------------
// ■ 그물(메시)
//   사진 위에 촘촘한 격자 그물을 깐다. 그물의 꼭짓점(정점)만 옮기면,
//   WebGL이 칸 안의 사진을 늘리거나 줄여서 자연스럽게 따라 그려 준다.
//
// ■ 손가락 움직임 나누기 (늘리기 ↔ 찌부 전환이 끊기지 않게)
//   볼이 밀려난 양 d 를 두 성분으로 나눈다.
//     · s   = d 중 '얼굴 가운데 쪽(입의 가로축 방향)으로 미는' 성분 (0 이상)  → 찌부
//     · 나머지 = d − s                                                    → 늘리기(바깥·위·아래)
//   (아래로 당기기는 찌부가 아니라 늘리기 → 입꼬리가 내려갈 뿐 입이 오므라들지 않는다)
//   두 성분 모두 d 가 조금 바뀌면 조금만 바뀌므로, 방향을 바꿔도 모양이 '팡' 튀지 않고 이어진다.
//
// ■ 늘리기 (나머지 성분)
//   볼 중심에서 가장 많이, 멀어질수록 덜 움직이다가 범위 밖에서는 0.
//       이동량 = d × w(s),   w(s) = (1 − s²)⁴,   s = 얼굴 기준 가로·위·아래 범위로 나눈 거리
//   가운데는 둥글게 솟고 바깥으로 길고 완만하게 퍼져서, 잡은 곳이 가장 많이 나오고 뿌리는 넓게 따라오는
//   '물방울(텐트)' 모양이 된다. 아래(턱) 쪽 범위를 넓게 잡아 볼을 당기면 턱선도 함께 끌려온다.
//   (예전 (1 − s²)² 는 가운데가 평평해서 볼이 '판째로' 밀려 나가 혹처럼 붙고, 그 아래 턱선이 꺾였다)
//
// ■ 찌부 (s 성분) — 실제로 볼을 잡아 모은 사진을 보고 세 가지를 겹쳤다
//   ① 파임:  손가락이 누르는 곳(얼굴 옆선)이 입 쪽으로 이어진 넓은 띠 모양으로 둥글게 들어간다.
//   ② 볼 부풂: 밀린 살이 손가락 위쪽으로 몰려서 볼이 바깥·위로 동그랗게 부푼다(풍선처럼 바깥으로 퍼지는 움직임).
//   ③ 입 모임: 양쪽에서 밀린 만큼 입이 가로로 좁아지고 입술은 위아래로 두툼해진다(뽀뽀 입).
//              한쪽만 누르면 입이 반대쪽으로 밀린다.
//
// ■ 볼-입 연동 (mouth-link.js)
//   입 주변은 볼 이동량 대신 '한 박자 늦은' 이동량을 섞어 써서 입이 볼을 늦게 따라온다.
//   입 모임(③)도 늦은 값으로 계산하고, 늘리기에는 입꼬리 따라가기·입술 얇아짐을 더한다.
//
// ■ 입체감 (computeShading)
//   사진은 평면이라 모양만 바꾸면 '사진을 구긴' 느낌이 난다. 그래서 정점마다 높이(손가락 자국은 오목,
//   부푼 볼·나온 입술은 볼록)를 정하고, 위쪽에서 비추는 빛을 얼마나 받는지로 밝기를 바꾼다.
//   → 부푼 볼 윗면은 밝고 아랫면·주름 속은 어두워져서 살이 실제로 솟은 것처럼 보인다.
//
// ■ 얼굴 층 / 배경 층 (배경이 볼을 따라 휘지 않게)
//   사진을 두 번 그린다.
//     · 위층 = 얼굴만 (얼굴 윤곽 안쪽만 보이게 오려 냄). 얼굴은 변형을 그대로 받는다.
//       → 볼이 바깥으로 부풀면 '가만히 있는 배경 위로' 얼굴이 덮인다.
//     · 아래층 = 배경. 배경은 '얼굴 쪽으로 끌려 들어오는' 움직임만 받는다.
//       → 얼굴이 안쪽으로 파여서 생긴 빈틈만 배경이 채우고, 그 밖의 배경은 움직이지 않는다.
//
// ■ 고정 마스크 (눈·눈썹·코는 움직이지 않게 — 귀는 볼 '뒤에' 제자리로 두는 다른 방식, 턱은 안으로만 덜 들어가게. 아래 EAR·JAW 참고)
//   눈·눈썹·코를 각각 '볼록 다각형'으로 감싸고, 정점마다 다각형까지의 거리로 계산한다.
//   · mobility    : 움직여도 되는 정도. 다각형 안 0 → 멀어질수록 부드럽게 1
//   · approachMob : 다각형 '쪽으로 다가가는' 움직임만 따로, 더 멀리서부터 천천히 줄인 값
//   피부가 눈·코에 정면으로 밀려 들어가면 좁은 틈에서 찌그러져 접히므로, 다가가는 성분은
//   일찍부터 부드럽게 줄이고, 옆으로 '미끄러지는' 성분은 그대로 둔다(코 옆 살이 코를 따라 미끄러짐).
//
// ■ 사진 테두리
//   테두리 근처 정점은 '사진 안쪽으로' 들어오는 움직임만 막는다(빈 곳이 드러나지 않게).
//   바깥으로 나가는 건 허용 — 화면 밖으로 잘려 나갈 뿐이다.
//
// ■ 찢어짐·접힘 방지 (두 겹 안전장치)
//   ① 수학적 한계: 늘리기 w의 최대 기울기는 1.9/범위 이고 가로·아래 범위가 1.3r 이상이라서,
//      |d| < 0.68r 이면 그 방향으로는 뒤집히지 않는다. physics.js 가 |d| 를 L(0.32r~0.78r, 늘어남 슬라이더) 이하로
//      제한하고, 늘리기는 그중 STRETCH.gain(85%)만 쓰므로 가장 많이 늘려도 0.66r 이다.
//   ② 검사: 매 프레임 '보이는' 얼굴 칸의 삼각형 넓이를 검사해, 너무 찌그러진(원래 넓이의 20% 미만)
//      칸이 있으면 접히지 않는 가장 큰 비율을 찾아 전체를 줄인다.
// =============================================================

import { LM } from './face-rig.js';
import { mouthWeight, mouthSideDamp, addMouthLink } from './mouth-link.js';

// 고정할 부위 (MediaPipe Face Mesh 점 번호). 점들을 감싸는 '볼록 다각형'을 통째로 고정한다.
// (점만 고정하면 콧구멍 사이 같은 빈틈이 살짝 움직여서, 볼을 밀 때 그 틈에서 그림이 접힌다)
const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]; // 본인 오른쪽 눈
const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const BROW_R = [46, 53, 52, 65, 55, 70, 63, 105, 66, 107];
const BROW_L = [276, 283, 282, 295, 285, 300, 293, 334, 296, 336];
const NOSE = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 327, 64, 294, 48, 278, 129, 358, 49, 279, 115, 344, 220, 440];

// 고정 영역 설정 (얼굴 폭 대비 비율)
//   inner    = 다각형 바깥으로 이만큼까지 완전히 고정
//   feather  = 그 바깥에서 1까지 부드럽게 풀리는 거리
//   approach = '고정 영역 쪽으로 다가가는' 움직임이 풀리는 거리 (feather 보다 넓게)
//   (값은 꽉 찬 얼굴 사진에서 늘리기·찌부·위아래 당기기를 접힘 없이 최대로 하도록 맞춘 것)
const ZONE = { inner: 0.02, feather: 0.12, approach: 0.3 };
const PROTECT = [
  { points: EYE_R, ...ZONE },
  { points: EYE_L, ...ZONE },
  { points: BROW_R, ...ZONE },
  { points: BROW_L, ...ZONE },
  { points: NOSE, ...ZONE, inner: 0.005 }, // 코는 볼과 가까워서 완전 고정 범위를 좁게
];

// 고개 돌린 얼굴의 먼 쪽 볼 끝 (contour-fix.js 가 윤곽을 실제 볼 끝선까지 옮긴 얼굴 — face.turnFix):
//   돌린 얼굴은 먼 쪽 눈·눈썹이 윤곽 가까이 있어서, 위 고정 영역이 풀리는 범위(feather)가 볼 끝선까지 닿는다.
//   그래서 볼을 늘리면 광대 높이 윤곽은 덜 나오고 그 아래만 나와 끝선이 꺾였다 → 윤곽 근처만 고정을 푼다 (relaxTurnedEdge).
//   reach = 윤곽에서 안쪽으로 이만큼까지 푼다 (윤곽에서 다 풀리고 안쪽 끝에서 원래대로)
//   keep  = 고정 영역(inner) 둘레로 이만큼은 그대로 둔다 → 눈·눈썹·코 자체는 움직이지 않는다
//   side  = 얼굴 가운데 선(입 가운데를 지나는 세로선)에서 먼 쪽으로 이만큼에 걸쳐 서서히 (가까운 쪽 볼은 그대로)
//   (모두 얼굴 폭 대비)
const TURN_EDGE = { reach: 0.14, keep: 0.04, side: 0.1 };

// 귀: 얼굴 윤곽선 바로 바깥에 붙어 있어서 볼을 늘릴 때 같이 끌려갔다.
//   볼은 원래대로 다 늘어나고, 귀는 제자리에 있으면서 늘어난 볼 '뒤로' 숨게 한다.
//     · 얼굴 층(위층): 귀 옆에서는 윤곽 바깥으로 넓힌 띠를 오려 낸다 → 귀 앞쪽이 볼에 붙어 끌려 나가지 않는다
//     · 배경 층(아래층): 윤곽 밖 귀 자리는 찌부할 때도 얼굴 쪽으로 끌려오지 않는다
//   (귀를 눈·코처럼 움직임 자체를 막아 보았더니, 볼이 귀 높이에서 덜 늘어나 턱 쪽만 부풀었다)
//   영역: 귀 쪽 윤곽 점(본인 오른쪽 / 왼쪽, 관자놀이 127 ~ 귓불 높이 132)에서 얼굴 바깥쪽으로 EAR.width 만큼
const EAR_R = [127, 234, 93, 132];
const EAR_L = [356, 454, 323, 361];
const EAR_EDGE = new Set([127, 234, 93, 356, 454, 323]); // 얼굴 윤곽을 넓히지 않는 귀 앞 점 (silhouetteOf)
//   feather = 배경 층 고정이 풀리는 거리, cut = 오려 낸 곳이 윤곽을 따라 얼굴 쪽으로 풀리는 거리
//   (cut 이 좁으면 늘릴 때 볼 끝선에 계단처럼 파인 자국이 생겼다)
//   (윤곽 '안쪽'까지 빼서 얼굴과 귀 사이 그늘선을 귀 쪽에 남기는 방법도 해 봤는데, 볼을 위아래로 움직이면
//    제자리에 남은 얇은 띠가 귀 앞에 살색 선으로 드러나고, 머리카락이 볼을 덮은 사진은 경계가 들쭉날쭉해져서 뺐다)
const EAR = { width: 0.16, feather: 0.05, cut: 0.08 };
// 사진에서 찾은 볼–귀 경계(ear-edge.js)를 얼굴 층에서 뺄 때 경계를 흐리는 폭 (얼굴 폭 대비)
const EAR_RAMP = 0.002;

// 몸(목) 빼기: AI(body-segmenter.js)가 '몸 피부'라고 한 곳은 얼굴 층에서 빼고, 그 자리 배경 층도 볼을 따라가지 않게 한다.
//   얼굴 윤곽은 턱 아래에서 실제 턱선보다 조금 아래(목)를 지나고, 얼굴 층은 그보다 더 넓게 칠해서
//   볼을 늘리면 턱 밑 목 살이 얼굴 폭의 약 5% 폭으로 통째로 같이 끌려갔다.
//   lo ~ hi = 몸일 확률을 '빼는 정도' 0 → 1 로 바꾸는 범위,
//   rim = 윤곽 안쪽으로 이만큼(얼굴 폭 대비)까지만 뺀다 → AI가 얼굴 안을 몸으로 잘못 봐도 얼굴에 구멍이 나지 않는다
//   hold = 목 근처(얼굴 폭 대비, 흐림 반경)에서는 배경 층이 볼을 따라 '밖으로' 나가지 않게 한다.
//   배경 층은 원래 얼굴 안쪽이면 볼과 똑같이 움직이는데(얼굴 층에 가려서 안 보임), 윤곽 바깥은 제자리라서
//   볼을 밖으로 늘리면 그 경계가 겹쳐 계단처럼 깨진다. 늘 얼굴 층에 가려져 있었지만, 목을 빼서 생긴 구멍으로
//   그 깨진 곳이 보여 턱 모서리가 들쭉날쭉해졌다 → 목 근처 배경은 제자리(안으로 끌리는 것만)로 두면,
//   목 구멍으로는 제자리 목과 뒤 배경이 보이고 그 위를 볼이 미끄러져 지나간다
const BODY = { lo: 0.42, hi: 0.58, rim: 0.08, hold: 0.15 };

// 볼 옆 띠 깎기: 얼굴 층은 볼 끝선이 반투명해지지 않게 윤곽보다 얼굴 폭의 약 5% 넓게 칠한다(makeFaceMask).
//   그 띠에 든 벽·의자·휴대폰 같은 배경이 볼을 늘릴 때 볼에 붙어 같이 끌려 나갔다 →
//   AI(body-segmenter.js)가 배경·옷·소품이라고 한 곳은 띠에서 깎고, 그 자리 배경 층도 밖으로 따라가지 않게 한다 (BODY 와 같은 방식).
//   머리카락은 깎지 않는다 — 머리카락 층이 따로 볼 윤곽을 따라 밀려나게 맞춰 두었다
//   lo ~ hi = 배경일 확률을 '깎는 정도' 0 → 1 로 바꾸는 범위
//   rim ~ rimEnd = 윤곽 안쪽 깊이(얼굴 폭 대비): rim 까지는 다 깎고 rimEnd 에서 0.
//     윤곽은 실제 볼 끝선보다 조금 밖이라 안쪽 몇 %에도 배경이 들어 있다. 더 깊은 곳은 AI가 밝은 볼을 흰 벽으로
//     잘못 봐도 볼에 구멍이 나지 않게 깎지 않는다
//   keep = AI가 찾은 볼 끝선에서 바깥으로 이만큼(얼굴 폭 대비)에 걸쳐 서서히 깎는다 → AI 경계가 조금 안쪽으로 틀려도
//     실제 볼 끝선은 불투명하게 남는다 (반투명하면 늘릴 때 끝선이 뿌옇게 보였다 — makeFaceMask 의 grow 와 같은 이유)
//   hold = 깎은 곳 근처(흐림 반경, 얼굴 폭 대비)의 배경 층은 볼을 따라 '밖으로' 나가지 않는다.
//     목보다 좁게 — 깎은 곳과 볼 사이 경계만 얼굴 층 밑으로 숨기면 된다
const BACK = { lo: 0.42, hi: 0.58, rim: 0.03, rimEnd: 0.07, keep: 0.012, hold: 0.04 };

// 턱: 찌부하면 볼 아래 살이 모이며 턱이 V자로 좁아지고 뾰족해졌다.
//   그래서 턱 윤곽 근처에서는 '얼굴 안쪽으로 들어가는' 움직임만 뺀다 (keepJawIn).
//   바깥·아래로 늘리는 움직임은 그대로 둬서, 볼을 늘리면 턱선도 같이 따라와 볼에서 턱끝까지 한 곡선으로 이어진다.
//   (예전엔 귀처럼 얼굴 층에서 턱 띠를 오려 내고 배경 층에 붙잡아 두었는데, 턱선은 볼 윤곽과 이어진 선이라
//    늘린 볼과 제자리 턱이 만나는 곳이 안으로 꺾여 들어가 층이 진 것처럼 보였다)
//   영역: 얼굴 아래쪽 윤곽선 [점 번호, 띠 두께 비율]. 턱 옆(150)부터 턱끝(152)을 지나 379 까지는 다 두껍고,
//   그 위 볼 옆선(입꼬리 높이 58 → 132)으로 가며 천천히 얇아져 0이 된다.
//   (띠가 빨리 두꺼워지면 찌부할 때 볼 테두리가 그 자리에서 계단처럼 꺾였다)
const JAW = [
  [93, 0], [132, 0], [58, 0.15], [172, 0.4], [136, 0.75], [150, 1], [149, 1], [176, 1], [148, 1], [152, 1],
  [377, 1], [400, 1], [378, 1], [379, 1], [365, 0.75], [397, 0.4], [288, 0.15], [361, 0], [323, 0],
];
// 턱끝: 아주 아래쪽(턱끝 152 양옆으로 400·176 까지)에서는 찌부할 때 입술이 두툼해지며 '아래로 미는' 움직임을 뺀다 (addPucker).
//   고개를 숙인 가까운 사진은 입과 턱끝이 가까워서, 찌부하면 턱끝까지 밀려 내려가 얼굴이 길어 보였다.
//   볼을 당기는 움직임(늘리기·아래로 당기기)은 막지 않는다 — 막았더니 아래로 당길 때 그 사이 살이 눌려
//   접힘 방지가 변형 전체를 절반 아래로 줄였다.
const CHIN = [[149, 0], [176, 0.6], [148, 1], [152, 1], [377, 1], [400, 0.6], [378, 0]];
const CHIN_SHAPE = { depth: 0.05, pin: 0.05, hold: 0.04 }; // 턱 띠보다 얇고 좁게 (아랫입술 밑 살은 그대로 두툼해지게)
const JAW_SHAPE = {
  depth: 0.1, // 띠 두께 (얼굴 폭 대비) — 턱끝에서 아랫입술 아래까지의 약 절반
  pin: 0.06, // 띠 안쪽 끝에서 얼굴 안쪽으로 이만큼에 걸쳐 0으로 풀린다 (띠가 얇아지는 곳에서는 같은 비율로 좁게)
  blend: 0.03, // 윤곽이 꺾이는 곳에서 띠 두께를 섞는 범위
  hold: 0.06, // 찌부할 때 턱 자리가 안으로 덜 들어가게 하는 범위를 이 반경으로 흐린다 (keepJawIn)
  holdGain: 1.5, //   흐리면 얇은 띠는 값이 낮아지므로 이만큼 키운다 (1 넘으면 1)
};

const MIN_AREA_RATIO = 0.2; // 삼각형이 원래 넓이의 20% 미만으로 찌그러지면 '접힐 위험'
const MAX_VERTS = 110000; // 정점 수 상한 (폰 성능 고려. 매 프레임 계산은 볼 근처 칸만 해서 크게 늘지 않는다)
const CELLS_PER_FACE = 48; // 칸 크기 = 가장 작은 얼굴 폭 / 이 값 (40 → 48: 늘린 볼 끝선이 더 둥글고 매끈하게.
//                             56은 PC에서도 한 프레임 계산이 2배 넘게 걸려 중급 폰 60fps가 어려웠다)
const SEAM = 0.08; // 찌부할 때 배경이 따라오는 띠의 폭 (얼굴 윤곽 바깥, 얼굴 폭 대비)
const EDGE_DEPTH = 0.15; // 얼굴 '안쪽'으로 친다고 보는 깊이 (윤곽에서 얼굴 폭의 15% 들어가면 완전히 안쪽)
const HAIR_SMOOTH = 0.05; // 머리카락이 얹힌 곳은 움직임을 이 반경(얼굴 폭 대비)으로 펴서 쓴다 (smoothHair)
const STRETCH_BULGE = 0.08; // 늘릴 때 늘어난 쪽이 살짝 얇아지는 정도

// 늘리기 모양 (범위는 physics.js 의 변형 반경 r 대비)
//   (1−s²)⁴ 의 최대 기울기는 1.9/범위. 가로·아래는 늘리기 최대 이동량 0.66r(늘어남 '많이')에서도 1 미만이라 접히지 않는다.
//   위쪽(0.8r)은 위로 끝까지 당기면 1을 넘을 수 있지만, 그때는 접힘 검사(λ)가 줄여 준다 (위로 당기기는 원래 눈 때문에 λ로 제한됨)
export const STRETCH = {
  across: 1.3, // 가로 범위 (입·코 쪽)
  out: 1.3, // 가로 범위 (얼굴 바깥쪽)
  up: 0.8, // 위(광대) 쪽 범위 (넓으면 광대까지 딸려 가고, 너무 좁으면 늘린 볼 위쪽 윤곽이 꺾인다)
  down: 1.6, // 아래(턱) 쪽 범위 (넓게 → 볼을 당기면 턱선도 같이 끌려와 윤곽이 한 곡선으로 이어진다)
  height: 0.4, // 당겨진 피부가 솟는 높이 (음영용, 이동량 대비. 0.2는 늘릴 때 음영이 거의 안 보여서 '아주 약간' 올림)
  soften: 1.4, // 늘리는 양 완화: 손가락 이동 x → soften·L·tanh(x / (soften·L))  (L = 최대 이동량)
  //            조금 당길 땐 거의 그대로 따라오고, 끝까지 당기면 약 14% 덜 늘어난다 (클수록 덜 줄어듦)
  gain: 0.85, // 늘리는 양 전체 배율 (1 은 조금 과하다는 의견 → 줄임. round 로 둥글게 채운 만큼 체감은 약 10% 감소)
  round: 0.8, // 볼 끝 모양: w = w₄·(1 + round·(1 − w₄)·g),  w₄ = (1−s²)⁴, g = 당기는 방향의 '옆' 정도(0~1)
  //            0 이면 가장 많이 나온 곳이 뾰족해서, 옆으로 늘리면 얼굴 윤곽이 뾰족한 혹처럼 튀어나왔다.
  //            당기는 방향의 옆으로만 꼭대기 근처를 둥글게 채운다 (최대값 1 과 앞뒤 모양은 그대로)
};

// 위로 당기기 (볼을 밀어 올리기) — 따로 처리한다
//   위쪽엔 고정된 눈이 있어서 볼을 그대로 올리면 눈 밑 살이 심하게 눌리고, 접힘 방지가 변형 '전체'를
//   40% 정도로 줄여 버려 손가락을 따라오지 않고 걸린 느낌이 났다. 아래쪽 범위가 넓어 턱선까지 들려서
//   얼굴 아래가 짧아 보이기도 했다. 그래서 위로 가는 성분만:
//   · 이동량을 미리 부드럽게 제한하고 (눈 밑이 접히기 전까지만 → 접힘 방지가 전체를 줄이지 않게)
//   · 아래(턱) 쪽 범위를 좁혀 턱은 거의 그대로 두고
//   · 대신 밀려 올라간 살이 눈 밑에서 동그랗게 뭉친다 (웃을 때 '애플존'처럼 볼이 둥글게 솟음)
export const LIFT = {
  limit: 0.5, // 위로 가는 최대 이동량 = 볼 최대 이동량 × 이 값 (tanh 로 부드럽게)
  across: 1.1, // 가로 범위 — 입·코 쪽 (늘리기 반경 r 대비)
  out: 0.55, // 가로 범위 — 얼굴 바깥쪽 (좁게 → 얼굴 윤곽은 거의 그대로, 볼 안쪽 살만 올라간다.
  //           넓으면 윤곽이 머리카락(고정) 밑으로 올라가면서 볼 옆이 각지게 튀어나와 보였다)
  up: 0.8, // 위(눈) 쪽 범위
  down: 0.9, // 아래(턱) 쪽 범위 (좁게 → 턱이 덜 들린다)
  apple: 0.3, // 볼이 둥글게 뭉치는 양 (위로 민 양 대비. 볼은 눈 밑에 막혀 조금만 올라가므로 나머지는 뭉침으로 보여준다)
  appleRadius: 0.3, // 뭉치는 볼 크기 (얼굴 폭 대비)
  appleUp: 0.06, // 뭉치는 중심 = 볼 중심에서 위로 이만큼 (얼굴 폭 대비)
  dome: 0.5, // 뭉친 볼 높이 (음영용, 위로 민 양 대비)
  appleOut: 0.3, // 얼굴 바깥쪽으로 미는 양 (1 = 사방으로 똑같이. 크면 볼 옆 윤곽이 각지게 튀어나온다)
};
const LAMBDA_RISE = 0.05; // 접힘 방지로 줄였던 비율을 프레임마다 되돌리는 양

// 찌부 모양 설정 (길이는 얼굴 폭 대비 비율)
export const SQUEEZE = {
  push: 0.75, // ① 파임: 미는 양 중 실제로 들어가는 비율 (0.85는 얼굴 옆선이 너무 들어가서 뒤 배경이 많이 드러났다)
  behind: 0.5, //    누르는 곳 뒤쪽(얼굴 바깥) 범위 (넓을수록 옆선이 완만하게 파임)
  side: 0.5, //    아래(턱) 쪽 범위 (좁으면 홈을 판 것처럼 턱선이 각지고, 넓으면 면이 둥글게 들어감)
  sideUp: 0.4, //    위(눈) 쪽 범위 (너무 넓으면 살이 눈·코에 막혀 쌓이면서 접힘 방지가 전체를 약하게 만든다)
  maxPush: 0.45, //    최대 파임 = 앞쪽(입까지) 범위 × 이 값 (접힘 방지)
  jawKeep: 0.75, //    턱 보호: 입보다 아래는 이만큼 덜 밀린다 (턱뼈는 거의 안 움직임.
  //                  예전엔 아래턱까지 똑같이 밀려서 턱이 V자로 좁아지고 길어 보였다)
  jawFade: 0.3, //    입 높이에서 아래로 이만큼(얼굴 폭 대비) 내려가면 jawKeep 만큼 다 줄어든다
  edgeKeep: 0.4, //    얼굴 옆선(윤곽)은 안쪽 살의 이 비율만큼만 들어간다 (옆선이 많이 들어가면 그 자리를 배경으로
  //                  채워야 해서 배경·머리카락이 같이 휘었다 → 옆선은 조금, 볼 안쪽 살이 입 쪽으로 더 몰린다)
  puff: 0.14, // ② 볼(광대) 부풂: 부푸는 양 = 미는 양 × 이 값 (0.32는 툭 튀어나와 보여서 0.18로 줄였다가,
  //              가까운 사진에서 솟은 느낌이 나게 0.28로 올렸고, 광대가 너무 부푼다는 의견으로 절반으로 줄임)
  puffRadius: 0.4, //    부푸는 볼의 크기 (넓게 → 한 점이 튀지 않고 볼 전체가 완만하게)
  puffUp: 0.22, //    부푸는 중심 = 누르는 곳에서 위로 이만큼,
  puffIn: 0.2, //    입 쪽으로 이만큼 (안쪽에서 부풀어야 파인 곳과 부딪쳐 각지지 않는다)
  puffDown: 0.15, //    부푼 살이 '아래로' 퍼지는 비율 (1이면 사방으로 똑같이. 아래로 퍼지면 턱이 밀려 내려갔다)
  narrow: 0.32, // ③ 입 모임: 입이 가로로 좁아지는 정도 (양쪽 끝까지 밀었을 때 32%)
  thick: 0.45, //    입술이 위아래로 두툼해지는 정도
  shift: 0.35, //    한쪽만 누를 때 입이 반대쪽으로 밀리는 정도 (입 폭의 절반 대비)
  // 입체감(높이) — 미는 양 대비. 높이는 음영에만 쓰인다
  //   (음영이 진하다는 의견으로 넷 다 예전의 60% → 그 70% → 또 그 70%로, 처음 값의 약 29%)
  dent: 0.118, // 손가락 자국 깊이
  dentRadius: 0.22, // 손가락 자국 크기 (얼굴 폭 대비)
  roll: 0.162, // 손가락 앞(입 쪽)으로 밀려 쌓인 살의 높이 — 누른 곳 말고 그 앞이 볼록 솟는다
  dome: 0.265, // 부푼 볼 높이
  pout: 0.074, // 입술이 나오는 높이 (입 폭의 절반 대비)
};

// 톡 친 자국 모양 (길이는 볼 변형 반경 r 대비. r = 얼굴 폭의 42%)
//   자국 깊이 z (physics.js 의 POKE, 0 → 1 → 약 −0.25 → 0) 에 따라
//   z > 0: 눌림 — 누른 곳으로 살이 모이고(가운데가 오므라듦) 오목하게 그늘이 진다
//   z < 0: 튕김 — 반대로 살짝 부푼다
export const POKE_SHAPE = {
  radius: 0.6, // 자국 범위 (얼굴 폭의 약 25%). 0.5는 폰 화면에서 2px 남짓 움직여 거의 안 보였고, 0.9는 사용자가 줄여 달라 함
  pinch: 0.5, // 가장 깊이 눌렸을 때 가운데가 오므라드는 정도 (0.5 → 가운데가 절반 크기로.
  //            0.55를 넘으면 접힘 방지가 다른 변형까지 줄인다)
  depth: 0.2, // 눌린 깊이 (음영용)
};

// 입체감 음영 설정
export const SHADE = {
  skin: 0.1, // 주름 음영의 길이 기준 = 얼굴 폭 × 이 값
  strength: 0.2, // 음영 세기 (1 = 실제 빛 계산 그대로. 폰에서 0.7·0.3도 진해서 0.15로 줄였다가,
  //                찌부할 때 솟은 볼이 안 보인다고 해서 조금 올림)
  crease: 0.06, // 오목한 주름 속 어두워지는 정도
  blur: 0.04, // 높이 지도를 이 반경(얼굴 폭 대비)으로 두 번 흐린다 → 음영이 선처럼 좁게 지지 않고 넓게 번진다
  edge: 0.08, // 얼굴 윤곽에서 이만큼(얼굴 폭 대비) 안쪽까지 음영을 서서히 뺀다
  min: 0.9, // 가장 어두울 때 원래 밝기의 90%
  max: 1.07, // 가장 밝을 때 107%
};
// 빛 방향 (화면 위쪽 조금 왼쪽에서, 앞에서 비추는 빛). 단위 벡터 (x, y, 화면 밖 z)
const LIGHT = (() => {
  const v = [-0.2, -0.7, 1];
  const len = Math.hypot(...v);
  return v.map((a) => a / len);
})();

export class WarpField {
  /**
   * @param {number} photoW 사진 너비(px)
   * @param {number} photoH 사진 높이(px)
   * @param {Array} faces face-rig 의 리그 목록
   */
  constructor(photoW, photoH, faces) {
    this.photoW = photoW;
    this.photoH = photoH;

    // 칸 크기: 가장 작은 얼굴 폭의 1/56 (작은 얼굴도 매끈하게), 단 3~24px 범위
    const minFace = faces.length ? Math.min(...faces.map((f) => f.faceWidth)) : Math.max(photoW, photoH) / 4;
    let cell = Math.min(24, Math.max(3, minFace / CELLS_PER_FACE));
    while ((photoW / cell + 2) * (photoH / cell + 2) > MAX_VERTS) cell *= 1.1;

    const cols = Math.ceil(photoW / cell) + 1; // 가로 정점 수
    const rows = Math.ceil(photoH / cell) + 1;
    this.cols = cols;
    this.rows = rows;
    this.cellW = photoW / (cols - 1);
    this.cellH = photoH / (rows - 1);
    const n = cols * rows;
    this.count = n;

    // 정점의 원래 위치(rest), 현재 위치(얼굴 층 positions / 배경 층 positionsBg / 머리카락 층 positionsHair), 텍스처 좌표(uv)
    this.rest = new Float32Array(n * 2);
    this.uv = new Float32Array(n * 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        this.rest[i * 2] = c * this.cellW;
        this.rest[i * 2 + 1] = r * this.cellH;
        this.uv[i * 2] = c / (cols - 1);
        this.uv[i * 2 + 1] = r / (rows - 1);
      }
    }
    this.positions = this.rest.slice();
    this.positionsBg = this.rest.slice();
    this.positionsHair = this.rest.slice();
    this.dispX = new Float32Array(n);
    this.dispY = new Float32Array(n);
    this.shade = new Float32Array(n).fill(1); // 밝기 배율 (1 = 원래, <1 그림자, >1 빛)
    this.height = new Float32Array(n); // 입체감용 높이 (px, 화면 앞쪽 +)
    this.lastShadeRect = null; // 지난 프레임에 음영을 칠한 범위

    // 테두리에서 '안쪽으로 들어오는 움직임'이 0 → 1로 풀리는 거리
    // (좁으면 얼굴이 꽉 찬 사진에서 찌부할 때 테두리 근처 턱선이 '꺾여' 보인다 → 사진 짧은 변의 15%)
    this.edgeFeather = Math.max(3 * Math.max(this.cellW, this.cellH), 0.15 * Math.min(photoW, photoH));

    // 칸마다 삼각형 2개: (왼위, 오위, 왼아래), (오위, 오아래, 왼아래)
    this.indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let k = 0;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        this.indices.set([a, b, d, b, e, d], k);
        k += 6;
      }
    }

    // 얼굴마다 입 모양 계산에 쓸 정보
    this.faceInfo = faces.map((f) => {
      const ex = f.mouthRight.x - f.mouthLeft.x;
      const ey = f.mouthRight.y - f.mouthLeft.y;
      const len = Math.hypot(ex, ey) || 1;
      return {
        fw: f.faceWidth,
        mx: f.mouthCenter.x,
        my: f.mouthCenter.y,
        ex: ex / len, // 입의 가로 방향 (화면 왼쪽 → 오른쪽)
        ey: ey / len,
        upX: ey / len, // 얼굴의 '위' 방향 (가로 방향을 90° 돌린 것)
        upY: -ex / len,
        mh: len / 2, // 입 폭의 절반
        cornerL: { ...f.mouthLeft }, // 입꼬리 (화면 왼쪽 / 오른쪽)
        cornerR: { ...f.mouthRight },
      };
    });

    this.mobility = new Float32Array(n).fill(1); // 움직여도 되는 정도 (0 = 고정)
    this.approachMob = new Float32Array(n).fill(1); // 고정 영역 '쪽으로' 움직여도 되는 정도
    this.awayX = new Float32Array(n); // 고정 영역에서 멀어지는 방향 (단위 벡터)
    this.awayY = new Float32Array(n);
    this.earPin = new Float32Array(n); // 귀 자리 (1 = 귀. 배경 층에서 움직이지 않는다)
    this.jawHold = new Float32Array(n); // 찌부할 때 안으로 덜 들어가는 정도 (턱 띠를 넓게 흐린 것, keepJawIn)
    this.chinHold = new Float32Array(n); // 입 모임에 아래로 덜 밀리는 정도 (턱끝 띠를 흐린 것, addPucker)
    this.chinDownX = new Float32Array(n); // 그 얼굴의 '아래' 방향 (단위 벡터)
    this.chinDownY = new Float32Array(n);
    this.computeMobility(faces);

    this.faceIn = new Float32Array(n); // 얼굴 안쪽 정도 (1 = 얼굴 안, 0 = 배경)
    this.outX = new Float32Array(n); // 얼굴 윤곽에서 바깥쪽 방향 (배경 정점용)
    this.outY = new Float32Array(n);
    this.radX = new Float32Array(n); // 얼굴 가운데에서 바깥쪽 방향 (단위 벡터, 머리카락을 '밀어내는' 방향)
    this.radY = new Float32Array(n);
    this.radFade = new Float32Array(n); // 바깥으로 밀 때 따라가는 정도 (얼굴 폭의 60%까지 서서히 0)
    this.seamFade = new Float32Array(n); // 안으로 끌 때 배경이 따라가는 정도 (윤곽 바로 옆 좁은 띠만, SEAM)
    this.faceDeep = new Float32Array(n); // 얼굴 안쪽 깊이 (윤곽 0 → 안쪽 1): 찌부할 때 옆선 덜 들어가기
    this.hairIn = new Float32Array(n); // 얼굴 위에 얹힌 정도 (1 = 얼굴 윤곽 안 → 머리카락이 피부와 똑같이 움직임)
    this.shadeFade = new Float32Array(n); // 음영을 넣는 정도 (얼굴 윤곽 0 → 안쪽 1, SHADE.edge)
    this.visible = new Uint8Array(n); // 얼굴 층에서 보이는 정점 (접힘 검사 대상)
    this.hairCover = null; // 머리카락이 있는 정도 (setHairCover, 머리카락 구분이 끝나야 생김)
    this.bodyIn = new Float32Array(n); // 목인 정도 (얼굴 층에서 뺀 정도, setBodyMap — 몸 구분이 끝나야 생김)
    this.bodyHold = new Float32Array(n); // 목 근처라서 배경 층이 밖으로 따라가지 않는 정도 (BODY.hold)
    this.backIn = new Float32Array(n); // 볼 옆 띠에서 깎은 배경인 정도 (BACK, setBodyMap)
    this.backHold = new Float32Array(n); // 깎은 배경 근처라서 배경 층이 밖으로 따라가지 않는 정도 (BACK.hold)
    this.bodyMap = null; // 몸(목)·배경 지도 (setBodyMap)
    this.baseMask = null; // 목 빼기 전 얼굴 투명도 지도 (makeFaceMask 를 목 지도와 함께 다시 부를 때 그대로 다시 씀)
    this.earEdges = []; // 사진에서 찾은 볼–귀 경계 바깥(귀 쪽) 다각형 (setEarEdges, ear-edge.js)
    this.silhouettes = faces.map((f) => silhouetteOf(f));
    // 고개 돌린 얼굴은 윤곽을 실제 볼 끝선까지 옮겼지만(contour-fix.js), '얼굴 안쪽 깊이'(faceDeep)는 원래 윤곽으로 잰다.
    //   옮긴 윤곽으로 재면 먼 쪽 볼이 더 '깊은 곳'이 되어 찌부할 때 더 많이 들어가서, 세게 찌부하면
    //   콧방울 옆이 접혔다 (접힘 방지가 전체를 0.81 로 줄였다)
    this.deepHulls = faces.map((f) => (f.turnFix ? silhouetteOf({ ...f, landmarks: f.turnFix.base }) : null));
    this.computeFaceRegion();

    this.lastRects = []; // 지난 프레임에 움직인 영역(다음 프레임에 원위치시킬 곳)
    this.dirtyFrom = 0; // GPU에 다시 보내야 할 정점 범위
    this.dirtyTo = 0;
    this.lambda = 1; // 접힘 방지로 줄인 비율(1 = 줄이지 않음)
  }

  /**
   * 정점마다 '움직여도 되는 정도'(0~1) 계산: 눈·눈썹·코는 0 (사진 테두리는 apply 에서 따로)
   * 귀는 움직임을 막지 않고 earPin(배경 층) + 얼굴 층 오려 내기(makeFaceMask)로 제자리에 둔다.
   * 턱은 안으로 들어가는 움직임만 뺀다 (jawHold → keepJawIn). 턱끝은 입 모임에 밀려 내려가지 않게 (chinHold → addPucker).
   */
  computeMobility(faces) {
    const { rest, mobility, approachMob, awayX, awayY } = this;
    this.earHulls = [];
    this.jawLines = [];
    this.chinLines = [];
    const jawBandW = new Float32Array(this.count); // 턱 띠 (1 = 띠 안 → 안쪽으로 0). 흐려서 jawHold 를 만든다
    const chinBandW = new Float32Array(this.count); // 턱끝 띠. 흐려서 chinHold 를 만든다
    // 가장 가까운 고정 영역의 '완전 고정 범위(inner)' 바깥까지 거리 (안이면 음수) — relaxTurnedEdge 가 눈·코 둘레를 남기는 데 쓴다
    const zoneGap = new Float32Array(this.count).fill(Infinity);

    for (const face of faces) {
      if (!face.landmarks) continue; // 직접 지정한 얼굴은 눈 위치를 모르므로 생략
      const fw = face.faceWidth;
      const pt = (i) => face.landmarks[i];

      // 턱 띠 (띠 안 1 → 얼굴 안쪽으로 JAW_SHAPE.pin 에 걸쳐 0)
      //   윤곽 점은 얼굴 윤곽 다각형(silhouetteOf)과 똑같이 살짝 넓혀서 → 윤곽 바깥 테두리까지 빈틈없이 덮는다
      const c = ovalCenter(face);
      const lineOf = (table) =>
        table.map(([i, w]) => {
          const k = EAR_EDGE.has(i) ? 0.99 : 1.03;
          return { x: c.x + (pt(i).x - c.x) * k, y: c.y + (pt(i).y - c.y) * k, w };
        });
      const sil = silhouetteOf(face);
      // 띠가 아주 얇은 곳(볼 옆선 쪽)은 약하게 → 찌부할 때 볼 옆선은 예전처럼 안으로 들어간다
      const bandValue = (line, i, shape) => {
        const { dist, band, taper } = jawBand(line, sil, fw, rest[i * 2], rest[i * 2 + 1], shape.depth);
        return smooth01(taper / 0.3) * (1 - smooth01((dist - band) / (shape.pin * fw * taper + 1e-6)));
      };
      const jaw = lineOf(JAW);
      this.jawLines.push({ line: jaw, fw });
      this.forEachNear(jaw, (JAW_SHAPE.depth + JAW_SHAPE.pin) * fw, (i) => {
        const v = bandValue(jaw, i, JAW_SHAPE);
        if (v > jawBandW[i]) jawBandW[i] = v;
      });
      const chin = lineOf(CHIN);
      const info = this.faceInfo[faces.indexOf(face)];
      this.chinLines.push({ line: chin, fw });
      this.forEachNear(chin, (CHIN_SHAPE.depth + CHIN_SHAPE.pin + 2 * CHIN_SHAPE.hold) * fw, (i) => {
        const v = bandValue(chin, i, CHIN_SHAPE);
        if (v > chinBandW[i]) chinBandW[i] = v;
        this.chinDownX[i] = -info.upX; // 흐린 뒤 값이 번지는 곳까지 방향을 넣어 둔다
        this.chinDownY[i] = -info.upY;
      });

      // 귀 자리: 배경 층에서 움직이지 않을 정도 (1 = 귀, 바깥으로 EAR.feather 에 걸쳐 0)
      for (const ids of [EAR_R, EAR_L]) {
        const hull = earHull(face, ids);
        this.earHulls.push({ hull, fw, k: faces.indexOf(face) });
        const feather = EAR.feather * fw;
        this.forEachNear(hull, feather, (i) => {
          const { dist } = hullDistance(hull, rest[i * 2], rest[i * 2 + 1]);
          const pin = 1 - smooth01(dist / feather);
          if (pin > this.earPin[i]) this.earPin[i] = pin;
        });
      }

      for (const zone of PROTECT) {
        const hull = convexHull(zone.points.map(pt));
        const inner = zone.inner * fw;
        const feather = zone.feather * fw;
        const approach = zone.approach * fw;
        this.forEachNear(hull, inner + Math.max(feather, approach), (i) => {
          const { inside, dist, nx, ny } = hullDistance(hull, rest[i * 2], rest[i * 2 + 1]);
          const m = smooth01((dist - inner) / feather); // 0→1 부드럽게
          if (m < mobility[i]) mobility[i] = m;
          if (dist - inner < zoneGap[i]) zoneGap[i] = dist - inner;
          if (inside) {
            approachMob[i] = 0;
            return;
          }
          const ma = smooth01((dist - inner) / approach);
          if (ma < approachMob[i]) approachMob[i] = ma;
          // '멀어지는 방향'은 영역마다 (1 − ma) 무게로 더해 둔다 → 눈·코 영역이 겹치는 곳에서도
          // 방향이 갑자기 바뀌지 않고 부드럽게 섞인다 (갑자기 바뀌면 그 경계에서 그림이 접힌다)
          if (ma < 1 && dist > 1e-6) {
            awayX[i] += ((1 - ma) * nx) / dist;
            awayY[i] += ((1 - ma) * ny) / dist;
          }
        });
      }
    }
    normalizeField(awayX, awayY);
    this.relaxTurnedEdge(faces, zoneGap);

    // 턱·턱끝 띠를 넓게 흐린 값 (얼굴마다 얼굴 폭 × JAW_SHAPE.hold 반경, 두 번).
    //   턱 띠는 볼 옆선 쪽에서 짧은 거리에 0 → 1 로 바뀌어서, 그대로 쓰면 찌부할 때 볼 테두리가 그 자리에서 계단처럼 꺾였다
    this.blurBand(jawBandW, this.jawHold, this.jawLines, JAW_SHAPE);
    this.blurBand(chinBandW, this.chinHold, this.chinLines, CHIN_SHAPE);
  }

  /**
   * 고개 돌린 얼굴(face.turnFix)의 먼 쪽: 볼 윤곽 근처는 눈·코 고정(mobility)을 푼다 (TURN_EDGE).
   *   윤곽에서 다 풀리고 안쪽 TURN_EDGE.reach 에서 원래대로. 눈·눈썹·코와 그 둘레(inner + keep)는 그대로 고정이다.
   *   고정 영역 '쪽으로' 다가가는 움직임(approachMob)은 그대로 막는다 → 살이 눈·코 쪽으로 밀려 들어가 접히지 않는다
   * @param {Float32Array} zoneGap 정점마다 가장 가까운 고정 영역의 inner 바깥까지 거리 (computeMobility 가 잰 것)
   */
  relaxTurnedEdge(faces, zoneGap) {
    const { rest, mobility } = this;
    faces.forEach((face, k) => {
      const fix = face.turnFix;
      if (!fix || !face.landmarks) return;
      const info = this.faceInfo[k];
      const fw = info.fw;
      const sil = silhouetteOf(face); // 옮긴 윤곽 (실제 볼 끝선)
      // 먼 쪽 = 입 가운데에서 입 가로 방향으로, 먼 쪽 귀 앞 점이 있는 쪽
      const far = fix.base[fix.farPoint];
      const sign = (far.x - info.mx) * info.ex + (far.y - info.my) * info.ey > 0 ? 1 : -1;
      const reach = TURN_EDGE.reach * fw;
      const keep = TURN_EDGE.keep * fw;
      const sideW = TURN_EDGE.side * fw;
      // 고정이 덜 풀린 정점(mobility < 1)은 고정 영역에서 inner + feather 안에만 있다 → 윤곽 바깥으로 그만큼만 보면 된다
      const around = (ZONE.inner + ZONE.feather) * fw + 2 * Math.max(this.cellW, this.cellH);
      this.forEachNear(sil, around, (i) => {
        if (mobility[i] >= 1) return;
        const x = rest[i * 2];
        const y = rest[i * 2 + 1];
        const side = ((x - info.mx) * info.ex + (y - info.my) * info.ey) * sign;
        if (side <= 0) return;
        const { inside, edge } = hullDistance(sil, x, y);
        const depth = inside ? edge : 0; // 윤곽 안쪽으로 들어간 거리 (바깥은 0)
        if (depth >= reach) return;
        const free = (1 - smooth01(depth / reach)) * smooth01(side / sideW) * smooth01(zoneGap[i] / keep) * fix.amount;
        if (free > mobility[i]) mobility[i] = free;
      });
    });
  }

  /** 띠(src)를 선(lines) 근처에서 넓게 흐려 dst 에 넣는다 (겹치면 큰 값) */
  blurBand(src, dst, lines, shape) {
    const tmp = new Float32Array(this.count);
    for (const { line, fw } of lines) {
      const R = Math.max(1, Math.round((shape.hold * fw) / Math.max(this.cellW, this.cellH)));
      const reach = (shape.depth + shape.pin) * fw + 2 * R * Math.max(this.cellW, this.cellH);
      const xs = line.map((p) => p.x);
      const ys = line.map((p) => p.y);
      const box = [
        Math.max(0, Math.floor((Math.min(...xs) - reach) / this.cellW)),
        Math.min(this.cols - 1, Math.ceil((Math.max(...xs) + reach) / this.cellW)),
        Math.max(0, Math.floor((Math.min(...ys) - reach) / this.cellH)),
        Math.min(this.rows - 1, Math.ceil((Math.max(...ys) + reach) / this.cellH)),
      ];
      const out = new Float32Array(this.count);
      blurGrid(src, out, tmp, this.cols, box, R);
      blurGrid(out, out, tmp, this.cols, box, R);
      for (let r = box[2]; r <= box[3]; r++) {
        for (let i = r * this.cols + box[0], end = r * this.cols + box[1]; i <= end; i++) {
          const v = Math.min(1, out[i] * JAW_SHAPE.holdGain);
          if (v > dst[i]) dst[i] = v;
        }
      }
    }
  }

  /** 얼굴 윤곽 안/밖과 바깥쪽 방향 계산 (얼굴 층·배경 층 나누기용) */
  computeFaceRegion() {
    const { rest, faceIn, outX, outY, radX, radY, radFade, seamFade, hairIn, visible } = this;
    const band = 2 * Math.max(this.cellW, this.cellH); // 윤곽 바깥으로 이만큼에서 0이 된다
    const best = new Float32Array(this.count).fill(Infinity);
    const bestRad = new Float32Array(this.count).fill(Infinity);
    this.silhouettes.forEach((hull, k) => {
      const fw = this.faceInfo[k].fw;
      const deepHull = this.deepHulls[k]; // 고개 돌린 얼굴이면 원래 윤곽 (faceDeep 만 이걸로 잰다)
      // 얼굴 가운데 (윤곽 점들의 평균)
      const fcx = hull.reduce((a, p) => a + p.x, 0) / hull.length;
      const fcy = hull.reduce((a, p) => a + p.y, 0) / hull.length;
      this.forEachNear(hull, fw * 0.6, (i) => {
        const { inside, dist, edge, nx, ny } = hullDistance(hull, rest[i * 2], rest[i * 2 + 1]);
        // 머리카락을 미는 방향: 가장 가까운 얼굴의 가운데 → 이 정점 (얼굴 밖으로 갈수록 덜 밀리게 fw·0.6 에서 0)
        const d = inside ? 0 : dist;
        // 얼굴 안쪽 깊이 (윤곽 0 → 얼굴 폭의 EDGE_DEPTH 안쪽에서 1): 찌부할 때 얼굴 옆선은 덜 들어가게 (SQUEEZE.edgeKeep)
        const dq = deepHull ? hullDistance(deepHull, rest[i * 2], rest[i * 2 + 1]) : null;
        if (dq ? dq.inside : inside) {
          const deep = smooth01((dq ? dq.edge : edge) / (fw * EDGE_DEPTH));
          if (deep > this.faceDeep[i]) this.faceDeep[i] = deep;
        }
        if (inside) {
          // 음영도 윤곽에서 0 → 안쪽으로 SHADE.edge 에 걸쳐 1 (윤곽 밖은 음영 없는 배경이라, 윤곽까지 그늘이 있으면
          // 얼굴 테두리를 따라 어두운 띠가 뚝 끊겨 보였다)
          const sf = smooth01(edge / (fw * SHADE.edge));
          if (sf > this.shadeFade[i]) this.shadeFade[i] = sf;
        }
        // 얼굴 위에 얹힌 머리카락: 윤곽 안 1 → 바깥 얼굴 폭의 8% 에서 0 (윤곽을 가로지르는 머리카락이 꺾이지 않게 부드럽게)
        const hin = 1 - smooth01(d / (fw * 0.08));
        if (hin > hairIn[i]) hairIn[i] = hin;
        const seam = 1 - smooth01(d / (fw * SEAM));
        if (seam > seamFade[i]) seamFade[i] = seam;
        if (d < bestRad[i]) {
          bestRad[i] = d;
          const ox = rest[i * 2] - fcx;
          const oy = rest[i * 2 + 1] - fcy;
          const len = Math.hypot(ox, oy) || 1;
          radX[i] = ox / len;
          radY[i] = oy / len;
          radFade[i] = 1 - smooth01(d / (fw * 0.6));
        }
        const fin = inside ? 1 : 1 - smooth01(dist / band);
        if (fin > faceIn[i]) faceIn[i] = fin;
        if (dist <= 3 * band) visible[i] = 1;
        if (!inside && dist < best[i]) {
          best[i] = dist;
          outX[i] = nx / dist;
          outY[i] = ny / dist;
        }
      });
    });
  }

  /**
   * 몸(목)·배경 지도를 받아, 정점마다 목인 정도(bodyIn)·깎은 배경인 정도(backIn)와
   * 그 근처인 정도(bodyHold·backHold)를 계산해 둔다.
   *   bodyHold: bodyIn 을 BODY.hold 반경으로 두 번 흐려 넓힌 값. 목에서 얼굴 폭의 약 15%까지 1, 30%에서 0
   *   backHold: 같은 방법으로 BACK.hold 반경 (깎은 곳에서 얼굴 폭의 약 4%까지 1, 8%에서 0)
   * (얼굴 투명도 지도도 이 지도를 반영해 다시 만들어야 한다 → main.js 가 makeFaceMask 를 다시 부른다)
   * @param {{width:number, height:number, data:Uint8Array, back:Uint8Array}} map body-segmenter.js 의 결과
   */
  setBodyMap(map) {
    this.bodyMap = map;
    const { rest, bodyIn, bodyHold, backIn, backHold, faceIn, count } = this;
    if (!this.faceInfo.length) return;
    for (let i = 0; i < count; i++) {
      // faceIn 이 1보다 작으면 윤곽 바깥 → 깊이 계산을 건너뛴다
      bodyIn[i] = this.bodyCutAt(rest[i * 2], rest[i * 2 + 1], faceIn[i] >= 1);
      // 배경은 배경 층이 볼을 따라가는 곳(faceIn > 0)만 보면 된다
      backIn[i] = faceIn[i] > 0 ? this.backCutAt(rest[i * 2], rest[i * 2 + 1], faceIn[i] >= 1) : 0;
    }
    this.spreadHold(bodyIn, bodyHold, BODY.hold);
    this.spreadHold(backIn, backHold, BACK.hold);
  }

  /** src 를 reach(얼굴 폭 대비) 반경으로 두 번 흐려 넓힌 값 → dst (가장자리, 흐린 값 약 0.5 보다 넓게 1) */
  spreadHold(src, dst, reach) {
    const { count, cols, rows } = this;
    const minFw = Math.min(...this.faceInfo.map((f) => f.fw));
    const R = Math.max(1, Math.round((reach * minFw) / Math.max(this.cellW, this.cellH)));
    const tmp = new Float32Array(count);
    const all = [0, cols - 1, 0, rows - 1];
    dst.set(src);
    blurGrid(dst, dst, tmp, cols, all, R);
    blurGrid(dst, dst, tmp, cols, all, R);
    for (let i = 0; i < count; i++) dst[i] = Math.max(src[i], Math.min(1, dst[i] * 4));
  }

  /** 몸·배경 지도(arr)에서 사진 좌표 (x, y)의 확률 (0~1) */
  mapAt(arr, x, y) {
    const map = this.bodyMap;
    const mx = Math.min(map.width - 1, Math.max(0, Math.floor((x * map.width) / this.photoW)));
    const my = Math.min(map.height - 1, Math.max(0, Math.floor((y * map.height) / this.photoH)));
    return arr[my * map.width + mx] / 255;
  }

  /**
   * 사진 좌표 (x, y)를 볼 옆 띠에서 깎는 정도 (0~1) = 배경일 확률 × 윤곽 안쪽 깊이 제한 (BACK)
   * @param {boolean} maybeInside 얼굴 윤곽 안일 수도 있으면 true (false 면 깊이 계산을 건너뛴다)
   */
  backCutAt(x, y, maybeInside = true) {
    const cut = smooth01((this.mapAt(this.bodyMap.back, x, y) - BACK.lo) / (BACK.hi - BACK.lo));
    if (cut <= 0 || !maybeInside) return cut;
    let keep = 1;
    this.silhouettes.forEach((hull, k) => {
      const { inside, edge } = hullDistance(hull, x, y);
      const fw = this.faceInfo[k].fw;
      if (inside) keep = Math.min(keep, 1 - smooth01((edge - BACK.rim * fw) / ((BACK.rimEnd - BACK.rim) * fw)));
    });
    return cut * keep;
  }

  /** 사진 좌표 (x, y)를 얼굴 층에서 빼는 정도 (0~1) = 몸일 확률 × 윤곽 안쪽 깊이 제한 (BODY) */
  bodyCutAt(x, y, maybeInside = true) {
    const cut = smooth01((this.mapAt(this.bodyMap.data, x, y) - BODY.lo) / (BODY.hi - BODY.lo));
    if (cut <= 0 || !maybeInside) return cut;
    // 얼굴 안으로 BODY.rim 넘게 들어간 곳은 빼지 않는다 (AI 실수로 얼굴에 구멍이 나지 않게)
    let keep = 1;
    this.silhouettes.forEach((hull, k) => {
      const { inside, edge } = hullDistance(hull, x, y);
      if (inside) keep = Math.min(keep, 1 - smooth01(edge / (BODY.rim * this.faceInfo[k].fw)));
    });
    return cut * keep;
  }

  /** 다각형 주변(reach 이내) 사각형 안의 정점마다 fn(i) */
  forEachNear(hull, reach, fn) {
    const xs = hull.map((p) => p.x);
    const ys = hull.map((p) => p.y);
    const c0 = Math.max(0, Math.floor((Math.min(...xs) - reach) / this.cellW));
    const c1 = Math.min(this.cols - 1, Math.ceil((Math.max(...xs) + reach) / this.cellW));
    const r0 = Math.max(0, Math.floor((Math.min(...ys) - reach) / this.cellH));
    const r1 = Math.min(this.rows - 1, Math.ceil((Math.max(...ys) + reach) / this.cellH));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) fn(r * this.cols + c);
    }
  }

  /**
   * 얼굴 층을 오려 낼 '얼굴 투명도 지도' (255 = 얼굴, 0 = 배경). 얼굴이 없으면 null
   * @returns {{width:number, height:number, data:Uint8Array}|null}
   */
  makeFaceMask() {
    if (!this.silhouettes.length) return null;
    const s = Math.min(1, 1024 / Math.max(this.photoW, this.photoH)); // 너무 크면 줄여서 (가장자리는 부드러워짐)
    const w = Math.max(1, Math.round(this.photoW * s));
    const h = Math.max(1, Math.round(this.photoH * s));
    // 경계는 아주 살짝 흐린다(칼로 오린 듯한 계단 대신 매끈한 선). 흐림은 상자 흐림 2번 → 반경 × 2 만큼 번진다.
    const minFw = Math.min(...this.faceInfo.map((f) => f.fw));
    const radius = Math.max(1, Math.round(minFw * 0.006 * s));
    // 흐림이 윤곽 '바깥쪽'에서만 일어나도록, 윤곽을 (번지는 폭 + 여유 얼굴 폭 1%)만큼 넓혀서 칠한다.
    //   얼굴 윤곽 점은 실제 볼 끝선과 거의 같은 곳에 있는 사진이 많아서(원본 사진 오른쪽 볼: 1px 차이),
    //   윤곽을 기준으로 안팎으로 흐리면 실제 볼 끝선이 반투명해진다. 가만히 있을 땐 밑에 같은 그림이 있어 안 보이지만,
    //   볼을 늘리면 반투명한 끝선이 머리카락 위로 나가서 끝선이 뿌옇고 옅어 보였다.
    const grow = 2 * radius + 1 + Math.round(minFw * 0.01 * s);
    // 목 지도가 나중에 오면 이 함수를 다시 부르는데, 목 빼기 전까지는 늘 같은 결과라서 처음 만든 것을 다시 쓴다
    //   (처음부터 다시 만들면 이 PC에서도 약 0.1초 화면이 멈췄다)
    if (this.baseMask) return this.cutBodyFromMask(this.baseMask.slice(), w, h, s, radius, grow);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2 * grow; // 선 굵기의 절반이 바깥으로 나간다
    ctx.lineJoin = 'round';
    for (const hull of this.silhouettes) {
      ctx.beginPath();
      hull.forEach((p, k) => (k ? ctx.lineTo(p.x * s, p.y * s) : ctx.moveTo(p.x * s, p.y * s)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) data[i] = rgba[i * 4];
    boxBlur(data, w, h, radius);
    boxBlur(data, w, h, radius); // 두 번 하면 상자 모양이 아니라 종 모양으로 부드러워진다

    // 귀 옆에서는 얼굴 층을 윤곽 '바깥'으로 넓히지 않는다 — 넓힌 띠에 귀 앞쪽이 들어가서,
    //   볼을 늘릴 때 귀 일부가 볼에 붙어 같이 끌려 나갔다. 귀는 배경 층에 제자리로 남고, 늘린 볼이 그 앞을 덮는다.
    //   (윤곽 안쪽까지 오려 내면 늘릴 때 볼 끝선에 계단처럼 파인 자국이 생겨서, 윤곽 바깥의 띠만 없앤다.
    //    귀 영역 끝에서는 EAR.cut 에 걸쳐 원래 띠로 부드럽게 돌아간다)
    const edge = 2 * radius + 1; // 윤곽 밖으로 이 폭 안에서 0이 된다
    for (const { hull, fw, k: fi } of this.earHulls) {
      const ear = hull.map((p) => ({ x: p.x * s, y: p.y * s }));
      const sil = this.silhouettes[fi].map((p) => ({ x: p.x * s, y: p.y * s }));
      const f = Math.max(1, EAR.cut * fw * s);
      const xs = ear.map((p) => p.x);
      const ys = ear.map((p) => p.y);
      const x0 = Math.max(0, Math.floor(Math.min(...xs) - f));
      const x1 = Math.min(w - 1, Math.ceil(Math.max(...xs) + f));
      const y0 = Math.max(0, Math.floor(Math.min(...ys) - f));
      const y1 = Math.min(h - 1, Math.ceil(Math.max(...ys) + f));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const k = y * w + x;
          if (data[k] === 0) continue;
          const out = hullDistance(sil, x + 0.5, y + 0.5);
          if (out.inside) continue; // 윤곽 안(볼)은 그대로
          const cut = 1 - smooth01(hullDistance(ear, x + 0.5, y + 0.5).dist / f); // 귀 영역 1 → 밖 0
          if (cut > 0) data[k] = Math.round(data[k] * (1 - cut * smooth01(out.dist / edge)));
        }
      }
    }

    // 귀 앞: 사진에서 찾은 볼–귀 경계 바깥(귀 쪽)은 윤곽 안쪽이라도 얼굴 층에서 뺀다 (ear-edge.js).
    //   윤곽 점이 실제 경계보다 귀 쪽에 찍힌 사진에서, 그 사이 귀 앞쪽 조각이 볼 끝에 붙어 끌려 나갔다.
    //   경계는 EAR_RAMP(얼굴 폭 대비) 폭으로 아주 살짝 흐린다
    for (const { polygon, fw } of this.earEdges) {
      const r = Math.max(1, Math.round(EAR_RAMP * fw * s));
      const poly = polygon.map((p) => ({ x: p.x * s, y: p.y * s }));
      const px = poly.map((p) => p.x);
      const py = poly.map((p) => p.y);
      const ex0 = Math.max(0, Math.floor(Math.min(...px)) - 2 * r - 1);
      const ey0 = Math.max(0, Math.floor(Math.min(...py)) - 2 * r - 1);
      const ex1 = Math.min(w, Math.ceil(Math.max(...px)) + 2 * r + 1);
      const ey1 = Math.min(h, Math.ceil(Math.max(...py)) + 2 * r + 1);
      const ew = ex1 - ex0;
      const eh = ey1 - ey0;
      if (ew <= 0 || eh <= 0) continue;
      const ec = document.createElement('canvas');
      ec.width = ew;
      ec.height = eh;
      const eg = ec.getContext('2d', { willReadFrequently: true });
      eg.fillStyle = '#fff';
      eg.translate(-ex0, -ey0);
      eg.beginPath();
      poly.forEach((p, k) => (k ? eg.lineTo(p.x, p.y) : eg.moveTo(p.x, p.y)));
      eg.closePath();
      eg.fill();
      const px4 = eg.getImageData(0, 0, ew, eh).data;
      const cut = new Uint8Array(ew * eh);
      for (let j = 0; j < ew * eh; j++) cut[j] = px4[j * 4];
      boxBlur(cut, ew, eh, r);
      for (let y = 0; y < eh; y++) {
        for (let x = 0; x < ew; x++) {
          const c = cut[y * ew + x];
          if (c === 0) continue;
          const k = (y + ey0) * w + x + ex0;
          data[k] = Math.round((data[k] * (255 - c)) / 255);
        }
      }
    }

    this.baseMask = data.slice();
    return this.cutBodyFromMask(data, w, h, s, radius, grow);
  }

  /**
   * 사진에서 찾은 볼–귀 경계를 받아 둔다 (makeFaceMask 보다 먼저 불러야 반영된다)
   * @param {Array<{fw:number, polygon:Array<{x:number,y:number}>}>} edges ear-edge.js 의 findEarEdges 결과
   */
  setEarEdges(edges) {
    this.earEdges = edges || [];
    this.baseMask = null;
  }

  /**
   * 얼굴 투명도 지도에서 목(BODY)과 볼 옆 띠의 배경(BACK)을 뺀다 (몸 구분 setBodyMap 이 끝난 뒤에만, 아니면 그대로 돌려줌)
   * @param {Uint8Array} data 얼굴 투명도 지도 (w × h, 이 안을 고친다)
   * @param {number} s 사진 → 지도 배율
   * @param {number} radius 테두리 흐림 반경 (지도 픽셀)
   * @param {number} grow 윤곽을 넓혀 칠한 폭 (지도 픽셀)
   */
  cutBodyFromMask(data, w, h, s, radius, grow) {
    if (this.bodyMap) {
      const minFw = Math.min(...this.faceInfo.map((f) => f.fw));
      // 얼굴 둘레(넓힌 띠와 흐림 폭 포함)만 계산한다 — 사진 전체를 돌면 그만큼 화면이 잠깐 멈췄다
      const pad = 6 * grow + 2 * radius + 2;
      let bx0 = Infinity;
      let by0 = Infinity;
      let bx1 = -Infinity;
      let by1 = -Infinity;
      for (const hull of this.silhouettes) {
        for (const p of hull) {
          bx0 = Math.min(bx0, p.x * s);
          by0 = Math.min(by0, p.y * s);
          bx1 = Math.max(bx1, p.x * s);
          by1 = Math.max(by1, p.y * s);
        }
      }
      bx0 = Math.max(0, Math.floor(bx0 - pad));
      by0 = Math.max(0, Math.floor(by0 - pad));
      bx1 = Math.min(w, Math.ceil(bx1 + pad));
      by1 = Math.min(h, Math.ceil(by1 + pad));
      const bw = bx1 - bx0;
      const bh = by1 - by0;
      if (bw > 0 && bh > 0) {
        const canvas = document.createElement('canvas');
        canvas.width = bw;
        canvas.height = bh;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff';
        ctx.translate(-bx0, -by0);
        for (const hull of this.silhouettes) {
          ctx.beginPath();
          hull.forEach((p, k) => (k ? ctx.lineTo(p.x * s, p.y * s) : ctx.moveTo(p.x * s, p.y * s)));
          ctx.closePath();
          ctx.fill(); // 넓히지 않은 윤곽 안쪽 (테두리 칸은 덮인 만큼 회색)
        }
        const inside = ctx.getImageData(0, 0, bw, bh).data;
        // 윤곽 안쪽으로 BODY.rim·BACK.rimEnd 보다 깊은 곳(흰색)은 아무것도 빼지 않는다 → 계산을 건너뛴다
        //   (픽셀마다 윤곽까지 거리를 재면 큰 얼굴 사진에서 0.1초 넘게 화면이 멈췄다)
        ctx.strokeStyle = '#000';
        ctx.lineJoin = 'round';
        this.silhouettes.forEach((hull, k) => {
          ctx.lineWidth = 2 * Math.max(BODY.rim, BACK.rimEnd) * this.faceInfo[k].fw * s + 2;
          ctx.beginPath();
          hull.forEach((p, n) => (n ? ctx.lineTo(p.x * s, p.y * s) : ctx.moveTo(p.x * s, p.y * s)));
          ctx.closePath();
          ctx.stroke();
        });
        const deep = ctx.getImageData(0, 0, bw, bh).data;

        const cut = new Uint8Array(bw * bh); // 목이라서 빼는 정도 (0~255)
        const back = new Uint8Array(bw * bh); // 볼 옆 띠의 배경이라서 깎는 정도 (0~255)
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            const j = y * bw + x;
            if (deep[j * 4] === 255) continue;
            const px = (x + bx0 + 0.5) / s;
            const py = (y + by0 + 0.5) / s;
            const maybeInside = inside[j * 4] > 0;
            if (data[(y + by0) * w + x + bx0] > 0) cut[j] = Math.round(255 * this.bodyCutAt(px, py, maybeInside));
            // 배경은 얼굴 층 밖까지 계산한다 — 아래 흐림이 얼굴 층 바깥 테두리에서 약해지지 않게
            back[j] = Math.round(255 * this.backCutAt(px, py, maybeInside));
          }
        }
        // 빼는 경계도 얼굴 테두리처럼 아주 살짝 흐린다 (턱 밑 경계가 배경 위로 나갈 때 매끈하게)
        boxBlur(cut, bw, bh, radius);
        // 윤곽 바깥 띠(넓혀 칠한 곳)는 목 옆이면 목이 아니어도 뺀다.
        //   턱 모서리에서는 띠에 목 뒤 의자·배경이 들어가는데, 목만 빼면 그 조각만 얼굴 층에 남아
        //   볼을 늘릴 때 턱 끝에 검은 조각이 붙어 끌려 나갔다.
        const near = cut.slice();
        boxBlur(near, bw, bh, 2 * grow); // 목에서 띠 폭(약 2 × grow) 안쪽이면 0보다 크다
        // 배경은 AI가 찾은 볼 끝선(깎는 정도 절반)에서 바깥으로 BACK.keep 에 걸쳐 0 → 1 로 깎는다:
        //   흐린 뒤 절반 넘는 곳만 깎으면, 경계가 그만큼 바깥으로 물러나고 매끈해진다 (작은 얼룩도 사라진다)
        const keep = Math.max(1, Math.round(BACK.keep * minFw * s));
        boxBlur(back, bw, bh, keep);
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            const k = (y + by0) * w + x + bx0;
            if (data[k] === 0) continue;
            const j = y * bw + x;
            const out = 1 - inside[j * 4] / 255; // 윤곽 바깥이면 1
            const b = smooth01((back[j] / 255 - 0.5) * 2);
            const c = Math.max(cut[j] / 255, out * Math.min(1, (near[j] / 255) * 4), b);
            if (c > 0) data[k] = Math.round(data[k] * (1 - c));
          }
        }
      }
    }

    return { width: w, height: h, data };
  }

  /**
   * 핸들(잡은 볼)들의 현재 이동량으로 정점 위치를 다시 계산한다.
   * @param {Array<{cx,cy,px,py,gx,gy,dx,dy,r,limit,face,side}>} handles 사진 좌표 (physics.js 의 toWarp)
   */
  update(handles) {
    const { cols, rest, positions, positionsBg, dispX, dispY, shade, height } = this;

    // ① 지난 프레임에 움직였던 정점을 원래 자리로
    for (const [c0, c1, r0, r1] of this.lastRects) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          positions[i * 2] = positionsBg[i * 2] = this.positionsHair[i * 2] = rest[i * 2];
          positions[i * 2 + 1] = positionsBg[i * 2 + 1] = this.positionsHair[i * 2 + 1] = rest[i * 2 + 1];
          dispX[i] = 0;
          dispY[i] = 0;
        }
      }
    }
    if (this.lastShadeRect) {
      const [c0, c1, r0, r1] = this.lastShadeRect;
      for (let r = r0; r <= r1; r++) {
        shade.fill(1, r * cols + c0, r * cols + c1 + 1);
        height.fill(0, r * cols + c0, r * cols + c1 + 1);
      }
    }

    // ② 핸들마다: 늘리기 성분 + 찌부 성분
    const rects = [];
    const squeeze = this.faceInfo.map(() => ({ left: 0, right: 0 })); // 얼굴마다 양쪽 볼의 찌부 정도(0~1)
    let skinSum = 0; // 움직이는 얼굴들의 폭 합계 (음영 계산의 길이 기준)
    let skinCount = 0;
    const pulls = this.faceInfo.map(() => ({ left: null, right: null })); // 입 연동용 '늦은' 늘리기 이동량
    for (const h of handles) {
      // 톡 친 자국 (볼이 가만히 있어도 생긴다)
      if (h.pokes && h.pokes.length) {
        // 자국이 여러 개여도 범위는 하나로 합친다 (겹친 범위를 여러 번 계산하지 않게)
        let box = null;
        for (const p of h.pokes) {
          const [a0, a1, b0, b1] = this.addPoke(p, h.r);
          box = box ? [Math.min(box[0], a0), Math.max(box[1], a1), Math.min(box[2], b0), Math.max(box[3], b1)] : [a0, a1, b0, b1];
        }
        rects.push(box);
        skinSum += h.r / 0.42; // 얼굴 폭 (r = 얼굴 폭의 42%)
        skinCount++;
      }
      // 볼도, 입이 느끼는 이동량도 거의 0이면 건너뜀
      if (Math.hypot(h.dx, h.dy) < 0.01 && Math.hypot(h.mdx, h.mdy) < 0.01) continue;
      const info = this.faceInfo[h.face];
      // 입 쪽 방향 u (누르는 곳 → 입 가운데): 파이는 '띠'의 모양을 정한다
      let ux = h.gx - h.px;
      let uy = h.gy - h.py;
      const uLen = Math.hypot(ux, uy) || 1;
      ux /= uLen;
      uy /= uLen;
      // 찌부 방향 n: 입의 가로축을 따라 '얼굴 가운데 쪽'. 손가락이 이 방향으로 민 만큼만 찌부가 된다.
      // (입 가운데를 기준으로 하면 입이 볼보다 아래에 있어서, '아래로 당기기'에도 찌부가 섞여 입이 오므라든다)
      let nx = ux;
      let ny = uy;
      if (info) {
        const sign = (info.mx - h.px) * info.ex + (info.my - h.py) * info.ey >= 0 ? 1 : -1;
        nx = sign * info.ex;
        ny = sign * info.ey;
        skinSum += info.fw;
        skinCount++;
      }
      // 볼 이동량(d)과 입이 느끼는 이동량(m, 한 박자 늦음)을 각각 찌부/늘리기로 나눈다
      const A = splitMove(h.dx, h.dy, nx, ny, h.limit);
      const M = splitMove(h.mdx, h.mdy, nx, ny, h.limit);

      // 늘리기를 다시 '위로 가는 성분'과 나머지(바깥·아래)로 나눈다
      const upX = info ? info.upX : 0;
      const upY = info ? info.upY : -1;
      const Au = splitLift(A.x, A.y, upX, upY, h.limit);
      const Mu = splitLift(M.x, M.y, upX, upY, h.limit);
      if (Math.hypot(Au.x, Au.y) > 0.01 || Math.hypot(Mu.x, Mu.y) > 0.01) {
        rects.push(this.addStretch(h.cx, h.cy, h.r, Au.x, Au.y, Mu.x, Mu.y, info, STRETCH));
      }
      if (Au.lift > 0.01 || Mu.lift > 0.01) {
        rects.push(this.addStretch(h.cx, h.cy, h.r, upX * Au.lift, upY * Au.lift, upX * Mu.lift, upY * Mu.lift, info, LIFT));
        // 볼 뭉침은 '제한 전' 위로 간 양(rise)으로: 볼은 눈에 막혀 더 못 올라가도, 더 밀면 볼이 더 동그랗게 뭉친다
        if (Au.rise > 0.01 && info) rects.push(this.addApple(h, info, Au.rise));
      }
      if ((A.s > 0.01 || M.s > 0.01) && info) {
        rects.push(this.addPush(h, info, ux, uy, nx, ny, A.s, M.s));
        if (A.s > 0.01) rects.push(this.addPuff(h, info, ux, uy, A.s));
        squeeze[h.face][h.side] += Math.min(1, M.s / h.limit); // 입 모임도 한 박자 늦게
      }
      // 입 연동: x, y = 실제로 움직인 늦은 이동량, rise = 위로 민 양(제한 전) → 웃는 입꼬리용
      if (info) pulls[h.face][h.side] = { x: Mu.x + upX * Mu.lift, y: Mu.y + upY * Mu.lift, rise: Mu.rise, limit: h.limit };
    }
    this.faceInfo.forEach((info, k) => {
      const sq = squeeze[k];
      if (sq.left + sq.right > 0.001) rects.push(this.addPucker(info, sq.left, sq.right));
      const pl = pulls[k];
      if ((pl.left && Math.hypot(pl.left.x, pl.left.y) > 0.01) || (pl.right && Math.hypot(pl.right.x, pl.right.y) > 0.01)) {
        rects.push(addMouthLink(this, info, pl)); // 볼 → 입 연동 (입꼬리 따라가기, 입술 얇아짐)
      }
    });

    // ②¼ 턱 자리는 '안으로 들어가는' 움직임을 뺀다 → 찌부해도 턱이 V자로 좁아지지 않는다
    //   (바깥·아래로 늘리는 움직임은 그대로 → 볼을 늘리면 턱선이 같이 따라와 한 곡선으로 이어진다.
    //    볼 옆선 쪽은 턱 띠가 얇아 거의 그대로 들어간다)
    this.keepJawIn(rects);

    // ②½ 머리카락이 얹힌 곳은 움직임을 펴 준다 (펴진 만큼 범위 밖으로 번지므로 범위도 넓힌다)
    if (this.hairCover && rects.length) {
      const fw = skinCount ? skinSum / skinCount : 0;
      const R = Math.max(1, Math.round((HAIR_SMOOTH * fw) / Math.max(this.cellW, this.cellH)));
      for (let k = 0; k < rects.length; k++) {
        const [a, b, c, d] = rects[k];
        rects[k] = [Math.max(0, a - 2 * R), Math.min(cols - 1, b + 2 * R), Math.max(0, c - 2 * R), Math.min(this.rows - 1, d + 2 * R)];
      }
      this.smoothHair(mergeRects(rects), R);
    }

    // ③ 적용 + 접힘 검사
    //   λ(줄이는 비율)는 접힐 것 같으면 바로 내리고, 올릴 때는 한 프레임에 0.05씩만 올린다
    //   → 한계 근처에서 모양이 '툭툭' 튀지 않고 부드럽게 이어진다. (계산도 보통 1~2번이면 끝)
    // 겹치는 범위를 하나로 합쳐서 같은 정점을 여러 번 계산하지 않게
    const area = mergeRects(rects);
    let lambda = Math.min(1, this.lambda + LAMBDA_RISE);
    this.apply(area, lambda);
    if (this.hasFold(area)) {
      lambda = Math.min(lambda, this.lambda);
      this.apply(area, lambda);
      if (this.hasFold(area)) {
        // 접히지 않는 가장 큰 비율을 이분 탐색으로 찾는다 (6번 → 1/64 정밀도)
        let lo = 0;
        let hi = lambda;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) / 2;
          this.apply(area, mid);
          if (this.hasFold(area)) hi = mid;
          else lo = mid;
        }
        lambda = lo;
        this.apply(area, lambda);
      }
    }
    this.lambda = rects.length ? lambda : 1;

    // ④ 입체감: 높이 지도 → 빛 받는 정도(음영)
    const lastShade = this.lastShadeRect;
    const skin = (SHADE.skin * skinSum) / Math.max(1, skinCount);
    this.lastShadeRect = rects.length ? this.computeShading(rects, lambda, skin) : null;

    // ⑤ GPU에 다시 보낼 범위 = 지난번 + 이번에 건드린 행 전체
    const touched = [...this.lastRects, ...rects];
    if (lastShade) touched.push(lastShade);
    if (this.lastShadeRect) touched.push(this.lastShadeRect);
    let rMin = Infinity;
    let rMax = -Infinity;
    for (const [, , r0, r1] of touched) {
      rMin = Math.min(rMin, r0);
      rMax = Math.max(rMax, r1);
    }
    this.dirtyFrom = rMin === Infinity ? 0 : rMin * cols;
    this.dirtyTo = rMax === -Infinity ? 0 : (rMax + 1) * cols;
    this.lastRects = rects;
  }

  /**
   * 늘리기: 중심 (cx, cy) 의 물방울 모양 변형, 이동량 (vx, vy) — 입 주변은 늦은 이동량 (mx, my) 를 섞음
   * @param {{across:number, up:number, down:number}} range 얼굴 기준 가로·위·아래 범위 (r 대비)
   */
  addStretch(cx, cy, r, vx, vy, mx, my, info, range) {
    const { cols, rest, dispX, dispY, height } = this;
    // 얼굴 기준 가로(입 방향)·세로(위 방향). 직접 지정한 얼굴 정보가 없으면 화면 기준
    const ex = info ? info.ex : 1;
    const ey = info ? info.ey : 0;
    const upX = info ? info.upX : 0;
    const upY = info ? info.upY : -1;
    // 가로 범위: 입·코 쪽(across)과 얼굴 바깥쪽(out)을 따로
    const rIn = range.across * r;
    const rOut = range.out * r;
    const outSign = info ? Math.sign((cx - info.mx) * ex + (cy - info.my) * ey) : 0; // 얼굴 바깥 = 가로축의 이 부호 쪽
    const rx = Math.max(rIn, rOut);
    const rUp = range.up * r; // 위(눈) 쪽 범위
    const rDown = range.down * r; // 아래(턱) 쪽 범위 (바깥으로 늘릴 땐 넓어서 턱선이 같이 끌려온다)
    const rMean = (rx + rUp + rDown) / 3;
    const rect = this.rectAround(cx, cy, Math.max(rx, rUp, rDown));
    const [c0, c1, r0, r1] = rect;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        // (눈·코 고정은 apply 에서 처리. 여기서 건너뛰면 높이가 그 경계에서 뚝 끊겨 음영 줄무늬가 생긴다)
        const i = row * cols + c;
        const ox = rest[i * 2] - cx;
        const oy = rest[i * 2 + 1] - cy;
        const fxRaw = ox * ex + oy * ey;
        const fx = fxRaw / (fxRaw * outSign > 0 ? rOut : rIn); // 얼굴 기준 가로
        const fyRaw = ox * upX + oy * upY; // 얼굴 기준 세로 (위 +)
        const fy = fyRaw / (fyRaw > 0 ? rUp : rDown);
        const s2 = fx * fx + fy * fy;
        if (s2 >= 1) continue;
        // (1−s²)⁴: 가운데가 둥글게 솟고 바깥으로 길고 완만하게 퍼진다 → 잡은 곳이 가장 많이 나오고
        // 뿌리는 넓게 따라오는 '물방울(텐트)' 모양. (1−s²)² 는 가운데가 평평해서 볼이 '판째로' 밀려 혹처럼 보였다
        const t = 1 - s2;
        const w4 = t * t * t * t;
        // 입 주변(μ)은 '한 박자 늦은' 이동량을 섞는다 → 볼이 먼저 가고 입이 뒤따른다
        const mu = info ? mouthWeight(info, rest[i * 2], rest[i * 2 + 1]) : 0;
        const vX = vx + (mx - vx) * mu;
        const vY = vy + (my - vy) * mu;
        const p = Math.hypot(vX, vY);
        if (p < 1e-6) continue;
        const ax = vX / p;
        const ay = vY / p;
        // round: 당기는 방향의 '옆'(가로로 늘리면 위아래 = 얼굴 윤곽을 따라가는 쪽)만 꼭대기를 둥글게 채운다
        //   → 튀어나온 윤곽이 뾰족한 혹 대신 둥근 곡선. 당기는 방향 앞뒤(입꼬리 쪽)는 그대로라 입이 더 늘어나지 않는다
        //   perp = 얼굴 기준 좌표에서 당기는 방향에 수직인 성분, g = perp²/s² (0: 앞뒤, 1: 옆)
        let w = w4;
        if (range.round && s2 > 1e-9) {
          const aE = ax * ex + ay * ey;
          const aU = ax * upX + ay * upY;
          const perp = -fx * aU + fy * aE;
          w = w4 * (1 + range.round * (1 - w4) * ((perp * perp) / s2));
        }
        const along = p * w;
        // 늘어나는 쪽은 살짝 얇아지고 앞쪽은 살짝 두꺼워진다 (피부의 부피 보존)
        const al = (ox * ax + oy * ay) / rMean; // 당기는 방향 성분
        const be = (-ox * ay + oy * ax) / rMean; // 옆 성분
        const side = STRETCH_BULGE * p * 13.5 * al * be * w * (al > 0 ? 1 : 0.3);
        let mvx = ax * along - ay * side;
        let mvy = ay * along + ax * side;
        // 입은 옆으로 실제 늘어나는 만큼만: 입술·입꼬리 근처에서는 '가로' 성분을 줄인다 (위아래는 그대로 → 웃는/시무룩한 입은 유지)
        //   (예전엔 입꼬리가 볼의 절반 넘게 따라가서, 얼굴이 작은 사진에서 입이 1.5배 넘게 찢어져 보였다)
        if (info) {
          const lip = mouthSideDamp(info, rest[i * 2], rest[i * 2 + 1]);
          if (lip > 0) {
            const hx = mvx * ex + mvy * ey;
            mvx -= lip * hx * ex;
            mvy -= lip * hx * ey;
          }
        }
        dispX[i] += mvx;
        dispY[i] += mvy;
        height[i] += STRETCH.height * along; // 당겨진 피부가 살짝 솟은 능선 (아주 옅은 음영)
      }
    }
    return rect;
  }

  /**
   * ① 파임: 누르는 곳에서 입 쪽으로 이어진 띠가 손가락 방향(n)으로 들어간다.
   *    띠의 모양은 입 쪽 방향(u)을 따르고, 움직이는 방향은 손가락이 민 방향(n)
   */
  addPush(h, info, ux, uy, nx, ny, s, sMouth) {
    const { cols, rest, dispX, dispY, height } = this;
    const fw = info.fw;
    const dentR2 = (SQUEEZE.dentRadius * fw) ** 2;
    const cx = h.px;
    const cy = h.py;
    const ahead = Math.max(0.2 * fw, (h.gx - cx) * ux + (h.gy - cy) * uy); // 입 가운데에서 끝나도록
    const behind = SQUEEZE.behind * fw;
    const sideDown = SQUEEZE.side * fw;
    const sideUp = SQUEEZE.sideUp * fw;
    // 옆 좌표(be)가 + 일 때 위쪽인지 (볼 방향에 따라 다름)
    const plusIsUp = -uy * info.upX + ux * info.upY > 0;
    const sidePlus = plusIsUp ? sideUp : sideDown;
    const sideMinus = plusIsUp ? sideDown : sideUp;
    const p = Math.min(s * SQUEEZE.push, SQUEEZE.maxPush * ahead);
    const pMouth = Math.min(sMouth * SQUEEZE.push, SQUEEZE.maxPush * ahead); // 입 주변은 한 박자 늦게
    const rect = this.rectAround(cx, cy, Math.max(ahead, behind, sideDown, sideUp));
    const [c0, c1, r0, r1] = rect;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = rest[i * 2] - cx;
        const oy = rest[i * 2 + 1] - cy;
        const a = ox * ux + oy * uy;
        const al = a / (a > 0 ? ahead : behind);
        const b = -ox * uy + oy * ux;
        const be = b / (b > 0 ? sidePlus : sideMinus);
        const s2 = al * al + be * be;
        if (s2 >= 1) continue;
        // (1−s²)³: 가장자리에서 시작할 때 곡률까지 0이라, 얼굴 윤곽이 '꺾이지 않고' 부드럽게 들어간다
        const t = 1 - s2;
        const mu = mouthWeight(info, rest[i * 2], rest[i * 2 + 1]);
        // 턱 보호: 입 높이보다 아래로 갈수록 덜 밀린다
        const below = -((rest[i * 2] - info.mx) * info.upX + (rest[i * 2 + 1] - info.my) * info.upY);
        const jaw = 1 - SQUEEZE.jawKeep * smooth01(below / (SQUEEZE.jawFade * fw));
        // 옆선 덜 들어가기: 윤곽(및 바깥)은 edgeKeep, 안쪽으로 갈수록 1
        const edge = SQUEEZE.edgeKeep + (1 - SQUEEZE.edgeKeep) * this.faceDeep[i];
        const w = (p + (pMouth - p) * mu) * t * t * t * jaw * edge;
        dispX[i] += nx * w;
        dispY[i] += ny * w;
        // 손가락 자국: 누르는 곳이 오목하게 (높이를 낮춤 → 위쪽 벽은 그늘, 아래쪽은 빛)
        const d2 = (ox * ox + oy * oy) / dentR2;
        if (d2 < 1) height[i] -= SQUEEZE.dent * s * (1 - d2) * (1 - d2);
        // 밀려 쌓인 살: 손가락 앞쪽(입 쪽으로 띠의 40% 지점 근처)이 볼록하게 솟는다
        if (al > 0) {
          const k = (al - 0.4) / 0.35;
          if (k > -1 && k < 1) height[i] += SQUEEZE.roll * p * (1 - k * k) ** 2 * t * t * jaw;
        }
      }
    }
    return rect;
  }

  /** ② 볼 부풂: 손가락 위쪽(입 쪽으로 조금)을 중심으로 풍선처럼 바깥으로 퍼진다 */
  addPuff(h, info, ux, uy, s) {
    const { cols, rest, dispX, dispY, height } = this;
    const fw = info.fw;
    const cx = h.px + ux * SQUEEZE.puffIn * fw + info.upX * SQUEEZE.puffUp * fw;
    const cy = h.py + uy * SQUEEZE.puffIn * fw + info.upY * SQUEEZE.puffUp * fw;
    const R = SQUEEZE.puffRadius * fw;
    // 중심에서 거리 ρ 인 곳이 바깥으로 A·4.2·ρ(1−ρ²)³ 만큼 (ρ ≈ 0.38 에서 최대 A)
    // 세제곱이라 부푼 곳의 시작이 매끈하다 (윤곽이 물결치지 않게)
    const A = s * SQUEEZE.puff * 4.2;
    const rect = this.rectAround(cx, cy, R);
    const [c0, c1, r0, r1] = rect;
    const inv = 1 / R;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = (rest[i * 2] - cx) * inv;
        const oy = (rest[i * 2 + 1] - cy) * inv;
        const s2 = ox * ox + oy * oy;
        if (s2 >= 1) continue;
        const t = 1 - s2;
        const w = A * t * t * t;
        // 아래로 퍼지는 성분은 줄인다 (부푼 살이 턱을 밀어 내리지 않게 — 살은 위·앞으로 솟는다)
        let px = ox;
        let py = oy;
        const up = ox * info.upX + oy * info.upY;
        if (up < 0) {
          px -= (1 - SQUEEZE.puffDown) * up * info.upX;
          py -= (1 - SQUEEZE.puffDown) * up * info.upY;
        }
        dispX[i] += px * w;
        dispY[i] += py * w;
        height[i] += SQUEEZE.dome * s * t * t * t; // 부푼 볼은 둥근 언덕 (위는 빛, 아래는 그늘)
      }
    }
    return rect;
  }

  /** 위로 밀어 올린 볼: 눈 밑에서 살이 동그랗게 뭉친다 (볼 부풂과 같은 방식, 더 작고 약하게) */
  addApple(h, info, lift) {
    const { cols, rest, dispX, dispY, height } = this;
    const fw = info.fw;
    const cx = h.cx + info.upX * LIFT.appleUp * fw;
    const cy = h.cy + info.upY * LIFT.appleUp * fw;
    const R = LIFT.appleRadius * fw;
    const A = lift * LIFT.apple * 4.2; // ρ ≈ 0.38 에서 최대 lift × apple
    const outSign = Math.sign((h.cx - info.mx) * info.ex + (h.cy - info.my) * info.ey);
    const rect = this.rectAround(cx, cy, R);
    const [c0, c1, r0, r1] = rect;
    const inv = 1 / R;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = (rest[i * 2] - cx) * inv;
        const oy = (rest[i * 2 + 1] - cy) * inv;
        const s2 = ox * ox + oy * oy;
        if (s2 >= 1) continue;
        const t = 1 - s2;
        const t3 = t * t * t;
        // 얼굴 바깥쪽으로는 거의 안 민다 (윤곽이 머리카락 밑에서 각지게 튀어나오지 않게)
        let px = ox;
        let py = oy;
        const fxo = (ox * info.ex + oy * info.ey) * outSign;
        if (fxo > 0) {
          const k = (LIFT.appleOut - 1) * fxo;
          px += k * info.ex * outSign;
          py += k * info.ey * outSign;
        }
        dispX[i] += px * A * t3;
        dispY[i] += py * A * t3;
        height[i] += LIFT.dome * lift * t3;
      }
    }
    return rect;
  }

  /**
   * 톡 친 자국: 볼 부풂(addPuff)과 같은 모양을 반대로 — 가운데로 모이며 오목해졌다가, 튕길 땐 살짝 부푼다
   * @param {{x:number,y:number,z:number}} p 자국 (사진 좌표, 깊이 z)
   * @param {number} r 볼 변형 반경
   */
  addPoke(p, r) {
    const { cols, rest, dispX, dispY, height } = this;
    const R = POKE_SHAPE.radius * r;
    // 중심에서 거리 ρ(범위 대비)인 곳이 A·ρ·(1−ρ²)³ 만큼 바깥으로 → 가운데의 늘어난 비율 = 1 + A/R
    const A = -p.z * POKE_SHAPE.pinch * R;
    const depth = POKE_SHAPE.depth * r * p.z;
    const rect = this.rectAround(p.x, p.y, R);
    const [c0, c1, r0, r1] = rect;
    const inv = 1 / R;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = (rest[i * 2] - p.x) * inv;
        const oy = (rest[i * 2 + 1] - p.y) * inv;
        const s2 = ox * ox + oy * oy;
        if (s2 >= 1) continue;
        const t = 1 - s2;
        const t3 = t * t * t;
        dispX[i] += ox * A * t3;
        dispY[i] += oy * A * t3;
        height[i] -= depth * t3; // 눌린 곳은 오목 (위쪽 벽에 그늘), 튕길 땐 볼록
      }
    }
    return rect;
  }

  /** ③ 입 모임: 가로로 좁아지고 위아래로 두툼해진다. 한쪽만 누르면 반대쪽으로 밀린다 */
  addPucker(info, left, right) {
    const { cols, rest, dispX, dispY, height, chinHold, chinDownX, chinDownY } = this;
    const k = Math.min(1, (left + right) / 1.3); // 양쪽 다 세게 누르면 1
    const pout = SQUEEZE.pout * k * info.mh; // 입술이 앞으로 나온 높이
    const shift = (left - right) * SQUEEZE.shift * info.mh; // 왼쪽 볼을 누르면 오른쪽(+가로)으로
    const rx = 1.7 * info.mh; // 입 주변 영향 범위 (가로)
    const ry = 1.4 * info.mh; // (세로)
    const rx2 = 2.3 * info.mh; // 밀리는 범위 (조금 더 넓게)
    const ry2 = 1.8 * info.mh;
    const rect = this.rectAround(info.mx, info.my, Math.max(rx2, ry2));
    const [c0, c1, r0, r1] = rect;
    const { ex, ey, upX, upY } = info;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = rest[i * 2] - info.mx;
        const oy = rest[i * 2 + 1] - info.my;
        const x = ox * ex + oy * ey; // 입 기준 가로 좌표
        const y = ox * upX + oy * upY; // 입 기준 세로(위 +) 좌표
        const g = bump(Math.hypot(x / rx, y / ry));
        const g2 = bump(Math.hypot(x / rx2, y / ry2));
        if (g === 0 && g2 === 0) continue;
        const lx = -SQUEEZE.narrow * k * x * g + shift * g2; // 가로: 가운데로 모이고, 한쪽이면 밀림
        const ly = SQUEEZE.thick * k * y * g; // 세로: 위아래로 두툼하게
        let mx = lx * ex + ly * upX;
        let my = lx * ey + ly * upY;
        // 턱끝은 아래로 밀리지 않게 (고개 숙인 사진처럼 입과 턱끝이 가까울 때)
        const kc = chinHold[i];
        if (kc > 0) {
          const dd = mx * chinDownX[i] + my * chinDownY[i];
          if (dd > 0) {
            mx -= kc * dd * chinDownX[i];
            my -= kc * dd * chinDownY[i];
          }
        }
        dispX[i] += mx;
        dispY[i] += my;
        // 뽀뽀 입: 입술이 앞으로 동그랗게 나온다
        height[i] += pout * bump(Math.hypot(x / (1.25 * info.mh), y / (0.9 * info.mh)));
      }
    }
    return rect;
  }

  /**
   * 입체감 음영: 정점마다 '높이'를 정하고, 위에서 비추는 빛을 얼마나 받는지로 밝기를 정한다.
   *   높이 = ① 손가락 자국(오목) + ② 부푼 볼(볼록) + ③ 나온 입술(볼록)   — 각 add* 함수에서 더해 둔 값
   *   밝기 = 기울어진 면이 빛을 받는 정도 (위를 향한 면은 밝게, 아래를 향한 면은 어둡게)
   *          − 오목한 주름 속은 빛이 덜 들어가서 조금 더 어둡게
   *   (변형된 그물의 '넓이 변화'로 높이를 자동 계산하는 방법도 해 봤지만, 눈·코 고정 경계에서
   *    계단 무늬 얼룩이 생겨서 모양을 직접 정한 높이만 쓴다)
   * @param {number} scale 길이 기준 (움직이는 얼굴 폭 × SHADE.skin)
   * @returns {number[]} 음영을 계산한 범위 [c0, c1, r0, r1]
   */
  computeShading(rects, lambda, scale) {
    const { cols, rows, height, shade, shadeFade, cellW, cellH } = this;
    // 높이를 흐리는 반경 (칸 수) — 흐린 만큼 음영이 범위 밖으로 번지므로 범위도 그만큼 넓힌다
    const blurR = Math.max(1, Math.round(((SHADE.blur / SHADE.skin) * scale) / Math.max(cellW, cellH)));
    const pad = 2 * blurR + 1;
    let c0 = Infinity;
    let c1 = -Infinity;
    let r0 = Infinity;
    let r1 = -Infinity;
    for (const [a, b, c, d] of rects) {
      c0 = Math.min(c0, a);
      c1 = Math.max(c1, b);
      r0 = Math.min(r0, c);
      r1 = Math.max(r1, d);
    }
    c0 = Math.max(0, c0 - pad);
    c1 = Math.min(cols - 1, c1 + pad);
    r0 = Math.max(0, r0 - pad);
    r1 = Math.min(rows - 1, r1 + pad);
    const w = c1 - c0 + 1;
    const n = w * (r1 - r0 + 1);
    if (!this.hBuf || this.hBuf.length < n) {
      this.hBuf = new Float32Array(n);
      this.hTmp = new Float32Array(n);
    }
    const H = this.hBuf;
    const T = this.hTmp;

    // 높이 지도 (접힘 방지로 줄인 비율 λ 만큼 같이 줄인다)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) H[(r - r0) * w + (c - c0)] = height[r * cols + c] * lambda;
    }

    // 상자 흐림 두 번으로 부드럽게 (격자 무늬가 비치지 않게 + 높이가 좁게 꺾이는 곳이 '선'처럼 그늘지지 않게.
    //   예전 3×3 한 번은 찌부할 때 입꼬리 옆·턱 쪽으로 가는 어두운 곡선이 그어져 보였다)
    const rowsN = r1 - r0 + 1;
    const box = [0, w - 1, 0, rowsN - 1];
    blurGrid(H, H, T, w, box, blurR);
    blurGrid(H, H, T, w, box, blurR);

    // 빛 받는 정도 → 밝기
    const [lx, ly, lz] = LIGHT;
    const crease = SHADE.crease * scale;
    for (let y = 0; y < rowsN; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        const kl = x > 0 ? k - 1 : k;
        const kr = x < w - 1 ? k + 1 : k;
        const ku = y > 0 ? k - w : k;
        const kd = y < rowsN - 1 ? k + w : k;
        const hx = kr !== kl ? (H[kr] - H[kl]) / ((kr - kl) * cellW) : 0; // 가로 기울기
        const hy = kd !== ku ? (H[kd] - H[ku]) / (((kd - ku) / w) * cellH) : 0; // 세로 기울기
        // 면의 방향 (−hx, −hy, 1) 과 빛 방향의 내적 → 평평할 때(lz) 대비 비율
        const lit = (-hx * lx - hy * ly + lz) / Math.sqrt(1 + hx * hx + hy * hy);
        let v = 1 + SHADE.strength * (lit / lz - 1);
        // 오목한 곳(주변보다 낮은 골짜기)은 빛이 덜 들어간다
        const lap = (H[kr] + H[kl] - 2 * H[k]) / (cellW * cellW) + (H[kd] + H[ku] - 2 * H[k]) / (cellH * cellH);
        if (lap > 0) v -= crease * lap;
        const i = (r0 + y) * cols + c0 + x;
        shade[i] = 1 + (Math.min(SHADE.max, Math.max(SHADE.min, v)) - 1) * shadeFade[i];
      }
    }
    return [c0, c1, r0, r1];
  }

  /** 턱 자리를 넓게 흐린 곳(jawHold)에서 얼굴 안쪽으로 들어가는 성분을 뺀다 (②¼) — 찌부할 때 턱이 좁아져 뾰족해지지 않게 */
  keepJawIn(rects) {
    const { cols, dispX, dispY, jawHold, radX, radY } = this;
    for (const [c0, c1, r0, r1] of rects) {
      for (let r = r0; r <= r1; r++) {
        for (let i = r * cols + c0, end = r * cols + c1; i <= end; i++) {
          const k = jawHold[i];
          if (k <= 0) continue;
          const dn = dispX[i] * radX[i] + dispY[i] * radY[i];
          if (dn < 0) {
            dispX[i] -= k * dn * radX[i];
            dispY[i] -= k * dn * radY[i];
          }
        }
      }
    }
  }

  /**
   * 머리카락이 있는 정도(0~1)를 정점마다 기억해 둔다.
   * @param {{width:number, height:number, data:Uint8Array}} mask 머리카락 지도 (얼굴 안쪽도 지우지 않은 것)
   */
  setHairCover(mask) {
    const { cols, rows, rest, count, photoW, photoH } = this;
    const cover = new Float32Array(count);
    const sx = mask.width / photoW;
    const sy = mask.height / photoH;
    for (let i = 0; i < count; i++) {
      const mx = Math.min(mask.width - 1, Math.floor(rest[i * 2] * sx));
      const my = Math.min(mask.height - 1, Math.floor(rest[i * 2 + 1] * sy));
      cover[i] = mask.data[my * mask.width + mx] / 255;
    }
    // 머리카락 가장자리와 그 바로 옆 피부까지 '펴는 정도'가 서서히 바뀌게: 흐린 뒤 2배 (가장자리에서도 1)
    const tmp = new Float32Array(count);
    const all = [0, cols - 1, 0, rows - 1];
    blurGrid(cover, cover, tmp, cols, all, 2);
    blurGrid(cover, cover, tmp, cols, all, 2);
    for (let i = 0; i < count; i++) cover[i] = Math.min(1, cover[i] * 2);
    this.hairCover = cover;
  }

  /**
   * 머리카락이 얹힌 곳의 움직임 펴기: 이동량을 반경 R칸으로 흐린 값과 섞는다 (머리카락이 있는 만큼).
   *   찌부의 파임 띠는 볼 위쪽(눈 밑)에서 짧은 거리에 확 들어가서, 그 위에 얹힌 머리카락이 띠 모양 그대로
   *   '꺾여' 보였다. 머리카락은 피부처럼 접히지 않고 넓게 휘므로, 그 자리만 움직임을 부드럽게 편다.
   *   얼굴 층·배경 층·머리카락 층 모두 이 이동량을 쓰므로 층끼리 어긋나지 않는다.
   * @param {number[][]} area 합친 범위들 (mergeRects)
   * @param {number} R 흐림 반경 (칸 수)
   */
  smoothHair(area, R) {
    const { cols, count, dispX, dispY, hairCover } = this;
    if (!this.smX) {
      this.smX = new Float32Array(count);
      this.smY = new Float32Array(count);
      this.smT = new Float32Array(count);
    }
    const { smX, smY, smT } = this;
    for (const box of area) {
      // 이 범위에 머리카락이 없으면 건너뜀
      const [c0, c1, r0, r1] = box;
      let any = false;
      for (let r = r0; r <= r1 && !any; r++) {
        for (let i = r * cols + c0, end = r * cols + c1; i <= end; i++) {
          if (hairCover[i] > 0) {
            any = true;
            break;
          }
        }
      }
      if (!any) continue;
      blurGrid(dispX, smX, smT, cols, box, R);
      blurGrid(smX, smX, smT, cols, box, R);
      blurGrid(dispY, smY, smT, cols, box, R);
      blurGrid(smY, smY, smT, cols, box, R);
      for (let r = r0; r <= r1; r++) {
        for (let i = r * cols + c0, end = r * cols + c1; i <= end; i++) {
          const w = hairCover[i];
          if (w <= 0) continue;
          dispX[i] += (smX[i] - dispX[i]) * w;
          dispY[i] += (smY[i] - dispY[i]) * w;
        }
      }
    }
  }

  /** 원 (cx, cy, r) 을 덮는 정점 사각형 [c0, c1, r0, r1] */
  rectAround(cx, cy, r) {
    return [
      Math.max(0, Math.floor((cx - r) / this.cellW)),
      Math.min(this.cols - 1, Math.ceil((cx + r) / this.cellW)),
      Math.max(0, Math.floor((cy - r) / this.cellH)),
      Math.min(this.rows - 1, Math.ceil((cy + r) / this.cellH)),
    ];
  }

  /**
   * 이동량 × lambda 를 실제 위치에 적용
   *  · 얼굴 층: 눈·코 고정, 테두리 처리까지 한 이동량 그대로
   *  · 배경 층: 얼굴 안은 같게, 얼굴 밖은 '얼굴 쪽으로 끌려 들어오는' 성분만
   *  · 머리카락 층: 볼이 '바깥으로 미는' 성분만 (볼 위에 얹힌 머리카락이 밀려나듯이)
   */
  apply(rects, lambda) {
    const { cols, rest, positions, positionsBg, positionsHair, dispX, dispY, mobility, approachMob, awayX, awayY } = this;
    const { radX, radY, hairIn } = this;
    const { faceIn, outX, outY, photoW, photoH } = this;
    const invF = 1 / this.edgeFeather;
    for (const [c0, c1, r0, r1] of rects) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          const x = rest[i * 2];
          const y = rest[i * 2 + 1];
          let dx = dispX[i] * lambda;
          let dy = dispY[i] * lambda;
          // 눈·코 고정: 고정 영역 '쪽으로' 들어가는 성분은 approachMob, 나머지(옆으로 미끄러짐·멀어짐)는 mobility
          const m = mobility[i];
          const ma = approachMob[i];
          if (ma < 1) {
            const nx = awayX[i];
            const ny = awayY[i];
            const dn = dx * nx + dy * ny;
            if (dn < 0) {
              const tx = dx - dn * nx;
              const ty = dy - dn * ny;
              dx = tx * m + dn * nx * ma;
              dy = ty * m + dn * ny * ma;
            } else {
              dx *= m;
              dy *= m;
            }
          }
          // 왼쪽 테두리에서 오른쪽으로(안쪽으로) 움직이면 빈 곳이 생기므로 줄인다. 나머지 세 변도 같은 원리
          if (dx > 0) dx *= smooth01(x * invF);
          else if (dx < 0) dx *= smooth01((photoW - x) * invF);
          if (dy > 0) dy *= smooth01(y * invF);
          else if (dy < 0) dy *= smooth01((photoH - y) * invF);
          positions[i * 2] = x + dx;
          positions[i * 2 + 1] = y + dy;

          // 머리카락 층: 얼굴 위에 얹힌 머리카락(hairIn)은 피부와 똑같이 움직이고,
          // 그 밖은 피부와 같은 방향으로, 양은 '얼굴 안팎(rad)을 향한 정도'(|cos|)만큼만 따라간다.
          //   · 바깥으로 늘림: 볼 위의 머리카락이 둥글게 밀려나서 볼 윤곽과 함께 휘어진다
          //     (완전히 고정하면 볼이 머리카락 '밑'에서 튀어나와 윤곽에 각진 모서리가 생겼다)
          //   · 안으로 찌부: 눌린 볼을 따라 머리카락도 들어온다
          //     (고정하면 머리카락 가장자리의 살색 섞인 테두리가 어두운 머리카락 위에 남아 밝은 선이 보였다)
          //   · 위아래로 미끄러짐(rad 에 수직): 따라가지 않는다 → 머리카락이 공간째 휘어 보이지 않게
          //   방향을 rad 가 아니라 피부 방향으로 하는 이유: 턱 아래처럼 둘이 다른 곳에서 피부와 머리카락 사이가 벌어지지 않게
          //   (rad 길이는 얼굴에서 멀어질수록 0으로 줄어서, 얼굴에서 먼 머리카락은 그대로 있다)
          //   · 안으로 찌부할 때는 얼굴 위에 얹힌 머리카락(hairIn)만 따라오고, 얼굴 밖 머리카락은 제자리
          //     (예전엔 얼굴 폭의 60%까지 따라와서 옆머리가 물결처럼 휘었다. 반대로 얼굴 위 머리카락까지 덜 따라오게 하면,
          //      얼굴 층에 함께 그려진 같은 머리카락은 피부와 같이 움직여서 머리카락이 두 겹으로 보이고 테두리가 밝은 선으로 남았다)
          //   머리카락이 얹힌 곳은 움직임 자체를 미리 펴 둔다(smoothHair) → 찌부 띠 모양대로 꺾이지 않고 완만하게 휜다
          const len = Math.hypot(dx, dy);
          let follow = hairIn[i];
          if (len > 1e-6) {
            const dot = (dx * radX[i] + dy * radY[i]) / len;
            if (dot > 0) follow = Math.max(follow, dot * this.radFade[i]);
          }
          positionsHair[i * 2] = x + dx * follow;
          positionsHair[i * 2 + 1] = y + dy * follow;

          // 배경 층: 얼굴이 안으로 들어가며 생긴 빈틈만, 윤곽 바로 옆 좁은 띠의 배경을 늘려서 채운다
          //   (예전엔 볼이 미는 범위 전체에서 배경이 끌려 들어와, 찌부할 때 배경까지 같이 휘었다)
          //   목 근처(bodyHold)·볼 옆 띠에서 깎은 배경 근처(backHold)는 윤곽 안쪽이라도 얼굴 바깥처럼 다룬다
          //   — 얼굴 층에서 빼서 배경 층이 보이기 때문 (BODY, BACK)
          //   (윤곽 안쪽인 곳은 outX 가 없으므로 얼굴 가운데에서 바깥쪽 방향(rad)으로 '안으로 끌리는 양'만 따라간다)
          const fin = faceIn[i] * (1 - Math.max(this.bodyHold[i], this.backHold[i]));
          if (fin >= 1) {
            positionsBg[i * 2] = x + dx;
            positionsBg[i * 2 + 1] = y + dy;
          } else {
            let ox = outX[i];
            let oy = outY[i];
            let seam = this.seamFade[i];
            if (ox === 0 && oy === 0) {
              ox = radX[i];
              oy = radY[i];
              seam = 1;
            }
            const inward = Math.min(0, dx * ox + dy * oy) * seam; // 얼굴 쪽으로 끌리는 양 (음수)
            // 귀는 제자리 (얼굴 층이 귀 앞쪽을 덮지 않으므로, 귀가 끌려 들어오지 않게 배경 층에서 붙잡는다).
            //   윤곽 안쪽(faceIn 1)은 귀가 아니라 볼 가장자리라서 붙잡지 않는다 — 붙잡으면 찌부할 때 볼이 안으로 들어간
            //   자리에 원래 볼 끝이 제자리에 남아, 귀 아래에 살색 조각이 보였다 (BACK 으로 띠를 깎은 뒤 드러남)
            const keep = faceIn[i] >= 1 ? 1 : 1 - this.earPin[i] * (1 - fin);
            positionsBg[i * 2] = x + (fin * dx + (1 - fin) * inward * ox) * keep;
            positionsBg[i * 2 + 1] = y + (fin * dy + (1 - fin) * inward * oy) * keep;
          }
        }
      }
    }
  }

  /**
   * 얼굴 층에서 '보이는' 칸에 너무 찌그러지거나 뒤집힌 삼각형이 있는지.
   * (얼굴 밖 칸은 얼굴 층에서 투명하고, 배경 층은 얼굴에 가려지는 곳만 겹치므로 검사하지 않는다)
   */
  hasFold(rects) {
    const { cols, positions: p, visible } = this;
    const minCross = this.cellW * this.cellH * MIN_AREA_RATIO; // 외적 = 삼각형 넓이 × 2
    for (const [c0, c1, r0, r1] of rects) {
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          const i = r * cols + c;
          if (!(visible[i] | visible[i + 1] | visible[i + cols] | visible[i + cols + 1])) continue;
          const a = i * 2;
          const b = a + 2;
          const d = a + cols * 2;
          const e = d + 2;
          if (cross(p, a, b, d) < minCross || cross(p, b, e, d) < minCross) return true;
        }
      }
    }
    return false;
  }
}

/** 얼굴 윤곽선 점들의 가운데 */
function ovalCenter(face) {
  const pts = LM.faceOval.map((i) => face.landmarks[i]);
  return {
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  };
}

/**
 * 턱 띠: 턱 윤곽선(꺾은선)까지의 거리 dist (윤곽 다각형 sil 바깥은 0), 그 자리의 띠 두께 band, 두께 비율 taper (0~1, 점마다 정한 값을 선을 따라 잇는다)
 *   (fw = 얼굴 폭, 좌표와 같은 단위)
 */
function jawBand(line, sil, fw, x, y, depth = JAW_SHAPE.depth) {
  // 선분마다 거리와 두께 비율을 구하고, 두께 비율은 가까운 선분일수록 크게 섞는다.
  //   (가장 가까운 선분 하나의 값만 쓰면, 윤곽이 꺾이는 점 안쪽에서 가까운 선분이 바뀔 때 두께가 뚝 달라져
  //    오린 경계에 계단이 생겼다)
  const n = line.length - 1;
  const ds = JAW_TMP.d.length >= n ? JAW_TMP.d : (JAW_TMP.d = new Float64Array(n));
  const ws = JAW_TMP.w.length >= n ? JAW_TMP.w : (JAW_TMP.w = new Float64Array(n));
  let dist = Infinity;
  for (let k = 0; k < n; k++) {
    const a = line[k];
    const b = line[k + 1];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len2 = ex * ex + ey * ey || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / len2));
    const d = Math.hypot(a.x + t * ex - x, a.y + t * ey - y);
    ds[k] = d;
    ws[k] = a.w + t * (b.w - a.w);
    if (d < dist) dist = d;
  }
  const sigma = JAW_SHAPE.blend * fw;
  let sum = 0;
  let wsum = 0;
  for (let k = 0; k < n; k++) {
    const e = ds[k] - dist;
    if (e > 4 * sigma) continue;
    const g = Math.exp(-e / sigma);
    sum += g;
    wsum += g * ws[k];
  }
  const taper = wsum / sum;
  if (!hullDistance(sil, x, y).inside) dist = 0; // 얼굴 윤곽 바깥은 띠의 맨 바깥과 같게 (윤곽 밖 테두리도 다 오린다)
  return { dist, band: depth * fw * taper, taper };
}
const JAW_TMP = { d: new Float64Array(0), w: new Float64Array(0) }; // jawBand 계산용 (매번 새로 만들지 않게)

/** 귀 자리: 귀 쪽 윤곽 점과, 그 점에서 얼굴 바깥쪽으로 EAR.width 만큼 나간 점을 감싸는 다각형 */
function earHull(face, ids) {
  const c = ovalCenter(face);
  const fw = face.faceWidth;
  const pts = [];
  for (const i of ids) {
    const p = face.landmarks[i];
    const len = Math.hypot(p.x - c.x, p.y - c.y) || 1;
    const ux = (p.x - c.x) / len;
    const uy = (p.y - c.y) / len;
    for (const k of [0, EAR.width]) pts.push({ x: p.x + ux * k * fw, y: p.y + uy * k * fw });
  }
  return convexHull(pts);
}

/**
 * 얼굴 윤곽 다각형. AI 얼굴은 윤곽선 점(살짝 바깥으로 3% 넓힘. 귀 쪽 점은 넓히지 않고 1% 안으로 →
 * 귀가 얼굴 층에 섞여 볼을 따라 끌려가지 않게), 직접 지정한 얼굴은 볼·입 위치로 어림한 타원.
 */
function silhouetteOf(face) {
  if (face.landmarks) {
    const c = ovalCenter(face);
    return convexHull(
      LM.faceOval.map((i) => {
        const p = face.landmarks[i];
        const k = EAR_EDGE.has(i) ? 0.99 : 1.03;
        return { x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k };
      }),
    );
  }
  // 직접 지정한 얼굴: 리그가 정해 둔 타원 (face-rig.js 의 rigFromManual — 볼 크기 조절을 반영)
  const fw = face.faceWidth;
  let ux, uy, cx, cy, ra, rb;
  if (face.oval) {
    ({ ux, uy, cx, cy, a: ra, b: rb } = face.oval);
  } else {
    const ex = face.mouthRight.x - face.mouthLeft.x;
    const ey = face.mouthRight.y - face.mouthLeft.y;
    const len = Math.hypot(ex, ey) || 1;
    ux = ex / len;
    uy = ey / len;
    // 입보다 얼굴 폭의 25% 위가 얼굴 가운데쯤
    cx = face.mouthCenter.x + uy * 0.25 * fw;
    cy = face.mouthCenter.y - ux * 0.25 * fw;
    ra = 0.55 * fw;
    rb = 0.72 * fw;
  }
  const pts = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const x = Math.cos(a) * ra;
    const y = Math.sin(a) * rb;
    pts.push({ x: cx + x * ux - y * uy, y: cy + x * uy + y * ux });
  }
  return convexHull(pts);
}

/**
 * 볼록 다각형 hull 과 점 (x, y): 안에 있는지, 테두리까지 거리,
 * 가장 가까운 테두리 점 → (x, y) 벡터 (nx, ny)
 */
function hullDistance(hull, x, y) {
  let inside = true;
  let nearest = Infinity;
  let nx = 0;
  let ny = 0;
  for (let k = 0; k < hull.length; k++) {
    const p = hull[k];
    const q = hull[(k + 1) % hull.length];
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const vx = x - p.x;
    const vy = y - p.y;
    if (ex * vy - ey * vx < 0) inside = false; // 시계 반대 방향 다각형의 바깥쪽
    const el2 = ex * ex + ey * ey || 1;
    const t = Math.min(1, Math.max(0, (vx * ex + vy * ey) / el2));
    const ox = vx - ex * t;
    const oy = vy - ey * t;
    const dd = ox * ox + oy * oy;
    if (dd < nearest) {
      nearest = dd;
      nx = ox;
      ny = oy;
    }
  }
  // edge: 안에 있어도 테두리까지 거리 (dist 는 안에 있으면 0)
  const edge = Math.sqrt(nearest);
  return { inside, dist: inside ? 0 : edge, edge, nx, ny };
}

/** 벡터 배열을 길이 1로 */
function normalizeField(xs, ys) {
  for (let i = 0; i < xs.length; i++) {
    const len = Math.hypot(xs[i], ys[i]);
    if (len > 1e-9) {
      xs[i] /= len;
      ys[i] /= len;
    }
  }
}

/**
 * 점들을 감싸는 가장 작은 볼록 다각형 (Andrew 단조 사슬 알고리즘).
 * 결과는 (화면 좌표에서) 시계 반대 방향 = 외적이 양수인 순서
 */
function convexHull(points) {
  const pts = points.map((p) => ({ x: p.x, y: p.y })).sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const turn = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * 흑백 지도(Uint8Array)를 가로·세로로 평균 내어 흐리게 한다 (상자 흐림).
 * 이동 합계(sliding window)를 써서 반경이 커도 빠르다.
 */
function boxBlur(data, w, h, r) {
  const n = 2 * r + 1;
  // 가로: 줄마다 합계를 한 칸씩 밀고 간다 (사진 밖은 가장자리 값이 이어진다고 본다)
  const line = new Float64Array(w);
  for (let y = 0, o = 0; y < h; y++, o += w) {
    for (let x = 0; x < w; x++) line[x] = data[o + x];
    let sum = 0;
    for (let b = -r; b <= r; b++) sum += line[b < 0 ? 0 : b >= w ? w - 1 : b];
    for (let x = 0; x < w; x++) {
      data[o + x] = Math.round(sum / n);
      const add = x + r + 1;
      const sub = x - r;
      sum += line[add >= w ? w - 1 : add] - line[sub < 0 ? 0 : sub];
    }
  }
  // 세로: 열마다 따로 하면 메모리를 띄엄띄엄 읽어 느리다(큰 얼굴 사진에서 흐림 한 번에 약 10ms)
  //   → 모든 열의 합계를 한 줄씩 함께 밀고 간다 (결과는 같고 약 3배 빠르다)
  const src = data.slice();
  const sums = new Float64Array(w);
  for (let b = -r; b <= r; b++) {
    const o = (b < 0 ? 0 : b >= h ? h - 1 : b) * w;
    for (let x = 0; x < w; x++) sums[x] += src[o + x];
  }
  for (let y = 0, o = 0; y < h; y++, o += w) {
    const add = y + r + 1;
    const sub = y - r;
    const oa = (add >= h ? h - 1 : add) * w;
    const os = (sub < 0 ? 0 : sub) * w;
    for (let x = 0; x < w; x++) {
      data[o + x] = Math.round(sums[x] / n);
      sums[x] += src[oa + x] - src[os + x];
    }
  }
}

/**
 * 볼 이동량 (dx, dy) 를 찌부 성분 s(얼굴 가운데 쪽 n 방향, 0 이상)와 늘리기 성분 (x, y)로 나눈다.
 * 늘리기는 끝으로 갈수록 살짝 덜 늘어나게 완화한다 (STRETCH.soften).
 */
function splitMove(dx, dy, nx, ny, limit) {
  const s = Math.max(0, dx * nx + dy * ny);
  let x = dx - s * nx;
  let y = dy - s * ny;
  const len = Math.hypot(x, y);
  if (len > 1e-6) {
    const Ls = STRETCH.soften * limit;
    const k = (Ls * Math.tanh(len / Ls)) / len;
    x *= k * STRETCH.gain;
    y *= k * STRETCH.gain;
  }
  return { s, x, y };
}

/**
 * 늘리기 (x, y) 를 '위로 가는 성분' lift(0 이상, 부드럽게 제한)와 나머지 (x, y)로 나눈다.
 * rise 는 제한하기 전 위로 간 양 (볼 뭉침·웃는 입꼬리에 쓴다)
 */
function splitLift(x, y, upX, upY, limit) {
  const u = Math.max(0, x * upX + y * upY);
  const Lu = LIFT.limit * limit;
  return { lift: Lu * Math.tanh(u / Lu), rise: u, x: x - u * upX, y: y - u * upY };
}

/**
 * 범위 [c0, c1, r0, r1] 목록을 합친다: 모두 감싸는 사각형이 각 범위 넓이의 합보다 크게 넓지 않으면 그 하나로
 * (볼 늘리기·찌부·입 범위가 많이 겹쳐서, 따로 돌면 같은 정점을 2~4번 계산했다)
 */
/**
 * 격자의 한 부분 box = [c0, c1, r0, r1] 을 반경 R 상자 평균으로 흐린다 (가로 → 세로, 범위 밖은 가장자리 값).
 * src 와 out 이 같아도 된다 (tmp 를 거치므로). 배열은 한 줄에 cols 개씩인 격자.
 */
function blurGrid(src, out, tmp, cols, box, R) {
  const [c0, c1, r0, r1] = box;
  const inv = 1 / (2 * R + 1);
  for (let r = r0; r <= r1; r++) {
    const row = r * cols;
    let sum = 0;
    for (let k = -R; k <= R; k++) sum += src[row + Math.min(c1, Math.max(c0, c0 + k))];
    for (let c = c0; c <= c1; c++) {
      tmp[row + c] = sum * inv;
      sum += src[row + Math.min(c1, c + R + 1)] - src[row + Math.max(c0, c - R)];
    }
  }
  // 세로: 열마다 내려가지 않고 줄 단위로 '열 합계'를 굴린다 (메모리를 순서대로 읽어서 빠르다)
  const w = c1 - c0 + 1;
  if (BLUR_SUM.length < w) BLUR_SUM = new Float32Array(w * 2);
  const sum = BLUR_SUM;
  sum.fill(0, 0, w);
  for (let k = -R; k <= R; k++) {
    const o = Math.min(r1, Math.max(r0, r0 + k)) * cols + c0;
    for (let c = 0; c < w; c++) sum[c] += tmp[o + c];
  }
  for (let r = r0; r <= r1; r++) {
    const o = r * cols + c0;
    const add = Math.min(r1, r + R + 1) * cols + c0;
    const sub = Math.max(r0, r - R) * cols + c0;
    for (let c = 0; c < w; c++) {
      out[o + c] = sum[c] * inv;
      sum[c] += tmp[add + c] - tmp[sub + c];
    }
  }
}
let BLUR_SUM = new Float32Array(256); // blurGrid 의 열 합계 (재사용)

function mergeRects(rects) {
  if (rects.length < 2) return rects;
  let c0 = Infinity;
  let c1 = -Infinity;
  let r0 = Infinity;
  let r1 = -Infinity;
  let sum = 0;
  for (const [a, b, c, d] of rects) {
    c0 = Math.min(c0, a);
    c1 = Math.max(c1, b);
    r0 = Math.min(r0, c);
    r1 = Math.max(r1, d);
    sum += (b - a + 1) * (d - c + 1);
  }
  return (c1 - c0 + 1) * (r1 - r0 + 1) <= sum * 1.2 ? [[c0, c1, r0, r1]] : rects;
}

/** 0~1 로 자른 뒤 부드러운 S자 곡선 (smoothstep) */
function smooth01(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** 가운데 1, |t| ≥ 1 에서 0 인 둥근 언덕 모양 (1 − t²)² */
function bump(t) {
  const s = 1 - t * t;
  return s > 0 ? s * s : 0;
}

/** 삼각형 (i, j, k) 의 외적 = 넓이×2. 원래 방향이면 양수, 뒤집히면 음수 */
function cross(p, i, j, k) {
  return (p[j] - p[i]) * (p[k + 1] - p[i + 1]) - (p[j + 1] - p[i + 1]) * (p[k] - p[i]);
}
