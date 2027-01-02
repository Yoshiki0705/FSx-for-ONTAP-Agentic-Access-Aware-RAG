# 프로덕션 준비 체크리스트

**🌐 Language:** [日本語](../production-readiness-checklist.md) | [English](../en/production-readiness-checklist.md) | **한국어** | [简体中文](../zh-CN/production-readiness-checklist.md) | [繁體中文](../zh-TW/production-readiness-checklist.md) | [Français](../fr/production-readiness-checklist.md) | [Deutsch](../de/production-readiness-checklist.md) | [Español](../es/production-readiness-checklist.md)


**작성일**: 2026-05-21  
**상태**: 초안  
**대상**: PoC → 프로덕션 마이그레이션을 검토하는 팀

---

## 개요

이 문서는 Permission-aware RAG 시스템을 PoC 환경에서 프로덕션 환경으로 마이그레이션할 때 확인해야 할 항목의 체크리스트를 제공합니다.

---

## 성숙도 레벨 정의

| 레벨 | 이름 | 설명 | 대상 |
|-------|------|------|------|
| L1 | 데모 | 번들된 샘플 데이터와 사용자로 동작 확인. 가장 빠른 배포 | 기술 검증, 내부 데모 |
| L2 | PoC | 고객 AD/IdP 연결, 실제 파일 수집, 평가 로그 수집 | 고객 제안, 효과 검증 |
| L3 | 프로덕션 | 멀티 계정, 감사 로그 보존, DR, SLO, 위협 모델, 운영 Runbook | 프로덕션 비즈니스 사용 |

---

## L1 → L2 (데모 → PoC) 체크리스트

### 인증 & ID 페더레이션

| 확인 항목 | 승인자 | 완료 |
|-------------|--------|------|
| Cognito User Pool을 고객 IdP에 연결 (OIDC / SAML / LDAP) | 기술 리드 | ☐ |
| 테스트 사용자로 SSO 로그인 성공 확인 | 기술 리드 | ☐ |
| 자동 SID / UID+GID 검색이 작동하는지 확인 | 보안 담당 | ☐ |
| `authFailureMode`를 `fail-closed`로 설정하고 권한 검색 실패 시 차단 동작 확인 | 보안 담당 | ☐ |

### 데이터 수집

| 확인 항목 | 승인자 | 완료 |
|-------------|--------|------|
| FSx for ONTAP 볼륨에 실제 파일(10~100개) 배치 | 데이터 소유자 | ☐ |
| `.metadata.json`이 올바르게 생성되는지 확인 | 기술 리드 | ☐ |
| Bedrock KB 데이터 소스 동기화가 성공적으로 완료되는지 확인 | 기술 리드 | ☐ |
| 다른 권한을 가진 사용자에 대해 검색 결과가 올바르게 필터링되는지 확인 | 보안 담당 | ☐ |

### 평가

| 확인 항목 | 승인자 | 완료 |
|-------------|--------|------|
| 답변 정확도 정성 평가 (10개 이상의 질문) | 평가 담당 | ☐ |
| 권한 위반 제로 확인 | 보안 담당 | ☐ |
| 응답 시간 측정 (P50 / P95 / P99) | 기술 리드 | ☐ |

---

## L2 → L3 (PoC → 프로덕션) 체크리스트

### 1. 보안

#### 암호화

- [ ] S3 / DynamoDB / FSx에 KMS CMK 암호화 (`enableKmsEncryption=true`)
- [ ] KMS 키 로테이션 활성화
- [ ] TLS 1.2 이상 적용 (CloudFront, ALB, FSx)
- [ ] Secrets Manager로 비밀번호 및 API 키 관리 (`cdk.context.json`에 하드코딩 금지)

#### 네트워크

- [ ] VPC 엔드포인트 활성화 (`enableVpcEndpoints=true`)
  - S3, DynamoDB, Bedrock, Bedrock Agent, CloudWatch Logs, STS
- [ ] 보안 그룹 권한 최소화 (불필요한 인바운드 규칙 제거)
- [ ] NAT Gateway를 통한 아웃바운드 트래픽 제한
- [ ] 적절한 CloudFront Geo 제한 구성

