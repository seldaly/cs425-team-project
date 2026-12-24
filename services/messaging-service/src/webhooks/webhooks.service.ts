import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { randomBytes } from 'node:crypto';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import type { CreateWebhookDto, UpdateWebhookDto } from './dto/webhook.dto.js';
import { Delivery } from './schemas/delivery.schema.js';
import { Webhook, WEBHOOK_EVENTS, type WebhookEvent } from './schemas/webhook.schema.js';
import { WebhookSender } from './webhook-sender.js';

const NOT_FOUND = 'Webhook not found';
const DEFAULT_DELIVERIES = 20;

/** What every POST carries. `id` stays the same on retries. */
export type WebhookPayload<T = Record<string, unknown>> = {
  id: string;
  type: WebhookEvent | 'ping';
  createdAt: string;
  data: T;
};

/** A webhook as the API shows it: the secret only as a hint ("…9f3a"), never in full. */
export interface WebhookView {
  _id: string;
  url: string;
  events: WebhookEvent[];
  active: boolean;
  description: string;
  secretHint: string;
  createdBy: string;
  createdAt?: Date;
  updatedAt?: Date;
}

type WebhookRow = Webhook & { _id: unknown };

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger('Webhooks');

  constructor(
    @InjectModel(Webhook.name) private readonly webhooks: Model<Webhook>,
    @InjectModel(Delivery.name) private readonly deliveries: Model<Delivery>,
    private readonly sender: WebhookSender,
  ) {}

  // ---- publishing events (used by MessagesService) ----

  /**
   * Queues the event for every active webhook that asked for it, then wakes the sender.
   * It never throws: a problem with webhooks must not stop a chat message from being sent.
   */
  async publish(type: WebhookEvent, data: Record<string, unknown>): Promise<void> {
    try {
      const hooks = await this.webhooks.find({ active: true, events: type }).exec();
      if (hooks.length === 0) return;
      await this.queue(hooks as WebhookRow[], newEvent(type, data));
    } catch (err) {
      this.logger.error(`Could not queue ${type}: ${String(err)}`);
    }
  }

  // ---- the admin's API ----

  async list(): Promise<WebhookView[]> {
    const rows = await this.webhooks.find().sort({ createdAt: -1 }).exec();
    return rows.map((w) => view(w as WebhookRow));
  }

  /** Adds a webhook. The answer is the only time the full secret is shown. */
  async create(user: AuthUser, dto: CreateWebhookDto): Promise<WebhookView & { secret: string }> {
    const secret = dto.secret ?? `whsec_${randomBytes(24).toString('hex')}`;
    const created = await this.webhooks.create({
      url: dto.url,
      events: dto.events ?? [...WEBHOOK_EVENTS],
      secret,
      active: true,
      description: dto.description ?? '',
      createdBy: user.sub,
    });
    return { ...view(created as WebhookRow), secret };
  }

  async update(id: string, dto: UpdateWebhookDto): Promise<WebhookView> {
    const change = Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined));
    if (Object.keys(change).length === 0) throw new BadRequestException('Nothing to change: send url, events, description or active');
    const updated = await this.webhooks.findByIdAndUpdate(id, { $set: change }, { returnDocument: 'after', runValidators: true }).exec();
    if (!updated) throw new NotFoundException(NOT_FOUND);
    return view(updated as WebhookRow);
  }

  /** Deletes the webhook and its deliveries log. */
  async remove(id: string): Promise<WebhookView> {
    const removed = await this.webhooks.findByIdAndDelete(id).exec();
    if (!removed) throw new NotFoundException(NOT_FOUND);
    await this.deliveries.deleteMany({ webhookId: id }).exec();
    return view(removed as WebhookRow);
  }

  /** Sends a "ping" event to this webhook at once. A switched-off webhook is refused: switch it on first. */
  async ping(id: string): Promise<Delivery> {
    const hook = await this.find(id);
    if (!hook.active) throw new BadRequestException('This webhook is switched off. Switch it on to send a test.');
    const [delivery] = await this.queue([hook], newEvent('ping', { message: 'Hello from messaging-service' }));
    return delivery;
  }

  /** The newest deliveries of a webhook, with every try. */
  async deliveriesOf(id: string, limit = DEFAULT_DELIVERIES): Promise<Delivery[]> {
    await this.find(id);
    return this.deliveries.find({ webhookId: id }).sort({ createdAt: -1 }).limit(limit).exec();
  }

  /** Sends a failed delivery again, with the same event id, and 4 new tries. */
  async redeliver(deliveryId: string): Promise<Delivery> {
    const delivery = await this.deliveries.findById(deliveryId).exec();
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (delivery.status !== 'failed') throw new BadRequestException('Only a failed delivery can be sent again');
    const hook = await this.find(delivery.webhookId);
    if (!hook.active) throw new BadRequestException('This webhook is switched off. Switch it on first.');
    const again = await this.deliveries
      .findByIdAndUpdate(deliveryId, { $set: { status: 'pending', attempts: 0, nextAttemptAt: new Date() } }, { returnDocument: 'after' })
      .exec();
    await this.send();
    return again as Delivery;
  }

  // Vercel freezes a function once it has answered, so there the sending has to finish first. A server
  // that keeps running sends in the background.
  private async send(): Promise<void> {
    const sending = this.sender.run();
    if (process.env.VERCEL) await sending;
  }

  private async find(id: string): Promise<WebhookRow> {
    const hook = await this.webhooks.findById(id).exec();
    if (!hook) throw new NotFoundException(NOT_FOUND);
    return hook as WebhookRow;
  }

  private async queue(hooks: WebhookRow[], event: WebhookPayload): Promise<Delivery[]> {
    const saved = await Promise.all(
      hooks.map((hook) =>
        this.deliveries.create({
          webhookId: String(hook._id),
          eventId: event.id,
          event: event.type,
          payload: event,
          status: 'pending',
          attempts: 0,
          nextAttemptAt: new Date(),
          deliveredAt: null,
          log: [],
        }),
      ),
    );
    await this.send(); // send now instead of waiting for the next tick
    return saved;
  }
}

function newEvent(type: WebhookPayload['type'], data: Record<string, unknown>): WebhookPayload {
  return { id: `evt_${randomBytes(12).toString('hex')}`, type, createdAt: new Date().toISOString(), data };
}

function view(hook: WebhookRow): WebhookView {
  return {
    _id: String(hook._id),
    url: hook.url,
    events: hook.events,
    active: hook.active,
    description: hook.description,
    secretHint: `…${hook.secret.slice(-4)}`,
    createdBy: hook.createdBy,
    createdAt: hook.createdAt,
    updatedAt: hook.updatedAt,
  };
}
