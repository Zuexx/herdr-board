export class BoardError extends Error {
  /** @param {string} code @param {string} hint @param {Record<string, unknown>} [details] */
  constructor(code, hint, details = {}) {
    super(`${code}: ${hint}`);
    this.name = "BoardError";
    this.code = code;
    this.hint = hint;
    this.details = details;
  }

  toJSON() {
    return { error: this.code, hint: this.hint, ...this.details };
  }
}
