import { Toaster, TooltipProvider } from "@comet/ui";
import { useEffect, useState } from "react";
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

export default function App() {
  const hash = useHash();
  return (
    <TooltipProvider>
      {hash === "#/kit" ? (
        <Kit />
      ) : (
        <main className="flex h-full items-center justify-center">
          <h1 className="text-title font-medium text-ink">Comet</h1>
        </main>
      )}
      <Toaster />
    </TooltipProvider>
  );
}
