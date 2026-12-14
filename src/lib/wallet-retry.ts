/** Retry timing for idempotent Wallet updates; a fresh owner-approved retry starts again immediately. */
export function walletRetryAt(attempt: number, now = Date.now()) { return new Date(now + Math.min(24 * 60, 2 ** Math.min(Math.max(0, attempt), 10)) * 60000).toISOString(); }
export function effectiveWalletState<T extends string>(sourceState: T, passStatus: string): T | "INACTIVE" { return passStatus === "active" ? sourceState : "INACTIVE"; }
