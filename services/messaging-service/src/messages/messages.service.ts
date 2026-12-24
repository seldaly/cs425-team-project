import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { ChildrenClient, type ChildRef } from '../clients/children.client.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { WebhooksService } from '../webhooks/webhooks.service.js';
import { ChatGateway } from './chat.gateway.js';
import { ConversationAccess } from './conversation-access.js';
import { DEFAULT_PAGE_SIZE, type ListMessagesQuery } from './dto/list-messages.query.js';
import type { SendMessageDto } from './dto/send-message.dto.js';
import { Conversation } from './schemas/conversation.schema.js';
import { Message, type SenderRole } from './schemas/message.schema.js';

const PREVIEW_LENGTH = 80;

// One row of the conversation list. Children with no messages yet are listed too, so a parent
// or a teacher can start the first conversation.
export interface ThreadSummary {
  childId: string;
  childName: string;
  classroom: string;
  lastMessageAt: Date | null;
  lastMessageText: string;
  lastSenderName: string;
  /** Messages this user has not read yet. */
  unread: number;
}

export interface MessagePage {
  childId: string;
  childName: string;
  classroom: string;
  /** Oldest first, ready to show top to bottom. */
  messages: Message[];
  /** True when older messages exist (ask again with before = createdAt of the first message). */
  hasMore: boolean;
}

type ConversationRow = Conversation & { _id: unknown };

@Injectable()
export class MessagesService {
  constructor(
    @InjectModel(Conversation.name) private readonly conversations: Model<Conversation>,
    @InjectModel(Message.name) private readonly messages: Model<Message>,
    private readonly access: ConversationAccess,
    private readonly children: ChildrenClient,
    private readonly chat: ChatGateway,
    private readonly webhooks: WebhooksService,
  ) {}

  /** The conversations this user may open, the newest first. */
  async threads(user: AuthUser, authorization?: string): Promise<ThreadSummary[]> {
    if (user.role === 'admin') {
      const rows = await this.conversations.find().sort({ lastMessageAt: -1 }).limit(200).exec();
      return rows.map((c) => this.summary(c as ConversationRow, c.unreadForStaff));
    }
    const kids =
      user.role === 'parent'
        ? await this.children.listByParent(user.sub, authorization)
        : await this.children.listByClassroom(await this.access.teacherClassroom(user, authorization), authorization);
    const found = await this.conversations.find({ childId: { $in: kids.map((k) => String(k._id)) } }).exec();
    const byChild = new Map(found.map((c) => [c.childId, c as ConversationRow]));
    return kids
      .map((kid) => {
        const conv = byChild.get(String(kid._id));
        const unread = conv ? (user.role === 'parent' ? conv.unreadForParent : conv.unreadForStaff) : 0;
        // children-service is the source of truth for the name and the class.
        return { ...this.summary(conv, unread), childId: String(kid._id), childName: kid.name, classroom: kid.classroom };
      })
      .sort(newestFirst);
  }

  /** A page of one child's messages. */
  async list(user: AuthUser, childId: string, query: ListMessagesQuery, authorization?: string): Promise<MessagePage> {
    const child = await this.access.openChild(user, childId, authorization);
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const filter = query.before ? { childId, createdAt: { $lt: query.before } } : { childId };
    // One extra row tells whether there is an older page.
    const rows = await this.messages.find(filter).sort({ createdAt: -1 }).limit(limit + 1).exec();
    return {
      childId,
      childName: child.name,
      classroom: child.classroom,
      messages: rows.slice(0, limit).reverse(),
      hasMore: rows.length > limit,
    };
  }

