import { Toaster, TooltipProvider } from "@comet/ui";
import { useEffect, useState } from "react";
import { Shell } from "./app/Shell";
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
        <Shell />
      )}
      <Toaster />
    </TooltipProvider>
  );
}
