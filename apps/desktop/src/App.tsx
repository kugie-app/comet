import { Toaster, TooltipProvider } from "@comet/ui";
import { useEffect, useState } from "react";
import { Onboarding } from "./app/onboarding/Onboarding";
import { Shell } from "./app/Shell";
import { call, inTauri } from "./lib/ipc";
import { Kit } from "./kit/Kit";

function useHash() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

/**
 * First launch, or no client or account yet: onboarding. Once someone has finished it, it never
 * comes back on its own, even with every account disconnected; they add accounts from Settings.
 */
function useNeedsOnboarding() {
  const [needs, setNeeds] = useState<boolean | null>(null);
  useEffect(() => {
    // Fixture mode: ?onboard=<step> shows onboarding whatever the mailbox holds.
    if (!inTauri && new URLSearchParams(window.location.search).has("onboard")) return setNeeds(true);
    Promise.all([call("oauth_client_status"), call("accounts_list"), call("setting_get", { key: "onboarding.done" })]).then(
      ([client, accounts, done]) => setNeeds(done !== "true" && (!client.configured || accounts.length === 0)),
      () => setNeeds(false),
    );
  }, []);
  return [needs, setNeeds] as const;
}

export default function App() {
  const hash = useHash();
  const [onboarding, setOnboarding] = useNeedsOnboarding();
  return (
    <TooltipProvider>
      {hash === "#/kit" ? (
        <Kit />
      ) : onboarding === null ? null : onboarding ? (
        <Onboarding onDone={() => setOnboarding(false)} />
      ) : (
        <Shell />
      )}
      <Toaster />
    </TooltipProvider>
  );
}
