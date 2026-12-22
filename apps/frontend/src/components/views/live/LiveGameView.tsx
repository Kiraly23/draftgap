import { createMemo, For, JSXElement, Show } from "solid-js";
import { Role, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    LiveGame,
    LineUp,
    LivePlayer,
    damageShares,
    laneMatchups,
    lineUp,
    positionOf,
} from "@draftgap/core/src/live/live-game";
import {
    NuzlockeGame,
    NuzlockeRun,
    NuzlockeState,
    nuzlockeStake,
} from "@draftgap/core/src/nuzlocke/nuzlocke";
import { useLolClient } from "../../../contexts/LolClientContext";
import { useDraftAnalysis } from "../../../contexts/DraftAnalysisContext";
import { lanesForJungler } from "@draftgap/core/src/draft/game-plan";
import { LANE_NAME, LEAN_ADVICE } from "../analysis/GamePlan";
import { WinConditions } from "../analysis/WinConditions";
import { useDataset } from "../../../contexts/DatasetContext";
import { useNuzlocke } from "../../../contexts/NuzlockeContext";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import {
    BotLanePlanAdvice,
    FocusBlock,
    Muted,
    useChampionName,
} from "../focus/FocusGameSection";
import { plural } from "../nuzlocke/RunPanel";
import { cn } from "../../../utils/style";

const QUEUE_NAMES: Record<number, string> = {
    400: "Normale draft",
    420: "Classée solo/duo",
    430: "Normale aveugle",
    440: "Classée flexible",
    450: "ARAM",
    480: "Swiftplay",
    490: "Partie rapide",
};

/** Matchups measured on fewer games say nothing. */
const MIN_MATCHUP_GAMES = 100;

const percent = (share: number) =>
    `${(share * 100).toLocaleString("fr-FR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    })} %`;
/** A CSS width: always with a dot. */
const width = (share: number) => `${(share * 100).toFixed(2)}%`;
const count = (n: number) => n.toLocaleString("fr-FR");

export default function LiveGameView() {
    const { liveGame } = useLolClient();

    return (
        <Show
            when={liveGame()}
            fallback={
                <div class="max-w-2xl flex flex-col gap-2 font-body">
                    <h2 class="text-[15px] font-semibold">En partie</h2>
                    <Muted>
                        Aucune partie en cours. Cet onglet s'ouvre tout seul au
                        chargement d'une partie.
                    </Muted>
                    <Muted>
                        Une partie qui vient de finir compte pour la Nuzlocke
                        dès le retour au menu du client.
                    </Muted>
                </div>
            }
        >
            {(game) => <LiveGamePanel game={game()} />}
        </Show>
    );
}

