export interface WaitForConditionOptions {
  readonly timeoutMs?: number;
  readonly intervalMs?: number;
  readonly description?: string;
}

/**
 * Polls a condition on a short interval until it returns a truthy result or times out.
 * Never performs a blind fixed sleep.
 */
export async function waitForCondition<T>(
  predicate: () => Promise<T | undefined | false> | T | undefined | false,
  options: WaitForConditionOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const intervalMs = options.intervalMs ?? 10;
  const description = options.description ?? 'condition to be met';
  const deadline = Date.now() + timeoutMs;

  let lastError: unknown;
  while (Date.now() <= deadline) {
    try {
      const result = await predicate();
      if (result !== false && result !== undefined) {
        return result;
      }
      lastError = undefined;
    } catch (error: unknown) {
      lastError = error;
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      break;
    }
    const pollDelayMs = Math.min(intervalMs, remainingMs);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, pollDelayMs);
    });
  }

  const errorSuffix =
    lastError instanceof Error ? ` (last error: ${lastError.message})` : '';
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${description}${errorSuffix}`,
  );
}
