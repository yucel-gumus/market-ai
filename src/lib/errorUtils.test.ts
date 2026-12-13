import { describe, expect, it } from 'vitest';
import { ApiClientError } from './axios';
import {
  describeFailure, extractServerMessage, getErrorMessage, isApiError, isRetryableError,
  isServiceFailure, rethrowApiError, toErrorMessage,
} from './errorUtils';

describe('ApiClientError and errorUtils', () => {
  it('makes ApiClientError an Error instance compatible with isApiError and getErrorMessage', () => {
    const notFoundErr = new ApiClientError('Kayıt yok', 404, null, false);
    expect(notFoundErr).toBeInstanceOf(Error);
    expect(isApiError(notFoundErr, [404])).toBe(true);
    expect(getErrorMessage(notFoundErr)).toBe('Aranan bilgi bulunamadı.');

    const netErr = new ApiClientError('timeout', 'No status', undefined, true);
    expect(getErrorMessage(netErr)).toBe('Ağ bağlantısı hatası. Lütfen internet bağlantınızı kontrol edin.');
  });

  it('extracts readable messages from Error, plain { message } objects, strings, and falls back otherwise', () => {
    expect(toErrorMessage(new ApiClientError('Özel sunucu hatası', 502, null, false))).toBe('Özel sunucu hatası');
    expect(toErrorMessage({ message: 'Nesne hatası', status: 500 })).toBe('Nesne hatası');
    expect(toErrorMessage('Düz metin')).toBe('Düz metin');
    expect(toErrorMessage({ message: '   ' }, 'Varsayılan')).toBe('Varsayılan');
    expect(toErrorMessage(null, 'Varsayılan')).toBe('Varsayılan');
  });
  it('classifies by real HTTP status, never by digits that happen to appear in the message', () => {
    expect(isApiError(new Error('Arama tamamlanamadı: 24/404 ürün alındı'), [404])).toBe(false);
    expect(isApiError(new ApiClientError('Enlem -90 ile 90 arasında olmalıdır', 400, null, false))).toBe(true);
  });

  it('retries only network and 5xx failures; 400 validation and 429 rate limit are final', () => {
    expect(isRetryableError(new ApiClientError('Failed to fetch', 'No status', undefined, true))).toBe(true);
    expect(isRetryableError(new ApiClientError('Kullanılamıyor', 503, null, false))).toBe(true);
    expect(isRetryableError(new ApiClientError('Çok fazla istek', 429, null, false))).toBe(false);
    expect(isRetryableError(new ApiClientError('Geçersiz', 400, null, false))).toBe(false);
    expect(isRetryableError(new Error('Geçersiz market arama parametreleri'))).toBe(false);
  });

  it('treats network, timeout, 429 and 5xx as service failures, not user-input problems', () => {
    expect(isServiceFailure(new ApiClientError('x', 'No status', undefined, true))).toBe(true);
    expect(isServiceFailure(new ApiClientError('x', 429, null, false))).toBe(true);
    expect(isServiceFailure(new ApiClientError('x', 502, null, false))).toBe(true);
    expect(isServiceFailure(new ApiClientError('x', 404, null, false))).toBe(false);
    expect(isServiceFailure(new Error(''))).toBe(false);
    expect(describeFailure(new ApiClientError('Failed to fetch', 'No status', undefined, true))).toBe(
      'Sunucuya ulaşılamadı veya istek zaman aşımına uğradı.'
    );
    expect(describeFailure(new ApiClientError('Çok fazla istek', 429, null, false))).toBe('Çok fazla istek');
  });

  it('reads FastAPI validation detail arrays instead of falling back to an unknown error', () => {
    expect(extractServerMessage({ detail: [{ loc: ['body', 'recipe_name'], msg: 'field required' }, { msg: 'too short' }] }))
      .toBe('field required; too short');
    expect(extractServerMessage({ detail: 'Geçersiz oturum' })).toBe('Geçersiz oturum');
    expect(extractServerMessage({ error: '  ', message: 'Mesaj' })).toBe('Mesaj');
    expect(extractServerMessage({ detail: [{}] })).toBeNull();
    expect(extractServerMessage('düz metin')).toBeNull();
  });

  it('keeps HTTP status and network flag when a service rethrows with a user-facing message', () => {
    const rethrown = (error: unknown) => {
      try { rethrowApiError(error, 'Market arama başarısız', 'Ağ hatası'); } catch (e) { return e as Error & { status?: number; isNetworkError?: boolean }; }
    };
    const limited = rethrown(new ApiClientError('Çok fazla istek', 429, null, false))!;
    expect(limited.message).toBe('Çok fazla istek');
    expect(limited.status).toBe(429);
    expect(isRetryableError(limited)).toBe(false);

    const offline = rethrown(new ApiClientError('Failed to fetch', 'No status', undefined, true))!;
    expect(offline.message).toBe('Ağ hatası');
    expect(offline.isNetworkError).toBe(true);
    expect(isRetryableError(offline)).toBe(true);

    expect(rethrown('beklenmeyen')!.message).toBe('Market arama başarısız');
  });
});
