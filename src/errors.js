export class ProtocolError extends Error {
  /**
   * @param {string} message
   * @param {{ path?: string, errors?: object[] }} [info]
   */
  constructor(message, info = {}) {
    super(message);
    this.name = 'ProtocolError';
    /** @type {string | undefined} */
    this.path = info.path;
    /** @type {object[]} */
    this.errors = info.errors ?? [];
  }
}
