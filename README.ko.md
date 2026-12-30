<p align="center"><img src="assets/logo.svg" width="108" alt="TabPipe"></p>

<h1 align="center">TabPipe (页流)</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <b><a href="README.ko.md">한국어</a></b> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a></p>

> **로그인된 Firefox 탭을 터미널, 셸 스크립트 및 AI 에이전트에 안전하게 파이프로 연결하세요.**

**TabPipe**(`tabpipe@isot.si`)는 Firefox 우선으로 클린룸 설계된 브라우저 자동화 CLI, 로컬 루프백 데몬, MCP 서버 및 Mozilla AMO 심사 기준을 완벽히 준수하는 Manifest V3 확장 프로그램으로, **듀얼 엔진 적응형 아키텍처**를 기반으로 동작합니다.

| 엔진 | 전송 계층 | 브라우저 재시작 | 핵심 기능 |
|---|---|---|---|
| **Engine 1 (기본값)** | Firefox MV3 Event Page + 인증된 루프백 WS (`127.0.0.1`, 20초 하트비트, DNS 리바인딩 방어) | **재시작 불필요** | 22개 브라우저 제어 프리미티브(`tabs`, `open`, `close`, `focus`, `back`, `forward`, `reload`, FF 139+ `group`, `navigate`, Open Shadow DOM 투과 `@e1/@e2` `snapshot`, `click`, `fill`, `hover`, `select`, `press`, `scroll`, `wait`, `text`, 동일 출처 인증 `fetch`, `cookies`, 활성/백그라운드 탭 `screenshot`), 참조 카운트 기반 탭 리스, 시맨틱 Markdown `page read/links/tables/meta` |
| **Engine 2 (자동 업그레이드)** | Firefox WebDriver BiDi (`--remote-debugging-port 9223`, TabID ↔ BrowsingContext 양방향 자동 변환) | 선택적 활성화 | 하드웨어 수준 `isTrusted=true` 마우스/키보드 입력(`--trusted`), 네이티브 파일 업로드(`upload`), 전체 페이지 스크린샷(`--full-page`), 무제한 JS `eval` |

---

## 내장 사이트 어댑터 (42개 네임스페이스 · 83개 명령어)

### 1. 산업 소싱, 입찰 및 기업 신용 검증 (8개 네임스페이스)
| 네임스페이스 | 명령어 | 모드 | 설명 |
|---|---|---|---|
| `1688` | `search`, `offer` | Firefox 세션 | 1688 B2B 산업 공급업체 검색(지연 로딩 스크롤 지원) 및 단가·최소주문수량 스펙 추출 |
| `qcc` | `search`, `company` | Firefox 세션 | QCC(企查查) 기업 신용, 통일사회신용코드 및 보험 가입 인원 조회 |
| `tianyancha` | `search` | Firefox 세션 | Tianyancha(天眼查) 기업 등기 정보 검색 |
| `cg95306` | `notices`, `detail` | Firefox 세션 | 중국철도 조달 플랫폼(`cg.95306.cn`) 입찰 공고 검색 및 본문 추출 |
| `cebpub` | `search` | Firefox 세션 | 중국 공공 입찰 서비스 플랫폼 공고 검색 |
| `jd` | `search` | Firefox 세션 | JD.com(징동) 산업용·소매 실시간 가격 비교 |
| `taobao` | `search` | Firefox 세션 | Taobao / Tmall 상품 및 스토어 검색 |
| `amazon` | `search`, `product` | Firefox 세션 | Amazon ASIN, 가격, 평점, 리뷰 수 및 5대 핵심 불릿 스펙 추출 |

### 2. 글로벌 마케팅 & 기술 커뮤니티 (12개 네임스페이스)
| 네임스페이스 | 명령어 | 모드 | 설명 |
|---|---|---|---|
| `producthunt` | `today`, `search` | 공개 + 세션 | Product Hunt 오늘의 추천 출시작 및 제품 검색 |
| `youtube` | `search`, `video`, `transcript`, `comments` | Firefox 세션 | 동영상 메타데이터, 타임스탬프 자막 추출(`transcript`), 인기 댓글 |
| `linkedin` | `search`, `company` | Firefox 세션 | B2B 콘텐츠 검색 및 기업 프로필 개요 |
| `tiktok` | `search`, `profile` | Firefox 세션 | TikTok 동영상 검색 및 크리에이터 참여 지표 |
| `x` | `timeline`, `search`, `profile` | Firefox 세션 | X / Twitter 홈 타임라인, 키워드 검색 및 계정 게시물 |
| `reddit` | `hot`, `search`, `post` | 자동 (HTTP + 세션) | Subreddit 인기 글, 검색, 게시물 본문 및 상위 댓글 |
| `devto` | `top`, `article` | 공개 API | dev.to 인기 개발 아티클 및 전체 Markdown 리더 |
| `medium` | `tag`, `read` | 공개 RSS + 세션 | Medium 토픽 피드 및 로그인 전체 글 리더 |
| `bluesky` | `feed` | 공개 AT API | Bluesky 공개 작성자 피드 및 참여 지표 |
| `pinterest` | `search` | Firefox 세션 | Pinterest 비주얼 핀 및 외부 링크 검색 |
| `gsc` | `queries` | Firefox 세션 | Google Search Console 상위 검색어 테이블 추출 |
| `hackernews` | `top`, `new` | 공개 API | Hacker News 인기 및 최신 스토리 |

