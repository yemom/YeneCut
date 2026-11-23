import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import App from "./App";

describe("YeneCut AI plugin panel", () => {
  it("renders dashboard and navigation", () => {
    render(<App />);
    expect(screen.getByText("YeneCut AI")).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
  });

  it("switches to silence tab", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Silence"));
    expect(screen.getByText("Silence Cut")).toBeInTheDocument();
  });

  it("switches to captions tab", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Captions"));
    expect(screen.getByText("Auto Captions")).toBeInTheDocument();
  });

  it("switches to fonts tab and displays font studio", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Fonts"));
    expect(screen.getByText("Ethiopian Font Studio")).toBeInTheDocument();
  });

  it("switches to presets tab", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Presets"));
    expect(screen.getByText("Subtitle Presets")).toBeInTheDocument();
  });

  it("switches to settings tab and displays engine connection", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Settings"));
    expect(screen.getByText(/Settings & Engine/)).toBeInTheDocument();
    expect(screen.getByText(/Engine Token/)).toBeInTheDocument();
  });

  it("disables apply cut button when no regions are detected", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Silence"));
    const applyBtn = screen.getByText("Apply Selected Cuts");
    expect(applyBtn).toBeDisabled();
  });

  it("shows welcome onboarding when no project is open", () => {
    render(<App />);
    expect(screen.getByText(/Welcome to YeneCut AI/)).toBeInTheDocument();
  });
});
