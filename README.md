# EVSIS SECC 로그 분석기 (ISO 15118-2 + VAS BatteryData)

EVSIS SECC v0.0.12 (AC 완속 ISO 15118-2 + VAS BatteryData) 현장에서 수집된 `.log` 및 `*.error` 로그 폴더를 브라우저에서 비동기 파싱하여 분석·시각화·리포트 저장까지 수행하는 정적 웹 애플리케이션입니다. 별도 백엔드 서버나 API 키 없이 빌드 결과물(`dist/`)만으로 로컬 및 GitHub Pages에서 바로 실행할 수 있습니다.

## 주요 기능

- **현장 폴더 일괄 업로드 & 통합 파싱**: `.log`, `*.error`, `.err`, `.txt`, `.csv` 파일을 동일 파서로 처리하여 구조화된 데이터프레임(DataFrame)으로 변환
- **대용량 비동기 처리**: Web Worker + 2MB 청크 스트리밍 + LTTB 다운샘플링(워커 불가 환경에서는 메인 스레드 비동기 자동 폴백)
- **로그 파일별 핵심 요약**: 로그 기록 시간, 실제 충전 구간, 차량 SOC 변화(ΔSOC), SOH, 배터리 온도, 전압/전류/전력 통계, 누적 충전량(kWh), ISO 15118-2 도달 단계
- **충전 프로필 시각화**: SOC·전압·전류·전력·온도 다중 축 시계열 그래프, 실제 충전 음영 구간, 이상 이벤트 마커, 구간 확대 브러시, AC 220V ±10% 계통 품질 및 VAS 열 특성 차트
- **이상 징후 & 원인 분석**: SLAC/TLS/V2G 시퀀스 오류, VAS 수신 지연/누락, 과·저전압(OVP/UVP), 전류 저감(Derating), CP 이상/RCMU 차단, `.error` 오류 이벤트 자동 진단
- **보고서 자동 저장**: 다중 시트 엑셀(`.xlsx`), 필터링된 데이터프레임 CSV(`.csv`), 한글 고해상도 PDF(`.pdf`)

## 로컬 실행 및 빌드

Node.js 20 이상이 필요합니다.

```bash
# 1. 의존성 설치
npm install

# 2. 개발 서버 실행 (http://localhost:3000)
npm run dev

# 3. 타입 검사 및 프로덕션 빌드 (dist/ 생성)
npm run lint
npm run build

# 4. 빌드 결과물 로컬 미리보기 (http://localhost:4173)
npm run preview
```

## GitHub 공유 및 GitHub Pages 배포

이 프로젝트는 상대 경로 빌드(`base: './'`)와 GitHub Actions 워크플로(`.github/workflows/deploy.yml`)가 사전 구성되어 있습니다.

1. GitHub에 새 저장소를 생성하고 코드를 푸시합니다.
   ```bash
   git init
   git add .
   git commit -m "Initial commit: EVSIS SECC Log Analyzer"
   git branch -M main
   git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
   git push -u origin main
   ```
2. GitHub 저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택합니다.
3. `main` 브랜치에 푸시되면 자동으로 빌드 및 배포가 완료되며 `https://<USERNAME>.github.io/<REPO_NAME>/` 주소로 바로 사용할 수 있습니다.
