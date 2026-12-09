import { AppError } from '../../../shared/errors/index.js';

export class InvalidCredentialsError extends AppError {
  constructor() {
    super('INVALID_CREDENTIALS', 'Invalid handle or password', 401);
  }
}
