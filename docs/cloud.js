function createCloud(config) {
  const url = config.url.trim().replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url) || !config.publishableKey) return null;

  const sessionKey = 'grade-calculator:session:' + url;
  let session;
  let queue = Promise.resolve();

  async function request(path, { method = 'GET', body, token, prefer } = {}) {
    const headers = { apikey: config.publishableKey, Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const response = await fetch(url + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Supabase HTTP ' + response.status);
    const content = await response.text();
    return content ? JSON.parse(content) : undefined;
  }

  async function token() {
    if (!session) session = JSON.parse(localStorage.getItem(sessionKey) || 'null');
    if (session?.access_token && session.expiresAt > Date.now() + 60_000) return session.access_token;
    const refresh = session?.refresh_token;
    const updated = await request(refresh ? '/auth/v1/token?grant_type=refresh_token' : '/auth/v1/signup', {
      method: 'POST', body: refresh ? { refresh_token: refresh } : { data: {} },
    });
    if (!updated?.access_token || !updated.user?.id) throw new Error('No Supabase session');
    session = { ...updated, expiresAt: Date.now() + updated.expires_in * 1000 };
    localStorage.setItem(sessionKey, JSON.stringify(session));
    return session.access_token;
  }

  function serialized(task) {
    const run = async () => {
      if (navigator.locks) {
        return navigator.locks.request(sessionKey, async () => {
          session = null;
          return task();
        });
      }
      return task();
    };
    const next = queue.then(run);
    queue = next.catch(() => {});
    return next;
  }

  return {
    async school() {
      const rows = await request('/rest/v1/grade_school?select=data&id=eq.current&limit=1');
      return rows[0]?.data;
    },
    load(term) {
      return serialized(async () => {
        if (!localStorage.getItem(sessionKey)) return undefined;
        const access = await token();
        const rows = await request('/rest/v1/grade_progress?select=data&term=eq.' +
          encodeURIComponent(term) + '&limit=1', { token: access });
        return rows[0]?.data;
      });
    },
    save(term, data) {
      return serialized(async () => {
        const access = await token();
        await request('/rest/v1/grade_progress?on_conflict=user_id,term', {
          method: 'POST', token: access, prefer: 'resolution=merge-duplicates,return=minimal',
          body: { user_id: session.user.id, term, data },
        });
      });
    },
  };
}
