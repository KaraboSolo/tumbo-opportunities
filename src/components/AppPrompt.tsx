import { useEffect, useState } from "react";
import { disablePush, enablePush, isIos, pushIsOn, pushSupported, syncPush, useInstall } from "../lib/pwa";
import { Icon } from "./Icon";

const SNOOZE_DAYS = 5;
const snoozed = (k: string) => {
  try { return Number(localStorage.getItem(`tumbo-snooze-${k}`) ?? 0) > Date.now(); } catch { return false; }
};
const snooze = (k: string) => {
  try { localStorage.setItem(`tumbo-snooze-${k}`, String(Date.now() + SNOOZE_DAYS * 864e5)); } catch { /* storage blocked */ }
};

/** Share icon as Safari draws it, for the iPhone instructions. */
const ShareGlyph = () => (
  <svg viewBox="0 0 24 24" className="inline h-[18px] w-[18px] -translate-y-px" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-label="Share">
    <path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" />
  </svg>
);

/**
 * For signed-in members: first offers to install the app, then to turn on notifications for new matches.
 * Each can be put off for a few days.
 */
export function AppPrompt() {
  const install = useInstall();
  const [, rerender] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  // Already allowed on this device: keep the server's copy of the subscription current.
  useEffect(() => { syncPush(); }, []);

  if (hidden) return null;

  const iosInBrowser = isIos() && !install.installed; // iPhones only get web push from the home-screen app
  const offerInstall = install.way !== "none" && !snoozed("install");
  const offerPush = !offerInstall && pushSupported() && !iosInBrowser && Notification.permission === "default" && !snoozed("push");
  if (!offerInstall && !offerPush && !note) return null;

  const later = (k: string) => { snooze(k); setNote(null); rerender((n) => n + 1); };

  return (
    <div className="fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md animate-rise md:inset-x-auto md:bottom-6 md:right-6 md:w-[380px]"
      role="dialog" aria-label={offerInstall ? "Install the app" : "Turn on notifications"}>
      <div className="relative overflow-hidden rounded-[28px] bg-white p-5 shadow-lift ring-1 ring-hairline">
        <button type="button" onClick={() => (offerInstall ? later("install") : later("push"))} aria-label="Not now"
          className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full text-ink-faint hover:bg-canvas hover:text-ink">
          <Icon name="close" className="h-4 w-4" />
        </button>

        {note ? (
          <div className="flex items-start gap-3 pr-8">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-go-soft text-go-ink"><Icon name="check" /></span>
            <p className="pt-1 text-[15px] text-ink">{note}</p>
          </div>
        ) : offerInstall ? (
          <>
            <div className="flex items-center gap-3 pr-8">
              <img src="/icon-192.png" alt="" className="h-14 w-14 rounded-2xl shadow-card" />
              <div>
                <p className="text-[17px] font-extrabold leading-tight text-ink">Get the TUMBO Bets app</p>
                <p className="text-[14px] text-ink-soft">Free. Opens straight to your matches, and tells you when new ones land.</p>
              </div>
            </div>
            {install.way === "prompt" && (
              <div className="mt-4 flex gap-2">
                <button type="button" className="btn-primary flex-1" disabled={busy} onClick={async () => {
                  setBusy(true);
                  const ok = await install.prompt();
                  setBusy(false);
                  if (!ok) later("install");
                  else rerender((n) => n + 1); // straight on to notifications
                }}>
                  <Icon name="download" className="h-4 w-4" />Install the app
                </button>
                <button type="button" className="btn-ghost text-ink-soft" onClick={() => later("install")}>Not now</button>
              </div>
            )}
            {install.way === "ios" && (
              <ol className="mt-4 space-y-2 rounded-2xl bg-canvas p-4 text-[14px] text-ink">
                <li><b>1.</b> Tap <ShareGlyph /> Share in Safari's toolbar.</li>
                <li><b>2.</b> Scroll down and tap <b>Add to Home Screen</b>.</li>
                <li><b>3.</b> Open TUMBO Bets from your home screen and turn on notifications.</li>
              </ol>
            )}
            {install.way === "mac-safari" && (
              <p className="mt-4 rounded-2xl bg-canvas p-4 text-[14px] text-ink">
                In the menu bar, choose <b>File</b>, then <b>Add to Dock</b>.
              </p>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 pr-8">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-sun text-ink"><BellIcon /></span>
              <div>
                <p className="text-[17px] font-extrabold leading-tight text-ink">Turn on notifications</p>
                <p className="text-[14px] text-ink-soft">Be first to know when a new bursary, learnership or job matches you.</p>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" className="btn-primary flex-1" disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  const r = await enablePush();
                  if (r === "on") setNote("Notifications are on. We've sent a test one to this device.");
                  else if (r === "denied") { snooze("push"); setNote("No problem. You can turn them on later in Settings."); }
                  else setHidden(true);
                } catch {
                  setNote("We couldn't turn them on just now. Try again from Settings.");
                }
                setBusy(false);
              }}>
                {busy ? "Turning on" : "Turn on"}
              </button>
              <button type="button" className="btn-ghost text-ink-soft" onClick={() => later("push")}>Not now</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const BellIcon = ({ className = "h-6 w-6" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />
  </svg>
);

/** The Settings row for push on this device. Acts straight away; it isn't part of the Save button. */
export function PushDevice() {
  const install = useInstall();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { pushIsOn().then(setOn); }, []);

  const iosInBrowser = isIos() && !install.installed;
  const blocked = pushSupported() && Notification.permission === "denied";
  const hint = !pushSupported() && !iosInBrowser ? "This browser can't show notifications."
    : iosInBrowser ? "On iPhone and iPad, add TUMBO Bets to your home screen first (Share, then Add to Home Screen), then turn this on in the app."
    : blocked ? "Notifications are blocked for this site. Allow them in your browser's site settings, then come back."
    : msg ?? "New matches, straight to this phone or computer.";

  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4">
      <span>
        <span className="block text-[15px] font-medium text-ink">Push notifications on this device</span>
        <span className="block text-sm text-ink-soft">{hint}</span>
      </span>
      <button type="button" role="switch" aria-checked={!!on} aria-label="Push notifications on this device"
        disabled={busy || on === null || iosInBrowser || blocked || !pushSupported()}
        onClick={async () => {
          setBusy(true); setMsg(null);
          try {
            if (on) { await disablePush(); setOn(false); setMsg("Off for this device."); }
            else {
              const r = await enablePush();
              setOn(r === "on");
              setMsg(r === "on" ? "On. We've sent a test notification." : r === "denied" ? "You said no to notifications in the browser." : null);
            }
          } catch {
            setMsg("That didn't work. Try again.");
          }
          setBusy(false);
        }}
        className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition disabled:opacity-40 ${on ? "bg-go" : "bg-[#e3e1ee]"}`}>
        <span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-[2px]"}`} />
      </button>
    </div>
  );
}
