export interface TimeoutFallbackInfo {
  isTimeout: boolean;
  title: string;
  message: string;
  actionLabel: string;
}

export function isTimeoutError(errOrStatus: unknown): boolean {
  if (typeof errOrStatus === 'number') {
    return errOrStatus === 408 || errOrStatus === 504;
  }
  if (!errOrStatus) return false;
  const name = errOrStatus instanceof Error ? errOrStatus.name : '';
  const msg =
    errOrStatus instanceof Error
      ? errOrStatus.message
      : typeof errOrStatus === 'string'
      ? errOrStatus
      : '';
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    /\b(timeout|timed out|took too long|aborted|504|gateway timeout|deadline exceeded)\b/i.test(msg)
  );
}

export function getTimeoutFallbackMessage(context: 'chat' | 'market' | 'screen' | 'general' = 'general'): TimeoutFallbackInfo {
  if (context === 'market') {
    return {
      isTimeout: true,
      title: 'Chart read took longer than expected',
      message:
        'Live market traffic or the AI service timed out before finishing. No analysis quota was wasted — hit Retry, or load the instant sample analysis while it recovers.',
      actionLabel: 'Retry analysis',
    };
  }
  if (context === 'screen') {
    return {
      isTimeout: true,
      title: 'Live Lens capture timed out',
      message:
        'Live Lens took too long to read that frame. Try pausing background tabs or retry capturing your screen in a few seconds.',
      actionLabel: 'Retry capture',
    };
  }
  if (context === 'chat') {
    return {
      isTimeout: true,
      title: 'That response timed out',
      message:
        'The connection paused before the reply finished. Your prompt is safe — press Retry to send it again or switch to Fast mode for quicker answers.',
      actionLabel: 'Retry message',
    };
  }
  return {
    isTimeout: true,
    title: 'Request timed out',
    message:
      'That took longer than expected to respond. Check your connection and try again — your saved work is safe.',
    actionLabel: 'Try again',
  };
}

export function formatFriendlyRequestError(
  err: unknown,
  context: 'chat' | 'market' | 'screen' | 'general' = 'general'
): string {
  if (isTimeoutError(err)) {
    return getTimeoutFallbackMessage(context).message;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'Something went wrong while connecting. Please try again in a moment.';
}
