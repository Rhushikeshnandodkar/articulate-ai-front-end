// Backend origin: use port 8000 so requests hit Django (ElevenLabs, etc.). Override with VITE_API_ORIGIN.
const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ?? 'http://localhost:8000';
const API_BASE = `${API_ORIGIN}/api/auth`;

function getStoredToken() {
  return localStorage.getItem('accessToken');
}

export async function login(username, password) {
  const res = await fetch(`${API_BASE}/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Exchange Google ID token (JWT from GIS) for app access + refresh tokens. */
export async function googleLogin(idToken) {
  const res = await fetch(`${API_BASE}/google/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id_token: idToken }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function register(payload) {
  let res;
  try {
    res = await fetch(`${API_BASE}/register/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'omit',
      mode: 'cors',
    });
  } catch (err) {
    throw { error: 'Network error. Check your connection and that the backend is reachable.' };
  }
  let data;
  try {
    data = await res.json();
  } catch (_) {
    if (res.ok || res.status === 201) return { success: true };
    if (res.status === 0) {
      throw { error: 'CORS error: backend must allow your frontend origin. Set CORS_ALLOWED_ORIGINS in production.' };
    }
    throw { error: `Registration failed (${res.status})` };
  }
  if (!res.ok && res.status !== 201) throw data;
  return data;
}

export async function verifyEmailOtp({ email, otp }) {
  const res = await fetch(`${API_BASE}/verify-email/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function resendEmailOtp({ email }) {
  const res = await fetch(`${API_BASE}/resend-email-otp/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function refreshToken(refresh) {
  const res = await fetch(`${API_BASE}/token/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export function getAuthHeaders() {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getMe() {
  const res = await fetch(`${API_BASE}/me/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Get current user profile (with suggested_topics). Creates default profile if none. */
export async function getProfile() {
  const res = await fetch(`${API_BASE}/profile/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Create or update profile (profession, goal, communication_level, bio). */
export async function updateProfile(payload) {
  const res = await fetch(`${API_BASE}/profile/`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function getPlans() {
  const res = await fetch(`${API_BASE}/plans/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function subscribeToPlan(planId) {
  const res = await fetch(`${API_BASE}/subscription/subscribe/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ plan_id: planId }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Create Razorpay order for a paid plan. Returns { order_id, amount, key_id, plan }. */
export async function createRazorpayOrder(planId) {
  const res = await fetch(`${API_BASE}/subscription/create-order/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ plan_id: planId }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Verify Razorpay payment and activate subscription. */
export async function verifyRazorpayPayment({ razorpay_payment_id, razorpay_order_id, razorpay_signature, plan_id }) {
  const res = await fetch(`${API_BASE}/subscription/verify-payment/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      razorpay_payment_id,
      razorpay_order_id,
      razorpay_signature,
      plan_id: Number(plan_id),
    }),
  });
  const data = await res.json().catch(() => ({ error: 'Invalid response from server' }));
  if (!res.ok) throw data;
  return data;
}

let razorpayScript = null;

/** Load Razorpay's checkout script the first time someone buys a plan (it is not needed on any other page). */
function loadRazorpay() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve();
  if (!razorpayScript) {
    razorpayScript = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = 'https://checkout.razorpay.com/v1/checkout.js';
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        razorpayScript = null;
        reject({ error: 'Could not load the payment window. Check your connection and try again.' });
      };
      document.head.appendChild(el);
    });
  }
  return razorpayScript;
}

/**
 * Subscribe to a plan: free plans use direct subscribe; paid plans open Razorpay checkout.
 * Tries create-order first; falls back to subscribe only when backend says plan is free.
 * @param {number} planId - Plan ID
 * @param {object} plan - Plan object with name, price
 * @param {object} user - User object with first_name, last_name, email (for prefill)
 * @param {function} onSuccess - Called with response data on success
 * @param {function} onError - Called with error object on failure
 */
export function subscribeToPlanWithPayment(planId, plan, user, onSuccess, onError) {
  const price = Number(plan?.price);
  const isFree = !Number.isNaN(price) && price <= 0;

  if (isFree) {
    subscribeToPlan(planId)
      .then(onSuccess)
      .catch(onError);
    return;
  }

  const checkoutScript = loadRazorpay(); // downloads in parallel with creating the order
  checkoutScript.catch(() => {}); // the failure is reported below, after the order is created
  createRazorpayOrder(planId)
    .then(async (result) => {
      await checkoutScript;
      const { order_id, amount, key_id, plan: planData } = result;
      const u = user || {};
      const userName = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || '';
      const options = {
        key: key_id,
        amount: amount,
        currency: 'INR',
        name: 'Articulate AI',
        description: `Subscription: ${planData?.name || plan?.name || 'Plan'}`,
        order_id,
        prefill: {
          name: userName,
          email: u.email || '',
        },
        handler: async (response) => {
          try {
            const data = await verifyRazorpayPayment({
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_signature: response.razorpay_signature,
              plan_id: planId,
            });
            await onSuccess(data);
          } catch (err) {
            onError(err);
          }
        },
        modal: {
          ondismiss: () => onError({ error: 'Payment cancelled' }),
        },
      };
      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', (response) => {
        onError({ error: response.error?.description || 'Payment failed' });
      });
      rzp.open();
    })
    .catch((err) => {
      const msg = String(err?.error || err?.detail || '');
      if (msg.includes('do not require payment') || msg.includes('Free plans')) {
        subscribeToPlan(planId).then(onSuccess).catch(onError);
        return;
      }
      onError(err);
    });
}

const ARTICULATE_BASE = `${API_ORIGIN}/api/articulate`;

/**
 * Send user speech (text or audio) to backend; returns { blob, text } for AI reply.
 * Called when the user pauses (button) or after ~4s of mic silence.
 * - text: transcript from live display (optional if sending audio).
 * - conversationId: optional; if provided, messages are saved and prompt uses conversation topic.
 * - audioBlob: optional; if provided, backend uses STT to transcribe (captures um, uh, etc.).
 * - welcome: if true and conversationId set, returns AI welcome message (first message for new conversation).
 */
/** File name matching the recording format (Chrome/Android: webm, iPhone Safari: mp4) so the server transcribes it correctly. */
function audioFileName(blob) {
  const t = (blob && blob.type) || '';
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return 'audio.mp4';
  if (t.includes('ogg')) return 'audio.ogg';
  if (t.includes('wav')) return 'audio.wav';
  return 'audio.webm';
}

export async function voiceChat({ text = '', conversationId = null, audioBlob = null, welcome = false, spokenDurationSeconds = 0, solo = false }) {
  let res;
  if (audioBlob != null) {
    const form = new FormData();
    form.append('audio', audioBlob, audioFileName(audioBlob));
    if (conversationId != null) form.append('conversation_id', String(conversationId));
    if (solo) form.append('solo', '1');
    if (spokenDurationSeconds && Number.isFinite(spokenDurationSeconds) && spokenDurationSeconds > 0) {
      form.append('spoken_duration_seconds', String(spokenDurationSeconds.toFixed(2)));
    }
    res = await fetch(`${ARTICULATE_BASE}/voice/`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: form,
    });
  } else {
    const baseBody = welcome && conversationId != null
      ? { conversation_id: conversationId, welcome: true }
      : { text: (text || '').trim(), ...(conversationId != null && { conversation_id: conversationId }) };
    const body = {
      ...baseBody,
      ...(spokenDurationSeconds && Number.isFinite(spokenDurationSeconds) && spokenDurationSeconds > 0
        ? { spoken_duration_seconds: spokenDurationSeconds }
        : {}),
      ...(solo ? { solo: true } : {}),
    };
    res = await fetch(`${ARTICULATE_BASE}/voice/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(body),
    });
  }
  const contentType = (res.headers.get('Content-Type') || '').toLowerCase();
  if (!res.ok) {
    const err = contentType.includes('application/json')
      ? await res.json().catch(() => ({ error: res.statusText }))
      : { error: res.statusText };
    throw err;
  }
  // Backend returns raw audio (audio/wav from Groq, or audio/mpeg) and AI text in header
  if (contentType.includes('audio/') || res.headers.get('X-AI-Response-Text')) {
    const buf = await res.arrayBuffer();
    const blobType = contentType.includes('audio/') ? contentType.split(';')[0].trim() : 'audio/wav';
    const blob = new Blob([buf], { type: blobType });
    if (blob.size === 0) {
      throw { error: 'Server returned empty audio. Check backend and TTS service.' };
    }
    let text = '';
    const textB64 = res.headers.get('X-AI-Response-Text');
    if (textB64) {
      try {
        const binary = atob(textB64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        text = new TextDecoder('utf-8').decode(bytes);
      } catch (_) {}
    }
    return { blob, text };
  }
  // JSON response (builder plan returns text-only)
  const data = await res.json().catch(() => null);
  if (data && typeof data.text === 'string') {
    return { blob: null, text: data.text };
  }
  // JSON error response
  if (data && data.error) {
    throw data;
  }
  throw { error: 'Invalid response from voice API.' };
}

/** Start a new Random Talking Agent session. Returns { conversation_id, topic, opening_line }. */
export async function startTalkingAgent() {
  const res = await fetch(`${ARTICULATE_BASE}/talking-agent/start/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
}

/**
 * Talking Agent voice: same shape as voiceChat(), but AI replies are forced to 1 line.
 * Returns { blob, text }.
 */
export async function talkingAgentVoiceChat({ text = '', conversationId = null, audioBlob = null, spokenDurationSeconds = 0 }) {
  let res;
  if (audioBlob != null) {
    const form = new FormData();
    form.append('audio', audioBlob, audioFileName(audioBlob));
    if (conversationId != null) form.append('conversation_id', String(conversationId));
    if (spokenDurationSeconds && Number.isFinite(spokenDurationSeconds) && spokenDurationSeconds > 0) {
      form.append('spoken_duration_seconds', String(spokenDurationSeconds.toFixed(2)));
    }
    res = await fetch(`${ARTICULATE_BASE}/talking-agent/voice/`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: form,
    });
  } else {
    const body = {
      text: (text || '').trim(),
      ...(conversationId != null ? { conversation_id: conversationId } : {}),
      ...(spokenDurationSeconds && Number.isFinite(spokenDurationSeconds) && spokenDurationSeconds > 0
        ? { spoken_duration_seconds: spokenDurationSeconds }
        : {}),
    };
    res = await fetch(`${ARTICULATE_BASE}/talking-agent/voice/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(body),
    });
  }

  const contentType = (res.headers.get('Content-Type') || '').toLowerCase();
  if (!res.ok) {
    const err = contentType.includes('application/json')
      ? await res.json().catch(() => ({ error: res.statusText }))
      : { error: res.statusText };
    throw err;
  }

  if (contentType.includes('audio/') || res.headers.get('X-AI-Response-Text')) {
    const buf = await res.arrayBuffer();
    const blobType = contentType.includes('audio/') ? contentType.split(';')[0].trim() : 'audio/wav';
    const blob = new Blob([buf], { type: blobType });
    if (blob.size === 0) throw { error: 'Server returned empty audio.' };
    let aiText = '';
    const textB64 = res.headers.get('X-AI-Response-Text');
    if (textB64) {
      try {
        const binary = atob(textB64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        aiText = new TextDecoder('utf-8').decode(bytes);
      } catch (_) {}
    }
    return { blob, text: aiText };
  }

  const data = await res.json().catch(() => null);
  if (data && typeof data.text === 'string') return { blob: null, text: data.text };
  if (data && data.error) throw data;
  throw { error: 'Invalid response from talking agent voice API.' };
}

/** Get today's daily practice topic (one per user per day). */
export async function getDailyTopic() {
  const res = await fetch(`${ARTICULATE_BASE}/daily-topic/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data || { error: 'Failed to fetch daily topic.' };
  return data;
}

/** Get 3-5 personalized topic suggestions from LLM based on user profile.
 * @param {string[]} [previousTitles] - Titles of topics already shown; LLM will suggest NEW ones to avoid repeats on refresh.
 */
export async function getSuggestedTopics(previousTitles = []) {
  const params = new URLSearchParams();
  if (Array.isArray(previousTitles) && previousTitles.length > 0) {
    params.set('previous_titles', previousTitles.join('|'));
  }
  const url = params.toString() ? `${ARTICULATE_BASE}/suggested-topics/?${params}` : `${ARTICULATE_BASE}/suggested-topics/`;
  const res = await fetch(url, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function getTopics() {
  const res = await fetch(`${ARTICULATE_BASE}/topics/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function getConversations() {
  const res = await fetch(`${ARTICULATE_BASE}/conversations/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function createConversation(topic, topicId = null, topicDescription = null) {
  const body = { topic: (typeof topic === 'string' ? topic : topic?.title || '').trim() };
  if (topicId != null) body.topic_id = topicId;
  const desc = topicDescription != null ? String(topicDescription).trim() : '';
  if (desc) body.topic_description = desc;
  const res = await fetch(`${ARTICULATE_BASE}/conversations/create/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function getConversation(id) {
  const res = await fetch(`${ARTICULATE_BASE}/conversations/${id}/`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

export async function endConversation(id) {
  const res = await fetch(`${ARTICULATE_BASE}/conversations/${id}/end/`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Spin & Speak: get a random word. mode = off_the_cuff | deep_research. */
export async function getSpinWord({ mode, category, exclude = '' } = {}) {
  const params = new URLSearchParams();
  if (mode) params.set('mode', mode);
  if (category) params.set('category', category);
  if (exclude) params.set('exclude', exclude);
  const res = await fetch(`${ARTICULATE_BASE}/spin/word/?${params}`, { headers: getAuthHeaders() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
}

/** Spin & Speak: upload the one-minute recording. Returns the finished, scored session (has an `id`). */
export async function submitSpin({ audioBlob, word, mode, category, spokenDurationSeconds = 0 }) {
  const form = new FormData();
  form.append('audio', audioBlob, audioFileName(audioBlob));
  form.append('word', word);
  form.append('mode', mode);
  form.append('category', category);
  form.append('spoken_duration_seconds', String(Number(spokenDurationSeconds || 0).toFixed(2)));
  const res = await fetch(`${ARTICULATE_BASE}/spin/submit/`, { method: 'POST', headers: getAuthHeaders(), body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw data;
  return data;
}

/** Get a better, rephrased version of the user's answer (for transcript click). */
export async function rephraseText(text) {
  const res = await fetch(`${ARTICULATE_BASE}/rephrase/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ text }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}

/** Grammar check: mistakes, corrected sentence, and confusion analysis. */
export async function grammarCheck(text) {
  const res = await fetch(`${ARTICULATE_BASE}/grammar-check/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ text }),
  });
  const data = await res.json();
  if (!res.ok) throw data;
  return data;
}