#### WAF

- [ ] 프로덕션 속도 제한 값 설정 (기본값: 2000 req/5min)
- [ ] IP 허용 목록 구성 (내부 IP만)
- [ ] WAF 로그를 S3에 저장 활성화
- [ ] Bot Control 규칙 추가 검토

#### IAM

- [ ] Lambda 실행 역할 권한 최소화
- [ ] Bedrock KB 역할 권한 최소화
- [ ] 교차 계정 접근 제한
- [ ] IAM Access Analyzer로 미사용 권한 감지

### 2. 감사 & 로깅

- [ ] CloudTrail 활성화 (모든 리전, 관리 이벤트 + 데이터 이벤트)
- [ ] CloudWatch Logs 보존 기간 설정 (최소 1년)
- [ ] S3 접근 로깅 활성화
- [ ] DynamoDB Streams를 통한 권한 변경 추적
- [ ] Bedrock 모델 호출 로깅 활성화
- [ ] 감사 로그 변조 방지 (S3 Object Lock / Glacier Vault Lock)
- [ ] RAG 검색 로그 저장 (사용자 ID, 쿼리, 참조 문서, 필터링 결과)

### 3. 가용성 & DR

- [ ] FSx for ONTAP Multi-AZ 구성 확인
- [x] DynamoDB Point-in-Time Recovery (PITR) 활성화 — 스택이 모든 테이블에서 기본 활성화. `tests/transfer-family-stack.test.ts`가 고정합니다
- [ ] S3 버전 관리 활성화
- [ ] 백업 스케줄 구성 (FSx 자동 백업)
- [ ] RTO / RPO 정의 및 검증
- [ ] DR 리전 선택 및 SnapMirror 복제 설계
- [ ] 수동 페일오버 절차 문서 작성

### 4. 운영

- [ ] CloudWatch 대시보드 구성 (`enableMonitoring=true`)
- [ ] 알림 임계값 설정
  - Lambda 오류율 > 1%
  - Bedrock 지연 시간 P95 > 10s
  - DynamoDB 스로틀링
  - FSx 스토리지 사용률 > 80%
- [ ] 운영 Runbook 작성
  - KB 재동기화 절차
  - 권한 캐시 강제 삭제 절차
  - 긴급 권한 취소 절차
  - 롤백 절차
- [ ] 인시던트 대응 플로우 정의
- [ ] 온콜 체계 수립

### 5. 비용 관리

- [ ] AWS Budgets로 비용 알림 설정
- [ ] 태깅 전략 정의 (Environment, Project, CostCenter)
- [ ] S3 수명 주기 정책 (로그의 Glacier 마이그레이션)
- [ ] 적절한 Lambda 메모리 및 타임아웃 값 설정
- [ ] Bedrock 모델 사용량 모니터링
- [ ] 월간 비용 검토 프로세스 수립

### 6. 확장성

- [ ] DynamoDB 용량 모드 선택 (On-Demand vs Provisioned)
- [ ] Lambda 동시성 제한 구성
- [ ] Bedrock 처리량 확인 (Provisioned Throughput 검토)
- [ ] 적절한 FSx 처리량 용량 설정
- [ ] CloudFront 캐싱 전략 최적화

### 7. 컴플라이언스

- [ ] 데이터 분류 정책 수립 (기밀, 내부, 공개)
- [ ] 개인정보 처리 규칙 정의
- [ ] 데이터 보존 기간 정의
- [ ] 이용약관 및 개인정보 처리방침 준비
- [ ] 산업별 규정 대응 (의료: HIPAA, 금융: FISC, 공공: ISMAP)

### 8. 테스트

- [ ] 권한 매트릭스 테스트 실행 ([tests/permission-matrix/](../../tests/permission-matrix/) 참조)
- [ ] 부하 테스트 (예상 동시 사용자의 2배)
- [ ] 보안 테스트 (침투 테스트)
- [ ] DR 테스트 (페일오버 / 페일백)
- [ ] 권한 변경 전파 테스트 (ACL 변경 → 검색 결과 반영)
- [ ] 위협 모델 리뷰 ([threat-model.md](threat-model.md)의 10개 위협 카테고리에 대한 대책 확인)

