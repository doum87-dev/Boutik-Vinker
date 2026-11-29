/** A refusal caused by the request itself (bad name, unknown shop…): answered with 400, not counted as a server error. */
export class AdminError extends Error {}
