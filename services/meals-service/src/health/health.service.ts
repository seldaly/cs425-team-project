import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

const CONNECTED = 1; // mongoose readyState: 0 off, 1 connected, 2 connecting, 3 disconnecting
const CONNECTING = 2;
const PING_TIMEOUT_MS = 2000;

export interface HealthReport {
  status: 'ok';
  database: 'connected';
  uptimeSeconds: number;
}

@Injectable()
export class HealthService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  // Healthy only if the connection is open AND MongoDB answers a ping within two seconds.
  // The time limit is MongoDB's own (timeoutMS), not a race against a timer.
  async check(): Promise<HealthReport> {
    // Right after a cold start the first connection may still be opening: wait for it before judging.
    if (this.connection.readyState === CONNECTING) {
      await this.connection.asPromise?.().catch(() => undefined);
    }
    const db = this.connection.db;
    if (this.connection.readyState !== CONNECTED || !db) {
      throw new ServiceUnavailableException('Database is not connected');
    }
    try {
      await db.command({ ping: 1 }, { timeoutMS: PING_TIMEOUT_MS });
    } catch {
      throw new ServiceUnavailableException('Database did not answer');
    }
    return { status: 'ok', database: 'connected', uptimeSeconds: Math.round(process.uptime()) };
  }
}
