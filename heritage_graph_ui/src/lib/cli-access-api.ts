import { apiFetchJson, apiUrl } from "@/lib/api-client";

export interface DeviceRequest {
  user_code: string;
  client_name: string;
  scopes: string[];
  expires_at: string;
}

export interface ApiTokenSummary {
  id: string;
  name: string;
  hint: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  active: boolean;
}

const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

export function fetchDeviceRequest(token: string, code: string): Promise<DeviceRequest> {
  return apiFetchJson<DeviceRequest>(
    apiUrl(`/api/v1/auth/device/approve/?code=${encodeURIComponent(code)}`),
    { headers: headers(token) },
  );
}

export function answerDeviceRequest(token: string, userCode: string, approve: boolean) {
  return apiFetchJson<{ status: string }>(apiUrl("/api/v1/auth/device/approve/"), {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ user_code: userCode, approve }),
  });
}

export async function fetchApiTokens(token: string): Promise<ApiTokenSummary[]> {
  const body = await apiFetchJson<{ results: ApiTokenSummary[] }>(
    apiUrl("/api/v1/auth/tokens/"),
    { headers: headers(token) },
  );
  return body.results;
}

export async function revokeApiToken(token: string, id: string): Promise<void> {
  await apiFetchJson(apiUrl(`/api/v1/auth/tokens/${id}/`), {
    method: "DELETE",
    headers: headers(token),
  });
}
