// Helper compartilhado para integração Google Calendar:
// - lê client_id/secret de nina_settings + Vault
// - troca code por tokens / refresh
// - operações no Calendar v3 (freeBusy, create/patch/delete event)
// - revoke + vault helpers

export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
export const CAL_BASE = "https://www.googleapis.com/calendar/v3";

export interface GoogleAppCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

function getSupabaseUrl(): string {
  return Deno.env.get("SUPABASE_URL") ?? "";
}

export function buildRedirectUri(): string {
  const base = getSupabaseUrl().replace(/\/+$/, "");
  return `${base}/functions/v1/google-oauth-callback`;
}

async function readVaultSecret(admin: any, name: string): Promise<string | null> {
  if (!name) return null;
  const { data, error } = await admin.rpc("vault_read_secret", { p_name: name });
  if (error) {
    console.error("[google] vault_read_secret error:", error.message);
    return null;
  }
  return (data as string | null) ?? null;
}

async function writeVaultSecret(
  admin: any,
  name: string,
  secret: string,
  description: string,
): Promise<void> {
  const { data: existingId, error: idErr } = await admin.rpc("vault_secret_id", { p_name: name });
  if (idErr) throw new Error(`vault_secret_id falhou: ${idErr.message}`);

  if (existingId) {
    const { error } = await admin.rpc("vault_update_secret", { p_name: name, p_secret: secret });
    if (error) throw new Error(`vault_update_secret falhou: ${error.message}`);
  } else {
    const { error } = await admin.rpc("vault_create_secret", {
      p_name: name,
      p_secret: secret,
      p_description: description,
    });
    if (error) throw new Error(`vault_create_secret falhou: ${error.message}`);
  }
}

async function deleteVaultSecret(admin: any, name: string): Promise<void> {
  if (!name) return;
  const { error } = await admin.rpc("vault_delete_secret", { p_name: name });
  if (error) {
    console.warn("[google] vault_delete_secret warning:", error.message);
  }
}

export const vault = {
  read: readVaultSecret,
  write: writeVaultSecret,
  delete: deleteVaultSecret,
};

export async function getGoogleAppCredentials(
  admin: any,
): Promise<GoogleAppCredentials | null> {
  const { data: settings, error } = await admin
    .from("nina_settings")
    .select("google_client_id, google_client_secret_vault_key")
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[google] nina_settings select error:", error.message);
    return null;
  }
  if (!settings?.google_client_id || !settings?.google_client_secret_vault_key) {
    return null;
  }
  const clientSecret = await readVaultSecret(
    admin,
    settings.google_client_secret_vault_key,
  );
  if (!clientSecret) return null;
  return {
    clientId: settings.google_client_id,
    clientSecret,
    redirectUri: buildRedirectUri(),
  };
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
  token_type: string;
  scope?: string;
}

async function postForm(url: string, body: Record<string, string>): Promise<Response> {
  const form = new URLSearchParams(body);
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
}

export async function exchangeCodeForTokens(
  code: string,
  creds: GoogleAppCredentials,
): Promise<TokenResponse> {
  const resp = await postForm(TOKEN_URL, {
    grant_type: "authorization_code",
    code,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    redirect_uri: creds.redirectUri,
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`exchangeCodeForTokens ${resp.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export async function refreshAccessToken(
  refreshToken: string,
  creds: GoogleAppCredentials,
): Promise<{ access_token: string; expires_in: number }> {
  const resp = await postForm(TOKEN_URL, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`refreshAccessToken ${resp.status}: ${text.slice(0, 300)}`);
  const json = JSON.parse(text);
  return { access_token: json.access_token, expires_in: json.expires_in };
}

export async function getAccessTokenForMember(
  admin: any,
  teamMemberId: string,
): Promise<{ token: string; member: any } | null> {
  const { data: member, error } = await admin
    .from("team_members")
    .select("id, name, email, google_email, google_calendar_id, google_timezone, google_refresh_token_vault_key")
    .eq("id", teamMemberId)
    .maybeSingle();
  if (error || !member) {
    console.error("[google] team_members select error:", error?.message);
    return null;
  }
  if (!member.google_refresh_token_vault_key) return null;

  const refreshToken = await readVaultSecret(admin, member.google_refresh_token_vault_key);
  if (!refreshToken) return null;

  const creds = await getGoogleAppCredentials(admin);
  if (!creds) return null;

  const { access_token } = await refreshAccessToken(refreshToken, creds);
  return { token: access_token, member };
}

export async function googleApi(
  accessToken: string,
  method: string,
  path: string,
  body?: any,
): Promise<any> {
  const url = path.startsWith("http") ? path : `${CAL_BASE}${path}`;
  const resp = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`googleApi ${method} ${path} -> ${resp.status}: ${text.slice(0, 400)}`);
  }
  return text ? JSON.parse(text) : null;
}

export async function checkFreeBusy(
  accessToken: string,
  calendarId: string,
  timeMin: string,
  timeMax: string,
  timeZone: string,
): Promise<boolean> {
  const result = await googleApi(accessToken, "POST", "/freeBusy", {
    timeMin,
    timeMax,
    timeZone,
    items: [{ id: calendarId }],
  });
  const busy = result?.calendars?.[calendarId]?.busy ?? [];
  return Array.isArray(busy) && busy.length > 0;
}

export async function createCalendarEvent(
  accessToken: string,
  calendarId: string,
  event: any,
): Promise<any> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events?sendUpdates=all`;
  return googleApi(accessToken, "POST", path, event);
}

export async function patchCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  patch: any,
): Promise<any> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`;
  return googleApi(accessToken, "PATCH", path, patch);
}

export async function deleteCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
): Promise<void> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`;
  await googleApi(accessToken, "DELETE", path);
}

export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  const url = `${REVOKE_URL}?token=${encodeURIComponent(refreshToken)}`;
  const resp = await fetch(url, { method: "POST" });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`revokeRefreshToken ${resp.status}: ${text.slice(0, 200)}`);
  }
}

export async function getUserInfo(accessToken: string): Promise<any> {
  const resp = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const text = await resp.text();
  if (!resp.ok) throw new Error(`getUserInfo ${resp.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

export async function getPrimaryCalendar(
  accessToken: string,
): Promise<{ id: string; timeZone: string }> {
  const cal = await googleApi(accessToken, "GET", "/calendars/primary");
  return { id: cal.id, timeZone: cal.timeZone };
}

// ---------------------------------------------------------------------------
// State assinado (HMAC-SHA256 + base64url) para OAuth flow.
// ---------------------------------------------------------------------------

function base64UrlEncode(bytes: Uint8Array): string {
  let str = "";
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSha256(key: string, data: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(data));
  return new Uint8Array(sig);
}

function getSignKey(): string {
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

export interface OAuthStatePayload {
  tmId: string;
  csrf: string;
  exp: number;
}

export async function signOAuthState(payload: OAuthStatePayload): Promise<string> {
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256(getSignKey(), body);
  return `${body}.${base64UrlEncode(sig)}`;
}

export async function verifyOAuthState(state: string): Promise<OAuthStatePayload | null> {
  const parts = state.split(".");
  if (parts.length !== 2) return null;
  const [body, sigB64] = parts;
  const expected = await hmacSha256(getSignKey(), body);
  const expectedB64 = base64UrlEncode(expected);
  if (expectedB64 !== sigB64) return null;
  let payload: OAuthStatePayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body)));
  } catch {
    return null;
  }
  if (!payload.tmId || !payload.exp) return null;
  if (Date.now() > payload.exp) return null;
  return payload;
}
