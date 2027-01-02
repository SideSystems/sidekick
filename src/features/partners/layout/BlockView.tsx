import type { ReactNode } from "react";
import { BlerpBlock } from "./blocks/Blerp";
import { CardBlock } from "./blocks/Card";
import { CodeBlock } from "./blocks/Code";
import { CountdownBlock } from "./blocks/Countdown";
import { EmotesBlock } from "./blocks/Emotes";
import { FaqBlock } from "./blocks/Faq";
import { FriendsBlock } from "./blocks/Friends";
import { GameBlock } from "./blocks/Game";
import { GoalsBlock } from "./blocks/Goals";
import { LinkBlock } from "./blocks/Link";
import { LinksBlock } from "./blocks/Links";
import { ListBlock } from "./blocks/List";
import { WhenSeen } from "./blocks/live";
import { AlignContext, type BlockContext } from "./blocks/parts";
import { ScheduleBlock } from "./blocks/Schedule";
import { SpotifyBlock } from "./blocks/Spotify";
import { SupportersBlock } from "./blocks/Supporters";
import { TeamBlock } from "./blocks/Team";
import { TextBlock } from "./blocks/Text";
import { ClipBlock, GalleryBlock, RecordingsBlock } from "./blocks/Videos";
import type { Block, BlockOf } from "./schema";

type LiveBlock = BlockOf<"game" | "goals" | "clip" | "gallery" | "recordings" | "supporters" | "friends" | "emotes">;

/** A block with nothing in it yet. Viewers do not see it; the dashboard does, so it can be filled. */
export function isEmpty(block: Block): boolean {
  switch (block.type) {
    case "text":
      return !block.title && !block.text;
    case "links":
    case "list":
    case "schedule":
    case "friends":
      return block.rows.length === 0;
    case "card":
      // `dark` stays of a picture viewers may not see yet: its colour holds the place.
      return !block.title && !block.titleIcon && !block.text && !block.picture && block.dark === undefined;
    case "faq":
      return !block.rows.some((row) => row.q);
    case "team":
      return !block.rows.some((row) => row.name.trim());
    default:
      return false;
  }
}

export function BlockView({ block, ctx }: { block: Block; ctx: BlockContext }): ReactNode {
  if (ctx.interactive && isEmpty(block)) return null;
  return <AlignContext value={block.align}>{drawn(block, ctx)}</AlignContext>;
}

function drawn(block: Block, ctx: BlockContext): ReactNode {
  switch (block.type) {
    case "spotify":
      return <SpotifyBlock block={block} ctx={ctx} />;
    case "discord":
    case "link":
      return <LinkBlock block={block} ctx={ctx} />;
    case "blerp":
      return <BlerpBlock block={block} ctx={ctx} />;
    case "schedule":
      return <ScheduleBlock block={block} live={ctx.live} />;
    case "countdown":
      return <CountdownBlock block={block} />;
    case "links":
      return <LinksBlock block={block} ctx={ctx} />;
    case "list":
      return <ListBlock block={block} />;
    case "text":
      return <TextBlock block={block} />;
    case "code":
      return <CodeBlock block={block} ctx={ctx} />;
    case "faq":
      return <FaqBlock block={block} interactive={ctx.interactive} />;
    case "team":
      return <TeamBlock block={block} />;
    case "card":
      return <CardBlock block={block} ctx={ctx} />;
    default:
      return <WhenSeen>{liveBlock(block, ctx)}</WhenSeen>;
  }
}

/** The ones with data from Kick. */
function liveBlock(block: LiveBlock, ctx: BlockContext): ReactNode {
  switch (block.type) {
    case "game":
      return <GameBlock block={block} ctx={ctx} />;
    case "goals":
      return <GoalsBlock block={block} ctx={ctx} />;
    case "clip":
      return <ClipBlock block={block} ctx={ctx} />;
    case "gallery":
      return <GalleryBlock block={block} ctx={ctx} />;
    case "recordings":
      return <RecordingsBlock block={block} ctx={ctx} />;
    case "supporters":
      return <SupportersBlock block={block} ctx={ctx} />;
    case "friends":
      return <FriendsBlock block={block} ctx={ctx} />;
    case "emotes":
      return <EmotesBlock block={block} ctx={ctx} />;
  }
}
