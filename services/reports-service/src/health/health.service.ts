import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

// Mongoose connection states: 0 disconnected, 1 connected, 2 connecting, 3 disconnecting.
const CONNECTED = 1;
const CONNECTING = 2;
const PING_TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  // Healthy only when the connection is open and MongoDB answers a ping in time.
  async check(): Promise<{ status: 'ok' }> {
    // Right after a cold start the first connection may still be opening: wait for it before judging.
    if (this.connection.readyState === CONNECTING) {
      await this.connection.asPromise?.().catch(() => undefined);
    }
    if (this.connection.readyState !== CONNECTED || !this.connection.db) {
      throw new ServiceUnavailableException('Database is not connected');
    }
    try {
      await Promise.race([
        this.connection.db.admin().ping(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('ping timeout')), PING_TIMEOUT_MS),
        ),
      ]);
    } catch {
      throw new ServiceUnavailableException('Database did not answer');
    }
    return { status: 'ok' };
  }
}
