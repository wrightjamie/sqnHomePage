import { apiFetch, getCsrfToken, resetCsrfTokenForTests } from '../../js/api.js';
import { Toast } from '../../js/components/Toast.js';

// Mock Toast module
jest.mock('../../js/components/Toast.js', () => ({
    Toast: { show: jest.fn() }
}));

// Mock fetch
global.fetch = jest.fn();

describe('apiFetch', () => {
  beforeEach(() => {
    global.fetch.mockClear();
    Toast.show.mockClear();
    resetCsrfTokenForTests();
    document.head.innerHTML = '';
  });

  it('should return data on successful JSON response', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { foo: 'bar' } })
    });

    const result = await apiFetch('/test-endpoint');
    expect(result).toEqual({ foo: 'bar' });
  });

  it('should throw an error and show Toast on HTTP error status', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ error: 'Not Found' })
    });

    await expect(apiFetch('/test-endpoint')).rejects.toThrow('Not Found');
    expect(Toast.show).toHaveBeenCalledWith('Not Found', 'error');
  });

  it('should throw an error and show Toast when success is false', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: false, error: 'Custom error message' })
    });

    await expect(apiFetch('/test-endpoint')).rejects.toThrow('Custom error message');
    expect(Toast.show).toHaveBeenCalledWith('Custom error message', 'error');
  });

  it('should reject without showing Toast when silent is true', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({ success: false, error: 'Temporarily unavailable' })
    });

    await expect(apiFetch('/test-endpoint', 'GET', null, { silent: true })).rejects.toThrow('Temporarily unavailable');
    expect(Toast.show).not.toHaveBeenCalled();
  });

  it('attaches X-CSRF-Token on mutating requests and omits it on GET', async () => {
    document.head.innerHTML = '<meta name="csrf-token" content="meta-token-123">';

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { ok: true } })
    });
    await apiFetch('/get-test', 'GET');
    expect(global.fetch.mock.calls[0][1].headers).toBeUndefined();

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { ok: true } })
    });
    await apiFetch('/post-test', 'POST', { name: 'A' });
    expect(global.fetch.mock.calls[1][1].headers).toEqual({
      'X-CSRF-Token': 'meta-token-123',
      'Content-Type': 'application/json'
    });
  });

  it('does not override Content-Type for FormData and caches refreshed csrf_token', async () => {
    document.head.innerHTML = '<meta name="csrf-token" content="old-tok">';
    const fd = new FormData();
    fd.append('k', 'v');

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { csrf_token: 'new-tok-456' } })
    });
    await apiFetch('/upload', 'POST', fd);

    const headers = global.fetch.mock.calls[0][1].headers;
    expect(headers['X-CSRF-Token']).toBe('old-tok');
    expect(headers['Content-Type']).toBeUndefined();
    expect(getCsrfToken()).toBe('new-tok-456');
  });
});
