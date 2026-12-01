import { useEffect } from "react";
import { logout } from "./authApi";

// Signs the user out after 20 minutes without any interaction, so an unattended
// device (till, phone, shared computer) can't be used without signing in again.
export const IDLE_TIMEOUT_MS = 20 * 60 * 1000;

const LAST_ACTIVITY_KEY = "manariyo:lastActivity";
const LOGOUT_REASON_KEY = "manariyo:logoutReason";
const CHECK_INTERVAL_MS = 30 * 1000;
// Writing on every mouse move is wasteful: once every 15 s is precise enough for a 20 min limit.
const WRITE_THROTTLE_MS = 15 * 1000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "scroll", "wheel", "mousemove"] as const;

// Storage can be unavailable (private mode, blocked site data): fall back to memory then.
let memoryLastActivity = Date.now();

function readLastActivity(): number {
  try {
    const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : memoryLastActivity;
  } catch {
    return memoryLastActivity;
  }
}

// Shared through localStorage so activity in one tab keeps the other tabs signed in too.
export function markActivity() {
  memoryLastActivity = Date.now();
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(memoryLastActivity));
  } catch {
    // memory value above is enough for this tab
  }
}

// Read by the login page to explain why the user is back there, then cleared.
export function wasLoggedOutForIdle(): boolean {
  try {
    return sessionStorage.getItem(LOGOUT_REASON_KEY) === "idle";
  } catch {
    return false;
  }
}

export function clearIdleLogoutReason() {
  try {
    sessionStorage.removeItem(LOGOUT_REASON_KEY);
  } catch {
    // nothing to clear
  }
}

export function useIdleLogout(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;

    let loggingOut = false;
    let lastWrite = 0;

    async function logoutForIdle() {
      if (loggingOut) return;
      loggingOut = true;
      try {
        sessionStorage.setItem(LOGOUT_REASON_KEY, "idle");
      } catch {
        // the message on the login page is a nicety
      }
      await logout();
    }

    function check() {
      if (Date.now() - readLastActivity() >= IDLE_TIMEOUT_MS) logoutForIdle();
    }

    function onActivity() {
      const now = Date.now();
      if (now - lastWrite < WRITE_THROTTLE_MS) return;
      // Activity after the limit (e.g. a tap on a phone that slept for an hour) must not
      // revive the session: check first, then record.
      if (now - readLastActivity() >= IDLE_TIMEOUT_MS) {
        logoutForIdle();
        return;
      }
      lastWrite = now;
      markActivity();
    }

    function onVisible() {
      if (document.visibilityState === "visible") check();
    }

    // Reopening the app after a long break: the stored timestamp is old, sign out right away.
    check();

    const interval = setInterval(check, CHECK_INTERVAL_MS);
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(interval);
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [signedIn]);
}
