import type { ReactNode } from "react";
import { BlerpBlock } from "./blocks/Blerp";
import { CodeBlock } from "./blocks/Code";
import { CountdownBlock } from "./blocks/Countdown";
import { FaqBlock } from "./blocks/Faq";
import { LinkBlock } from "./blocks/Link";
import { LinksBlock } from "./blocks/Links";
import { ListBlock } from "./blocks/List";
import type { BlockContext } from "./blocks/parts";
import { ScheduleBlock } from "./blocks/Schedule";
import { SpotifyBlock } from "./blocks/Spotify";
import { TeamBlock } from "./blocks/Team";
import { TextBlock } from "./blocks/Text";
import type { Block } from "./schema";

/** A block with nothing in it yet. Viewers do not see it; the dashboard does, so it can be filled. */
export function isEmpty(block: Block): boolean {
  switch (block.type) {
    case "text":
      return !block.title && !block.text;
    case "links":
    case "list":
    case "schedule":
      return block.rows.length === 0;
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
  }
}
