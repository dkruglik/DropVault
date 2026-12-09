export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

/** Rule 44: application code depends on this port, never on a transport. */
export interface EmailProvider {
  /** Resolves when the provider accepted the message; throws `EmailSendError` otherwise. */
  send(message: EmailMessage): Promise<void>;
}

/** A send that did not end in an accepted message. Only a short code is kept, never the message text or the provider's body. */
export class EmailSendError extends Error {
  constructor(readonly code: string, options?: { cause?: unknown }) {
    super(`email send failed: ${code}`, options);
    this.name = 'EmailSendError';
  }
}
