/** Build id shown in Settings (git commit and date), set in vite.config.ts. */
declare const __APP_VERSION__: string;

/** Audio Session API: Safari only, and not in TypeScript's types yet. */
interface Navigator {
  readonly audioSession?: { type: string };
}
