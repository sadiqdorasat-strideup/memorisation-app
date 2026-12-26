// Plays a recording of Yā-Sīn 1-5 into Chromium's fake microphone. Needs `npm run assets` and `npm run build` first.
//   CLIP=<16 kHz mono wav> npm run test:e2e
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 180_000,
  use: {
    ...devices["iPhone 15"], browserName: "chromium",
    baseURL: "http://localhost:4317",
    permissions: ["microphone"],
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${process.env.CLIP}%noloop`,
      ],
    },
  },
  webServer: { command: "npx vite preview --strictPort --port 4317", url: "http://localhost:4317/" },
});
