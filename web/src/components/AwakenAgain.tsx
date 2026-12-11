// "Awaken again": the same ceremony for a bot that already lives. Like /awaken run again (arra-oracle-skills
// --reawaken / soul-sync): it reads who it is, asks what changed, appends a dated Growth section to its soul
// (nothing rewritten), writes a uniquely named growth record, and rebuilds its brain. Can be done many times.
import { lazy, Suspense } from "react";
import { AwakenButton } from "./AwakenButton";
import { type AwakenBot, useAwakening } from "../lib/awakening";
import { go } from "../lib/lib";
import { t } from "../lib/i18n";

const AwakenScene = lazy(() => import("./Awaken").then((m) => ({ default: m.AwakenScene })));

export function AwakenAgain({ bot, folderName, fallback }: { bot: AwakenBot; folderName: string; fallback: string }) {
  const aw = useAwakening();
  const busy = Boolean(aw.scene && !aw.scene.done);
  return (
    <>
      <AwakenButton label={t("Awaken again")} disabled={busy} onClick={() => void aw.run(bot, "again", fallback)} />
      {aw.scene && (
        <Suspense fallback={<div className="fixed inset-0 z-[100] bg-[#05040a]" />}>
          <AwakenScene
            name={bot.name}
            title={bot.title}
            folder={folderName}
            canFinish={Boolean(aw.scene.done)}
            log={aw.log}
            awake={aw.awake}
            progress={aw.progress}
            ask={aw.ask ?? undefined}
            onFinish={() => aw.scene?.done && (aw.setScene(null), go(aw.scene.done.href))}
            onSkip={() => (aw.scene?.done ? (aw.setScene(null), go(aw.scene.done.href)) : aw.setScene(null))}
          />
        </Suspense>
      )}
    </>
  );
}