function LiveGamePanel(props: { game: LiveGame }) {
    const { dataset, dataset30Days } = useDataset();
    const name = useChampionName();

    // Matchups need the larger sample
    const data = () => dataset30Days() ?? dataset()!;
    const allies = createMemo(() => lineUp(data(), props.game.allies));
    const enemies = createMemo(() => lineUp(data(), props.game.enemies));
    const me = () => props.game.me.championKey;
    const myRole = () => positionOf(allies(), me());

    const matchups = createMemo(() => {
        const role = myRole();
        return role === undefined
            ? []
            : laneMatchups(data(), me(), role, enemies());
    });
    const usual = () => {
        const role = myRole();
        if (role === undefined) return undefined;
        const stats = data().championData[me()]?.statsByRole[role];
        return stats && stats.games >= MIN_MATCHUP_GAMES ? stats : undefined;
    };
    const damage = () => damageShares(data(), enemies().comp);
    const { draftAnalysisConfig } = useDraftAnalysis();
    // For the jungler: the lanes to play around, by their matchups
    const lanes = createMemo(() =>
        myRole() === Role.Jungle
            ? lanesForJungler(
                  data(),
                  allies().comp,
                  enemies().comp,
                  draftAnalysisConfig(),
              )
            : [],
    );

    return (
        <div class="max-w-3xl flex flex-col gap-8 font-body">
            <header class="flex items-center gap-4">
                <ChampionIcon championKey={me()} size={56} />
                <div>
                    <h2 class="text-[15px] font-semibold">
                        En partie
                        <span class="text-neutral-500 ml-3 text-[13px]">
                            {QUEUE_NAMES[props.game.queueId ?? 0] ?? "Partie"}
                        </span>
                    </h2>
                    <p class="text-neutral-300">
                        Tu joues {name(me())}
                        <Show when={myRole() !== undefined}>
                            {" "}
                            en {displayNameByRole[myRole()!]}
                            <Show when={allies().guessed.has(myRole()!)}>
                                <span class="text-neutral-500"> (déduit)</span>
                            </Show>
                        </Show>
                    </p>
                </div>
            </header>

            <WinConditions ally={allies().comp} enemy={enemies().comp} />

            <FocusBlock title="Ta lane">
                <Show
                    when={matchups().length}
                    fallback={
                        <Muted>
                            Pas de position dans ce mode : pas de lane à
                            afficher.
                        </Muted>
                    }
                >
                    <div class="flex flex-col gap-2">
                        <For each={matchups()}>
                            {(m) => (
                                <div class="flex items-center gap-3">
                                    <span class="text-neutral-500 w-6">vs</span>
                                    <ChampionIcon
                                        championKey={m.championKey}
                                        size={36}
                                    />
                                    <span class="w-36 truncate">
                                        {name(m.championKey)}
                                    </span>
                                    <RoleTag
                                        role={m.role}
                                        guessed={m.guessed}
                                    />
                                    <Show
                                        when={m.games >= MIN_MATCHUP_GAMES}
                                        fallback={
                                            <span class="text-neutral-500">
                                                trop peu de parties pour juger
                                            </span>
                                        }
                                    >
                                        <span
                                            class={cn("font-semibold", {
                                                "text-green-400":
                                                    m.wins / m.games >= 0.52,
                                                "text-red-400":
                                                    m.wins / m.games <= 0.48,
                                            })}
                                        >
                                            {percent(m.wins / m.games)}
                                        </span>
                                        <span class="text-neutral-500 text-[13px]">
                                            sur {count(m.games)} parties
                                        </span>
                                    </Show>
                                </div>
                            )}
                        </For>
                    </div>
                    <Show when={usual()}>
                        {(stats) => (
                            <p class="text-neutral-400 text-[13px]">
                                {name(me())} en {displayNameByRole[myRole()!]}{" "}
                                gagne {percent(stats().wins / stats().games)} de
                                ses parties en général. Ce sont des parties
                                gagnées, pas des lanes : une lane difficile peut
                                quand même se gagner. 30 derniers jours.
                            </p>
                        )}
                    </Show>
                </Show>
            </FocusBlock>

            <Show when={lanes().length > 0}>
                <FocusBlock title="Où jouer">
                    <For each={lanes()}>
                        {(l) => (
                            <p class="text-[13px] text-neutral-200">
                                <strong>{LANE_NAME[l.lane]}</strong>{" "}
                                <span
                                    classList={{
                                        "text-winrate-good":
                                            l.lean === "winning",
                                        "text-winrate-shiggo":
                                            l.lean === "losing",
                                    }}
                                >
                                    {l.points >= 0 ? "+" : "−"}
                                    {Math.abs(l.points)
                                        .toFixed(1)
                                        .replace(".", ",")}{" "}
                                    pt
                                </span>{" "}
                                : {LEAN_ADVICE[l.lean]}
                            </p>
                        )}
                    </For>
                </FocusBlock>
            </Show>

            <Show when={myRole() === Role.Bottom}>
                <BotLanePlanAdvice
                    you={me()}
                    enemy={enemies().comp.get(Role.Bottom)}
                    partner={allies().comp.get(Role.Support)}
                    enemySupport={enemies().comp.get(Role.Support)}
                />
            </Show>

            <FocusBlock title="Équipe adverse">
                <TeamRow line={enemies()} />
                <Show when={damage()}>
                    {(d) => (
                        <div class="flex flex-col gap-1">
                            <div class="flex h-2 w-full max-w-md overflow-hidden rounded">
                                <div
                                    class="bg-orange-500"
                                    style={{ width: width(d().physical) }}
                                />
                                <div
                                    class="bg-sky-500"
                                    style={{ width: width(d().magic) }}
                                />
                                <div
                                    class="bg-neutral-300"
                                    style={{ width: width(d().true) }}
                                />
                            </div>
                            <p class="text-neutral-300">
                                {Math.round(d().physical * 100)} % physiques ·{" "}
                                {Math.round(d().magic * 100)} % magiques ·{" "}
                                {Math.round(d().true * 100)} % bruts
                                <span class="text-neutral-500">
                                    {" — "}
                                    {d().physical >= 0.65
                                        ? "surtout physique."
                                        : d().magic >= 0.65
                                          ? "surtout magique."
                                          : "dégâts mixtes."}
                                </span>
                            </p>
                        </div>
                    )}
                </Show>
            </FocusBlock>

            <NuzlockeStakes
                game={props.game}
                allies={allies()}
                enemies={enemies()}
            />
        </div>
    );
}

