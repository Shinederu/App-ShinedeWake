import type {
  WakeCreatedDeviceResponse,
  WakeDeviceComponent,
  WakeDevicesResponse,
  WakeDevice,
  WakeStatus,
  WakeStatusResponse,
} from "@/types/api";

const API_BASE = import.meta.env.VITE_SHINEDEWAKE_API_URL;

type ApiResult<T> = {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
};

type DevicePayload = {
  name: string;
  mac_address: string;
  target_ip: string;
  broadcast_address: string;
  port: number;
  description: string;
  corelink_machine_key: string;
  is_enabled: boolean;
  sort_order: number;
  components: WakeDeviceComponent[];
};

const getErrorMessage = (payload: unknown, fallback: string): string => {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;

    if (typeof record.error === "string" && record.error.trim()) {
      return record.error;
    }

    if (typeof record.message === "string" && record.message.trim()) {
      return record.message;
    }
  }

  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  return fallback;
};

const request = async <T>(
  method: string,
  action: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ApiResult<T>> => {
  const url = new URL(API_BASE);
  url.searchParams.set("action", action);
  if (action === "status") url.searchParams.set("include", "devices");

  let response: Response;

  try {
    response = await fetch(url.toString(), {
      method,
      signal,
      credentials: "include",
      cache: "no-store",
      headers: method === "GET"
        ? { Accept: "application/json" }
        : { Accept: "application/json", "Content-Type": "application/json" },
      body: method === "GET" ? null : JSON.stringify(payload ?? {}),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: "Impossible de joindre l'API Wake.",
    };
  }

  let data: T | null = null;

  try {
    data = (await response.json()) as T;
  } catch {
    data = null;
  }

  if (!response.ok || !data || typeof data !== "object" || !("success" in data) || data.success !== true) {
    return {
      ok: false,
      status: response.status,
      data,
      error: getErrorMessage(data, "Réponse de l’API Wake invalide."),
    };
  }

  return {
    ok: true,
    status: response.status,
    data,
    error: null,
  };
};

export const wakeApi = {
  async getStatus(signal: AbortSignal): Promise<ApiResult<{ status: WakeStatus; devices?: WakeDevice[] }>> {
    const result = await request<WakeStatusResponse>("GET", "status", undefined, signal);
    const snapshot = result.data?.data;

    return {
      ok: result.ok,
      status: result.status,
      data: snapshot?.status ? snapshot : null,
      error: result.error,
    };
  },

  async listDevices(signal: AbortSignal): Promise<ApiResult<WakeDevice[]>> {
    const result = await request<WakeDevicesResponse>("GET", "listDevices", undefined, signal);
    const devices = result.data?.data?.devices;

    return {
      ok: result.ok && Array.isArray(devices),
      status: result.status,
      data: Array.isArray(devices) ? devices : null,
      error: result.error ?? (Array.isArray(devices) ? null : "Liste des ordinateurs indisponible."),
    };
  },

  async wakeDevice(deviceId: number): Promise<ApiResult<null>> {
    return request("POST", "wakeDevice", { deviceId });
  },

  async shutdownDevice(deviceId: number): Promise<ApiResult<null>> {
    return request("POST", "shutdownDevice", { deviceId });
  },

  async createDevice(payload: DevicePayload): Promise<ApiResult<Pick<WakeDevice, "id" | "name">>> {
    const result = await request<WakeCreatedDeviceResponse>("POST", "createDevice", payload);
    return {
      ok: result.ok,
      status: result.status,
      data: result.data?.data?.device ?? null,
      error: result.error,
    };
  },

  async updateDevice(deviceId: number, payload: DevicePayload): Promise<ApiResult<null>> {
    return request("PUT", "updateDevice", { id: deviceId, ...payload });
  },

  async deleteDevice(deviceId: number): Promise<ApiResult<null>> {
    return request("DELETE", "deleteDevice", { id: deviceId });
  },
};
