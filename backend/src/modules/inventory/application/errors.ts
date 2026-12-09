import { AppError, ConflictError } from '../../../shared/errors/index.js';

export class DropNotOpenError extends AppError {
  constructor() {
    super('NOT_OPEN', 'The drop has not opened yet', 422);
  }
}

export class DropEndedError extends AppError {
  constructor() {
    super('ENDED', 'The drop has ended', 422);
  }
}

export class DropPausedError extends AppError {
  constructor() {
    super('PAUSED', 'The drop is paused', 422);
  }
}

export class SoldOutError extends ConflictError {
  constructor() {
    super('SOLD_OUT', 'Not enough stock left');
  }
}

/** `fields` lists the serial numbers that were not free. */
export class SerialTakenError extends ConflictError {
  override readonly fields: readonly string[];

  constructor(taken: readonly number[]) {
    super('SERIAL_TAKEN', 'One or more serials are already taken');
    this.fields = taken.map(String);
  }
}

export class LimitExceededError extends ConflictError {
  constructor() {
    super('LIMIT_EXCEEDED', 'The purchase limit for this drop would be exceeded');
  }
}

export class ReservationNotActiveError extends ConflictError {
  constructor() {
    super('RESERVATION_NOT_ACTIVE', 'The reservation is no longer active');
  }
}

export class RecipientNotFoundError extends AppError {
  constructor() {
    super('RECIPIENT_NOT_FOUND', 'No player has that handle', 404);
  }
}
