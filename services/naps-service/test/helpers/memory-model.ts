import { randomBytes } from 'node:crypto';

// A small in-memory stand-in for a Mongoose model, so the end-to-end tests never need a database.
// It supports exactly what meals-service and naps-service call: create, find(+sort), findOne, findById
// (with save), findByIdAndUpdate and findByIdAndDelete, and the filters they use (equality, null,
// $gt, $gte, $lt, $lte on dates).
export type Doc = Record<string, unknown> & { _id: string; createdAt: Date; updatedAt: Date };
type Filter = Record<string, unknown>;

const time = (value: unknown) => new Date(value as Date).getTime();

function matches(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([field, wanted]) => {
    const actual = doc[field];
    if (wanted === null) return actual === null || actual === undefined;
    if (wanted instanceof Date) return time(actual) === wanted.getTime();
    if (typeof wanted === 'object') {
      const range = wanted as Record<string, Date>;
      const t = time(actual);
      return (
        (range.$gt === undefined || t > range.$gt.getTime()) &&
        (range.$gte === undefined || t >= range.$gte.getTime()) &&
        (range.$lt === undefined || t < range.$lt.getTime()) &&
        (range.$lte === undefined || t <= range.$lte.getTime())
      );
    }
    return actual === wanted;
  });
}

export class MemoryModel {
  private readonly rows = new Map<string, Doc>();

  constructor(private readonly defaults: Record<string, unknown> = {}) {}

  get size() {
    return this.rows.size;
  }

  all(): Doc[] {
    return [...this.rows.values()].map((d) => ({ ...d }));
  }

  async create(input: Record<string, unknown>): Promise<Doc> {
    const now = new Date();
    const doc = { ...this.defaults, ...input, _id: randomBytes(12).toString('hex'), createdAt: now, updatedAt: now } as Doc;
    this.rows.set(doc._id, doc);
    return { ...doc };
  }

  find(filter: Filter = {}) {
    const found = () => [...this.rows.values()].filter((d) => matches(d, filter)).map((d) => ({ ...d }));
    return {
      sort: (spec: Record<string, 1 | -1>) => ({
        exec: async () => {
          const [[field, direction]] = Object.entries(spec);
          return found().sort((a, b) => (time(a[field]) - time(b[field])) * direction);
        },
      }),
      exec: async () => found(),
    };
  }

  findOne(filter: Filter) {
    return { exec: async () => this.find(filter).exec().then((list) => list[0] ?? null) };
  }

  // Like Mongoose, the document you get back has save(), which writes your changes back.
  findById(id: string) {
    return {
      exec: async () => {
        const row = this.rows.get(id);
        if (!row) return null;
        const live = { ...row } as Doc & { save: () => Promise<Doc> };
        live.save = async () => {
          const { save: _save, ...plain } = live;
          const saved = { ...plain, updatedAt: new Date() } as Doc;
          this.rows.set(id, saved);
          return { ...saved };
        };
        return live;
      },
    };
  }

  findByIdAndUpdate(id: string, update: Record<string, unknown>) {
    return {
      exec: async () => {
        const row = this.rows.get(id);
        if (!row) return null;
        const defined = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined));
        const changed = { ...row, ...defined, updatedAt: new Date() } as Doc;
        this.rows.set(id, changed);
        return { ...changed };
      },
    };
  }

  findByIdAndDelete(id: string) {
    return {
      exec: async () => {
        const row = this.rows.get(id) ?? null;
        this.rows.delete(id);
        return row ? { ...row } : null;
      },
    };
  }
}
