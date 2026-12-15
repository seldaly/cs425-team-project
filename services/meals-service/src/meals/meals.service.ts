import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChildrenDirectory } from '../children-directory/children-directory.service.js';
import type { AuthUser } from '../common/auth/jwt-auth.guard.js';
import { CreateMealDto } from './dto/create-meal.dto.js';
import { UpdateMealDto } from './dto/update-meal.dto.js';
import { Meal } from './schemas/meal.schema.js';

export interface MenuSummary {
  date: string; // YYYY-MM-DD in the server's time zone
  breakfast: number;
  lunch: number;
  snack: number;
  total: number;
  updatedAt: string;
}

const MEAL_NOT_FOUND = 'Meal not found';

// "Today" runs from 00:00:00.000 to 23:59:59.999 in the server's time zone
// (set TZ=Africa/Cairo on the hosting platform).
export function dayRange(day: Date): { start: Date; end: Date } {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(day);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

@Injectable()
export class MealsService {
  constructor(
    @InjectModel(Meal.name) private readonly mealModel: Model<Meal>,
    private readonly children: ChildrenDirectory,
  ) {}

  // A teacher logs a meal. children-service must know the child (404 if not).
  async create(dto: CreateMealDto, user: AuthUser, authorization?: string) {
    await this.children.requireChild(dto.childId, authorization);
    return this.mealModel.create({
      childId: dto.childId,
      mealType: dto.mealType,
      food: dto.food,
      amount: dto.amount,
      notes: dto.notes ?? '',
      eatenAt: dto.eatenAt ?? new Date(),
      recordedBy: user.name,
    });
  }

  // Newest first. With a day, only that day's meals.
  findAll(day?: Date) {
    const filter = day ? { eatenAt: { $gte: dayRange(day).start, $lte: dayRange(day).end } } : {};
    return this.mealModel.find(filter).sort({ eatenAt: -1 }).exec();
  }

  // One child's meals, newest first.
  //   day   -> only that day (the parent's page uses today)
  //   since -> only meals logged or changed after that moment (the page's short polling: "anything new?")
  // A parent may only see their own child: children-service is asked with the parent's own
  // token and answers 403 for someone else's child, 404 for an unknown one.
  async findByChild(childId: string, user: AuthUser, authorization?: string, day?: Date, since?: Date) {
    if (user.role === 'parent') {
      await this.children.requireChild(childId, authorization);
    }
    const filter: Record<string, unknown> = { childId };
    if (day) filter.eatenAt = { $gte: dayRange(day).start, $lte: dayRange(day).end };
    if (since) filter.updatedAt = { $gt: since };
    return this.mealModel.find(filter).sort({ eatenAt: -1 }).exec();
  }

  // How many meals were logged today, without names or ids. Open without a login so the
  // parent/meals page can be rebuilt every 60 seconds (ISR).
  async summary(now = new Date()): Promise<MenuSummary> {
    const { start, end } = dayRange(now);
    const meals = await this.mealModel.find({ eatenAt: { $gte: start, $lte: end } }).exec();
    const count = (type: Meal['mealType']) => meals.filter((m) => m.mealType === type).length;
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      breakfast: count('breakfast'),
      lunch: count('lunch'),
      snack: count('snack'),
      total: meals.length,
      updatedAt: now.toISOString(),
    };
  }

  async update(id: string, dto: UpdateMealDto) {
    const meal = await this.mealModel
      .findByIdAndUpdate(id, dto, { returnDocument: 'after', runValidators: true })
      .exec();
    if (!meal) throw new NotFoundException(MEAL_NOT_FOUND);
    return meal;
  }

  async remove(id: string) {
    const meal = await this.mealModel.findByIdAndDelete(id).exec();
    if (!meal) throw new NotFoundException(MEAL_NOT_FOUND);
    return meal;
  }
}
