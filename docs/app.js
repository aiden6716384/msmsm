// Scores and thresholds are fractions of BigInts. Rounding happens after summation.
function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}

function fraction(n, d = 1n) {
  const divisor = gcd(n, d);
  return [n / divisor, d / divisor];
}

function decimal(value) {
  const match = /^(\d{0,12})(?:\.(\d{0,12}))?$/.exec(String(value));
  if (!match || !(match[1] || match[2])) return null;
  const digits = match[2] || '';
  return fraction(BigInt(match[1] + digits), 10n ** BigInt(digits.length));
}

const zero = fraction(0n);
const add = ([a, b], [c, d]) => fraction(a * d + c * b, b * d);
const subtract = ([a, b], [c, d]) => fraction(a * d - c * b, b * d);
const multiply = ([a, b], [c, d]) => fraction(a * c, b * d);
const divide = ([a, b], [c, d]) => fraction(a * d, b * c);
const atLeast = ([a, b], [c, d]) => a * d >= c * b;
const weighted = (item, score) => multiply(divide(score, decimal(item.max)), decimal(item.ratio));

function rounded([n, d], digits) {
  if (digits === null) return [n, d];
  const scale = 10n ** BigInt(digits);
  return fraction((2n * n * scale + d) / (2n * d), scale);
}

function format([n, d], minDigits = 0) {
  const whole = n / d;
  let remainder = n % d;
  let tail = '';
  while (remainder && tail.length < Math.max(8, minDigits)) {
    remainder *= 10n;
    tail += String(remainder / d);
    remainder %= d;
  }
  tail = tail.padEnd(minDigits, '0');
  return String(whole) + (tail ? '.' + tail : '') + (remainder ? '…' : '');
}

function thresholds(grade, subject) {
  if (subject.cutType === 'estimated' && subject.cuts === null) return null;
  const defaults = subject.levels === 5 ? [90, 80, 70, 60] : [80, 60];
  const cuts = (subject.cuts || defaults).slice(0, subject.levels);
  if (cuts.length === subject.levels - 1) cuts.push(grade.minLevel40 ? 40 : 0);
  if (grade.minLevel40 && cuts.at(-1) < 40) cuts[cuts.length - 1] = 40;
  return cuts.map(decimal);
}

function achievement(grade, score, cuts) {
  if (!cuts) return '기준선 공지 전';
  if (grade.minLevel40 && !atLeast(score, decimal(40))) return '미도달';
  const index = cuts.findIndex(cut => atLeast(score, cut));
  return index === -1 ? '미도달' : 'ABCDE'[index];
}

function evaluate(subject, entries) {
  return subject.items.reduce((sum, item, index) => {
    const score = decimal(entries[index]?.value) || decimal(item.max);
    return add(sum, weighted(item, score));
  }, zero);
}

function goalSolver(subject, entries) {
  const final = subject.items.findIndex(item => item.isFinal);
  const remaining = final >= 0 ? [final] : subject.items.flatMap((_, index) =>
    entries[index]?.mode === 'actual' ? [] : [index]);
  const base = subject.items.reduce((sum, item, index) => {
    if (remaining.includes(index)) return sum;
    return add(sum, weighted(item, decimal(entries[index]?.value) || decimal(item.max)));
  }, zero);
  const digits = school.rounding.digits;

  if (remaining.length > 1) {
    const capacity = remaining.reduce((sum, index) =>
      add(sum, decimal(subject.items[index].ratio)), zero);
    return (target) => {
      if (!atLeast(rounded(add(base, capacity), digits), target)) return null;
      // The first raw value that rounds to the target or above is half a unit
      // below the smallest rounded grid value at or above the target.
      let required = target;
      if (digits !== null && target[0] > 0n) {
        const scale = 10n ** BigInt(digits);
        const tick = (target[0] * scale + target[1] - 1n) / target[1];
        required = fraction(2n * tick - 1n, 2n * scale);
      }
      return { score: atLeast(base, required) ? zero : subtract(required, base) };
    };
  }

  const item = subject.items[remaining[0]];
  const step = decimal(item.step);
  const [units, denominator] = divide(decimal(item.max), step);
  const maxUnits = units / denominator;
  return (target) => {
    const reaches = count => atLeast(rounded(add(base,
      weighted(item, multiply(step, fraction(count)))), digits), target);
    if (!reaches(maxUnits)) return null;
    let low = 0n;
    let high = maxUnits;
    while (low < high) {
      const middle = (low + high) / 2n;
      if (reaches(middle)) high = middle;
      else low = middle + 1n;
    }
    return { item, score: multiply(step, fraction(low)) };
  };
}

