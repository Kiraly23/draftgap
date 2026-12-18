import { createSignal, Show } from "solid-js";
import { Switch } from "../common/Switch";
import { Button } from "../common/Button";
import { ButtonGroup } from "../common/ButtonGroup";
import {
    displayNameByTieBreak,
    TieBreak,
} from "@draftgap/core/src/models/user/Config";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import {
    getChampionMastery,
    getCurrentSummoner,
    getMatchHistory,
} from "../../api/lcu-api";
import {
    aggregatePersonalGames,
    describePersonalStats,
    PersonalGame,
    RANKED_QUEUE_IDS,
    roleFromLcuTimeline,
} from "../../utils/personalStats";

export function PersonalStatsSettings() {
    const { isDesktop } = useMedia();
    const {
        config,
        setConfig,
        personalStats,
        setPersonalStats,
        championMastery,
        setChampionMastery,
    } = useUser();

    const [syncing, setSyncing] = createSignal(false);
    const [syncError, setSyncError] = createSignal<string>();

    const masteryCount = () => Object.keys(championMastery()).length;

    const tieBreakOptions = (
        Object.keys(displayNameByTieBreak) as TieBreak[]
    ).map((value) => ({ value, label: displayNameByTieBreak[value] }));

    const priorOptions = [
        { value: 10, label: "10 games" },
        { value: 30, label: "30 games" },
        { value: 100, label: "100 games" },
    ];

    async function syncFromClient() {
        setSyncing(true);
        setSyncError(undefined);
        try {
            // Mastery is the useful half when you have few games spread across
            // many champions, so it is stored even if the history is unusable.
            const mastery = await getChampionMastery();
            if (mastery?.length) {
                setChampionMastery(
                    Object.fromEntries(
                        mastery
                            .filter((m) => m.championId && m.championPoints)
                            .map((m) => [
                                String(m.championId),
                                m.championPoints!,
                            ]),
                    ),
                );
            }

            const summoner = await getCurrentSummoner();
            const history = await getMatchHistory();
            const rawGames = history?.games?.games ?? [];

            if (rawGames.length === 0) {
                setSyncError(
                    "No games returned — is the League client running and logged in?",
                );
                return;
            }

            const games: PersonalGame[] = [];
            for (const game of rawGames) {
                if (!RANKED_QUEUE_IDS.includes(game.queueId ?? -1)) continue;

                const participants = game.participants ?? [];
                // This endpoint usually returns only your own participant; when
                // it returns the full lobby, find yourself through the puuid.
                const me =
                    participants.length === 1
                        ? participants[0]
                        : participants.find((p) => {
                              const identity = game.participantIdentities?.find(
                                  (i) => i.participantId === p.participantId,
                              );
                              return (
                                  identity?.player?.puuid === summoner?.puuid
                              );
                          });

                if (!me?.championId || me.stats?.win === undefined) continue;

                games.push({
                    championKey: String(me.championId),
                    role: roleFromLcuTimeline(
                        me.timeline?.lane,
                        me.timeline?.role,
                    ),
                    win: me.stats.win,
                });
            }

            if (games.length === 0) {
                setSyncError(
                    `No ranked games found in the ${rawGames.length} games the client returned.`,
                );
                return;
            }

            setPersonalStats(aggregatePersonalGames(games));
        } catch (err) {
            setSyncError(String(err));
        } finally {
            setSyncing(false);
        }
    }

    return (
        <div>
            <h3 class="text-[16px] font-semibold">Your results</h3>

            <div class="flex space-x-8 items-center justify-between mt-2">
                <div class="flex flex-col gap-1 w-full">
                    <span class="text-[13px] font-medium">Break ties by</span>
                    <p class="text-neutral-500 font-body mb-1 text-[13px]">
                        Tied picks cost the same, so the margin can be spent
                        elsewhere: on the estimate resting on the most data, on
                        the champion you know best, or on the one you have
                        played least — learning it costs nothing here. Uses
                        mastery, which stays meaningful with few games.
                    </p>
                    <ButtonGroup
                        options={tieBreakOptions}
                        selected={config.tieBreak}
                        size="sm"
                        onChange={(value: TieBreak) =>
                            setConfig({ tieBreak: value })
                        }
                    />
                </div>
            </div>

            <Show when={config.tieBreak !== "solid"}>
                <p class="text-neutral-400 font-body mt-2 text-[13px]">
                    {masteryCount() === 0
                        ? "No mastery synced yet — sync below, otherwise ties fall back to the most solid estimate"
                        : `Mastery for ${masteryCount()} champions`}
                </p>
            </Show>

            <div class="flex space-x-8 items-center justify-between mt-4">
                <div>
                    <span class="text-[13px] font-medium">
                        Weight by your own record
                    </span>
                    <p class="text-neutral-500 font-body text-[13px]">
                        Compares your winrate on a champion to your own overall
                        winrate, so suggestions answer "how do I do on this"
                        rather than "how does the average player do".
                    </p>
                </div>
                <Switch
                    checked={config.usePersonalStats}
                    onChange={() =>
                        setConfig({
                            usePersonalStats: !config.usePersonalStats,
                        })
                    }
                />
            </div>

            <Show when={config.usePersonalStats}>
                <div class="flex flex-col gap-1 mt-3">
                    <span class="block text-[13px] font-medium">
                        Games before your record counts
                    </span>
                    <p class="text-neutral-500 font-body mb-1 text-[13px]">
                        Lower trusts a handful of games sooner, at the risk of
                        reading noise as skill.
                    </p>
                    <ButtonGroup
                        options={priorOptions}
                        selected={config.personalStatsPriorGames}
                        size="sm"
                        onChange={(value: number) =>
                            setConfig({ personalStatsPriorGames: value })
                        }
                    />
                </div>

                <p class="text-neutral-400 font-body mt-3 text-[13px]">
                    {describePersonalStats(personalStats())}
                </p>

                <div class="flex gap-2 mt-2">
                    <Show
                        when={isDesktop}
                        fallback={
                            <p class="text-neutral-500 font-body text-[13px]">
                                Syncing your history needs the desktop app and a
                                running League client.
                            </p>
                        }
                    >
                        <Button disabled={syncing()} onClick={syncFromClient}>
                            {syncing() ? "Syncing..." : "Sync from client"}
                        </Button>
                    </Show>
                    <Show when={personalStats().overall.games > 0}>
                        <Button
                            variant="secondary"
                            onClick={() =>
                                setPersonalStats({
                                    overall: { games: 0, wins: 0 },
                                    byChampionRole: {},
                                })
                            }
                        >
                            Clear
                        </Button>
                    </Show>
                </div>

                <Show when={syncError()}>
                    <p class="text-red-400 font-body mt-2 text-[13px]">
                        {syncError()}
                    </p>
                </Show>
            </Show>
        </div>
    );
}
