import type { ComponentType } from "react";

/** An icon component, from lucide-react or from Animate UI (src/components/animate-ui): both take a className and a size. */
export type IconType = ComponentType<{ className?: string; size?: number }>;