### 3. AI 워크스페이스 (대화 내보내기) & 콘텐츠 / 지식 생산성 (15개 네임스페이스)
| 네임스페이스 | 명령어 | 모드 | 설명 |
|---|---|---|---|
| `chatgpt` | `export`, `conversations` | Firefox 세션 | ChatGPT 멀티턴 대화 내보내기 (`turn`, `role`, `content`) |
| `claude` | `export` | Firefox 세션 | Claude.ai 멀티턴 대화 내보내기 |
| `gemini` | `export` | Firefox 세션 | Google Gemini 멀티턴 대화 내보내기 |
| `deepseek` | `export` | Firefox 세션 | DeepSeek 대화 및 추론 과정 내보내기 |
| `kimi` | `export` | Firefox 세션 | Kimi 채팅 대화 내보내기 |
| `weixin` | `read`, `search` | Firefox 세션 | 위챗 공식 계정(`mp.weixin.qq.com`) 클린 리더 및 검색 |
| `douyin` | `hot`, `search` | Firefox 세션 | Douyin 실시간 인기 차트 및 동영상 검색 |
| `weibo` | `hot`, `search` | 공개 + 세션 | Weibo 실시간 인기 검색어 및 게시물 검색 |
| `feishu` | `doc`, `minutes` | Firefox 세션 | Feishu / Lark 문서 리더 및 화자 타임스탬프 회의록 추출 |
| `weread` | `search`, `shelf` | 공개 + 세션 | WeRead 도서 검색 및 개인 책장 내보내기 |
| `juejin` | `hot` | 공개 API | Juejin 인기 개발자 기술 문서 |
| `bilibili` | `hot`, `video`, `search` | 공개 + 세션 | Bilibili 인기 랭킹, BV 상세 통계 및 로그인 검색 |
| `xiaohongshu` | `feed`, `search` | Firefox 세션 | Xiaohongshu(샤오홍슈) 피드 및 키워드 검색 |
| `zhihu` | `hot`, `search` | Firefox 세션 | Zhihu 인기 차트 및 Q&A 검색 |
| `v2ex` | `hot`, `latest` | 공개 API | V2EX 인기 및 최신 개발자 토픽 |

### 4. 개발자 경쟁사·스토어 인텔리전스 & 범용 유틸리티 (7개 네임스페이스)
| 네임스페이스 | 명령어 | 모드 | 설명 |
|---|---|---|---|
| `amo` | `search`, `info`, `reviews` | 공개 API | Mozilla Firefox Add-ons 일간 사용자 수, 평점, Android 호환성 및 리뷰 분석 |
| `cws` | `search`, `info` | 공개 HTTP | Chrome Web Store 실시간 평점, 리뷰 수, 사용자 규모 및 업데이트 날짜 |
| `npm` | `search`, `info` | 공개 API | npm 패키지 검색, 의존성 및 최근 30일 다운로드 수 |
| `pypi` | `info` | 공개 API | Python PyPI 패키지 메타데이터, 라이선스 및 Python 버전 제약 |
| `github` | `trending`, `repo`, `issues`, `issue`, `prs`, `pr`, `notifications` | 공개 + 세션 | GitHub Trending 저장소, 이슈/PR 상세 조회 및 로그인 알림 |
| `arxiv` | `search` | 공개 API | 공식 Atom 피드를 통한 최신 arXiv 논문 검색 |
| `page` | `read`, `links`, `tables`, `meta` | Firefox 세션 | 시맨틱 DOM→Markdown 본문 리더, 링크 수집, HTML 표→CSV/JSON, SEO/JSON-LD 감사 |

---

## 빠른 시작

요구 사항: **Node.js >= 22.0.0**

```bash
npm install
npm run build

# 공개 사이트 어댑터는 브라우저 없이 즉시 실행 가능
node dist/cli/main.js hackernews top --limit 10
node dist/cli/main.js v2ex hot --limit 10 --format md
node dist/cli/main.js adapters search export
node dist/cli/main.js adapters run examples/adapters/lobsters-hot.yaml --limit 5

# 환경, Engine 1 / Engine 2 상태 및 보안 정책 진단
node dist/cli/main.js doctor
```

---

## Firefox 연결 (Engine 1 — 재시작 불필요)

