import { useEffect, useState } from "react";
import { callFunction } from "./supabase";

// The public half of the push key pair. The private half lives only in Supabase secrets.
export const VAPID_PUBLIC_KEY = "BFDUwVKem9sJhZE2_sKc4SEQpXln9MlO6SlnvVd8JCmswGNRn6eD72OWExtlcKxhFUrtAXZXO0S1-9Krq3ozPeA";

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** Call once at start-up: registers the service worker and catches the browser's install offer. */
export function startPwa() {
  if (typeof window === "undefined") return;
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    changed();
  });
  addEventListener("appinstalled", () => {
    deferred = null;
    try { localStorage.setItem("tumbo-installed", "1"); } catch { /* storage blocked */ }
    changed();
  });
  if ("serviceWorker" in navigator) {
    addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
  }
}

export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const ua = () => navigator.userAgent;
export const isIos = () => /iPad|iPhone|iPod/.test(ua()) || (ua().includes("Macintosh") && navigator.maxTouchPoints > 1);
export const isMacSafari = () => /Macintosh/.test(ua()) && /Safari/.test(ua()) && !/Chrome|Chromium|Edg|Firefox/.test(ua()) && navigator.maxTouchPoints <= 1;
export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** What install path this browser offers. */
export type InstallWay = "prompt" | "ios" | "mac-safari" | "none";
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  const installed = isStandalone();
  const way: InstallWay = installed ? "none" : deferred ? "prompt" : isIos() ? "ios" : isMacSafari() ? "mac-safari" : "none";
  return {
    installed,
    way,
    async prompt() {
      if (!deferred) return false;
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null;
      changed();
      return outcome === "accepted";
    },
  };
}

function keyBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const deviceName = () => {
  const u = ua();
  const os = /Android/.test(u) ? "Android" : isIos() ? "iPhone or iPad" : /Windows/.test(u) ? "Windows" : /Mac/.test(u) ? "Mac" : /Linux/.test(u) ? "Linux" : "Device";
  const br = /Edg\//.test(u) ? "Edge" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox/.test(u) ? "Firefox" : /Chrome/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : "browser";
  return `${os}, ${br}${isStandalone() ? " (app)" : ""}`;
};

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration() ?? await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready.then(() => reg);
}

/** Asks for permission (must run from a tap), subscribes this device and tells the server. */
export async function enablePush(): Promise<"on" | "denied" | "unsupported"> {
  if (!pushSupported()) return "unsupported";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "denied";
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription()
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  await callFunction("push", { op: "subscribe", subscription: sub.toJSON(), device: deviceName(), hello: true });
  return "on";
}

export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await callFunction("push", { op: "unsubscribe", endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}

/** True when this device is subscribed. */
export async function pushIsOn(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}

/**
 * On each signed-in visit: if this device already allowed notifications, make sure the server still has
 * its subscription (the browser can rotate it, or it may belong to whoever signed in here before).
 */
export async function syncPush() {
  try {
    if (!pushSupported() || Notification.permission !== "granted") return;
    const reg = await registration();
    const sub = await reg.pushManager.getSubscription();
    if (sub) await callFunction("push", { op: "subscribe", subscription: sub.toJSON(), device: deviceName() });
  } catch { /* try again next visit */ }
}
