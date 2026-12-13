import type { ClusterRegion } from "../types/analytics";

export type NeonPaletteId = "cyber" | "grafana" | "synth" | "matrix";

export interface TelemetryPalette {
  id: NeonPaletteId;
  label: string;
  ingested: string;
  processed: string;
  barStart: string;
  barEnd: string;
  slaLine: string;
  kpiAccent: string;
  brokers: Record<ClusterRegion, string>;
  swatches: [string, string, string, string];
}

export const TELEMETRY_PALETTES: Record<NeonPaletteId, TelemetryPalette> = {
  cyber: {
    id: "cyber",
    label: "Cyber Cyan",
    ingested: "#00f0ff",
    processed: "#00ff9d",
    barStart: "#0088ff",
    barEnd: "#00f0ff",
    slaLine: "#ff3b5c",
    kpiAccent: "#00f0ff",
    brokers: {
      "us-east": "#00f0ff",
      "eu-central": "#00ff9d",
      "ap-south": "#ffb800",
      "us-west": "#bf5af2",
    },
    swatches: ["#00f0ff", "#00ff9d", "#ffb800", "#bf5af2"],
  },
  grafana: {
    id: "grafana",
    label: "Grafana Neon",
    ingested: "#5794f2",
    processed: "#73bf69",
    barStart: "#3274d9",
    barEnd: "#73bf69",
    slaLine: "#f2495c",
    kpiAccent: "#73bf69",
    brokers: {
      "us-east": "#5794f2",
      "eu-central": "#73bf69",
      "ap-south": "#ff9830",
      "us-west": "#b877d9",
    },
    swatches: ["#5794f2", "#73bf69", "#ff9830", "#b877d9"],
  },
  synth: {
    id: "synth",
    label: "Plasma Magenta",
    ingested: "#ff2e97",
    processed: "#00e5ff",
    barStart: "#9d4edd",
    barEnd: "#ff2e97",
    slaLine: "#ff4d6d",
    kpiAccent: "#ff2e97",
    brokers: {
      "us-east": "#ff2e97",
      "eu-central": "#00e5ff",
      "ap-south": "#a3ff12",
      "us-west": "#c77dff",
    },
    swatches: ["#ff2e97", "#00e5ff", "#a3ff12", "#c77dff"],
  },
  matrix: {
    id: "matrix",
    label: "Phosphor Green",
    ingested: "#00ff66",
    processed: "#00d4ff",
    barStart: "#059669",
    barEnd: "#00ff66",
    slaLine: "#ffaa00",
    kpiAccent: "#00ff66",
    brokers: {
      "us-east": "#00ff66",
      "eu-central": "#00d4ff",
      "ap-south": "#c8ff00",
      "us-west": "#38f9d7",
    },
    swatches: ["#00ff66", "#00d4ff", "#c8ff00", "#38f9d7"],
  },
};

export const TELEMETRY_PALETTE_LIST: TelemetryPalette[] = [
  TELEMETRY_PALETTES.cyber,
  TELEMETRY_PALETTES.grafana,
  TELEMETRY_PALETTES.synth,
  TELEMETRY_PALETTES.matrix,
];
