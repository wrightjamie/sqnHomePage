import { Toast } from './components/Toast.js';

let cachedCsrfToken = null;

/**
 * Resolves the current CSRF token from memory cache or the document <meta name="csrf-token"> tag.
 *
 * @returns {string} Active CSRF token or empty string if unavailable.
 */
export function getCsrfToken() {
    if (cachedCsrfToken) {
        return cachedCsrfToken;
    }
    if (typeof document !== 'undefined') {
        const meta = document.querySelector('meta[name="csrf-token"]');
        const content = meta?.getAttribute('content') || '';
        if (content) {
            return content;
        }
    }
    return '';
}

/**
 * Updates the cached CSRF token (and keeps the document meta tag in sync if present).
 *
 * @param {string|null} token Fresh CSRF token value.
 */
export function setCsrfToken(token) {
    cachedCsrfToken = token ? String(token) : null;
    if (cachedCsrfToken && typeof document !== 'undefined') {
        const meta = document.querySelector('meta[name="csrf-token"]');
        if (meta) {
            meta.setAttribute('content', cachedCsrfToken);
        }
    }
}

/**
 * Clears the cached CSRF token (intended for unit tests).
 */
export function resetCsrfTokenForTests() {
    cachedCsrfToken = null;
}

/**
 * Generic wrapper for API fetch requests.
 * Automatically unpacks the {success: true, data: ...} PHP wrapper and attaches X-CSRF-Token on mutations.
 *
 * @param {string} endpoint - API URL to fetch.
 * @param {string} [method='GET'] - HTTP method.
 * @param {Object|FormData|null} [bodyObj=null] - Optional request payload.
 * @param {{ silent?: boolean, responseType?: 'json'|'blob' }} [options={}] - Optional settings (`silent: true` suppresses error toast, `responseType: 'blob'` returns `{ blob, contentDisposition }`).
 * @returns {Promise<any>} Unwrapped API response data, or `{ blob, contentDisposition }` for blob downloads.
 */
export async function apiFetch(endpoint, method = 'GET', bodyObj = null, { silent = false, responseType = 'json' } = {}) {
    const upperMethod = String(method || 'GET').toUpperCase();
    const options = { method: upperMethod, credentials: 'include' };
    const headers = {};

    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(upperMethod);
    if (isMutating) {
        const token = getCsrfToken();
        if (token) {
            headers['X-CSRF-Token'] = token;
        }
    }

    if (bodyObj) {
        if (bodyObj instanceof FormData) {
            options.body = bodyObj;
        } else {
            headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(bodyObj);
        }
    }

    if (Object.keys(headers).length > 0) {
        options.headers = headers;
    }

    const res = await fetch(endpoint, options);

    if (responseType === 'blob') {
        if (!res.ok) {
            let errorMsg = 'API Request Failed';
            try {
                const errData = await res.json();
                errorMsg = errData.error || errData.message || errorMsg;
            } catch (e) {
                // Keep fallback error message if response is non-JSON
            }

            if (errorMsg === 'NOT_INSTALLED') {
                window.location.href = 'install.php';
                return;
            }
            if (!silent) {
                Toast.show(errorMsg, 'error');
            }
            throw new Error(errorMsg);
        }

        return {
            blob: await res.blob(),
            contentDisposition: res.headers.get('Content-Disposition') || ''
        };
    }

    // Attempt to parse JSON. Some endpoints might not return JSON on failure.
    let data;
    try {
        data = await res.json();
    } catch (e) {
        throw new Error("Server returned non-JSON response.");
    }

    // Check if HTTP status is bad, or if the API returned success: false
    if (!res.ok || data.success === false) {
        const errorMsg = data.error || data.message || 'API Request Failed';

        if (errorMsg === 'NOT_INSTALLED') {
            window.location.href = 'install.php';
            return;
        }

        // Use imported Toast unless suppressed for background polling
        if (!silent) {
            Toast.show(errorMsg, 'error');
        }

        throw new Error(errorMsg);
    }

    // If our PHP backend wrapped the response in {success: true, data: ...}, unwrap it
    // If not (e.g. legacy endpoint), return the raw data payload.
    const unwrapped = data.data !== undefined ? data.data : data;
    if (unwrapped && typeof unwrapped === 'object' && typeof unwrapped.csrf_token === 'string' && unwrapped.csrf_token) {
        setCsrfToken(unwrapped.csrf_token);
    }
    return unwrapped;
}
