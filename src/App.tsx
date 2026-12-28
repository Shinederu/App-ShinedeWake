import { defineComponent, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { createAuthSession, type useAuthForm } from "@shinederu/auth-vue";
import { authClient as auth } from "@/lib/authClient";
import {
  Activity,
  AudioLines,
  Box,
  Cable,
  CircuitBoard,
  Cpu,
  Fan,
  HardDrive,
  Layers,
  LoaderCircle,
  LogOut,
  MemoryStick,
  Monitor,
  Network,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "@lucide/vue";
import { LoginPanel } from "@/components/LoginPanel";
import { UserAccessPanel } from "@/components/UserAccessPanel";
import { wakeApi } from "@/lib/api";
import type {
  WakeAgentMetrics,
  WakeAgentShutdownJob,
  WakeComponentType,
  WakeDevice,
  WakeDeviceComponent,
  WakeStatus,
  WakeSystemAgent,
} from "@/types/api";

type DeviceComponentFormState = {
  local_id: string;
  component_type: WakeComponentType;
  label: string;
  details: string;
};

type DeviceFormState = {
  name: string;
  mac_address: string;
  target_ip: string;
  broadcast_address: string;
  port: string;
  description: string;
  corelink_machine_key: string;
  is_enabled: boolean;
  sort_order: string;
  components: DeviceComponentFormState[];
};

type NoticeState = {
  kind: "success" | "error" | "info";
  text: string;
} | null;

type ComponentOption = {
  type: WakeComponentType;
  label: string;
  placeholder: string;
  detailsPlaceholder: string;
  icon: typeof Cpu;
};

const COMPONENT_OPTIONS: ComponentOption[] = [
  {
    type: "processor",
    label: "Processeur",
    placeholder: "AMD Ryzen 7 7800X3D",
    detailsPlaceholder: "8 coeurs, AM5, refroidissement AIO",
    icon: Cpu,
  },
  {
    type: "motherboard",
    label: "Carte mere",
    placeholder: "ASUS ROG STRIX B650E-F",
    detailsPlaceholder: "BIOS, chipset, format",
    icon: CircuitBoard,
  },
  {
    type: "memory",
    label: "Mémoire RAM",
    placeholder: "32 Go DDR5 6000",
    detailsPlaceholder: "2 x 16 Go, EXPO active",
    icon: MemoryStick,
  },
  {
    type: "graphics_card",
    label: "Carte graphique",
    placeholder: "NVIDIA RTX 4080 Super",
    detailsPlaceholder: "VRAM, sortie ecran, usage",
    icon: Monitor,
  },
  {
    type: "storage",
    label: "Stockage",
    placeholder: "Samsung 990 Pro 2 To",
    detailsPlaceholder: "NVMe systeme, SSD jeu, HDD backup",
    icon: HardDrive,
  },
  {
    type: "network_card",
    label: "Carte reseau",
    placeholder: "Intel X550-T2 10GbE",
    detailsPlaceholder: "Wake-on-LAN active, VLAN, port switch",
    icon: Network,
  },
  {
    type: "sound_card",
    label: "Carte son",
    placeholder: "Creative Sound Blaster AE-5",
    detailsPlaceholder: "Sorties, driver, usage",
    icon: AudioLines,
  },
  {
    type: "capture_card",
    label: "Carte capture",
    placeholder: "Elgato 4K60 Pro",
    detailsPlaceholder: "HDMI, slot PCIe, source",
    icon: Cable,
  },
  {
    type: "extension_card",
    label: "Carte d'extension",
    placeholder: "USB-C PCIe, HBA, Thunderbolt",
    detailsPlaceholder: "Slot, usage, ports",
    icon: Layers,
  },
  {
    type: "power_supply",
    label: "Alimentation",
    placeholder: "Corsair RM850x",
    detailsPlaceholder: "850W, 80+ Gold, connectique",
    icon: Cable,
  },
  {
    type: "cooling",
    label: "Refroidissement",
    placeholder: "Arctic Liquid Freezer III 360",
    detailsPlaceholder: "Ventilos, courbes, pate thermique",
    icon: Fan,
  },
  {
    type: "case",
    label: "Boitier",
    placeholder: "Fractal Design North",
    detailsPlaceholder: "Format, airflow, emplacement",
    icon: Box,
  },
  {
    type: "other",
    label: "Autre composant",
    placeholder: "Composant specifique",
    detailsPlaceholder: "Reference, emplacement, remarque",
    icon: Layers,
  },
];

const EMPTY_FORM: DeviceFormState = {
  name: "",
  mac_address: "",
  target_ip: "",
  broadcast_address: "",
  port: "9",
  description: "",
  corelink_machine_key: "",
  is_enabled: true,
  sort_order: "0",
  components: [],
};

const AUTO_REFRESH_INTERVAL_MS = 15000;
const STALE_METRIC_SECONDS = 90;

let componentIdCounter = 0;

const createComponentId = (): string => {
  componentIdCounter += 1;
  return `component-${Date.now()}-${componentIdCounter}`;
};

const getComponentOption = (type: WakeComponentType): ComponentOption => {
  return COMPONENT_OPTIONS.find((option) => option.type === type) ?? COMPONENT_OPTIONS[COMPONENT_OPTIONS.length - 1];
};

const dateTime = new Intl.DateTimeFormat("fr-CH", { dateStyle: "medium", timeStyle: "medium" });
const gigabytes = new Intl.NumberFormat("fr-CH", { maximumFractionDigits: 0 });
const memory = new Intl.NumberFormat("fr-CH", { maximumFractionDigits: 1 });
const terabytes = new Intl.NumberFormat("fr-CH", { maximumFractionDigits: 2 });

const formatDateTime = (value: string | null, unix?: number | null): string => {
  if (typeof unix === "number" && Number.isSafeInteger(unix)) {
    const instant = new Date(unix * 1000);
    if (!Number.isNaN(instant.getTime())) return dateTime.format(instant);
  }
  if (!value) {
    return "Jamais";
  }

  const date = new Date(value.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) {
    return "Date inconnue";
  }

  return dateTime.format(date);
};

const sanitizeMacInput = (value: string): string => {
  return value
    .replace(/[^0-9a-fA-F]/g, "")
    .toUpperCase()
    .slice(0, 12)
    .replace(/(.{2})(?=.)/g, "$1-");
};

const mapDeviceToForm = (device: WakeDevice): DeviceFormState => ({
  name: device.name,
  mac_address: device.mac_address,
  target_ip: device.target_ip,
  broadcast_address: device.broadcast_address,
  port: String(device.port),
  description: device.description,
  corelink_machine_key: device.corelink_machine_key,
  is_enabled: device.is_enabled,
  sort_order: String(device.sort_order),
  components: device.components.map((component) => ({
    local_id: createComponentId(),
    component_type: component.component_type,
    label: component.label,
    details: component.details,
  })),
});

const normalizeForm = (form: DeviceFormState) => ({
  name: form.name.trim(),
  mac_address: form.mac_address.trim(),
  target_ip: form.target_ip.trim(),
  broadcast_address: form.broadcast_address.trim(),
  port: Number(form.port || 9),
  description: form.description.trim(),
  corelink_machine_key: normalizeAgentKeyInput(form.corelink_machine_key),
  is_enabled: form.is_enabled,
  sort_order: Number(form.sort_order || 0),
  components: form.components
    .map<WakeDeviceComponent>((component, index) => ({
      component_type: component.component_type,
      label: component.label.trim(),
      details: component.details.trim(),
      sort_order: index,
    }))
    .filter((component) => component.label !== "" || component.details !== ""),
});

const formatPowerStateLabel = (state: WakeDevice["power_state"]): string => {
  switch (state) {
    case "online":
      return "En ligne";
    case "offline":
      return "Sans réponse";
    default:
      return "Indéterminé";
  }
};

const normalizeAgentKeyInput = (value: string): string => {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_.-]+/g, "-")
    .replace(/^[-_.]+|[-_.]+$/g, "")
    .slice(0, 96);
};

