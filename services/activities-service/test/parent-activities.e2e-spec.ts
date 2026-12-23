import { INestApplication } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { bearer, createTestApp } from './helpers/create-test-app.js';

// Integration with Hala's children-service, played here by a small fake on a real port:
// parent-1 is the parent of OWN (in class Butterflies); every other child belongs to somebody else.
const OWN = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);
const MISSING = 'c'.repeat(24);
const TEACHER = bearer('teacher');
const PARENT = bearer('parent', 'parent-1');
const painting = { classroom: 'Butterflies', title: 'Finger painting', durationMinutes: 20 };

describe('parent view of activities (e2e)', () => {
  let children: Server;
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    children = createServer((req, res) => {
      const id = req.url?.split('/').pop();
      const isParent = req.headers.authorization === PARENT;
      res.setHeader('Content-Type', 'application/json');
      if (id === MISSING) {
        res.statusCode = 404;
        return res.end('{}');
      }
      if (isParent && id !== OWN) {
        res.statusCode = 403;
        return res.end('{}');
      }
      res.end(JSON.stringify({ _id: id, name: 'Mo', classroom: 'Butterflies' }));
    });
    await new Promise<void>((resolve) => children.listen(0, '127.0.0.1', resolve));
  });
  afterAll(() => {
    children.closeAllConnections();
    children.close();
  });

  beforeEach(async () => {
    const { port } = children.address() as AddressInfo;
    ({ app } = await createTestApp(`http://127.0.0.1:${port}/`));
    http = request(app.getHttpServer());
  });
  afterEach(() => app.close());

  it("shows a parent what their own child's class is doing now", async () => {
    await http.post('/activities').set('Authorization', TEACHER).send(painting).expect(201);
    const { body } = await http.get(`/activities/child/${OWN}`).set('Authorization', PARENT).expect(200);
    expect(body.child).toEqual({ name: 'Mo', classroom: 'Butterflies' });
    expect(body.board.current.title).toBe('Finger painting');
    expect(body.recent).toHaveLength(1);
  });

  it('shows an empty board when the class has not started anything', async () => {
    const { body } = await http.get(`/activities/child/${OWN}`).set('Authorization', PARENT).expect(200);
    expect(body.board.current).toBeNull();
    expect(body.recent).toEqual([]);
  });

  it("refuses a parent who asks for somebody else's child", async () => {
    await http.get(`/activities/child/${OTHER}`).set('Authorization', PARENT).expect(403);
  });

  it('answers 404 for a child that does not exist', async () => {
    await http.get(`/activities/child/${MISSING}`).set('Authorization', PARENT).expect(404);
  });

  it('needs a login', async () => {
    await http.get(`/activities/child/${OWN}`).expect(401);
  });

  it('answers 503 when children-service cannot be reached', async () => {
    await app.close();
    ({ app } = await createTestApp());
    http = request(app.getHttpServer());
    await http.get(`/activities/child/${OWN}`).set('Authorization', PARENT).expect(503);
  });

  it('keeps the other activities routes staff-only', async () => {
    await http.get('/activities').set('Authorization', PARENT).expect(403);
    await http.post('/activities').set('Authorization', PARENT).send(painting).expect(403);
  });
});
