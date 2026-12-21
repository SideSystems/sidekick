import { invoke } from "@tauri-apps/api/core";
import { toKickError } from "@/kick/errors";

/** Typed wrapper around `invoke` that always rejects with a `KickError`. */
export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toKickError(error);
  }
}
