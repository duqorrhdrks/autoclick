# escape-macro

정해진 시각에 브라우저 새로고침 버튼과 지정한 위치들을 순서대로 빠르게 클릭하는 Windows용 매크로입니다.

## 준비

- Windows
- Node.js 18 이상 (`fetch` 사용)

```powershell
npm install
```

## 사용법

1. 클릭할 위치 기록 — 마우스를 올리고 **F8**로 추가, **F9**로 끝냅니다. 1번은 브라우저 새로고침 버튼, 2번부터는 누를 버튼입니다.

   ```powershell
   node macro.js record
   ```

2. 연습 실행 — 5초 뒤 바로 실행합니다.

   ```powershell
   node macro.js run --test 5
   ```

3. 실전 실행

   ```powershell
   node macro.js run --at 12:00:00                       # PC 시계 기준
   node macro.js run --at 12:00:00 --url https://사이트   # 사이트 서버 시계 기준
   ```

실행 중 **ESC**를 누르면 멈춥니다. 기록한 위치는 `positions.json`에 저장됩니다(화면마다 달라서 저장소에는 올리지 않습니다).

## 설정 (`macro.js` 맨 위)

| 이름 | 기본값 | 뜻 |
|---|---|---|
| `DELAYS_MS` | `[0, 700, 200]` | 각 클릭 직전 대기(ms). 새로고침 뒤 페이지가 늦게 뜨면 두 번째 값을 늘립니다. |
| `DEFAULT_AT` | `12:00:00` | `--at`을 주지 않았을 때 실행 시각 |
| `OFFSET_MS` | `0` | 정각보다 늦게(+)/일찍(-) 시작 |

## 주의

- 기록할 때와 브라우저 창 위치·크기·확대 비율이 같아야 합니다.
- `--url`은 응답 헤더 `Date`로 서버 시계를 맞추므로 수십 ms 정도 오차가 있습니다.
- 매크로 사용이 허용된 곳에서만 쓰세요.
