# Marry Me (`marry-me-project`)

함께 식단을 기록하고 목표 체중까지 완주하는 모바일 전용 다이어트 식단 PWA 앱입니다.

## 1. 접속 링크
- **앱**: https://isopink.github.io/marry-me-project/
- **기존 기록 이전 도구**: https://isopink.github.io/marry-me-project/migrate.html

## 2. 최초 1회 Supabase 설정
1. Supabase 대시보드 → **SQL Editor** → **New query**
2. 이 레포의 [`schema.sql`](./schema.sql) 전체 내용을 복사 후 **Run** 실행
3. 테이블 5개, RLS 차단, `SECURITY DEFINER` RPC 함수가 한 번에 생성됩니다.

## 3. 말로 식단 기록 (AI 자동 분석) 설정
음성 또는 자연어 식단 기록 기능을 사용하려면 Supabase Edge Function을 1회 배포하고 Gemini API 키를 등록하세요.

1. [Google AI Studio](https://aistudio.google.com/apikey)에서 **GEMINI_API_KEY** 발급
2. Supabase 대시보드 → **Edge Functions** → **Secrets**에 `GEMINI_API_KEY` 등록
3. `parse-meal` 함수 배포 (둘 중 편한 방법 선택)
   - **웹 대시보드**: Edge Functions → **Deploy a new function** → 이름 `parse-meal` → [`supabase/functions/parse-meal/index.ts`](./supabase/functions/parse-meal/index.ts) 코드 붙여넣기 후 배포
   - **CLI**:
     ```bash
     supabase functions deploy parse-meal --no-verify-jwt
     supabase secrets set GEMINI_API_KEY=발급받은키
     ```
   *(JWT 검증을 끄는 이유는 Marry Me 자체 세션 토큰을 함수 내부에서 직접 검증하기 때문입니다.)*

## 4. 아이폰 홈 화면 추가 (PWA)
1. **Safari**로 앱 링크 접속 (카카오톡 인앱 브라우저 말고 Safari로 열기)
2. 하단 **공유 버튼(□↑)** 탭
3. **홈 화면에 추가** → **추가** 탭
4. 홈 화면 아이콘으로 실행하면 전체화면 앱처럼 동작하며 로그인 상태가 유지됩니다.

## 5. 친구 초대 방법
1. 앱 내 **클럽** 탭 상단의 **초대 코드 복사** 버튼 탭 → 친구에게 전달
2. 친구가 앱 접속 → **코드 참여** 탭 → 초대 코드, 이름, PIN(4~6자리), 신체 및 목표 정보 입력 후 시작
3. 인원 제한 없이 참여할 수 있으며, 체중 숫자는 기본 비공개(설정에서 공개 전환 가능)입니다.

## 6. 보안 한계 (참고)
- 본 앱은 친구나 커플 간 가볍게 사용하는 수준으로 설계되었습니다.
- Supabase 테이블 직접 접근은 RLS로 차단하고 `SECURITY DEFINER` RPC만 허용하며, PIN은 클라이언트에서 멤버별 salt와 함께 SHA-256 해시 후 전송합니다.
- 공개 정적 사이트 특성상 `anon/publishable key`가 클라이언트에 포함되고 4~6자리 숫자 PIN은 무차별 대입에 취약할 수 있으므로 은행이나 결제용 비밀번호는 재사용하지 마세요.
