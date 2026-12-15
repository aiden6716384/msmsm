begin;

create table if not exists public.grade_school (
  id text primary key check (id = 'current'),
  data jsonb not null check (
    jsonb_typeof(data) = 'object' and data ? 'term' and data ? 'grades' and data ? 'rounding'
  )
);

alter table public.grade_school enable row level security;
revoke all on public.grade_school from anon, authenticated;
grant select on public.grade_school to anon, authenticated;
drop policy if exists grade_school_read on public.grade_school;
create policy grade_school_read on public.grade_school
  for select to anon, authenticated using (id = 'current');

create table if not exists public.grade_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  term text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  primary key (user_id, term)
);

alter table public.grade_progress enable row level security;
revoke all on public.grade_progress from anon, authenticated;
grant select, insert, update on public.grade_progress to authenticated;
drop policy if exists grade_progress_read on public.grade_progress;
drop policy if exists grade_progress_insert on public.grade_progress;
drop policy if exists grade_progress_update on public.grade_progress;
create policy grade_progress_read on public.grade_progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy grade_progress_insert on public.grade_progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy grade_progress_update on public.grade_progress
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

insert into public.grade_school (id, data)
values ('current', $school$
{
  "term": "2026학년도 2학기 평가계획 기준",
  "sample": true,
  "rounding": {
    "digits": null
  },
  "grades": [
    {
      "grade": 1,
      "minLevel40": true,
      "subjects": [
        {
          "name": "예시-고정5단계",
          "levels": 5,
          "cutType": "fixed",
          "cuts": null,
          "scoreVersion": 2,
          "items": [
            {
              "name": "중간고사",
              "ratio": 30,
              "max": 100,
              "step": 0.1
            },
            {
              "name": "기말고사",
              "ratio": 30,
              "max": 100,
              "step": 0.1,
              "isFinal": true
            },
            {
              "name": "수행-보고서",
              "ratio": 20,
              "max": 100,
              "step": 1,
              "previousMax": 50
            },
            {
              "name": "수행-발표",
              "ratio": 20,
              "max": 100,
              "step": 1,
              "previousMax": 10,
              "previousStep": 0.5
            }
          ]
        },
        {
          "name": "예시-수행3단계",
          "levels": 3,
          "cutType": "fixed",
          "cuts": null,
          "items": [
            {
              "name": "수행-실기1",
              "ratio": 40,
              "max": 20,
              "step": 1
            },
            {
              "name": "수행-실기2",
              "ratio": 30,
              "max": 10,
              "step": 1
            },
            {
              "name": "수행-포트폴리오",
              "ratio": 30,
              "max": 30,
              "step": 1
            }
          ]
        },
        {
          "name": "예시-추정5단계",
          "levels": 5,
          "cutType": "estimated",
          "cuts": null,
          "items": [
            {
              "name": "중간고사",
              "ratio": 35,
              "max": 100,
              "step": 0.1
            },
            {
              "name": "기말고사",
              "ratio": 35,
              "max": 100,
              "step": 0.1,
              "isFinal": true
            },
            {
              "name": "수행-탐구보고서",
              "ratio": 30,
              "max": 30,
              "step": 1
            }
          ]
        }
      ]
    },
    {
      "grade": 2,
      "minLevel40": true,
      "subjects": []
    },
    {
      "grade": 3,
      "minLevel40": false,
      "subjects": []
    }
  ]
}
$school$::jsonb)
on conflict (id) do nothing;

commit;