  /** Saves a message and updates the conversation summary (one more unread message for the other side). */
  async send(user: AuthUser, childId: string, dto: SendMessageDto, authorization?: string): Promise<Message> {
    const child = await this.access.openChild(user, childId, authorization);
    const senderRole = user.role as SenderRole; // the controller lets only parents and teachers send
    const message = await this.messages.create({
      childId,
      senderId: user.sub,
      senderName: user.name,
      senderRole,
      text: dto.text,
    });
    await this.conversations
      .findOneAndUpdate(
        { childId },
        {
          $set: {
            ...this.childFields(child),
            lastMessageAt: message.createdAt ?? new Date(),
            lastMessageText: dto.text.slice(0, PREVIEW_LENGTH),
            lastSenderName: user.name,
          },
          $inc: senderRole === 'parent' ? { unreadForStaff: 1 } : { unreadForParent: 1 },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      )
      .exec();
    const saved = toPlain(message);
    // Only after it is safely stored: push it to the open chat pages of the parent and the class,
    // and tell the webhook subscribers (reports-service counts it in the child's daily report).
    this.chat.announceMessage(child, saved);
    // The text stays private between the family and the teachers: subscribers only learn that a message was sent.
    await this.tellSubscribers('message.created', {
      messageId: String((saved as Message & { _id: unknown })._id),
      childId,
      childName: child.name,
      classroom: child.classroom,
      senderRole,
      sentAt: new Date(saved.createdAt ?? Date.now()).toISOString(),
    });
    return saved;
  }

  /** This user has read the conversation: their unread count goes back to 0. */
  async markRead(user: AuthUser, childId: string, authorization?: string): Promise<{ childId: string; unread: 0 }> {
    const child = await this.access.openChild(user, childId, authorization);
    const field = user.role === 'parent' ? 'unreadForParent' : 'unreadForStaff';
    await this.conversations.updateOne({ childId }, { $set: { [field]: 0 } }).exec();
    const readBy = user.role === 'parent' ? 'parent' : 'teacher';
    this.chat.announceRead(child, readBy);
    await this.tellSubscribers('conversation.read', {
      childId,
      childName: child.name,
      classroom: child.classroom,
      readBy,
      readAt: new Date().toISOString(),
    });
    return { childId, unread: 0 };
  }

  /** All messages this user has not read, for the badge in the menu. */
  async unreadTotal(user: AuthUser, authorization?: string): Promise<{ unread: number }> {
    if (user.role === 'parent') {
      const rows = await this.conversations.find({ parentId: user.sub }).exec();
      return { unread: rows.reduce((sum, c) => sum + c.unreadForParent, 0) };
    }
    const classroom = await this.access.teacherClassroom(user, authorization);
    const rows = await this.conversations.find({ classroom }).exec();
    return { unread: rows.reduce((sum, c) => sum + c.unreadForStaff, 0) };
  }

  // Not waited for, except on Vercel, which freezes the function once it has answered. publish never throws.
  private async tellSubscribers(...event: Parameters<WebhooksService['publish']>): Promise<void> {
    const told = this.webhooks.publish(...event);
    if (process.env.VERCEL) await told;
  }

  private childFields(child: ChildRef) {
    return { childName: child.name, classroom: child.classroom, parentId: child.parentId };
  }

  private summary(conv: ConversationRow | undefined, unread: number): ThreadSummary {
    return {
      childId: conv?.childId ?? '',
      childName: conv?.childName ?? '',
      classroom: conv?.classroom ?? '',
      lastMessageAt: conv?.lastMessageAt ?? null,
      lastMessageText: conv?.lastMessageText ?? '',
      lastSenderName: conv?.lastSenderName ?? '',
      unread,
    };
  }
}

// A saved Mongoose document as a plain object, so it can be sent over the socket and as JSON alike.
function toPlain(message: Message): Message {
  const doc = message as Message & { toObject?: () => Message };
  return typeof doc.toObject === 'function' ? doc.toObject() : message;
}

// Conversations with messages first (newest on top), then the quiet ones by name.
function newestFirst(a: ThreadSummary, b: ThreadSummary): number {
  const at = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
  const bt = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
  return bt - at || a.childName.localeCompare(b.childName);
}
