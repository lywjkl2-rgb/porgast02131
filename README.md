# 포켓로그 어시스턴트

[포켓로그](https://pokerogue.net) 화면 위에 뜨는 도우미입니다. 안드로이드 폰·태블릿과 PC 브라우저에서 동작합니다.
게임의 값을 읽어 보여주기만 하며, 입력을 대신하거나 세이브를 바꾸지 않습니다.

## 기능

| 탭 | 내용 |
| --- | --- |
| 상점 | 승리 보상을 점수순으로 추천하고, 유료 상점에서 살 것과 리롤 여부를 알려줌 |
| 공략 | 클래식·엔드리스 구간별 공략, 고정 배틀과 보상, 최종 보스 준비(다이맥스포 배율·남은 테라스탈), 엔드리스 최종 덱 역할, 소금절이몬·저주몬·도주몬 제작법과 기술 배치, 적 토큰 현황 |
| 융합 | 목표 융합체 수까지 필요한 유전자쐐기·재료 수, 파티 안의 모든 융합 조합 비교 |
| 최종 덱 | 지금 파티로 만들 수 있는 가장 좋은 융합 구성, 겹치는 약점, 공격 범위의 빈틈 |
| 기록 | 플레이한 런을 자동으로 기록하고, 쓰러진 원인·보상 선택·지난 런과의 비교로 피드백 |

전투 중 데미지·N타 예측은 게임의 재미를 해쳐서 넣지 않습니다.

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

## 설치 (PC)

- **북마크**: 위 Chrome 방법과 같은 코드로 북마크를 만들고, 게임 탭에서 북마크바의 `도우미`를 누릅니다.
- **자동 실행**: Tampermonkey 또는 Violentmonkey를 설치하고 위의 `pokerogue-assistant.user.js` 링크를 엽니다. Chrome·Edge에서는 확장 프로그램 설정에서 사용자 스크립트를 허용해야 할 수 있습니다.

## 화면 배치

| 화면 | 패널 위치 |
| --- | --- |
| 태블릿·PC (가로 900px 이상) | 게임 오른쪽. 여는 동안 게임이 줄어들고 닫으면 돌아옵니다 |
| PC의 좁은 창 | 게임 아래쪽 |
| 폰 | 세로는 게임과 조작 버튼 사이, 가로는 오른쪽 위 |

키보드에서는 **H** 키로 여닫습니다.

## 추천 기준

- 상점 추천은 학습된 AI가 아니라 규칙 기반 점수입니다(`src/shop.js`). 공략의 우선순위를 기본 점수로 두고 모드, 웨이브, 부상, 보유 도구, 에이스(레벨이 가장 높은 포켓몬)의 기술로 가감합니다.
- 공략(`src/guide.js`)은 문장마다 `게임 확인`(게임 소스 v1.12)과 `커뮤니티`(공개 공략 요약)를 구분합니다. 공략별 승률 통계는 공개된 자료를 찾지 못했습니다.
- 융합 점수는 종족값과 방어 상성만 보는 참고값입니다.
- 패널 맨 아래에는 현재 웨이브와 게임 단계가 표시됩니다. 게임이 멈추면 이 줄이 보이게 스크린샷을 찍어 주세요.

## 기술 교체 추천

기술머신·기억버섯을 권할 때와 새 기술을 배우는 화면에서, 배울 가치가 있는지와 잊을 기술을 상점 탭에 표시합니다.
위력, 명중률, 자기 타입, 공격 능력치, 타입 다양성으로 비교합니다(`src/moves.js`). 특성과 추가 효과는 반영하지 않습니다.

## 플레이 기록

- 어시스턴트가 켜져 있는 동안 웨이브, 나온 상대, 쓰러진 포켓몬과 원인, 고른 보상, 구매, 결과를 기록합니다.
- 이 기기의 브라우저(IndexedDB)에만 최근 30런을 저장하고 외부로 보내지 않습니다. 기기끼리 합쳐지지 않으며, 사이트 데이터를 지우면 함께 사라집니다.
- 고른 보상을 알기 위해 보상 화면의 적용 함수 호출을 지켜봅니다. 원래 동작은 바꾸지 않습니다.
- 피드백은 `src/review.js`의 규칙으로 만듭니다.

## 개발

```sh
npm install
npm run build      # dist/pokerogue-assistant.user.js 생성
npm test           # 순수 로직 테스트

# 아래 두 개는 pagefaultgames/pokerogue 체크아웃이 필요합니다.
test/game/run.sh <pokerogue 경로>            # 추천·공략 데이터를 게임 데이터와 대조
npm run test:e2e -- <pokerogue dist 경로>    # 폰·태블릿·PC 화면에서 실제 빌드로 확인 (--device=phone|landscape|tablet|desktop|window, --bookmarklet 가능)
```

E2E용 dist는 로그인 없이 시작하도록 `VITE_BYPASS_LOGIN=1 VITE_BYPASS_TUTORIAL=1 pnpm exec vite build`로 만들고, `assets` 서브모듈이 포함되어 있어야 합니다. Playwright가 필요합니다.
