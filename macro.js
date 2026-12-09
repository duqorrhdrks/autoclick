// 정각 클릭 매크로 (Windows 전용)
//
//   node macro.js record                         클릭할 위치 기록 (F8 = 현재 마우스 위치 추가, F9 = 끝)
//   node macro.js run                            12:00:00 정각에 실행 (PC 시계 기준)
//   node macro.js run --at 00:00:00              자정에 실행
//   node macro.js run --url https://예약사이트    그 사이트 서버 시계에 맞춰 실행
//   node macro.js run --test 5                   5초 뒤 바로 실행 (연습용)
//
// 실행 중 ESC = 중단. 위치는 positions.json에 저장되고 다음 실행 때 그대로 쓴다.

const koffi = require('koffi');
const fs = require('fs');
const path = require('path');

// ───────── 설정 ─────────
// 각 클릭 "직전"에 기다리는 시간(ms). 위치 개수보다 짧으면 마지막 값을 반복해서 쓴다.
//   [0]    1번(새로고침) 누르기 전: 0
//   [700]  새로고침 후 페이지가 뜰 때까지 기다렸다가 2번 클릭
//   [200]  그 다음 클릭들 사이 간격
const DELAYS_MS = [0, 700, 200];
const DEFAULT_AT = '12:00:00';
const OFFSET_MS = 0; // 정각보다 늦게(+) / 일찍(-) 시작하고 싶을 때
// ────────────────────────

const POS_FILE = path.join(__dirname, 'positions.json');

const user32 = koffi.load('user32.dll');
koffi.struct('POINT', { x: 'long', y: 'long' });
const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ POINT *p)');
const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)');
const mouse_event = user32.func('void __stdcall mouse_event(uint32 flags, uint32 dx, uint32 dy, uint32 data, uintptr_t extra)');
const GetAsyncKeyState = user32.func('int16 __stdcall GetAsyncKeyState(int vKey)');
try {
  // 화면 배율(125%, 150% 등)에서도 기록 좌표와 클릭 좌표가 같도록 실제 픽셀 좌표를 쓴다.
  user32.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t v)')(-4);
} catch { /* 구버전 Windows면 무시 */ }

const VK = { ESC: 0x1b, F8: 0x77, F9: 0x78 };
const LEFTDOWN = 0x0002, LEFTUP = 0x0004;

const now = () => performance.timeOrigin + performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isDown = (vk) => (GetAsyncKeyState(vk) & 0x8000) !== 0;
const fmt = (ms) => {
  const d = new Date(ms), p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
};

class Aborted extends Error {}
function checkEsc() { if (isDown(VK.ESC)) throw new Aborted(); }

function click(x, y) {
  SetCursorPos(x, y);
  mouse_event(LEFTDOWN, 0, 0, 0, 0);
  mouse_event(LEFTUP, 0, 0, 0, 0);
}

// 기다리는 동안에도 ESC를 받는다. 마지막 20ms는 바쁜 대기로 정확도를 높인다.
async function waitUntil(t) {
  while (t - now() > 20) { checkEsc(); await sleep(Math.min(10, t - now() - 20)); }
  while (now() < t) { /* spin */ }
}

// ───────── record ─────────
async function record() {
  console.log('클릭할 위치를 순서대로 기록합니다.');
  console.log('  1번 = 브라우저 새로고침 버튼(창 포커스도 같이 잡힘), 2번부터 = 누를 버튼들');
  console.log('  마우스를 올리고 F8 → 추가 / F9 → 끝 / ESC → 취소\n');
  const pts = [];
  let prev = { f8: false, f9: false };
  for (;;) {
    checkEsc();
    const f8 = isDown(VK.F8), f9 = isDown(VK.F9);
    if (f8 && !prev.f8) {
      const p = {}; GetCursorPos(p);
      pts.push({ x: p.x, y: p.y });
      console.log(`  ${pts.length}번: (${p.x}, ${p.y})`);
    }
    if (f9 && !prev.f9) {
      if (pts.length === 0) console.log('  아직 기록된 위치가 없습니다. F8로 먼저 추가하세요.');
      else break;
    }
    prev = { f8, f9 };
    await sleep(15);
  }
  fs.writeFileSync(POS_FILE, JSON.stringify(pts, null, 2));
  console.log(`\n${pts.length}개 위치를 ${POS_FILE}에 저장했습니다.`);
}

