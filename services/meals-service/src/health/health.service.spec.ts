import { ServiceUnavailableException } from '@nestjs/common';
import type { Connection } from 'mongoose';
import { HealthService } from './health.service.js';

const connection = (readyState: number, command?: () => Promise<unknown>) =>
  ({ readyState, db: command ? { command } : undefined }) as unknown as Connection;

describe('HealthService', () => {
  it('reports ok after MongoDB answers a ping with a time limit', async () => {
    const command = vi.fn().mockResolvedValue({ ok: 1 });
    const report = await new HealthService(connection(1, command)).check();
    expect(report).toMatchObject({ status: 'ok', database: 'connected' });
    expect(report.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(command).toHaveBeenCalledWith({ ping: 1 }, { timeoutMS: 2000 });
  });

  it.each([0, 2, 3])('answers 503 when the connection state is %i', async (state) => {
    await expect(new HealthService(connection(state, vi.fn())).check()).rejects.toThrow(new ServiceUnavailableException('Database is not connected'));
  });

  it('answers 503 when there is no database handle yet', async () => {
    await expect(new HealthService(connection(1)).check()).rejects.toThrow(ServiceUnavailableException);
  });

  it('answers 503 when the ping fails or times out', async () => {
    const command = vi.fn().mockRejectedValue(new Error('MongoOperationTimeoutError'));
    await expect(new HealthService(connection(1, command)).check()).rejects.toThrow(new ServiceUnavailableException('Database did not answer'));
  });
});