function RoleTag(props: { role: Role; guessed: boolean }) {
    return (
        <span
            class="flex items-center gap-1 w-24"
            title={
                props.guessed
                    ? `${displayNameByRole[props.role]}, déduit des champions`
                    : displayNameByRole[props.role]
            }
        >
            <RoleIcon
                role={props.role}
                class={cn("h-5", { "opacity-40": props.guessed })}
            />
            <Show when={props.guessed}>
                <span class="text-neutral-500 text-[12px]">prévu</span>
            </Show>
        </span>
    );
}

function TeamRow(props: { line: LineUp }) {
    const name = useChampionName();
    const players = () =>
        [...props.line.comp.entries()].sort(([a], [b]) => a - b);

    return (
        <div class="flex flex-wrap gap-4">
            <For each={players()}>
                {([role, key]) => (
                    <div class="flex flex-col items-center gap-1 w-20">
                        <ChampionIcon championKey={key} size={44} />
                        <span class="truncate w-full text-center text-[12px]">
                            {name(key)}
                        </span>
                        <RoleIcon
                            role={role}
                            class={cn("h-4", {
                                "opacity-40": props.line.guessed.has(role),
                            })}
                        />
                    </div>
                )}
            </For>
        </div>
    );
}

/** What the game puts at stake for your run and your premades' runs. */
function NuzlockeStakes(props: {
    game: LiveGame;
    allies: LineUp;
    enemies: LineUp;
}) {
    const nuzlocke = useNuzlocke();

    const premades = () =>
        props.game.allies.filter(
            (p) =>
                p.puuid &&
                p.puuid !== props.game.me.puuid &&
                nuzlocke.followed()[p.puuid] &&
                nuzlocke.followedStates()[p.puuid],
        );

    return (
        <Show when={nuzlocke.run() || premades().length}>
            <FocusBlock title="Nuzlocke">
                <div class="flex flex-col gap-4">
                    <Show when={nuzlocke.run() && nuzlocke.state()}>
                        <StakeBlock
                            label="Ma run"
                            run={nuzlocke.run()!}
                            state={nuzlocke.state()!}
                            player={props.game.me}
                            {...props}
                        />
                    </Show>
                    <For each={premades()}>
                        {(p) => (
                            <StakeBlock
                                label={nuzlocke.followed()[p.puuid!].owner.name}
                                run={nuzlocke.followed()[p.puuid!].run}
                                state={nuzlocke.followedStates()[p.puuid!]}
                                player={p}
                                {...props}
                            />
                        )}
                    </For>
                </div>
            </FocusBlock>
        </Show>
    );
}

