# 포켓로그 어시스턴트

[포켓로그](https://pokerogue.net) 화면 위에 뜨는 읽기 전용 도우미입니다. 안드로이드 브라우저에서 유저스크립트로 동작합니다.
게임의 값을 읽어 보여주기만 하며, 입력을 대신하거나 세이브를 바꾸지 않습니다.

## 기능

| 탭 | 내용 |
| --- | --- |
| 전투 | 기술별 예상 데미지 범위, HP 비율, 확정/난수 N타, 급소 데미지, 보스 실드에 막히는 양, 상대 약점 |
| 융합 | 목표 융합체 수까지 필요한 유전자쐐기·재료 수, 파티 안의 모든 융합 조합 비교 |
| 최종 덱 | 지금 파티로 만들 수 있는 가장 좋은 융합 구성, 겹치는 약점, 공격 범위의 빈틈 |
| 엔드리스 | 다음 적 토큰·보스 웨이브, 현재 토큰 배율, 피해 감소 토큰을 무시하는 보유 기술 |

## 설치 (안드로이드 Chrome)

안드로이드 Chrome은 확장 프로그램을 지원하지 않아 북마크로 실행합니다. 페이지를 새로 열 때마다 한 번씩 눌러야 합니다.

1. 아무 페이지나 북마크에 추가한 뒤 편집해서 이름은 `도우미`, URL은 아래 코드로 바꿉니다.
   ```
   javascript:void(fetch('https://raw.githubusercontent.com/lywjkl2-rgb/porgast02131/main/dist/pokerogue-assistant.user.js').then(r=>{if(!r.ok)throw r.status;return r.text()}).then(t=>(0,eval)(t)).catch(e=>alert('어시스턴트 오류: '+e)))
   ```
2. <https://pokerogue.net>에서 게임이 켜지면 주소창에 `도우미`를 입력하고, 검색 제안이 아니라 **별표가 붙은 북마크**를 누릅니다.

## 설치 (안드로이드 Firefox, 자동 실행)

1. Firefox를 설치하고 메뉴 → 확장 기능에서 **Violentmonkey** 또는 **Tampermonkey**를 추가합니다.
2. Firefox에서 [`pokerogue-assistant.user.js`](https://raw.githubusercontent.com/lywjkl2-rgb/porgast02131/main/dist/pokerogue-assistant.user.js)를 열고 설치합니다.
3. <https://pokerogue.net>을 새로고침하고 왼쪽 위의 **도움** 버튼을 누릅니다. 버튼은 끌어서 옮길 수 있습니다.

## 예측 기준

- 데미지는 공식을 따로 구현하지 않고 게임의 계산 함수를 시뮬레이션 모드로 호출합니다. 도구, 날씨, 랭크, 적 토큰이 그대로 반영됩니다.
- 아직 드러나지 않은 상대 특성은 게임 UI와 똑같이 모르는 것으로 취급합니다.
- 매그니튜드, 프레젠트처럼 위력이 무작위인 기술은 예측하지 않습니다.
- 융합 점수는 종족값과 방어 상성만 보는 참고값입니다.

## 개발

```sh
npm install
npm run build      # dist/pokerogue-assistant.user.js 생성
npm test           # 순수 로직 테스트

# 아래 두 개는 pagefaultgames/pokerogue 체크아웃이 필요합니다.
test/game/run.sh <pokerogue 경로>            # 예측값과 게임의 실제 계산 결과 대조
npm run test:e2e -- <pokerogue dist 경로>    # 모바일 화면에서 실제 빌드로 확인 (--landscape, --bookmarklet 가능)
```

E2E용 dist는 로그인 없이 시작하도록 `VITE_BYPASS_LOGIN=1 VITE_BYPASS_TUTORIAL=1 pnpm exec vite build`로 만들고, `assets` 서브모듈이 포함되어 있어야 합니다. Playwright가 필요합니다.