1. Firefox의 `about:debugging#/runtime/this-firefox`에서 [`extension/manifest.json`](extension/manifest.json)을 임시로 로드합니다(또는 `npm run ext:build`로 생성된 `dist-extension/tabpipe-firefox-0.2.0.xpi` 설치).
2. 원클릭 페어링을 실행합니다(Firefox에서 로컬 `/pair` 핸드셰이크 페이지가 자동으로 열리며, `tabpipe daemon token`을 **TabPipe** 툴바 팝업에 붙여넣을 수도 있습니다):
   ```bash
   tabpipe pair
   ```
3. 터미널에서 로그인된 Firefox 탭을 제어하고 데이터를 추출합니다(`--out <file>` 옵션은 파일 확장자에 맞춰 `.md`, `.csv`, `.json`, `.yaml`, `.ndjson` 형식을 자동 추론하며 셀당 최대 16,000자까지 손실 없이 저장합니다):
   ```bash
   tabpipe browser tabs
   tabpipe browser snapshot
   tabpipe browser text ".article-title"
   tabpipe browser wait ".loaded" --timeout 5000
   tabpipe browser select "#country" "Germany"
   tabpipe browser back
   tabpipe page read --out article.md
   tabpipe page tables --out specs.csv
   tabpipe chatgpt export --out conversation.md

   # 사용자 정의 YAML 어댑터 스캐폴딩 및 정적 검증
   tabpipe adapters init myportal notices --browser
   tabpipe adapters validate ~/.config/tabpipe/adapters/myportal-notices.yaml
   ```

---

## Engine 2 활성화 (WebDriver BiDi — 선택 사항)

Firefox를 `--remote-debugging-port 9223` 옵션으로 실행하거나 `TABPIPE_BIDI_URL=ws://127.0.0.1:9223/session`을 설정하세요. BiDi 권한이 필요한 명령을 실행하면 TabPipe 적응형 라우터가 TabID를 자동 변환하고 Engine 2로 업그레이드합니다:

```bash
tabpipe browser click @e3 --trusted
tabpipe browser press Enter --trusted
tabpipe browser hover @e2 --trusted
tabpipe browser screenshot --full-page --out full.png
tabpipe browser upload "input[type=file]" ./report.pdf
```

---

## MCP 서버 (Claude Code / Codex / Cursor / Antigravity)

stdio JSON-RPC 2.0 MCP 서버를 실행합니다:

```bash
tabpipe mcp
```

`mcpServers` 설정 예시:

```json
{
  "mcpServers": {
    "tabpipe": {
      "command": "npx",
      "args": ["-y", "tabpipe", "mcp"]
    }
  }
}
```

제공 도구: `tabpipe_status`, `tabpipe_browser`(기본 쿠키 비밀값 마스킹 포함), `tabpipe_list_adapters`(키워드 필터링 지원), `tabpipe_run_adapter`(쓰기 어댑터용 `confirmWrite` 보호 포함).

---

## Mozilla AMO 패키지 빌드

```bash
npm run check
```

TypeScript 타입 검사, 전체 단위·회귀 테스트 및 외부 의존성 없는 결정론적 패키저(`scripts/build-extension.mjs`)를 실행하여 `dist-extension/tabpipe-firefox-0.2.0.xpi`와 `dist-extension/tabpipe-firefox-0.2.0-source.zip`을 생성합니다.

---

## 보안 및 AMO 규정 준수

- **강화된 루프백 전송**: `127.0.0.1` 전용 바인딩, DNS 리바인딩 방지 `Host` 헤더 검증, HTTP/WebSocket `Origin` 검증(`moz-extension://` / `chrome-extension://`), 상수 시간 비교 48자 16진수 Bearer 토큰(`0600` 권한)을 적용합니다.
- **도메인 정책 및 쓰기 게이트**: 도메인별 허용/차단(`tabpipe policy show|allow|block|mode`), 기존 탭을 포함한 HTTP(S) 스킴 강제, `access: "write"` 어댑터에 대한 명시적 `--yes` 확인, 확장 팝업의 원클릭 일시정지(Pause) 킬 스위치를 제공합니다.
- **100% AMO 준수 MV3 확장**: `extension/` 내부에 `eval()`, `new Function()`, `innerHTML`, 원격 코드 실행이 전혀 없으며 Firefox 140.0+용 `data_collection_permissions: { required: ["none"] }`을 명시합니다.
- **샌드박스 표현식 엔진**: 옵셔널 체이닝(`?.`)과 배열 리터럴을 지원하는 안전한 재귀 하향 평가기로 선언형 YAML 파이프라인과 OpenCLI 호환(`tabpipe/compat/opencli`) 어댑터를 실행합니다.

---

## 홈페이지 & 라이선스

- **홈페이지**: [https://isot.si/tabpipe/](https://isot.si/tabpipe/)
- **라이선스**: [MIT License](LICENSE) © 2026 [showhoo](https://github.com/showhoo)

## 메인테이너

<p>
  <a href="https://isot.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://isot.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://isot.si/assets/brand/badge-maintained-light.svg">
      <img alt="Powered by isot.si" src="https://isot.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
