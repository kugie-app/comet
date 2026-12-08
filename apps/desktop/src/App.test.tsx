import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  afterEach(() => {
    window.location.hash = "";
  });

  it("opens on the inbox", async () => {
    render(<App />);
    expect(await screen.findByText("Daniel Okafor")).toBeInTheDocument();
  });

  it("renders the component kit at #/kit", () => {
    window.location.hash = "#/kit";
    render(<App />);
    expect(screen.getByRole("heading", { name: "Comet components" })).toBeInTheDocument();
  });
});
