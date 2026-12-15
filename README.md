# 반영비율 성적 계산기

PC와 모바일에서 동작하는 정적 웹앱입니다. 개발 미리보기는 `docs` 디렉터리에서 `python3 -m http.server 3000`을 실행하고 브라우저에서 `http://localhost:3000`을 열면 됩니다.

## Supabase 연결

1. Supabase SQL Editor에서 `supabase.sql`을 실행합니다. 과목 데이터에는 공개 읽기만 허용하고, 학생별 진행 데이터는 로그인한 익명 사용자 본인의 행에만 접근할 수 있습니다. 예시 평가계획은 최초 실행 시 등록됩니다.
2. Supabase Authentication의 로그인 공급자 설정에서 익명 로그인을 활성화합니다.
3. `docs/cloud-config.js`에 프로젝트 URL과 공개용 publishable key를 입력합니다. 이 파일은 공개 페이지에서 내려받을 수 있으므로 서버 비밀 키를 넣지 마세요.
4. 학교의 확인된 평가계획은 `grade_school` 테이블의 `current` 행에, 연결이 끊겼을 때 사용할 평가는 `docs/data.js`에 같은 구조로 입력합니다. 반올림 규칙을 확인했다면 `rounding.digits`에 자릿수를 입력합니다.

익명 사용자는 이 브라우저에 저장된 세션으로 자기 점수와 설정을 불러옵니다. 다른 기기나 브라우저에서는 별도의 익명 사용자가 생성됩니다. 연결이 끊기면 현재 브라우저에 저장하고, 재접속 시 저장을 재시도합니다. 공개용 키가 비어 있으면 브라우저 저장과 기본 예시 데이터로 작동합니다.

## GitHub Pages

이 저장소의 Pages는 `main` 브랜치의 `/docs`를 배포합니다.

[반영비율 성적 계산기](https://aiden6716384.github.io/msmsm/)
