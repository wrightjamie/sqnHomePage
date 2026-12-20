import { Toast } from './components/Toast.js';

/**
 * Generic wrapper for API fetch requests.
 * Automatically unpacks the {success: true, data: ...} PHP wrapper.
 *
 * @param {string} endpoint - API URL to fetch.
 * @param {string} [method='GET'] - HTTP method.
 * @param {Object|FormData|null} [bodyObj=null] - Optional request payload.
 * @param {{ silent?: boolean, responseType?: 'json'|'blob' }} [options={}] - Optional settings (`silent: true` suppresses error toast, `responseType: 'blob'` returns `{ blob, contentDisposition }`).
 * @returns {Promise<any>} Unwrapped API response data, or `{ blob, contentDisposition }` for blob downloads.
 */
export async function apiFetch(endpoint, method = 'GET', bodyObj = null, { silent = false, responseType = 'json' } = {}) {
    const options = { method, credentials: 'include' };
    if (bodyObj) {
        if (bodyObj instanceof FormData) {
            options.body = bodyObj;
        } else {
            options.headers = { 'Content-Type': 'application/json' };
            options.body = JSON.stringify(bodyObj);
        }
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
    return data.data !== undefined ? data.data : data;
}
