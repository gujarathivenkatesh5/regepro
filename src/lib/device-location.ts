export interface CapturedGps {
  lat: number;
  lng: number;
  accuracy: number;
}

export function captureDeviceGps(opts?: {
  enableHighAccuracy?: boolean;
  timeoutMs?: number;
  maximumAgeMs?: number;
}): Promise<CapturedGps> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      reject(new Error("Location (GPS) is not supported on this browser or device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.max(0, Math.round(pos.coords.accuracy || 0)),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              "Location permission is blocked. Allow Location in your browser/app settings, then try again.",
            ),
          );
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(
            new Error("GPS lookup timed out. Enable precise location and move near an open window."),
          );
          return;
        }
        reject(new Error("Could not read your device location right now. Please try again."));
      },
      {
        enableHighAccuracy: opts?.enableHighAccuracy ?? true,
        timeout: opts?.timeoutMs ?? 12_000,
        maximumAge: opts?.maximumAgeMs ?? 15_000,
      },
    );
  });
}

export async function queryDeviceLocationState(): Promise<
  "granted" | "prompt" | "denied" | "unsupported"
> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return "unsupported";
  }
  if (!("permissions" in navigator)) return "prompt";
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    if (status.state === "granted" || status.state === "denied") return status.state;
    return "prompt";
  } catch {
    return "prompt";
  }
}