const app = document.querySelector('#app');
const cloud = createCloud(SUPABASE);
let school = SCHOOL;
let storageKey;
let pendingKey;
let state = { profile: null, subjects: {} };
let storageFailed = false;
let syncFailed = false;
let syncTimer;

function validState(data) {
  return data?.subjects && school.grades.some(grade => grade.grade === data.profile?.grade)
    && Array.isArray(data.profile.selected);
}

function cache() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    storageFailed = true;
    const status = document.querySelector('#storage-status');
    if (status) status.hidden = false;
  }
}

function showSyncError(failed) {
  syncFailed = failed;
  const status = document.querySelector('#sync-status');
  if (status) status.hidden = !failed;
}

async function upload() {
  const snapshot = structuredClone(state);
  try {
    await cloud.save(school.term, snapshot);
    if (JSON.stringify(snapshot) === JSON.stringify(state)) localStorage.removeItem(pendingKey);
    showSyncError(false);
  } catch {
    showSyncError(true);
  }
}

function save() {
  cache();
  if (!cloud) return;
  try {
    localStorage.setItem(pendingKey, '1');
  } catch {
    // The in-memory state can still be uploaded.
  }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(upload, 250);
}

const escape = value => String(value).replace(/[&<>"']/g,
  char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const letters = 'ABCDE';
const gradeData = number => school.grades.find(grade => grade.grade === number);
// Keep the stored subject names as keys for existing grade records.
const subjectLabel = subject => escape(subject.name.replace(/^예시\s*[-–—]\s*/, ''));
const screen = (heading, content) => `
  <section class="panel">
    <header class="intro">
      <div class="intro-content">${heading}</div>
      <div class="hero-art" aria-hidden="true">
        <div class="art-scene">
          <div class="art-chart">
            <div class="art-chart-header"><i></i><i></i><span></span></div>
            <div class="art-plot">
              <i></i><i></i><i></i><i></i>
            </div>
            <div class="art-axis"><i></i><i></i><i></i><i></i></div>
          </div>
          <div class="art-calculator">
            <div class="art-brand"><i></i><i></i><i></i></div>
            <div class="art-display">90.0</div>
            <div class="art-keys">
              <span>7</span><span>8</span><span>9</span><span>÷</span>
              <span>4</span><span>5</span><span>6</span><span>×</span>
              <span>1</span><span>2</span><span>3</span><span>−</span>
              <span>0</span><span>.</span><span>=</span><span>+</span>
            </div>
          </div>
        </div>
      </div>
    </header>
    <div class="panel-content">${content}` +
  '<p class="storage-error" id="storage-status" role="status"' +
  (storageFailed ? '' : ' hidden') + '>브라우저 저장 공간을 사용할 수 없어요. 새로고침하면 변경 사항이 사라질 수 있어요.</p>' +
  '<p class="storage-error" id="sync-status" role="status"' +
  (syncFailed ? '' : ' hidden') + '>온라인 저장소에 연결할 수 없어요. 연결이 돌아오면 다시 저장해요.</p></div></section>';
const arrow = '<span aria-hidden="true" class="arrow">›</span>';
const back = (label) => '<button class="back" type="button" id="back"><span aria-hidden="true">‹</span> ' + label + '</button>';
function go(heading, content) {
  app.innerHTML = screen(heading, content);
  window.scrollTo(0, 0);
  app.querySelector('h1')?.focus({ preventScroll: true });
}

function setup() {
  let gradeNumber = state.profile?.grade || 1;
  const draft = new Map([[gradeNumber, new Set(state.profile?.selected || [])]]);
  go(`
      ${state.profile ? back('내 과목') : ''}
      <h1 tabindex="-1">${state.profile ? '학년과 과목 설정' : '처음 설정'}</h1>
      <p>학년과 듣는 과목을 선택해 주세요.</p>`, `
    <form id="setup">
      <fieldset class="block"><legend>학년 선택</legend><div class="segments" id="grades"></div></fieldset>
      <fieldset class="block subject-block"><legend>듣는 과목</legend><div id="choices"></div></fieldset>
      <button class="primary" id="start" type="submit" disabled>저장하고 시작 <span aria-hidden="true">→</span></button>
      <p class="privacy">${cloud ? '선택과 점수는 이 브라우저의 익명 저장공간에 연결돼요.' : '학년과 과목은 이 브라우저에만 저장돼요.'}</p>
    </form>`);
  app.querySelector('#back')?.addEventListener('click', list);
  const grades = app.querySelector('#grades');
  const choices = app.querySelector('#choices');
  const start = app.querySelector('#start');
  grades.innerHTML = school.grades.map(({ grade }) =>
    `<label><input type="radio" name="grade" value="${grade}" ${grade === gradeNumber ? 'checked' : ''}><span>${grade}학년</span></label>`).join('');

  function renderChoices() {
    const subjects = gradeData(gradeNumber).subjects;
    const selected = draft.get(gradeNumber);
    choices.innerHTML = subjects.length ? subjects.map((subject, index) =>
      `<label class="choice"><input type="checkbox" value="${index}" ${selected.has(index) ? 'checked' : ''}><span>${subjectLabel(subject)}</span></label>`).join('')
      : '<p class="empty">이 학년에 등록된 과목이 아직 없어요.</p>';
    start.disabled = !subjects.length || !selected.size;
  }

  grades.addEventListener('change', event => {
    gradeNumber = Number(event.target.value);
    if (!draft.has(gradeNumber)) draft.set(gradeNumber, new Set());
    renderChoices();
  });
  choices.addEventListener('change', event => {
    const index = Number(event.target.value);
    const selected = draft.get(gradeNumber);
    if (event.target.checked) selected.add(index);
    else selected.delete(index);
    start.disabled = !selected.size;
  });
  app.querySelector('#setup').addEventListener('submit', event => {
    event.preventDefault();
    if (start.disabled) return;
    state.profile = { grade: gradeNumber, selected: [...draft.get(gradeNumber)].sort((a, b) => a - b) };
    save();
    list();
  });
  renderChoices();
}

function list() {
  const grade = gradeData(state.profile.grade);
  const selected = state.profile.selected.filter(index => grade.subjects[index]);
  go(`
      <div><h1 tabindex="-1">내 과목</h1><p>${grade.grade}학년 · ${selected.length}과목</p></div>
      <button class="secondary" id="settings">설정</button>`, `
    <div class="subject-list">${selected.map(index => `<button type="button" data-subject="${index}">${subjectLabel(grade.subjects[index])}${arrow}</button>`).join('') ||
      '<p class="empty">설정에서 과목을 선택해 주세요.</p>'}</div>`);
  app.querySelector('#settings').addEventListener('click', setup);
  app.querySelectorAll('[data-subject]').forEach(button =>
    button.addEventListener('click', () => detail(grade, Number(button.dataset.subject))));
}

function validScore(value, item) {
  const score = decimal(value);
  return score && atLeast(decimal(item.max), score) && divide(score, decimal(item.step))[1] === 1n;
}

function subjectProgress(grade, subject) {
  const legacyKey = grade.grade + ':' + subject.name;
  const key = subject.scoreVersion ? legacyKey + ':v' + subject.scoreVersion : legacyKey;
  if (state.subjects[key]) return state.subjects[key];

  const legacy = subject.scoreVersion && state.subjects[legacyKey];
  const progress = { scores: {}, goal: { ...legacy?.goal } };
  if (legacy) {
    subject.items.forEach((item, index) => {
      const entry = legacy.scores[index];
      const oldScale = { max: item.previousMax ?? item.max, step: item.previousStep ?? item.step };
      if (!entry || !validScore(entry.value, oldScale)) return;
      const value = item.previousMax
        ? format(multiply(divide(decimal(entry.value), decimal(item.previousMax)), decimal(item.max)))
        : entry.value;
      progress.scores[index] = { ...entry, value };
    });
  }
  state.subjects[key] = progress;
  return progress;
}

function detail(grade, subjectIndex) {
  const subject = grade.subjects[subjectIndex];
  const { scores: entries, goal } = subjectProgress(grade, subject);
  const invalidEntries = new Set();
  subject.items.forEach((item, index) => {
    if (entries[index] && !validScore(entries[index].value, item)) {
      delete entries[index];
      invalidEntries.add(index);
    }
  });
  const cuts = thresholds(grade, subject);
  goal.mode ||= cuts ? 'level' : 'raw';
  goal.level ||= 'A';
  goal.raw ??= '85';

  go(`
      ${back('내 과목')}
      <h1 tabindex="-1">${subjectLabel(subject)}</h1>
      <p>${subject.levels}단계 · ${subject.cutType === 'fixed' ? '고정분할' : '추정분할'}</p>`, `
    <section class="block detail-section" aria-labelledby="input-title">
      <h2 id="input-title">성적 입력</h2>
      <p class="section-note" id="score-help">예상한 점수라면 ‘예상’을 선택하세요. 빈칸은 만점으로 가정해요.</p>
      <div class="scores">${subject.items.map((item, index) => `
        <div class="score-row" data-index="${index}">
          <div class="score-title"><label for="score-${index}">${escape(item.name)}</label>
          <small>반영 ${item.ratio}% · ${item.step}점 단위${item.isFinal ? ' · 역산 대상' : ''}</small></div>
          <div class="score-control">
            <input id="score-${index}" type="number" inputmode="decimal" min="0" max="${item.max}" step="${item.step}"
              value="${escape(entries[index]?.value ?? '')}" placeholder="${item.max}" aria-describedby="error-${index} score-help">
            <span class="max">/ ${item.max}</span>
          </div>
          <div class="score-mode" role="group" aria-label="${escape(item.name)} 점수 유형">
            <label><input type="radio" name="score-mode-${index}" value="actual"><span>실제</span></label>
            <label><input type="radio" name="score-mode-${index}" value="estimate"><span>예상</span></label>
          </div>
          <small id="error-${index}" class="error" role="status">${invalidEntries.has(index) ? '저장된 점수가 현재 입력 기준에 맞지 않아요. 다시 입력해 주세요.' : ''}</small>
        </div>`).join('')}</div>
    </section>
    <section class="block detail-section" aria-labelledby="result-title">
      <h2 id="result-title">결과</h2>
      <div id="result" class="result" aria-live="polite"></div>
    </section>
    <section class="block detail-section" id="goal" aria-labelledby="goal-title">
      <h2 id="goal-title">목표</h2>
      <div class="segments">
        <label><input type="radio" name="goal-mode" value="level" ${!cuts ? 'disabled' : ''}><span>성취도</span></label>
        <label><input type="radio" name="goal-mode" value="raw"><span>원점수</span></label>
      </div>
      <label class="goal-field" id="level-field">목표 성취도
        <select id="target-level">${[...letters.slice(0, subject.levels)].map(letter => `<option>${letter}</option>`).join('')}</select>
      </label>
      <label class="goal-field" id="raw-field">목표 원점수
        <input id="target-raw" type="number" inputmode="decimal" min="0" max="100" step="any" aria-describedby="goal-result">
      </label>
      <div class="goal-summary">
        <h3>목표까지 필요한 점수</h3>
        <div id="goal-result" class="goal-result" aria-live="polite"></div>
      </div>
      ${!cuts ? '<p class="hint">성취도 목표는 기준선 공지 후 선택할 수 있어요.</p>' : ''}
    </section>`);

  app.querySelector('#back').addEventListener('click', list);
  app.querySelectorAll('.score-row').forEach(row => {
    const index = Number(row.dataset.index);
    const item = subject.items[index];
    const input = row.querySelector('input[type=number]');
    const mode = row.querySelector('.score-mode');
    const modeOptions = mode.querySelectorAll('input');
    const error = row.querySelector('.error');

    function reflect() {
      const entry = entries[index];
      modeOptions.forEach(option => {
        option.disabled = !entry;
        option.checked = option.value === entry?.mode;
      });
      row.classList.toggle('assumed', entry?.mode !== 'actual');
    }

    input.addEventListener('input', () => {
      const valid = !input.validity.badInput && (input.value === '' || validScore(input.value, item));
      input.setAttribute('aria-invalid', String(!valid));
      error.textContent = valid ? '' : `0~${item.max}점 사이에서 ${item.step}점 단위로 입력해 주세요.`;
      if (!valid) return;
      if (input.value === '') delete entries[index];
      else entries[index] = { value: input.value, mode: entries[index]?.mode || 'actual' };
      reflect();
      save();
      refresh();
    });
    input.addEventListener('blur', () => {
      if (input.getAttribute('aria-invalid') !== 'true') return;
      input.value = entries[index]?.value ?? '';
      input.removeAttribute('aria-invalid');
      error.textContent = '';
    });
    mode.addEventListener('change', event => {
      entries[index].mode = event.target.value;
      reflect();
      save();
      refresh();
    });
    reflect();
  });

  const goalSection = app.querySelector('#goal');
  const level = app.querySelector('#target-level');
  const raw = app.querySelector('#target-raw');
  const result = app.querySelector('#result');
  const goalResult = app.querySelector('#goal-result');
  const mode = cuts && goal.mode === 'level' ? 'level' : 'raw';
  app.querySelector(`[name="goal-mode"][value="${mode}"]`).checked = true;
  level.value = goal.level;
  raw.value = goal.raw;

  goalSection.addEventListener('change', event => {
    if (event.target.name === 'goal-mode') goal.mode = event.target.value;
    else if (event.target === level) goal.level = level.value;
    else return;
    save();
    refresh();
  });
  raw.addEventListener('input', () => {
    const value = decimal(raw.value);
    if (value && atLeast(decimal(100), value)) {
      goal.raw = raw.value;
      save();
    }
    refresh();
  });

  function refresh() {
    const assumed = subject.items.some((_, index) => entries[index]?.mode !== 'actual');
    const score = rounded(evaluate(subject, entries), school.rounding.digits);
    const rating = achievement(grade, score, cuts);
    const under40 = grade.minLevel40 && !atLeast(score, decimal(40));
    result.innerHTML = `
      <dl>
        <div><dt>${assumed ? '합산 원점수' : '최종 합산 원점수'}</dt><dd class="total">${format(score, school.rounding.digits ?? 1)}<span>점</span></dd></div>
        <div><dt>성취도</dt><dd class="achievement ${/^[A-E]$/.test(rating) ? 'achievement-letter' : ''}">${rating}</dd></div>
      </dl>
      ${assumed || school.rounding.digits === null ? `<div class="badges">
        ${assumed ? '<span>가정 포함</span>' : ''}
        ${school.rounding.digits === null ? '<span>반올림 규칙 미확인</span>' : ''}</div>` : ''}
      ${under40 ? '<p class="warning">최소 성취수준(40%)에 못 미쳐요. 보충지도 대상이 될 수 있어요.</p>' : ''}`;
    goalSection.hidden = !assumed;
    if (!assumed) return;

    const byLevel = Boolean(cuts && goal.mode === 'level');
    app.querySelector('#level-field').hidden = !byLevel;
    app.querySelector('#raw-field').hidden = byLevel;
    const gradeIndex = letters.indexOf(goal.level);
    const target = byLevel ? cuts[gradeIndex] : decimal(raw.value);
    const valid = target && atLeast(decimal(100), target);
    raw.setAttribute('aria-invalid', String(!byLevel && !valid));
    if (!valid) {
      goalResult.textContent = '목표 원점수를 0~100점 사이로 입력해 주세요.';
      return;
    }

    const solve = goalSolver(subject, entries);
    const needed = solve(target);
    const required = ({ item, score }) =>
      (item ? escape(item.name) : '남은 수행의 반영 점수 합계') + ' <strong>' +
      format(score, item?.step === 0.1 ? 1 : 0) + '점</strong> 이상 필요';
    const finalIndex = subject.items.findIndex(item => item.isFinal);
    const otherAssumed = finalIndex >= 0 && subject.items.some((_, index) =>
      index !== finalIndex && entries[index]?.mode !== 'actual');
    const note = otherAssumed ? '<small>기말 외 미확정 항목은 현재 가정값으로 계산했어요.</small>' : '';
    if (needed) {
      goalResult.innerHTML = required(needed) + note;
      return;
    }

    const lowerIndex = byLevel ? gradeIndex + 1
      : cuts?.findIndex(cut => !atLeast(cut, target));
    const fallback = cuts?.[lowerIndex] && solve(cuts[lowerIndex]);
    goalResult.innerHTML = `<strong>이번 학기 목표 ${byLevel ? goal.level : format(target) + '점'}는 도달할 수 없어요.</strong>` +
      (fallback ? `<small>${letters[lowerIndex]} 기준으로는 ${required(fallback)}</small>` : '') + note;
  }

  refresh();
}

async function start() {
  if (cloud) {
    try {
      const remote = await cloud.school();
      if (remote?.term && Array.isArray(remote.grades) && remote.rounding) school = remote;
    } catch {
      // Keep the bundled course data available when the connection drops.
    }
  }

  storageKey = 'weighted-grades:' + school.term;
  pendingKey = storageKey + ':pending';
  let pending = false;
  try {
    const local = JSON.parse(localStorage.getItem(storageKey));
    if (validState(local)) state = local;
    pending = localStorage.getItem(pendingKey) === '1';
  } catch {
    // The app can still calculate when storage is unavailable.
  }

  if (cloud) {
    if (pending && validState(state)) void upload();
    else {
      try {
        const remote = await cloud.load(school.term);
        if (validState(remote)) {
          state = remote;
          cache();
        } else if (validState(state)) save();
      } catch {
        showSyncError(true);
      }
    }
  }

  document.querySelector('#term').textContent = school.term;
  if (state.profile) list();
  else setup();
}

if (cloud) window.addEventListener('online', () => {
  if (validState(state)) save();
  else if (syncFailed) void start();
});
void start();
