/** Unified API error message extractor for consistent, informative UI toasts. */

export function getErrorMessage(err: unknown, fallback = '操作失败'): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err || fallback;
  if (typeof err === 'object') {
    const e = err as {
      _userMessage?: string;
      response?: { data?: { detail?: unknown; message?: string } };
      message?: string;
    };
    if (e._userMessage) return e._userMessage;
    const detail = e.response?.data?.detail;
    if (typeof detail === 'string' && detail) return detail;
    if (detail && typeof detail === 'object' && 'message' in detail) {
      const m = (detail as { message?: string }).message;
      if (m) return m;
    }
    if (e.response?.data?.message) return e.response.data.message;
    if (e.message) return e.message;
  }
  return fallback;
}