function StakeBlock(props: {
    label: string;
    run: NuzlockeRun;
    state: NuzlockeState;
    player: LivePlayer;
    game: LiveGame;
    allies: LineUp;
    enemies: LineUp;
}) {
    const nuzlocke = useNuzlocke();
    const name = useChampionName();
    const hardcore = () => props.run.mode === "hardcore";
    const role = () => positionOf(props.allies, props.player.championKey);

    const stake = createMemo(() => {
        const game: NuzlockeGame = {
            gameId: props.game.gameId,
            playedAt: Date.now(),
            championKey: props.player.championKey,
            win: false,
            role: role(),
            enemies: Object.fromEntries(props.enemies.comp),
            enemyTeam: props.game.enemies.map((p) => p.championKey),
            pentaKill: false,
        };
        return nuzlockeStake(props.run, props.state, game, nuzlocke.canPlay());
    });

    type Stake = Extract<ReturnType<typeof nuzlockeStake>, { kind: "stake" }>;
    const atStake = () => {
        const s = stake();
        return s?.kind === "stake" ? (s as Stake) : undefined;
    };
    const offrole = () => {
        const s = stake();
        return s?.kind === "outside" && s.reason === "offrole";
    };

    const nickname = (key: string, championKey: string) =>
        props.run.nicknames[key] ?? name(championKey);
    const last = () =>
        props.state.box.length === 1 &&
        props.state.revives === 0 &&
        props.state.freeCaptures === 0;

    return (
        <div class="flex flex-col gap-1">
            <span class="text-neutral-400 text-[13px]">{props.label}</span>
            <Show when={stake()} fallback={<Muted>Run terminée : wipe.</Muted>}>
                <Show
                    when={atStake()}
                    fallback={
                        <Line tone="muted">
                            {name(props.player.championKey)} n'est pas dans la
                            box
                            {offrole() && role() !== undefined
                                ? ` en ${displayNameByRole[role()!]}`
                                : ""}{" "}
                            : cette partie ne comptera pas.
                        </Line>
                    }
                >
                    {(s) => (
                        <>
                            <Line tone="loss">
                                Défaite :{" "}
                                {nickname(s().place.key, s().place.championKey)}{" "}
                                meurt.
                                {last()
                                    ? " Dernier champion de la box : wipe."
                                    : props.state.revives > 0
                                      ? ` ${plural(props.state.revives, "rappel")} en réserve.`
                                      : ""}
                            </Line>
                            <Line tone="win">
                                Victoire :{" "}
                                <Capture
                                    stake={s()}
                                    hardcore={hardcore()}
                                    role={role()}
                                    enemies={props.enemies}
                                />
                                {s().arena ? " Et une arène : +1 rappel." : ""}
                            </Line>
                        </>
                    )}
                </Show>
            </Show>
        </div>
    );
}

function Capture(props: {
    stake: Extract<ReturnType<typeof nuzlockeStake>, { kind: "stake" }>;
    hardcore: boolean;
    role?: Role;
    enemies: LineUp;
}) {
    const name = useChampionName();

    const guessed = () => {
        const capture = props.stake.capture;
        if (!capture || props.hardcore) return false;
        const at = positionOf(props.enemies, capture.championKey);
        return at !== undefined && props.enemies.guessed.has(at);
    };

    return (
        <Show
            when={props.stake.capture}
            fallback={
                <>
                    {props.stake.missed === "dupe"
                        ? props.hardcore
                            ? "rien à capturer, les 5 adversaires sont déjà dans la box ou morts."
                            : "rien à capturer, les adversaires de lane sont déjà dans la box ou morts."
                        : props.stake.missed === "offrole"
                          ? `rien à capturer, l'adversaire de lane ne se joue pas en ${props.role !== undefined ? displayNameByRole[props.role] : "ce rôle"}.`
                          : "capture impossible à prévoir, les positions adverses ne sont pas connues."}
                </>
            }
        >
            {(capture) => (
                <>
                    capture de <strong>{name(capture().championKey)}</strong>
                    <Show when={capture().role !== undefined}>
                        {" "}
                        en {displayNameByRole[capture().role!]}
                    </Show>
                    {props.hardcore
                        ? " (rencontre tirée pour cette partie)."
                        : guessed()
                          ? ", si les positions prévues sont les bonnes."
                          : "."}
                </>
            )}
        </Show>
    );
}

function Line(props: { tone: "win" | "loss" | "muted"; children: JSXElement }) {
    return (
        <p
            class={cn({
                "text-neutral-300": props.tone !== "muted",
                "text-neutral-500": props.tone === "muted",
            })}
        >
            <span
                class={cn("inline-block w-2 h-2 rounded-full mr-2", {
                    "bg-green-500": props.tone === "win",
                    "bg-red-500": props.tone === "loss",
                    "bg-neutral-600": props.tone === "muted",
                })}
            />
            {props.children}
        </p>
    );
}
