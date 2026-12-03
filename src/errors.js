/** Thrown for problems the user can act on (bad URL, unreachable site, ...). */
export class AuditError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuditError';
  }
}
