import { Router } from "wouter";
import { useChannelIdentity } from "@/features/channel/useChannelIdentity";
import { useHashLocation } from "wouter/use-hash-location";
import { SettingsDialog } from "@/features/settings/SettingsDialog";
import { usePartnersSync } from "@/features/partners/partners";
import { useSideKickBadgesSync } from "@/features/badges/sidekickBadges";
import { useSupportersSync } from "@/features/supporters/supporters";
import { ChatPanel } from "./ChatPanel";
import { SongBar } from "./SongBar";

/** The whole of the popped-out chat window: one channel's chat filling it, and the settings its gear opens. */
export function ChatPopoutWindow({ slug }: { slug: string }) {
  usePartnersSync();
  useSideKickBadgesSync();
  useSupportersSync();
  const identity = useChannelIdentity(slug);
  return (
    <Router hook={useHashLocation}>
      <div className="flex h-full flex-col bg-ink">
        <div className="min-h-0 flex-1">
          <ChatPanel slug={slug} identity={identity} popout />
        </div>
        <SongBar />
      </div>
      <SettingsDialog />
    </Router>
  );
}