// ───────── 서버 시계 맞추기 ─────────
// 응답 헤더 Date는 초 단위라서, 초가 바뀌는 순간을 잡아 PC 시계와의 차이를 구한다(오차 수십 ms).
async function serverOffset(url) {
  const ask = async () => {
    const t0 = now();
    let res = await fetch(url, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
    if (!res || !res.headers.get('date')) res = await fetch(url, { cache: 'no-store' });
    const t1 = now();
    const d = res.headers.get('date');
    if (!d) throw new Error('응답에 Date 헤더가 없습니다. --url 없이 PC 시계로 실행하세요.');
    return { server: Date.parse(d), mid: (t0 + t1) / 2, rtt: t1 - t0 };
  };
  let prev = await ask();
  for (let i = 0; i < 60; i++) {
    await sleep(40);
    const cur = await ask();
    if (cur.server !== prev.server) {
      const boundaryLocal = (prev.mid + cur.mid) / 2; // 서버 초가 바뀐 순간(PC 시계 기준 추정)
      return { offset: cur.server - boundaryLocal, rtt: cur.rtt };
    }
    prev = cur;
  }
  throw new Error('서버 시간의 초 경계를 잡지 못했습니다.');
}

function targetEpoch(hms) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(hms);
  if (!m) throw new Error(`--at 형식이 잘못됐습니다: ${hms} (예: 12:00:00)`);
  const d = new Date();
  d.setHours(+m[1], +m[2], +(m[3] || 0), 0);
  return d.getTime();
}

// ───────── run ─────────
async function run(args) {
  if (!fs.existsSync(POS_FILE)) throw new Error('positions.json이 없습니다. 먼저 node macro.js record');
  const pts = JSON.parse(fs.readFileSync(POS_FILE, 'utf8'));
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

  let fireLocal;
  if (opt('--test')) {
    fireLocal = now() + Number(opt('--test')) * 1000;
  } else {
    let offset = 0;
    const url = opt('--url');
    if (url) {
      console.log('서버 시계 확인 중...');
      const s = await serverOffset(url);
      offset = s.offset;
      console.log(`  서버가 PC보다 ${offset >= 0 ? '빠름' : '느림'}: ${Math.abs(offset).toFixed(0)}ms (왕복 ${s.rtt.toFixed(0)}ms)`);
    }
    let t = targetEpoch(opt('--at') || DEFAULT_AT); // 서버 기준 목표 시각
    if (t + OFFSET_MS < now() + offset) {
      t += 24 * 3600 * 1000;
      console.log('  ※ 오늘 그 시각은 지났습니다. 내일 같은 시각으로 잡습니다.');
    }
    fireLocal = t + OFFSET_MS - offset;
  }

  console.log(`\n위치 ${pts.length}개: ${pts.map((p, i) => `${i + 1}(${p.x},${p.y})`).join(' ')}`);
  console.log(`실행 시각(PC 시계): ${fmt(fireLocal)}   ESC = 중단`);
  console.log('브라우저를 예약 페이지에 두고, 창 위치·크기를 기록할 때와 똑같이 두세요.\n');

  let lastSec = -1;
  while (fireLocal - now() > 1000) {
    checkEsc();
    const left = Math.ceil((fireLocal - now()) / 1000);
    if (left !== lastSec && (left <= 10 || left % 10 === 0)) { process.stdout.write(`\r  ${left}초 남음   `); lastSec = left; }
    await sleep(50);
  }
  await waitUntil(fireLocal);

  const log = [];
  let t = fireLocal;
  for (let i = 0; i < pts.length; i++) {
    t += DELAYS_MS[Math.min(i, DELAYS_MS.length - 1)];
    await waitUntil(t);
    click(pts[i].x, pts[i].y);
    log.push(`  ${i + 1}번 클릭 ${fmt(now())}`);
  }
  console.log('\n' + log.join('\n') + '\n완료.');
}

(async () => {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'record') await record();
    else if (cmd === 'run') await run(args);
    else console.log('사용법: node macro.js record | node macro.js run [--at HH:MM:SS] [--url 주소] [--test 초]');
  } catch (e) {
    console.log(e instanceof Aborted ? '\nESC로 중단했습니다.' : `\n오류: ${e.message}`);
    process.exitCode = 1;
  }
  process.exit();
})();