### 9. 모델 라이프사이클 관리

- [ ] 사용 중인 모델의 EOL(End of Life) 일정 파악 (AWS Health Dashboard 구독)
- [ ] 모델 업데이트 시 품질 게이트 프로세스 정의:
  - Permission-matrix 31개 시나리오 회귀 테스트 (100% pass 필수)
  - RAGAS 평가 (Faithfulness ≥ 0.85, Answer Relevancy ≥ 0.80, Context Precision ≥ 0.75)
  - 베이스라인 비교 (품질이 5% 이상 저하되지 않을 것)
- [ ] 모델의 단(`modelFamily*`)과 추론 프로파일 선택 방식(`modelProfilePreference`)을 결정한다. 모델 ID는 기재하지 않는다. 새 모델의 공개와 폐지는 실행 시점에 반영된다 (`docker/nextjs/src/lib/model-catalog`)
- [ ] `make model-ids`가 CI에서 통과할 것 (애플리케이션 코드에 모델 ID가 직접 기재되어 있지 않은지 검사)
- [ ] 월간 모델 점검: 사용 중인 모델의 이용 가능 상태, 비용, 성능 확인
- [ ] Prompt Caching 활성화 시: 모델 변경 후 캐시가 자동으로 무효화되는지 확인
- [ ] Smart Routing 각 Tier의 모델이 대상 리전(ap-northeast-1)에서 이용 가능한지 확인
- [ ] 모델 긴급 전환 절차서 작성 (API 장애 시 폴백 모델로 전환)

### 10. AgentCore Gateway 운영 (`enableAgentCoreGateway=true` 시)

- [ ] Gateway Interceptor Lambda의 지연 시간 모니터링 설정 (P99 < 200ms 알람)
- [ ] Permission 거부율 임계값 알람 설정 (DENY 비율 > 30%에서 이상 알림. 대량의 부정 접근 시도를 감지)
- [ ] Interceptor Fail-safe 발동 알람 (DynamoDB 오류로 인한 전체 DENY. 즉시 대응 필요)
- [ ] Gateway CloudWatch Logs의 쿼리 패턴 정의:
  - `fields @timestamp, toolName, userId, decision | filter decision = "DENY"`: 거부된 요청 목록
  - `stats count(*) by toolName, decision | sort count desc`: 도구별 이용 통계
- [ ] Interceptor Lambda의 동시 실행 수 제한 설정 (DynamoDB 과부하 방지)
- [ ] `TOOL_PERMISSION_RULES`의 정기 리뷰 (새 도구 추가 시 규칙 갱신 누락 방지)
- [ ] Gateway 장애 시 우회 방법: Gateway 바이패스 절차 (긴급 시에만, 감사 로그 필수)
- [ ] Interceptor Lambda의 데드 레터 큐 설정 (타임아웃 시 이벤트 기록)

---

## 프로덕션 배포 전 최종 확인

```bash
# 1. CDK diff로 변경 사항 확인
npx cdk diff --all

# 2. 보안 스캔
npx cdk synth --quiet | cfn-nag

# 3. 테스트 실행
npx jest --no-coverage
cd automation/fsxn-ops && python3 -m pytest tests/ -v

# 4. 배포 (승인 포함)
npx cdk deploy --all --require-approval broadening
```

---

## 관련 문서

| 문서 | 설명 |
|------|------|
| [permission-consistency.md](permission-consistency.md) | 권한 메타데이터 변경 일관성 모델 |
| [governance-and-audit.md](governance-and-audit.md) | 거버넌스 및 감사 설계 |
| [partner-deployment-patterns.md](partner-deployment-patterns.md) | 멀티 테넌트 배포 패턴 |
| [safe-experimentation-guide.md](safe-experimentation-guide.md) | 안전한 실험 가이드 |
| [evaluation.md](evaluation.md) | RAG / Agent 평가 지표 |