const formatAgentState = (key: string, agent: WakeSystemAgent | null): string => {
  if (!key) return "Non lié";
  if (!agent) return "Introuvable";
  if (agent.is_online) return "En ligne";
  if (agent.status === "stopped") return "Arrêté";
  if (agent.is_enabled === false || agent.status === "disabled") return "Désactivé";
  return "Hors ligne";
};

const formatDuration = (seconds: number | null | undefined) => {
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds < 0) return "Inconnue";
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)} j ${hours % 24} h`;
  if (hours > 0) return `${hours} h ${minutes % 60} min`;
  return minutes > 0 ? `${minutes} min` : `${seconds} s`;
};

// Anchor ages to the server observation, not the browser's timezone or wall clock.
const metricAgeAtRead = (device: WakeDevice) => {
  const captured = device.agent?.latest_metrics?.captured_unix;
  const observed = Date.parse(device.observed_at ?? "");
  if (typeof captured !== "number" || !Number.isSafeInteger(captured) || !Number.isFinite(observed)) return null;
  const seconds = Math.floor(observed / 1000) - captured;
  return seconds < -1 ? null : Math.max(0, seconds);
};

const formatMetricPercent = (value: number | null | undefined): string => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "-";
  }

  return `${Math.round(value)}%`;
};

const formatMemoryUsage = (metrics: WakeAgentMetrics | null | undefined): string => {
  if (!metrics?.memory_total_mb || metrics.memory_used_mb == null) {
    return "-";
  }

  const usedGb = memory.format(metrics.memory_used_mb / 1024);
  const totalGb = memory.format(metrics.memory_total_mb / 1024);

  return `${usedGb} / ${totalGb} Go`;
};

const formatStorageUsage = (metrics: WakeAgentMetrics | null | undefined): string => {
  const disks = metrics?.disks ?? [];
  const byteDisks = disks
    .map((disk) => {
      const total = disk.total_bytes ?? 0;
      if (!Number.isFinite(total) || total <= 0) {
        return null;
      }

      const used =
        disk.used_bytes ??
        (disk.free_bytes !== undefined
          ? total - disk.free_bytes
          : typeof disk.used_percent === "number" && Number.isFinite(disk.used_percent)
            ? total * (disk.used_percent / 100)
            : null);
      if (used === null || !Number.isFinite(used)) {
        return null;
      }

      return {
        total,
        used: Math.max(0, Math.min(used, total)),
      };
    })
    .filter((disk): disk is { total: number; used: number } => disk !== null);

  if (byteDisks.length > 0) {
    const total = byteDisks.reduce((sum, disk) => sum + disk.total, 0);
    const used = byteDisks.reduce((sum, disk) => sum + disk.used, 0);
    const useTerabytes = total >= 1_000_000_000_000;
    const divisor = useTerabytes ? 1_000_000_000_000 : 1_000_000_000;
    const unit = useTerabytes ? "To" : "Go";
    const formatter = useTerabytes ? terabytes : gigabytes;

    return `${formatter.format(used / divisor)} ${unit} / ${formatter.format(total / divisor)} ${unit}`;
  }

  return "-";
};

const formatGpuUsage = (metrics: WakeAgentMetrics | null | undefined): string => {
  const usageValues = (metrics?.gpus ?? [])
    .map((gpu) => gpu.usage_percent ?? gpu.utilization_percent ?? gpu.gpu_usage_percent)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  if (usageValues.length === 0) {
    return "-";
  }

  const average = usageValues.reduce((sum, value) => sum + value, 0) / usageValues.length;

  return `${Math.round(Math.max(0, Math.min(average, 100)))}%`;
};

const formatShutdownJob = (job: WakeAgentShutdownJob): string => {
  if (job.status === "succeeded") {
    return "Arrêt programmé";
  }

  return job.status === "running" ? "Extinction en cours" : "Extinction en attente";
};

export default defineComponent({
  name: "ShinedeWake",
  setup() {
    const state = reactive({
      status: null as WakeStatus | null,
      devices: [] as WakeDevice[],
      isBooting: true,
      isAuthenticating: false,
      isLoggingOut: false,
      logoutError: null as string | null,
      statusUnavailable: false,
      isRefreshing: false,
      isLoadingDevices: false,
      devicesError: null as string | null,
      activeWakeId: null as number | null,
      editingDeviceId: null as number | null,
      isSavingDevice: false,
      deletingDeviceId: null as number | null,
      activeShutdownId: null as number | null,
      notice: null as NoticeState,
      loginError: null as string | null,
      form: EMPTY_FORM as DeviceFormState,
      isEditorOpen: false,
      componentToAddType: "processor" as WakeComponentType,
    });
    let activeRead: AbortController | null = null;
    let nextRefresh: number | undefined;
    let requestEpoch = 0;

    // One clock updates only the visible measurement labels, never the whole dashboard.
    const elapsed = ref(0);
    let ageTimer: number | undefined;
    const MeasurementAge = ({ device }: { device: WakeDevice }) => {
      const metrics = device.agent?.latest_metrics;
      if (!metrics) return <span class="measurement-age">Aucune mesure</span>;
      const initial = metricAgeAtRead(device);
      const age = initial === null ? null : initial + elapsed.value;
      const stale = !device.agent?.is_online || age === null || age > STALE_METRIC_SECONDS;
      const label = age === null ? "Âge inconnu"
        : stale ? `Mesure ancienne · ${formatDuration(age)}`
        : age === 0 ? "Mesure à l’instant" : `Mesure il y a ${formatDuration(age)}`;
      return (
        <span class="measurement-age" data-stale={stale}
          title={formatDateTime(metrics.captured_at, metrics.captured_unix)}>
          {label}
        </span>
      );
    };

    const setForm = (value: DeviceFormState | ((current: DeviceFormState) => DeviceFormState)) => {
      state.form = typeof value === "function" ? value(state.form) : value;
    };
    const resetForm = () => {
      setForm(EMPTY_FORM);
      state.editingDeviceId = null;
      state.isEditorOpen = false;
    };

    const scrollToEditor = () => {
      window.requestAnimationFrame(() => {
        document.getElementById("device-editor")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    };

    const openCreateForm = () => {
      state.editingDeviceId = null;
      setForm(EMPTY_FORM);
      state.isEditorOpen = true;
      scrollToEditor();
    };

    const openEditForm = (device: WakeDevice) => {
      state.editingDeviceId = device.id;
      setForm(mapDeviceToForm(device));
      state.isEditorOpen = true;
      scrollToEditor();
    };

    const invalidateInFlightRequests = () => {
      requestEpoch += 1;
      window.clearTimeout(nextRefresh);
      activeRead?.abort();
      activeRead = null;
    };

    const clearDeviceAccess = () => {
      window.clearInterval(ageTimer);
      state.devices = [];
      state.devicesError = null;
      resetForm();
    };

    const closePanel = () => {
      invalidateInFlightRequests();
      clearDeviceAccess();
      state.status = null;
      state.notice = null;
      state.isRefreshing = false;
      state.isLoadingDevices = false;
      state.isBooting = false;
      state.statusUnavailable = false;
      state.logoutError = null;
      state.loginError = null;
    };

    const loadData = async (showRefreshState = false, showErrors = true) => {
      if (activeRead) {
        if (showRefreshState) {
          state.isRefreshing = true;
          state.isLoadingDevices = true;
        }
        return;
      }

      window.clearTimeout(nextRefresh);
      const read = new AbortController();
      activeRead = read;

      if (showRefreshState) {
        state.isRefreshing = true;
      }

      // Keep automatic polling silent; show progress for initial/user-requested loads.
      if (showErrors || showRefreshState) {
        state.isLoadingDevices = true;
      }

      try {
        const statusResponse = await wakeApi.getStatus(read.signal);
        if (read.signal.aborted) {
          return;
        }

        if (!statusResponse.ok || typeof statusResponse.data?.status.authenticated !== "boolean") {
          closePanel();
          state.statusUnavailable = statusResponse.status !== 401;
          return;
        }

        // A different account may have signed in on another tab during polling.
        const { status, devices } = statusResponse.data;
        state.statusUnavailable = false;
        if (state.status?.user?.id !== status.user?.id) clearDeviceAccess();
        state.status = status;

        if (!status.authenticated) {
          clearDeviceAccess();
          return;
        }
        state.loginError = null;

        if (!status.can_manage_devices) {
          resetForm();
        }
        if (!status.can_wake) {
          clearDeviceAccess();
          return;
        }
        // Older Wake APIs omit devices. An explicit null or malformed list is an error.
        const devicesResponse = devices === undefined
          ? await wakeApi.listDevices(read.signal)
          : { ok: Array.isArray(devices), data: devices, error: null };
        if (read.signal.aborted) {
          return;
        }

        if (!devicesResponse.ok || !devicesResponse.data || devicesResponse.data.some(device =>
          !Number.isSafeInteger(device?.id) || typeof device.name !== "string" ||
          typeof device.corelink_machine_key !== "string" || !Array.isArray(device.components) ||
          (device.agent != null && (typeof device.agent.is_online !== "boolean" ||
            !Array.isArray(device.agent.active_shutdown_jobs)))
        )) {
          clearDeviceAccess();
          state.devicesError = devicesResponse.error ?? "Liste des ordinateurs indisponible.";
          if (showErrors) {
            state.notice = {
              kind: "error",
              text: state.devicesError,
            };
          }
          return;
        }

        state.devices = devicesResponse.data;
        window.clearInterval(ageTimer);
        elapsed.value = 0;
        if (state.devices.some(device => device.power_state === "online" && device.agent?.latest_metrics)) {
          const receivedAt = performance.now();
          ageTimer = window.setInterval(() => {
            if (!document.hidden) elapsed.value = Math.floor((performance.now() - receivedAt) / 1000);
          }, 1000);
        }
        state.devicesError = null;
        if (state.editingDeviceId !== null && !devicesResponse.data.some((device) => device.id === state.editingDeviceId)) {
          resetForm();
        }
      } finally {
        if (activeRead === read) {
          activeRead = null;
          state.isBooting = false;
          state.isRefreshing = false;
          state.isLoadingDevices = false;
          if (state.status?.authenticated && !document.hidden) {
            nextRefresh = window.setTimeout(refresh, AUTO_REFRESH_INTERVAL_MS);
          }
        }
      }
    };

    const refreshAfterCommand = async (httpStatus: number) => {
      invalidateInFlightRequests();
      if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404) {
        clearDeviceAccess();
      }
      await loadData(false, false);
    };

    const refresh = () => {
      window.clearTimeout(nextRefresh);
      // A write always forces a fresh read on completion. Do not race it with a poll.
      if (!document.hidden && !state.isRefreshing && !state.isAuthenticating &&
          !state.isLoggingOut && !state.logoutError &&
          state.activeWakeId === null && state.activeShutdownId === null &&
          state.deletingDeviceId === null && !state.isSavingDevice) {
        void loadData(false, false);
      }
    };
    const session = createAuthSession(auth, {
      onResume: refresh,
      onExpired: () => {
        // Anonymous visits also receive active:false. Keep the current sign-in form intact.
        if (state.status?.authenticated || state.logoutError) closePanel();
      },
    });
    onUnmounted(session.start());
    onMounted(() => {
      void loadData();
      window.addEventListener("online", refresh);
    });
    onUnmounted(() => {
      invalidateInFlightRequests();
      window.clearInterval(ageTimer);
      window.removeEventListener("online", refresh);
    });
    watch(() => state.notice, (message, _, cleanup) => {
      if (!message) return;
      const timer = window.setTimeout(() => { state.notice = null; }, 4500);
      cleanup(() => window.clearTimeout(timer));
    });

    const handleLogin = async (login: ReturnType<typeof useAuthForm>["login"]) => {
      if (state.isAuthenticating) return;
      state.isAuthenticating = true;
      state.loginError = null;
      invalidateInFlightRequests();
      const loginEpoch = requestEpoch;

      try {
        const response = await login();
        if (requestEpoch !== loginEpoch) {
          return;
        }
        if (!response.ok) {
          state.loginError = response.error || "Connexion refusée.";
          return;
        }

        await loadData();
        if (requestEpoch !== loginEpoch) return;
        if (!state.status?.authenticated) {
          state.loginError = "Session non confirmée. Réessayez de vous connecter.";
          return;
        }
        state.notice = { kind: "success", text: "Session ouverte." };
      } finally {
        state.isAuthenticating = false;
      }
    };

    const handleLogout = async () => {
      if (state.isLoggingOut) return;
      closePanel();
      state.isLoggingOut = true;

      try {
        // Hide all machine data immediately. Only a confirmed logout shows the login screen.
        const result = await session.logout();
        if (!result.ok && result.status !== 401) {
          state.logoutError = result.error || "Déconnexion non confirmée. Réessayez.";
        }
      } catch {
        state.logoutError = "Déconnexion non confirmée. Réessayez.";
      } finally {
        state.isLoggingOut = false;
      }
    };

    const handleWake = async (deviceId: number) => {
      if (state.activeWakeId !== null || state.activeShutdownId !== null) return;
      const actionEpoch = requestEpoch;
      state.activeWakeId = deviceId;

      try {
        const response = await wakeApi.wakeDevice(deviceId);
        if (requestEpoch !== actionEpoch) {
          return;
        }
        if (!response.ok) {
          state.notice = {
            kind: "error",
            text: response.error ?? "Le paquet WOL n'a pas pu etre envoye.",
          };
          await refreshAfterCommand(response.status);
          return;
        }

        state.notice = { kind: "success", text: "Demande de réveil envoyée. En attente du prochain ping." };
        await refreshAfterCommand(response.status);
      } finally {
        state.activeWakeId = null;
      }
    };

    const handleShutdown = async (device: WakeDevice) => {
      if (state.activeWakeId !== null || state.activeShutdownId !== null) return;
      if (!window.confirm(`Éteindre ${device.name} ?`)) {
        return;
      }

      state.activeShutdownId = device.id;
      const actionEpoch = requestEpoch;

      try {
        const response = await wakeApi.shutdownDevice(device.id);
        if (requestEpoch !== actionEpoch) {
          return;
        }

        if (!response.ok) {
          state.notice = { kind: "error", text: response.error ?? "Extinction impossible." };
          await refreshAfterCommand(response.status);
          return;
        }

        state.notice = { kind: "success", text: "Extinction demandée à l’agent." };
        await refreshAfterCommand(response.status);
      } finally {
        state.activeShutdownId = null;
      }
    };

    const handleSubmitDevice = async (event: Event) => {
      event.preventDefault();
      if (state.isSavingDevice || state.deletingDeviceId !== null) return;

      const incompleteComponent = state.form.components.find(
        (component) => component.label.trim() === "" && component.details.trim() !== ""
      );

      if (incompleteComponent) {
        const option = getComponentOption(incompleteComponent.component_type);
        state.notice = { kind: "error", text: `Le composant "${option.label}" doit avoir un nom.` };
        return;
      }

      state.isSavingDevice = true;
      const actionEpoch = requestEpoch;

      try {
        const payload = normalizeForm(state.form);
        const response =
          state.editingDeviceId === null
            ? await wakeApi.createDevice(payload)
            : await wakeApi.updateDevice(state.editingDeviceId, payload);
        if (requestEpoch !== actionEpoch) {
          return;
        }

        if (!response.ok) {
          state.notice = { kind: "error", text: response.error ?? "Enregistrement impossible." };
          await refreshAfterCommand(response.status);
          return;
        }

        state.notice = {
          kind: "success",
          text: state.editingDeviceId === null ? "Machine ajoutee." : "Machine mise a jour.",
        };
        resetForm();
        await refreshAfterCommand(response.status);
      } finally {
        state.isSavingDevice = false;
      }
    };

    const handleDeleteDevice = async (deviceId: number) => {
      if (state.isSavingDevice || state.deletingDeviceId !== null) return;
      if (!window.confirm("Supprimer cette machine du panel ?")) {
        return;
      }

      state.deletingDeviceId = deviceId;
      const actionEpoch = requestEpoch;

      try {
        const response = await wakeApi.deleteDevice(deviceId);
        if (requestEpoch !== actionEpoch) {
          return;
        }
        if (!response.ok) {
          state.notice = { kind: "error", text: response.error ?? "Suppression impossible." };
          await refreshAfterCommand(response.status);
          return;
        }

        if (state.editingDeviceId === deviceId) {
          resetForm();
        }

        state.notice = { kind: "success", text: "Machine supprimee." };
        await refreshAfterCommand(response.status);
      } finally {
        state.deletingDeviceId = null;
      }
    };

    const handleAddComponent = () => {
      setForm((current) => ({
        ...current,
        components: [
          ...current.components,
          {
            local_id: createComponentId(),
            component_type: state.componentToAddType,
            label: "",
            details: "",
          },
        ],
      }));
    };

    const updateComponent = (
      localId: string,
      updates: Partial<Pick<DeviceComponentFormState, "component_type" | "label" | "details">>
    ) => {
      setForm((current) => ({
        ...current,
        components: current.components.map((component) =>
          component.local_id === localId ? { ...component, ...updates } : component
        ),
      }));
    };

    const removeComponent = (localId: string) => {
      setForm((current) => ({
        ...current,
        components: current.components.filter((component) => component.local_id !== localId),
      }));
    };

    return () => {
      const {
        status, devices, isBooting, isAuthenticating,
        isRefreshing, isLoadingDevices, devicesError, activeWakeId,
        editingDeviceId, isSavingDevice, deletingDeviceId, activeShutdownId,
        notice, loginError, form, isEditorOpen,
        componentToAddType,
      } = state;

      const canManageDevices = status?.can_manage_devices ?? false;
      const canManageUsers = status?.can_manage_users ?? false;
      const canManage = canManageDevices || canManageUsers;
      const canWake = status?.can_wake ?? false;
      const canShutdown = status?.can_shutdown ?? false;
      const isAuthenticated = status?.authenticated ?? false;
      const isTechnicalIdentityReadOnly = editingDeviceId !== null && !status?.is_global_admin;

      const sortedDevices = [...devices].sort((left, right) =>
        left.sort_order - right.sort_order || left.name.localeCompare(right.name, "fr", { sensitivity: "base" }));
      const pingCount = devices.filter((device) => device.power_state === "online").length;
      const linkedDevices = devices.filter((device) => normalizeAgentKeyInput(device.corelink_machine_key));
      const agentCount = linkedDevices.filter((device) => device.agent?.is_online).length;
      const pendingCounts = isLoadingDevices && devices.length === 0;

      const accountLabel = status?.is_global_admin
        ? "Admin global"
        : canManage
          ? "Gestion"
          : "Controle";

      const renderShellHeader = () => (
        <header class="app-header">
          <div class="brand-lockup">
            <div class="brand-mark">
              <Power size={24} />
            </div>
            <div>
              <p class="eyebrow">Gestion des machines</p>
              <h1>ShinedeWake</h1>
            </div>
          </div>

          {isAuthenticated ? (
            <div class="header-actions">
              <div class="session-card">
                <strong>{status?.user?.username ?? "Session"}</strong>
                <span>{accountLabel}</span>
              </div>
              {canWake ? (
                <div class="online-status-card" title="Réponses au ping et agents en ligne sur les postes liés">
                  <Activity size={18} aria-hidden="true" />
                  <div class="signal-counts">
                    <span>Ping</span>
                    <strong>{pendingCounts ? "…" : `${pingCount}/${devices.length}`}</strong>
                    <span>Agents</span>
                    <strong>{pendingCounts ? "…" : linkedDevices.length ? `${agentCount}/${linkedDevices.length}` : "—"}</strong>
                  </div>
                </div>
              ) : null}
              <button class="icon-button text-button" onClick={() => void loadData(true)} disabled={isRefreshing}>
                <RefreshCw size={18} class={isRefreshing ? "loading-spinner" : undefined} />
                {isRefreshing ? "Actualisation" : "Actualiser"}
              </button>
              <button class="icon-button danger-button" onClick={handleLogout}>
                <LogOut size={18} />
                Quitter
              </button>
            </div>
          ) : null}
        </header>
      );

      if (state.isLoggingOut || state.logoutError || state.statusUnavailable) {
        return (
          <main class="app-frame auth-frame">
            {renderShellHeader()}
            <section class="panel login-panel">
              {state.isLoggingOut ? <p role="status">Déconnexion en cours…</p> : (
                <>
                  <p role="alert" class="notice error">{state.logoutError ||
                    "Impossible de vérifier la session. Vérifiez votre connexion."}</p>
                  <button type="button" class="primary-button wide-button" disabled={isRefreshing}
                    onClick={() => state.logoutError ? handleLogout() : loadData(true)}>
                    {state.logoutError ? "Réessayer la déconnexion" : "Réessayer"}
                  </button>
                </>
              )}
            </section>
          </main>
        );
      }

      if (isBooting) {
        return (
          <main class="app-frame loading-frame">
            <section class="surface auth-surface">
              <p class="eyebrow">Initialisation</p>
              <h1>ShinedeWake</h1>
              <div class="devices-loading" role="status">
                <LoaderCircle class="loading-spinner" size={28} aria-hidden="true" />
                <div>
                  <strong>{isAuthenticated && canWake ? "Chargement des ordinateurs…" : "Connexion à Wake…"}</strong>
                  <p>{isAuthenticated && canWake ? "Récupération des machines disponibles." : "Vérification de votre session."}</p>
                </div>
              </div>
            </section>
          </main>
        );
      }

      if (!isAuthenticated) {
        return (
          <main class="app-frame auth-frame">
            {renderShellHeader()}
            <LoginPanel isBusy={isAuthenticating} error={loginError} onLogin={handleLogin} />
          </main>
        );
      }

      if (!canWake && !canManage) {
        return (
          <main class="app-frame auth-frame">
            {renderShellHeader()}
            <section class="surface auth-surface">
              <p class="eyebrow">Acces</p>
              <h2>Compte non autorise</h2>
              <p class="lede">Aucun ordinateur n’est autorisé pour ce compte. Contacte un admin global pour obtenir un accès.</p>
              <div class="session-card wide-session-card">
                <strong>{status?.user?.username ?? "Utilisateur inconnu"}</strong>
                <span>{status?.user?.email ?? ""}</span>
              </div>
              <button class="icon-button text-button" onClick={handleLogout}>
                <LogOut size={18} />
                Se deconnecter
              </button>
            </section>
          </main>
        );
      }

      return (
        <main class="app-frame">
          {renderShellHeader()}

          {notice ? <div role="status" class={`notice ${notice.kind}`}>{notice.text}</div> : null}

          <section class="workspace-layout">
            <section class="surface devices-surface" aria-busy={isLoadingDevices}>
              <div class="section-head">
                <div>
                  <p class="eyebrow">Machines</p>
                  <h2>Parc machines</h2>
                </div>
                <div class="section-actions">
                  <span class="count-pill">{isLoadingDevices && devices.length === 0 ? "Chargement…" : `${devices.length} cibles`}</span>
                  {canManageDevices ? (
                    <button class="icon-button text-button" type="button" onClick={openCreateForm}>
                      <Plus size={18} />
                      Ajouter une machine
                    </button>
                  ) : null}
                </div>
              </div>

              {isLoadingDevices ? (
                <div class="devices-loading" role="status">
                  <LoaderCircle class="loading-spinner" size={24} aria-hidden="true" />
                  <div>
                    <strong>{devices.length === 0 ? "Chargement des ordinateurs…" : "Actualisation des ordinateurs…"}</strong>
                    <p>Récupération des machines disponibles.</p>
                  </div>
                </div>
              ) : null}

              {!isLoadingDevices && devicesError ? (
                <div class="empty-state" role="alert">
                  <h3>Chargement impossible</h3>
                  <p>{devicesError}</p>
                  <button class="icon-button text-button" type="button" onClick={() => void loadData(true)}>
                    <RefreshCw size={18} />
                    Réessayer
                  </button>
                </div>
              ) : null}

              {sortedDevices.length === 0 ? (!isLoadingDevices && !devicesError ? (
                <div class="empty-state">
                  <h3>Aucune machine</h3>
                  <p>{status?.is_global_admin ? "Ajoute une premiere cible pour utiliser le panel." : "Aucun ordinateur n’est actuellement autorisé et disponible pour ce compte."}</p>
                </div>
              ) : null) : (
                <div class="device-list">
                  {sortedDevices.map((device) => {
                    const agentKey = normalizeAgentKeyInput(device.corelink_machine_key);
                    const agent = device.agent;
                    const metrics = agent?.latest_metrics;
                    const activeShutdownJobs = agent?.active_shutdown_jobs ?? [];
                    const agentOnline = Boolean(agentKey && agent?.is_online);
                    const isMachineOnline = agentOnline || device.power_state === "online";
                    const shutdownInProgress = activeShutdownId === device.id || activeShutdownJobs.length > 0;
                    const canShutdownWithAgent = Boolean(
                      canShutdown &&
                        agentKey &&
                        agent?.is_online &&
                        activeShutdownJobs.length === 0
                    );
                    const primaryActionDisabled =
                      !device.is_enabled ||
                      shutdownInProgress ||
                      activeWakeId !== null ||
                      activeShutdownId !== null ||
                      (isMachineOnline ? !canShutdownWithAgent : false);
                    const primaryActionLabel = shutdownInProgress
                      ? "Extinction en cours"
                      : isMachineOnline
                        ? "Éteindre"
                      : activeWakeId === device.id
                        ? "Envoi"
                        : "Réveiller";

                    return (
                      <article key={device.id} class={`device-card ${device.is_enabled ? "" : "is-disabled"}`}>
                        <div class="device-status-rail" data-state={agentOnline && device.power_state !== "online" ? "unknown" : device.power_state} />
                        <div class="device-card-main">
                          <div class="device-title-row">
                            <div>
                              <h3>{device.name}</h3>
                              <p>{device.description || "Aucune description."}</p>
                            </div>
                            <div class="device-signals">
                              <span class={`state-badge state-${device.power_state}`}>
                                Ping · <span>{formatPowerStateLabel(device.power_state)}</span>
                              </span>
                              <span class={`state-badge ${!agentKey ? "state-unlinked" : agentOnline ? "state-online" : "state-unknown"}`}>
                                Agent · <span>{formatAgentState(agentKey, agent)}</span>
                              </span>
                            </div>
                          </div>

                          <div class="device-facts">
                            <div>
                              <span>IP</span>
                              <strong>{device.target_ip || "-"}</strong>
                            </div>
                            <div>
                              <span>MAC</span>
                              <strong>{device.mac_address}</strong>
                            </div>
                            <div>
                              <span>Broadcast</span>
                              <strong>{device.broadcast_address || "-"}</strong>
                            </div>
                            <div>
                              <span>Dernier paquet envoyé</span>
                              <strong>{formatDateTime(device.last_wake_at)}</strong>
                            </div>
                          </div>

                          <p class="helper-note device-observations">
                            <span>Ping · {formatDateTime(device.observed_at ?? null)}</span>
                            {agentKey && <span>Dernier signal agent · {formatDateTime(agent?.last_seen_at ?? null, agent?.last_seen_unix)}</span>}
                          </p>
                          {device.components.length > 0 ? (
                            <div class="hardware-list">
                              {device.components.map((component) => {
                                const option = getComponentOption(component.component_type);
                                const Icon = option.icon;

                                return (
                                  <div class="hardware-item" key={component.id ?? `${component.component_type}-${component.sort_order}`}>
                                    <Icon size={18} />
                                    <div>
                                      <span>{option.label}</span>
                                      <strong>{component.label}</strong>
                                      {component.details ? <p>{component.details}</p> : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div class="hardware-empty">Aucun composant renseigné.</div>
                          )}

                          {device.power_state_reason ? (
                            <p class="helper-note">{device.power_state_reason}</p>
                          ) : null}

                          {device.power_state === "online" && agentKey ? (
                            <div class="agent-panel">
                              <div class="agent-panel-head">
                                <div>
                                  <span>Agent système</span>
                                  <strong>{agent?.display_name ?? agentKey}</strong>
                                </div>
                                {agent && <MeasurementAge device={device} />}
                              </div>

                              {agent ? (
                                <>
                                  <div class="agent-facts">
                                    <div>
                                      <span>CPU</span>
                                      <strong>{formatMetricPercent(metrics?.cpu_usage_percent)}</strong>
                                    </div>
                                    <div>
                                      <span>RAM</span>
                                      <strong>{formatMemoryUsage(metrics)}</strong>
                                    </div>
                                    <div>
                                      <span>GPU</span>
                                      <strong>{formatGpuUsage(metrics)}</strong>
                                    </div>
                                    <div>
                                      <span>Stockage</span>
                                      <strong>{formatStorageUsage(metrics)}</strong>
                                    </div>
                                    <div>
                                      <span>Durée d’activité</span>
                                      <strong>{formatDuration(metrics?.uptime_seconds)}</strong>
                                    </div>
                                    <div>
                                      <span>Arrêts actifs</span>
                                      <strong>{activeShutdownJobs.length}</strong>
                                    </div>
                                  </div>

                                  {activeShutdownJobs.length > 0 ? (
                                    <div class="agent-job-strip">
                                      {activeShutdownJobs.map((job) => (
                                        <span key={job.id}>{formatShutdownJob(job)}</span>
                                      ))}
                                    </div>
                                  ) : null}
                                </>
                              ) : (
                                <p class="helper-note">Aucun agent ne correspond à cette clé de liaison.</p>
                              )}
                            </div>
                          ) : null}
                        </div>

                        <div class="device-actions">
                          <button
                            class={`icon-button ${isMachineOnline ? "danger-button" : "primary-button"}`}
                            disabled={primaryActionDisabled}
                            title={
                              isMachineOnline && !canShutdownWithAgent && !shutdownInProgress
                                ? canShutdown
                                  ? "L’agent système doit être en ligne pour éteindre cette machine."
                                  : "Ce compte n’a pas le droit d’éteindre les machines."
                                : undefined
                            }
                            onClick={() => {
                              if (isMachineOnline) {
                                void handleShutdown(device);
                                return;
                              }

                              void handleWake(device.id);
                            }}
                          >
                            <Power size={18} />
                            {primaryActionLabel}
                          </button>

                          {canManageDevices ? (
                            <>
                              <button
                                class="icon-button text-button"
                                onClick={() => openEditForm(device)}
                              >
                                <Pencil size={18} />
                                Modifier
                              </button>
                            </>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {canManageDevices && isEditorOpen ? (
              <aside id="device-editor" class="surface editor-surface">
                <div class="section-head">
                  <div>
                    <p class="eyebrow">{editingDeviceId === null ? "Nouveau" : "Edition"}</p>
                    <h2>{editingDeviceId === null ? "Machine" : form.name || "Machine"}</h2>
                  </div>
                  {editingDeviceId !== null ? (
                    <button class="icon-only-button" type="button" onClick={resetForm} aria-label="Fermer l'edition">
                      <X size={18} />
                    </button>
                  ) : null}
                </div>

                <form class="device-form" onSubmit={handleSubmitDevice}>
                  {isTechnicalIdentityReadOnly ? (
                    <p class="helper-note">L’identité réseau et la liaison agent sont gérées par un admin global Core.</p>
                  ) : null}
                  <fieldset>
                    <legend>Identite</legend>
                    <label>
                      <span>Nom</span>
                      <input
                        type="text"
                        value={form.name}
                        onInput={(event) => setForm((current) => ({ ...current, name: (event.target as HTMLInputElement).value }))}
                        required
                      />
                    </label>
                    <label>
                      <span>Description</span>
                      <textarea
                        rows={3}
                        value={form.description}
                        onInput={(event) => setForm((current) => ({ ...current, description: (event.target as HTMLInputElement).value }))}
                      />
                    </label>
                  </fieldset>

                  <fieldset>
                    <legend>Agent systeme</legend>
                    <label>
                      <span>Cle de liaison agent</span>
                      <input
                        type="text"
                        placeholder="bootao"
                        value={form.corelink_machine_key}
                        readonly={isTechnicalIdentityReadOnly}
                        onInput={(event) =>
                          setForm((current) => ({
                            ...current,
                            corelink_machine_key: normalizeAgentKeyInput((event.target as HTMLInputElement).value),
                          }))
                        }
                      />
                    </label>
                  </fieldset>

                  <fieldset>
                    <legend>Reseau</legend>
                    <label>
                      <span>Adresse MAC</span>
                      <input
                        type="text"
                        placeholder="50-EB-F6-B3-5F-BB"
                        value={form.mac_address}
                        readonly={isTechnicalIdentityReadOnly}
                        onInput={(event) =>
                          setForm((current) => ({
                            ...current,
                            mac_address: sanitizeMacInput((event.target as HTMLInputElement).value),
                          }))
                        }
                        required
                      />
                    </label>
                    <div class="field-row">
                      <label>
                        <span>IP cible</span>
                        <input
                          type="text"
                          placeholder="192.168.10.30"
                          value={form.target_ip}
                          readonly={isTechnicalIdentityReadOnly}
                          onInput={(event) => setForm((current) => ({ ...current, target_ip: (event.target as HTMLInputElement).value }))}
                        />
                      </label>
                      <label>
                        <span>Broadcast</span>
                        <input
                          type="text"
                          placeholder="192.168.10.255"
                          value={form.broadcast_address}
                          readonly={isTechnicalIdentityReadOnly}
                          onInput={(event) =>
                            setForm((current) => ({ ...current, broadcast_address: (event.target as HTMLInputElement).value }))
                          }
                        />
                      </label>
                    </div>
                    <div class="field-row">
                      <label>
                        <span>Port</span>
                        <input
                          type="number"
                          min="1"
                          max="65535"
                          value={form.port}
                          readonly={isTechnicalIdentityReadOnly}
                          onInput={(event) => setForm((current) => ({ ...current, port: (event.target as HTMLInputElement).value }))}
                        />
                      </label>
                      <label>
                        <span>Ordre</span>
                        <input
                          type="number"
                          value={form.sort_order}
                          onInput={(event) => setForm((current) => ({ ...current, sort_order: (event.target as HTMLInputElement).value }))}
                        />
                      </label>
                    </div>
                    <label class="checkbox-row">
                      <input
                        type="checkbox"
                        checked={form.is_enabled}
                        onInput={(event) => setForm((current) => ({ ...current, is_enabled: (event.target as HTMLInputElement).checked }))}
                      />
                      <span>Machine active</span>
                    </label>
                  </fieldset>

                  <fieldset>
                    <legend>Materiel</legend>
                    <div class="component-add-row">
                      <select
                        value={componentToAddType}
                        onInput={(event) => state.componentToAddType = (event.target as HTMLInputElement).value as WakeComponentType}
                      >
                        {COMPONENT_OPTIONS.map((option) => (
                          <option key={option.type} value={option.type}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <button class="icon-button text-button" type="button" onClick={handleAddComponent}>
                        <Plus size={18} />
                        Ajouter un composant
                      </button>
                    </div>

                    {form.components.length === 0 ? (
                      <div class="inline-empty">Aucun composant dans cette fiche.</div>
                    ) : (
                      <div class="component-editor-list">
                        {form.components.map((component) => {
                          const option = getComponentOption(component.component_type);
                          const Icon = option.icon;

                          return (
                            <article class="component-editor" key={component.local_id}>
                              <div class="component-editor-head">
                                <div>
                                  <Icon size={18} />
                                  <strong>{option.label}</strong>
                                </div>
                                <button
                                  class="icon-only-button danger-button"
                                  type="button"
                                  onClick={() => removeComponent(component.local_id)}
                                  aria-label="Retirer ce composant"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                              <label>
                                <span>Type</span>
                                <select
                                  value={component.component_type}
                                  onInput={(event) =>
                                    updateComponent(component.local_id, {
                                      component_type: (event.target as HTMLInputElement).value as WakeComponentType,
                                    })
                                  }
                                >
                                  {COMPONENT_OPTIONS.map((availableOption) => (
                                    <option key={availableOption.type} value={availableOption.type}>
                                      {availableOption.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                <span>Modele / reference</span>
                                <input
                                  type="text"
                                  placeholder={option.placeholder}
                                  value={component.label}
                                  onInput={(event) => updateComponent(component.local_id, { label: (event.target as HTMLInputElement).value })}
                                />
                              </label>
                              <label>
                                <span>Details</span>
                                <textarea
                                  rows={2}
                                  placeholder={option.detailsPlaceholder}
                                  value={component.details}
                                  onInput={(event) => updateComponent(component.local_id, { details: (event.target as HTMLInputElement).value })}
                                />
                              </label>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </fieldset>

                  <div class="form-actions">
                    <button type="submit" class="icon-button primary-button" disabled={isSavingDevice}>
                      <Save size={18} />
                      {isSavingDevice ? "Enregistrement" : editingDeviceId === null ? "Ajouter" : "Sauvegarder"}
                    </button>
                    <button type="button" class="icon-button text-button" onClick={resetForm}>
                      <RotateCcw size={18} />
                      Reinitialiser
                    </button>
                  </div>

                  {editingDeviceId !== null ? (
                    <div class="danger-zone">
                      <div>
                        <strong>Zone sensible</strong>
                        <p>La suppression retire la machine et sa fiche materiel du panel.</p>
                      </div>
                      <button
                        type="button"
                        class="icon-button danger-button"
                        disabled={deletingDeviceId === editingDeviceId}
                        onClick={() => void handleDeleteDevice(editingDeviceId)}
                      >
                        <Trash2 size={18} />
                        {deletingDeviceId === editingDeviceId ? "Suppression" : "Supprimer cette machine"}
                      </button>
                    </div>
                  ) : null}
                </form>
              </aside>
            ) : null}
          </section>

          {canManageUsers ? (
            <section class="surface users-surface">
              <UserAccessPanel isGlobalAdmin={status?.is_global_admin ?? false} />
            </section>
          ) : null}
        </main>
      );
    };
  },
});
