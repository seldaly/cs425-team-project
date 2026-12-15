import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { bearer, createTestApp, SECRET } from './helpers/create-test-app.js';
import { startFakeChildren } from './helpers/fake-children-service.js';
import type { MemoryModel } from './helpers/memory-model.js';

const LINA = { _id: 'bbbbbbbbbbbbbbbbbbbbbbb1', name: 'Lina', classroom: 'Sunflowers', parentId: 'mona' };
const OMAR = { _id: 'bbbbbbbbbbbbbbbbbbbbbbb2', name: 'Omar', classroom: 'Sunflowers', parentId: 'mona' };
const YARA = { _id: 'bbbbbbbbbbbbbbbbbbbbbbb3', name: 'Yara', classroom: 'Daisies', parentId: 'someone-else' };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('naps-service (end to end)', () => {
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

  const teacher = bearer('teacher', 'noor', 'Miss Noor');
  const start = (childId = LINA._id, extra: object = {}, token = teacher) =>
    request(url).post('/naps').set('Authorization', token).send({ childId, ...extra });
  const end = (id: string, body: object = {}, token = teacher) =>
    request(url).patch(`/naps/${id}/end`).set('Authorization', token).send(body);

  describe('who may call what', () => {
    it.each([
      ['POST', '/naps'],
      ['GET', '/naps'],
      ['GET', `/naps/child/${LINA._id}`],
      ['PATCH', '/naps/665f1c2e9b1e8a0012345678/end'],
      ['PATCH', '/naps/665f1c2e9b1e8a0012345678'],
      ['DELETE', '/naps/665f1c2e9b1e8a0012345678'],
    ])('%s %s without a token is 401', async (method, path) => {
      const res = await request(url)[method.toLowerCase() as 'get'](path);
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ statusCode: 401, error: 'Unauthorized' });
    });

    it('a parent cannot start, end or list naps (403)', async () => {
      const parent = bearer('parent', 'mona');
      expect((await start(LINA._id, {}, parent)).status).toBe(403);
      expect((await end('665f1c2e9b1e8a0012345678', {}, parent)).status).toBe(403);
      expect((await request(url).get('/naps').set('Authorization', parent)).status).toBe(403);
      expect(model.size).toBe(0);
    });

    it('the health check and the summary are public', async () => {
      expect((await request(url).get('/health')).status).toBe(200);
      expect((await request(url).get('/naps/summary')).status).toBe(200);
    });
  });

  describe('POST /naps (the child falls asleep)', () => {
    it('starts a nap that is still open, signed by the teacher', async () => {
      const res = await start(LINA._id, { notes: 'Held her blanket' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ childId: LINA._id, endedAt: null, quality: null, notes: 'Held her blanket', recordedBy: 'Miss Noor' });
      expect(Math.abs(Date.now() - new Date(res.body.startedAt).getTime())).toBeLessThan(5000);
    });

    it('checks the child at children-service with the teacher\'s token', async () => {
      await start();
      expect(children.requests).toEqual([{ path: `/children/${LINA._id}`, authorization: teacher }]);
    });

    it('a child who is already asleep cannot start a second nap, but another child can', async () => {
      await start(LINA._id);
      const again = await start(LINA._id);
      expect(again.status).toBe(400);
      expect(again.body.message).toBe('This child is already asleep. End that nap first.');
      expect((await start(OMAR._id)).status).toBe(201);
      expect(model.size).toBe(2);
    });

    it('can start a new nap after the last one ended', async () => {
      const { body: nap } = await start();
      await end(nap._id);
      expect((await start()).status).toBe(201);
    });

    it('an unknown child is 404, no body is 400, a bad time is 400', async () => {
      expect((await start('ffffffffffffffffffffffff')).status).toBe(404);
      const empty = await request(url).post('/naps').set('Authorization', teacher).send({});
      expect(empty.status).toBe(400);
      expect(empty.body.details ?? [empty.body.message]).toEqual(expect.arrayContaining([expect.stringContaining('childId')]));
      expect((await start(LINA._id, { startedAt: 'when' })).status).toBe(400);
      expect(model.size).toBe(0);
    });

    it('ignores fields it does not know', async () => {
      const res = await start(LINA._id, { recordedBy: 'Hacker', endedAt: '2020-01-01T00:00:00.000Z', quality: 'restful' });
      expect(res.body).toMatchObject({ recordedBy: 'Miss Noor', endedAt: null, quality: null });
    });

    it('is 503 when children-service cannot be reached', async () => {
      const lonely = await createTestApp('http://127.0.0.1:1');
      try {
        const res = await request(lonely.url).post('/naps').set('Authorization', teacher).send({ childId: LINA._id });
        expect(res.status).toBe(503);
        expect(lonely.model.size).toBe(0);
      } finally {
        await lonely.app.close();
      }
    });
  });

  describe('PATCH /naps/:id/end (the child wakes up)', () => {
    it('closes the nap and records how it went', async () => {
      const { body: nap } = await start(LINA._id, { startedAt: '2026-12-14T11:00:00.000Z' });
      const res = await end(nap._id, { endedAt: '2026-12-14T12:15:00.000Z', quality: 'restful', notes: 'Slept well' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ _id: nap._id, endedAt: '2026-12-14T12:15:00.000Z', quality: 'restful', notes: 'Slept well' });
    });

    it('uses "now" when no time is given and keeps earlier notes', async () => {
      const { body: nap } = await start(LINA._id, { notes: 'Held her blanket' });
      const res = await end(nap._id, { quality: 'short' });
      expect(Math.abs(Date.now() - new Date(res.body.endedAt).getTime())).toBeLessThan(5000);
      expect(res.body.notes).toBe('Held her blanket');
    });

    it('a nap cannot end twice', async () => {
      const { body: nap } = await start();
      await end(nap._id);
      const second = await end(nap._id);
      expect(second.status).toBe(400);
      expect(second.body.message).toBe('This nap has already ended');
    });

    it('a nap cannot end before it started', async () => {
      const { body: nap } = await start(LINA._id, { startedAt: '2026-12-14T11:00:00.000Z' });
      const res = await end(nap._id, { endedAt: '2026-12-14T10:00:00.000Z' });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('A nap cannot end before it starts');
    });

    it('rejects a quality it does not know, a bad id, and an unknown nap', async () => {
      const { body: nap } = await start();
      const quality = await end(nap._id, { quality: 'amazing' });
      expect(quality.status).toBe(400);
      expect(quality.body.message).toBe('quality must be restful, restless or short');
      const badId = await end('abc');
      expect(badId.status).toBe(400);
      expect(badId.body.message).toBe('id must be a 24-character hex id');
      const missing = await end('665f1c2e9b1e8a0012345678');
      expect(missing.status).toBe(404);
      expect(missing.body.message).toBe('Nap not found');
    });
  });

  describe('GET /naps/child/:childId (what the parent\'s page asks)', () => {
    beforeEach(async () => {
      await start(LINA._id);
      await start(OMAR._id);
      await start(YARA._id);
      children.requests.length = 0;
    });
    const asParent = (childId: string, query = '') => request(url).get(`/naps/child/${childId}${query}`).set('Authorization', bearer('parent', 'mona'));

    it('gives a parent only their child\'s naps and forwards the parent\'s token', async () => {
      const res = await asParent(LINA._id);
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].childId).toBe(LINA._id);
      expect(children.requests[0].authorization).toBe(bearer('parent', 'mona'));
    });

    it('another family\'s child is 403 and an unknown child is 404', async () => {
      expect((await asParent(YARA._id)).status).toBe(403);
      expect((await asParent('ffffffffffffffffffffffff')).status).toBe(404);
    });

    it('?since brings back a nap that just ended, because ending it changes it', async () => {
      const first = await asParent(LINA._id);
      const { _id, updatedAt } = first.body[0];
      expect((await asParent(LINA._id, `?since=${encodeURIComponent(updatedAt)}`)).body).toEqual([]);
      await wait(15);
      await end(_id, { quality: 'restful' });
      const news = await asParent(LINA._id, `?since=${encodeURIComponent(updatedAt)}`);
      expect(news.body).toHaveLength(1);
      expect(news.body[0]).toMatchObject({ _id, quality: 'restful' });
      expect(news.body[0].endedAt).not.toBeNull();
    });

    it('filters by day and rejects a bad day or since', async () => {
      expect((await asParent(LINA._id, '?date=today')).body).toHaveLength(1);
      expect((await asParent(LINA._id, '?date=2020-01-01')).body).toEqual([]);
      expect((await asParent(LINA._id, '?date=tomorrow')).status).toBe(400);
      expect((await asParent(LINA._id, '?since=soon')).status).toBe(400);
    });
  });

  describe('GET /naps, PATCH and DELETE', () => {
    it('lists naps newest first, for a day', async () => {
      await start(LINA._id, { startedAt: '2020-01-05T10:00:00' });
      await start(OMAR._id);
      const all = await request(url).get('/naps').set('Authorization', bearer('admin'));
      expect(all.body.map((n: { childId: string }) => n.childId)).toEqual([OMAR._id, LINA._id]);
      const today = await request(url).get('/naps?date=today').set('Authorization', teacher);
      expect(today.body).toHaveLength(1);
    });

    it('fixes a nap\'s details and keeps the child', async () => {
      const { body: nap } = await start();
      const res = await request(url).patch(`/naps/${nap._id}`).set('Authorization', teacher).send({ notes: 'Fell asleep fast', quality: 'restless', childId: OMAR._id });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ notes: 'Fell asleep fast', quality: 'restless', childId: LINA._id });
      expect((await request(url).patch('/naps/665f1c2e9b1e8a0012345678').set('Authorization', teacher).send({})).status).toBe(404);
    });

    it('deletes a nap once, and the second try is 404', async () => {
      const { body: nap } = await start();
      const del = () => request(url).delete(`/naps/${nap._id}`).set('Authorization', teacher);
      expect((await del()).status).toBe(200);
      expect(model.size).toBe(0);
      expect((await del()).status).toBe(404);
    });
  });

  describe('GET /naps/summary', () => {
    it('says how many children sleep now and how many naps there were today', async () => {
      const { body: a } = await start(LINA._id);
      await start(OMAR._id);
      await end(a._id);
      await start(YARA._id, { startedAt: '2020-01-05T10:00:00' }); // not today
      const res = await request(url).get('/naps/summary');
      expect(res.body).toMatchObject({ sleepingNow: 1, napsToday: 2 });
      expect(JSON.stringify(res.body)).not.toContain('Lina');
    });
  });

  describe('every response', () => {
    it('has a request id and Server-Timing, and an error quotes the same id', async () => {
      const ok = await request(url).get('/health');
      expect(ok.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(ok.headers['server-timing']).toMatch(/^app;dur=/);
      const bad = await request(url).get('/naps?date=nope').set('Authorization', teacher).set('X-Request-Id', 'gateway-req-0099');
      expect(bad.status).toBe(400);
      expect(bad.body.requestId).toBe('gateway-req-0099');
      expect(bad.headers['x-request-id']).toBe('gateway-req-0099');
    });
  });
});
