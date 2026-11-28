# Marry Me (`marry-me-project`)

함께 식단을 기록하고 목표 체중까지 완주하는 공용 다이어트 식단 PWA 웹앱입니다.

## 1. 접속 링크
- **앱**: https://isopink.github.io/marry-me-project/
- **기존 기록 이전 도구**: https://isopink.github.io/marry-me-project/migrate.html

## 2. 최초 1회 Supabase 설정
1. Supabase 대시보드 → **SQL Editor** → **New query**
2. 이 레포의 [`schema.sql`](./schema.sql) 전체 내용을 복사·붙여넣기 후 **Run** 실행
3. 끝! (테이블 5개, RLS 차단, `SECURITY DEFINER` RPC 함수가 한 번에 생성됩니다.)

## 3. 기존 기록 이전 (`2026-11-15`~`11-17`)
1. 앱에서 **새 클럽** 탭으로 첫 계정(나)을 가입합니다.
2. https://isopink.github.io/marry-me-project/migrate.html 접속 → 초대 코드·이름·PIN 입력 → **이전 실행** 클릭
   - *(또는 Supabase SQL Editor에서 [`migrate.sql`](./migrate.sql) 실행)*

## 4. 아이폰 홈 화면 추가 (PWA)
1. **Safari**로 앱 링크 접속 (카카오톡 인앱 브라우저 말고 Safari로 열기)
2. 하단 **공유 버튼(□↑)** 탭
3. **홈 화면에 추가** → **추가** 탭
4. 홈 화면 아이콘으로 실행하면 전체화면 앱처럼 동작하며 로그인 상태가 유지됩니다.

## 5. 친구 초대 방법
1. 앱 내 **클럽** 섹션 상단의 **초대 코드** 버튼 탭(자동 복사) → 친구에게 전달
2. 친구가 앱 접속 → **코드 참여** 탭 → 초대 코드, 이름, PIN(4~6자리), 신체·목표 정보 입력 후 시작
3. 인원 제한 없이 N명까지 참여할 수 있으며, 체중 숫자는 기본 비공개(설정에서 공개 전환 가능)입니다.

## 6. 보안 한계 (참고)
- 본 앱은 **친구·커플 간 가볍게 사용하는 수준**으로 설계되었습니다.
- Supabase 테이블 직접 접근은 RLS로 차단하고 `SECURITY DEFINER` RPC만 허용하며, PIN은 클라이언트에서 멤버별 salt와 함께 SHA-256 해시 후 전송합니다.
- 다만 공개 정적 사이트 특성상 `anon/publishable key`가 클라이언트에 포함되고, 4~6자리 숫자 PIN은 무차별 대입에 취약할 수 있으므로 은행·결제용 비밀번호를 재사용하지 마세요.
