import { BadRequestException, ForbiddenException, ImATeapotException, NotFoundException } from '@nestjs/common';
import { Error as MongooseError } from 'mongoose';
import { toProblem } from './problem.js';

describe('toProblem', () => {
  it('keeps the status and message of an HTTP exception and adds the status in words', () => {
    expect(toProblem(new NotFoundException('Nap not found'))).toEqual({ statusCode: 404, error: 'Not Found', message: 'Nap not found' });
    expect(toProblem(new ForbiddenException('No'))).toMatchObject({ statusCode: 403, error: 'Forbidden' });
    expect(toProblem(new ImATeapotException('x'))).toMatchObject({ statusCode: 418, error: "I'm a Teapot" });
  });

  it('joins several validation messages and also lists them', () => {
    const problem = toProblem(new BadRequestException(['childId should not be empty', 'quality must be restful, restless or short']));
    expect(problem.message).toBe('childId should not be empty; quality must be restful, restless or short');
    expect(problem.details).toEqual(['childId should not be empty', 'quality must be restful, restless or short']);
  });

  it('does not add details for a single message', () => {
    expect(toProblem(new BadRequestException('One thing')).details).toBeUndefined();
  });

  it('turns a Mongoose validation error into 400', () => {
    const error = new MongooseError.ValidationError();
    error.addError('childId', new MongooseError.ValidatorError({ message: 'childId is required', path: 'childId' }));
    expect(toProblem(error)).toMatchObject({ statusCode: 400, message: 'childId is required' });
  });

  it('turns a Mongoose cast error into 400 and a duplicate key into 409', () => {
    expect(toProblem(new MongooseError.CastError('ObjectId', 'abc', 'childId'))).toMatchObject({ statusCode: 400, message: 'childId is not a valid value' });
    expect(toProblem(Object.assign(new Error('E11000'), { code: 11000 }))).toMatchObject({ statusCode: 409 });
  });

  it('hides anything unexpected behind a plain 500', () => {
    expect(toProblem(new Error('connection string mongodb://user:secret@host'))).toEqual({ statusCode: 500, error: 'Internal Server Error', message: 'Internal server error' });
    expect(toProblem('boom')).toMatchObject({ statusCode: 500 });
  });
});
