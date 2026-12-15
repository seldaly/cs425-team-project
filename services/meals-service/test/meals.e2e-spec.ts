import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { startFakeChildren } from './helpers/fake-children-service.js';
import { bearer, createTestApp, SECRET, SITE } from './helpers/create-test-app.js';
import type { MemoryModel } from './helpers/memory-model.js';

const LINA = { _id: 'aaaaaaaaaaaaaaaaaaaaaaa1', name: 'Lina', classroom: 'Sunflowers', parentId: 'mona' };
const OMAR = { _id: 'aaaaaaaaaaaaaaaaaaaaaaa2', name: 'Omar', classroom: 'Sunflowers', parentId: 'mona' };
const YARA = { _id: 'aaaaaaaaaaaaaaaaaaaaaaa3', name: 'Yara', classroom: 'Daisies', parentId: 'someone-else' };
const lunch = (childId = LINA._id, extra: object = {}) => ({ childId, mealType: 'lunch', food: 'Rice and chicken', amount: 'most', ...extra });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('meals-service (end to end)', () => {
  let app: INestApplication;
  let url: string;
  let model: MemoryModel;
  let children: Awaited<ReturnType<typeof startFakeChildren>>;

  beforeAll(async () => {
    children = await startFakeChildren(SECRET, [LINA, OMAR, YARA]);
    ({ app, url, model } = await createTestApp(children.url));
  });
  afterAll(async () => {
    await app.close();
    await children.close();
  });
  beforeEach(() => {
    for (const row of model.all()) void model.findByIdAndDelete(row._id).exec();
    children.requests.length = 0;
  });

  const post = (body: object, token = bearer('teacher', 'noor', 'Miss Noor')) =>
    request(url).post('/meals').set('Authorization', token).send(body);

  describe('who may call what', () => {
    it.each([
      ['POST', '/meals'],
      ['GET', '/meals'],
      ['GET', `/meals/child/${LINA._id}`],
      ['PATCH', '/meals/665f1c2e9b1e8a0012345678'],
      ['DELETE', '/meals/665f1c2e9b1e8a0012345678'],
    ])('%s %s without a token is 401', async (method, path) => {
      const res = await request(url)[method.toLowerCase() as 'get'](path);
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ statusCode: 401, error: 'Unauthorized', message: 'Please log in first' });
    });

    it('refuses a made-up token and a token signed with another secret', async () => {
      expect((await request(url).get('/meals').set('Authorization', 'Bearer not-a-token')).status).toBe(401);
      const { JwtService } = await import('@nestjs/jwt');
      const forged = new JwtService({ secret: 'another-secret' }).sign({ sub: 'x', role: 'admin', name: 'X' });
      expect((await request(url).get('/meals').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
    });

    it('a parent cannot log, list, change or delete meals (403)', async () => {
      const parent = bearer('parent', 'mona');
      expect((await post(lunch(), parent)).status).toBe(403);
      expect((await request(url).get('/meals').set('Authorization', parent)).status).toBe(403);
      expect((await request(url).patch('/meals/665f1c2e9b1e8a0012345678').set('Authorization', parent).send({})).status).toBe(403);
      expect((await request(url).delete('/meals/665f1c2e9b1e8a0012345678').set('Authorization', parent)).status).toBe(403);
      expect(model.size).toBe(0);
    });

    it('the health check and the summary are public', async () => {
      expect((await request(url).get('/health')).body).toMatchObject({ status: 'ok', database: 'connected' });
      expect((await request(url).get('/meals/summary')).status).toBe(200);
    });
  });

  describe('POST /meals', () => {
    it('saves a meal for the teacher, with the teacher\'s name and a default time', async () => {
      const res = await post(lunch());
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ childId: LINA._id, mealType: 'lunch', food: 'Rice and chicken', amount: 'most', notes: '', recordedBy: 'Miss Noor' });
      expect(res.body._id).toMatch(/^[0-9a-f]{24}$/);
      expect(Math.abs(Date.now() - new Date(res.body.eatenAt).getTime())).toBeLessThan(5000);
      expect(model.size).toBe(1);
    });

    it('asks children-service about the child and passes the teacher\'s token on', async () => {
      const token = bearer('teacher', 'noor');
      await post(lunch(), token);
      expect(children.requests).toEqual([{ path: `/children/${LINA._id}`, authorization: token }]);
    });

    it('keeps the notes and a time the teacher chose', async () => {
      const res = await post(lunch(LINA._id, { notes: 'Loved the carrots', eatenAt: '2026-12-14T09:30:00.000Z' }));
      expect(res.body).toMatchObject({ notes: 'Loved the carrots', eatenAt: '2026-12-14T09:30:00.000Z' });
    });

    it('ignores fields it does not know, so nobody can fake who recorded a meal', async () => {
      const res = await post(lunch(LINA._id, { recordedBy: 'Hacker', _id: 'x', admin: true }));
      expect(res.status).toBe(201);
      expect(res.body.recordedBy).toBe('Miss Noor');
      expect(res.body.admin).toBeUndefined();
    });

    it('an unknown child is 404 and nothing is saved', async () => {
      const res = await post(lunch('ffffffffffffffffffffffff'));
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Child not found');
      expect(model.size).toBe(0);
    });

    it('lists every problem with the body in one 400', async () => {
      const res = await post({ childId: LINA._id, mealType: 'dinner', amount: 'lots' });
      expect(res.status).toBe(400);
      expect(res.body.details).toEqual(expect.arrayContaining([
        'mealType must be breakfast, lunch or snack',
        'amount must be all, most, some or none',
        expect.stringContaining('food'),
      ]));
      expect(res.body.message).toContain('; ');
      expect(model.size).toBe(0);
      expect(children.requests).toHaveLength(0); // refused before children-service is bothered
    });

    it('rejects a notes text over 500 characters and a food over 200', async () => {
      expect((await post(lunch(LINA._id, { notes: 'n'.repeat(501) }))).status).toBe(400);
      expect((await post(lunch(LINA._id, { food: 'f'.repeat(201) }))).status).toBe(400);
    });

    it('rejects a body that is not JSON', async () => {
      const res = await request(url).post('/meals').set('Authorization', bearer('teacher')).set('Content-Type', 'application/json').send('{ food: ');
      expect(res.status).toBe(400);
    });

    it('is 503 when children-service cannot be reached', async () => {
      const lonely = await createTestApp('http://127.0.0.1:1');
      try {
        const res = await request(lonely.url).post('/meals').set('Authorization', bearer('teacher')).send(lunch());
        expect(res.status).toBe(503);
        expect(res.body.message).toBe('children-service is not reachable');
        expect(lonely.model.size).toBe(0);
      } finally {
        await lonely.app.close();
      }
    });
  });

  describe('GET /meals', () => {
    it('lists meals newest first for a teacher and for an admin', async () => {
      await post(lunch(LINA._id, { food: 'Porridge', mealType: 'breakfast', eatenAt: '2026-12-14T08:00:00.000Z' }));
      await post(lunch(OMAR._id, { food: 'Pasta', eatenAt: '2026-12-14T12:00:00.000Z' }));
      for (const role of ['teacher', 'admin'] as const) {
        const res = await request(url).get('/meals').set('Authorization', bearer(role));
        expect(res.status).toBe(200);
        expect(res.body.map((m: { food: string }) => m.food)).toEqual(['Pasta', 'Porridge']);
      }
    });

    it('filters by day: a calendar day, today, and a day with nothing', async () => {
      await post(lunch(LINA._id, { eatenAt: '2020-01-05T12:00:00' }));
      await post(lunch(LINA._id)); // eaten now
      const get = (q: string) => request(url).get(`/meals?date=${q}`).set('Authorization', bearer('teacher'));
      expect((await get('today')).body).toHaveLength(1);
      expect((await get('2020-01-05')).body).toHaveLength(1);
      expect((await get('2021-01-01')).body).toEqual([]);
    });

    it.each(['tomorrow', '2026-02-31', '14-12-2026'])('a bad date "%s" is 400 and says what is accepted', async (date) => {
      const res = await request(url).get(`/meals?date=${date}`).set('Authorization', bearer('teacher'));
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('date must be YYYY-MM-DD');
    });
  });

  describe('GET /meals/child/:childId (what the parent\'s page asks)', () => {
    beforeEach(async () => {
      await post(lunch(LINA._id, { food: 'Lina lunch' }));
      await post(lunch(OMAR._id, { food: 'Omar lunch' }));
      await post(lunch(YARA._id, { food: 'Yara lunch' }));
      children.requests.length = 0;
    });
    const asParent = (childId: string, query = '') => request(url).get(`/meals/child/${childId}${query}`).set('Authorization', bearer('parent', 'mona'));

    it('gives a parent only that child\'s meals', async () => {
      const res = await asParent(LINA._id);
      expect(res.status).toBe(200);
      expect(res.body.map((m: { food: string }) => m.food)).toEqual(['Lina lunch']);
    });

    it('forwards the parent\'s token, so children-service decides who may look', async () => {
      await asParent(LINA._id);
      expect(children.requests[0].authorization).toBe(bearer('parent', 'mona'));
    });

    it('another family\'s child is 403 and an unknown child is 404', async () => {
      const other = await asParent(YARA._id);
      expect(other.status).toBe(403);
      expect(other.body.message).toBe('This is not your child');
      expect((await asParent('ffffffffffffffffffffffff')).status).toBe(404);
    });

    it('a teacher can look at any child without a check at children-service', async () => {
      const res = await request(url).get(`/meals/child/${YARA._id}`).set('Authorization', bearer('teacher'));
      expect(res.body).toHaveLength(1);
      expect(children.requests).toHaveLength(0);
    });

    it('?since returns only what was added or changed after that moment (short polling)', async () => {
      const first = await asParent(LINA._id);
      const seen = first.body[0].updatedAt;
      expect((await asParent(LINA._id, `?since=${seen}`)).body).toEqual([]); // nothing new
      await wait(15);
      await post(lunch(LINA._id, { food: 'Afternoon snack', mealType: 'snack' }));
      const news = await asParent(LINA._id, `?since=${encodeURIComponent(seen)}`);
      expect(news.body.map((m: { food: string }) => m.food)).toEqual(['Afternoon snack']);
    });

    it('a corrected meal comes back through ?since too', async () => {
      const first = await asParent(LINA._id);
      const { _id, updatedAt } = first.body[0];
      await wait(15);
      await request(url).patch(`/meals/${_id}`).set('Authorization', bearer('teacher')).send({ amount: 'none' });
      const news = await asParent(LINA._id, `?since=${encodeURIComponent(updatedAt)}`);
      expect(news.body).toHaveLength(1);
      expect(news.body[0].amount).toBe('none');
    });

    it('rejects a since that is not a date', async () => {
      const res = await asParent(LINA._id, '?since=yesterday');
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('since must be a date and time, got "yesterday"');
    });
  });

  describe('PATCH and DELETE /meals/:id', () => {
    it('changes a meal and keeps the child', async () => {
      const { body: meal } = await post(lunch());
      const res = await request(url).patch(`/meals/${meal._id}`).set('Authorization', bearer('teacher')).send({ amount: 'all', notes: 'Asked for more', childId: OMAR._id });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ _id: meal._id, amount: 'all', notes: 'Asked for more', childId: LINA._id });
    });

    it('rejects a wrong value on PATCH', async () => {
      const { body: meal } = await post(lunch());
      const res = await request(url).patch(`/meals/${meal._id}`).set('Authorization', bearer('teacher')).send({ amount: 'lots' });
      expect(res.status).toBe(400);
    });

    it('an id that is not an id is 400 and names the parameter, an unknown id is 404', async () => {
      const bad = await request(url).patch('/meals/abc').set('Authorization', bearer('teacher')).send({});
      expect(bad.status).toBe(400);
      expect(bad.body.message).toBe('id must be a 24-character hex id');
      const missing = await request(url).delete('/meals/665f1c2e9b1e8a0012345678').set('Authorization', bearer('teacher'));
      expect(missing.status).toBe(404);
      expect(missing.body.message).toBe('Meal not found');
    });

    it('deletes a meal once, and the second try is 404', async () => {
      const { body: meal } = await post(lunch());
      const del = () => request(url).delete(`/meals/${meal._id}`).set('Authorization', bearer('admin'));
      const first = await del();
      expect(first.status).toBe(200);
      expect(first.body._id).toBe(meal._id);
      expect(model.size).toBe(0);
      expect((await del()).status).toBe(404);
    });
  });

  describe('GET /meals/summary', () => {
    it('counts today\'s meals by type without any names', async () => {
      await post(lunch(LINA._id, { mealType: 'breakfast' }));
      await post(lunch(OMAR._id));
      await post(lunch(YARA._id));
      await post(lunch(LINA._id, { eatenAt: '2020-01-05T12:00:00' })); // not today
      const res = await request(url).get('/meals/summary');
      expect(res.body).toMatchObject({ breakfast: 1, lunch: 2, snack: 0, total: 3 });
      expect(res.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(JSON.stringify(res.body)).not.toContain('Lina');
    });
  });

  describe('every response', () => {
    it('carries a request id and a Server-Timing header, also on errors', async () => {
      const ok = await request(url).get('/health');
      expect(ok.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(ok.headers['server-timing']).toMatch(/^app;dur=\d+\.\d$/);
      const refused = await request(url).get('/meals');
      expect(refused.headers['x-request-id']).toBe(refused.body.requestId);
    });

    it('keeps the request id the caller sent and quotes it in an error', async () => {
      const res = await request(url).get('/meals?date=tomorrow').set('X-Request-Id', 'gateway-req-0042').set('Authorization', bearer('teacher'));
      expect(res.headers['x-request-id']).toBe('gateway-req-0042');
      expect(res.body.requestId).toBe('gateway-req-0042');
    });

    it('answers a route that does not exist with the same error shape', async () => {
      const res = await request(url).get('/nothing-here').set('Authorization', bearer('teacher'));
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found', path: '/nothing-here' });
      expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
    });
  });

  describe('CORS', () => {
    it('answers the website and not another one', async () => {
      const allowed = await request(url).get('/health').set('Origin', SITE);
      expect(allowed.headers['access-control-allow-origin']).toBe(SITE);
      expect(allowed.headers['access-control-expose-headers']).toContain('Server-Timing');
      const other = await request(url).get('/health').set('Origin', 'https://evil.example');
      expect(other.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
