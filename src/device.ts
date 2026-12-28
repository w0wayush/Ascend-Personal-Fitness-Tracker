import { Capacitor } from "@capacitor/core";
import { dateAt, occursAt, schedule, shift, type DB } from "./model";
export const native = Capacitor.isNativePlatform();
export async function enableAlerts() {
  if (native) {
    const { LocalNotifications } =
      await import("@capacitor/local-notifications");
    const permission = await LocalNotifications.requestPermissions();
    if (permission.display !== "granted")
      throw Error("Allow notifications in iOS Settings to enable reminders.");
  } else if ("Notification" in window) await Notification.requestPermission();
}
let pending = Promise.resolve();
export function syncAlerts(db: DB) {
  if (!native) return Promise.resolve();
  const run = async () => {
    const { LocalNotifications } =
      await import("@capacitor/local-notifications");
    const current = await LocalNotifications.getPending();
    if (!db.profile.reminders) {
      if (current.notifications.length)
        await LocalNotifications.cancel({
          notifications: current.notifications,
        });
      return;
    }
    if ((await LocalNotifications.checkPermissions()).display !== "granted")
      return;
    const { Temporal } = await import("@js-temporal/polyfill"),
      zone = db.profile.zone,
      today = dateAt(zone),
      now = Date.now();
    const notifications = [];
    let n = 1;
    // Start from yesterday: its wind-down and sleep can still be ahead, after midnight.
    for (let i = -1; i < 14 && notifications.length < 60; i++) {
      const d = shift(today, i);
      for (const r of schedule(db, d)) {
        if (r.status !== "Pending" || notifications.length >= 60) continue;
        const wall = Temporal.PlainDateTime.from(occursAt(d, r.time, r.id)),
          at = new Date(
            wall.toZonedDateTime(zone, { disambiguation: "compatible" })
              .epochMilliseconds,
          );
        if (at.getTime() > now)
          notifications.push({
            id: n++,
            title: r.title,
            body: r.instructions,
            schedule: { at },
            extra: { date: d, id: r.id },
          });
      }
    }
    if (current.notifications.length)
      await LocalNotifications.cancel({ notifications: current.notifications });
    if (notifications.length)
      await LocalNotifications.schedule({ notifications });
  };
  pending = pending.catch(() => {}).then(run);
  return pending;
}
export const shareBackup = (db: DB, payload: unknown = db) =>
  shareJson("ascend-" + dateAt(db.profile.zone) + ".json", payload);
export async function shareJson(filename: string, payload: unknown) {
  const data = JSON.stringify(payload);
  if (native) {
    const { Filesystem, Directory, Encoding } =
        await import("@capacitor/filesystem"),
      { Share } = await import("@capacitor/share");
    const saved = await Filesystem.writeFile({
      path: filename,
      directory: Directory.Cache,
      data,
      encoding: Encoding.UTF8,
    });
    try {
      await Share.share({ title: "ASCEND backup", files: [saved.uri] });
    } finally {
      await Filesystem.deleteFile({
        path: filename,
        directory: Directory.Cache,
      });
    }
    return;
  }
  const url = URL.createObjectURL(
    new Blob([data], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function coachEndpoint() {
  if (!native) return "/api/coach";
  const origin = import.meta.env.VITE_AI_ORIGIN;
  if (!origin || !origin.startsWith("https://"))
    throw Error("The native build needs its HTTPS coach origin configured.");
  return new URL("/api/coach", origin).href;
}
