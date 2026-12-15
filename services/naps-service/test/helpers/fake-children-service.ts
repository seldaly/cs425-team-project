import { JwtService } from '@nestjs/jwt';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeChild {
  _id: string;
  name: string;
  classroom: string;
  parentId: string;
}

// A tiny HTTP server that behaves like children-service for GET /children/:id, so the real
// ChildrenDirectory (axios, headers, error translation) is exercised:
//   no token or a bad one -> 401, unknown child -> 404, a parent asking for someone else's child -> 403.
// It remembers every request, so a test can check what meals-service or naps-service really sent.
export async function startFakeChildren(secret: string, children: FakeChild[]) {
  const jwt = new JwtService({ secret });
  const requests: { path: string; authorization?: string }[] = [];

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    requests.push({ path: req.url ?? '', authorization: req.headers.authorization });
    const send = (status: number, body: object) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    let user: { sub: string; role: string } | undefined;
    try {
      user = token ? await jwt.verifyAsync(token) : undefined;
    } catch {
      user = undefined;
    }
    if (!user) return send(401, { message: 'Please log in first' });
    const id = decodeURIComponent((req.url ?? '').replace('/children/', ''));
    const child = children.find((c) => c._id === id);
    if (!child) return send(404, { message: 'Child not found' });
    if (user.role === 'parent' && child.parentId !== user.sub) return send(403, { message: 'This is not your child' });
    return send(200, child);
  };

  const server: Server = createServer((req, res) => void answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
