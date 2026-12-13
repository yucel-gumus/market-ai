type ApiLikeError = Error & {
  status?: number | string;
  message: string;
  isNetworkError?: boolean;
};

export function isApiError(
  error: Error,
  statusCodes: number[] = [400, 404]
): boolean {
  // Yalnızca gerçek HTTP durumuna bakılır: mesaj içinde "400"/"404" geçmesi (ör. "24/404 ürün")
  // hatayı API hatası yapmaz.
  const e = error as ApiLikeError;
  return typeof e.status === 'number' && statusCodes.includes(e.status);
}

/** Ağ kopması, zaman aşımı, hız sınırı (429) veya 5xx: sorun kullanıcının girdisinde değil, serviste. */
export function isServiceFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as Partial<ApiLikeError> & { name?: string };
  if (e.isNetworkError || e.name === 'TimeoutError') return true;
  return typeof e.status === 'number' && (e.status === 429 || e.status >= 500);
}

/** Yeniden denemek anlamlı mı? 4xx (429 dahil) ve yerel doğrulama hataları tekrar denenmez. */
export function isRetryableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as Partial<ApiLikeError>;
  if (e.isNetworkError) return true;
  return typeof e.status === 'number' && e.status >= 500;
}

/**
 * Sunucu hata gövdesinden okunur mesaj çıkarır. FastAPI doğrulama hatalarında `detail`
 * bir nesne dizisidir ({ msg, loc, ... }); string beklemek "Unknown error" gösteriyordu.
 */
export function extractServerMessage(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  for (const key of ['error', 'detail', 'message']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (Array.isArray(value)) {
      const parts = value
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object' && typeof (item as { msg?: unknown }).msg === 'string') {
            return (item as { msg: string }).msg.trim();
          }
          return '';
        })
        .filter(Boolean);
      if (parts.length) return parts.join('; ');
    }
  }
  return null;
}

/**
 * Servis katmanında hatayı kullanıcıya dönük mesajla yeniden fırlatır; HTTP durumu ve
 * ağ hatası bilgisi KORUNUR (yeniden deneme kararı bunlara bakar).
 */
export function rethrowApiError(error: unknown, fallback: string, networkMessage: string): never {
  const source = error && typeof error === 'object' ? (error as Partial<ApiLikeError>) : null;
  const isNetwork = Boolean(source?.isNetworkError);
  const message = isNetwork ? networkMessage : (error instanceof Error && error.message) || fallback;
  const wrapped = new Error(message) as ApiLikeError;
  if (typeof source?.status === 'number') wrapped.status = source.status;
  if (isNetwork) wrapped.isNetworkError = true;
  throw wrapped;
}

const ERROR_MESSAGES = {
  NETWORK: 'Ağ bağlantısı hatası. Lütfen internet bağlantınızı kontrol edin.',
  API_ERROR: 'Sunucu hatası. Lütfen daha sonra tekrar deneyin.',
  NOT_FOUND: 'Aranan bilgi bulunamadı.',
  INVALID_INPUT: 'Geçersiz giriş. Lütfen bilgileri kontrol edin.',
  GENERIC: 'Bir hata oluştu. Lütfen tekrar deneyin.',
} as const;

function getErrorType(error: Error): keyof typeof ERROR_MESSAGES {
  const e = error as ApiLikeError;
  if (
    e.isNetworkError ||
    e.message?.includes('Network Error') ||
    e.message?.includes('fetch')
  ) {
    return 'NETWORK';
  }
  if (isApiError(error, [404])) return 'NOT_FOUND';
  if (isApiError(error, [400])) return 'INVALID_INPUT';
  if (isApiError(error, [500, 502, 503, 504])) return 'API_ERROR';
  return 'GENERIC';
}

export function getErrorMessage(error: Error): string {
  return ERROR_MESSAGES[getErrorType(error)];
}

/** Kullanıcıya gösterilecek hata nedeni: ağ hatasında ham "Failed to fetch" yerine anlaşılır metin. */
export function describeFailure(err: unknown, fallback = 'Bir hata oluştu'): string {
  if (err && typeof err === 'object' && (err as { isNetworkError?: unknown }).isNetworkError) {
    return 'Sunucuya ulaşılamadı veya istek zaman aşımına uğradı.';
  }
  return toErrorMessage(err, fallback);
}

export function toErrorMessage(err: unknown, fallback = 'Bir hata oluştu'): string {
  if (err instanceof Error) return err.message || fallback;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}
