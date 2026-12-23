import {
    CellContext,
    ColumnDef,
    createSolidTable,
    getCoreRowModel,
    getSortedRowModel,
    SortingState,
} from "@tanstack/solid-table";
import { useDraft } from "../../contexts/DraftContext";
import { displayNameByRole, Role } from "@draftgap/core/src/models/Role";
import { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { useDraftRecords } from "../../contexts/DraftRecordsContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { rankedChoices } from "@draftgap/core/src/draft/choices";
import { ChoiceComparison, ExpressChoices } from "./DraftChoices";
import { createComparison, type DraftMode } from "../../hooks/createComparison";
import { playable, recommend } from "@draftgap/core/src/draft/recommendation";
import { adviseMe } from "@draftgap/core/src/draft/advice";
import { usePersonal } from "../../contexts/PersonalContext";
import { AdviceModePicker, AdviceNotice, AdviceWhy } from "./AdviceMode";
import { TieBreak } from "@draftgap/core/src/models/user/Config";
import { Table } from "../common/Table";
import ChampionCell from "../common/ChampionCell";
import { DuoPairHint } from "./DuoPairHint";
import { BanSuggestions } from "./BanSuggestions";
import { PickOrderHint } from "./PickOrderHint";
import { RoleCell } from "../common/RoleCell";
import {
    batch,
    createEffect,
    createMemo,
    createSignal,
    Match,
    For,
    onCleanup,
    onMount,
    Show,
    Switch,
} from "solid-js";
import { cn } from "../../utils/style";
import { Icon } from "solid-heroicons";
import { star } from "solid-heroicons/solid";
import { star as starOutline } from "solid-heroicons/outline";
import { RatingText } from "../common/RatingText";
import { createMustSelectToast } from "../../utils/toast";
import { useUser } from "../../contexts/UserContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { informationCircle } from "solid-heroicons/solid-mini";
import { Dialog } from "../common/Dialog";
import { ChampionDraftAnalysisDialog } from "../dialogs/ChampionDraftAnalysisDialog";
import { Team } from "@draftgap/core/src/models/Team";
import { championName } from "../../utils/i18n";
import {
    ratingToWinrate,
    winrateToRating,
} from "@draftgap/core/src/rating/ratings";
import {
    suggestionReasons,
    type SuggestionReasonLine,
} from "./SuggestionReasons";
import {
    championTerm,
    explainSuggestion,
    thinnestPairingSample,
} from "@draftgap/core/src/draft/explain";
import { ratingToTier } from "@draftgap/core/src/draft/tier";
import { formatRating } from "../../utils/rating";
import { tooltip } from "../../directives/tooltip";
import { useNuzlocke } from "../../contexts/NuzlockeContext";
import { ClientState, useLolClient } from "../../contexts/LolClientContext";
// eslint-disable-next-line
tooltip;

/** Sample sizes run from a handful to hundreds of thousands, so they are
 * shortened to stay readable in a column. */
function formatGames(games: number) {
    if (games >= 1000) return `${Math.round(games / 1000)}k`;
    return String(Math.round(games));
}

const modes = [
    ["table", "Tableau"],
    ["express", "Express"],
    ["compare", "Comparer"],
] as const;

export default function DraftTable() {
    const { dataset } = useDataset();
    const {
        allyTeam,
        opponentTeam,
        selection,
        pickChampion,
        select,
        bans,
        ownedChampions,
    } = useDraft();
    const {
        search, setSearch,
        expressMode, setExpressMode,
        roleFilter,
        setRoleFilter,
        favouriteFilter,
        setFavouriteFilter,
    } = useDraftFilters();
    const { allySuggestions, theorySuggestions, opponentSuggestions, playerRole } = useDraftSuggestions();
    const personal = usePersonal();
    const {
        isFavourite, setFavourite, config, setConfig,
    } = useUser();
    const nuzlocke = useNuzlocke();
    const { clientState, champSelectSession } = useLolClient();

    /**
     * A Nuzlocke run limits a pick to the living champions of its box: yours
     * for your slot, a followed premade's for theirs.
     */
    const boxFilter = () =>
        nuzlocke.boxFilterFor(selection.team, selection.index);

    const suggestions = () =>
        selection.team === "opponent"
            ? opponentSuggestions()
            : allySuggestions();

    const ownsChampion = (championKey: string) =>
        // If we don't have owned champions, we are not logged in, so we own all champions.
        ownedChampions().size === 0 || ownedChampions().has(championKey);

    const forMe = () =>
        selection.team === "ally" &&
        (roleFilter() === undefined || roleFilter() === playerRole());
    const pool = createMemo(() => {
        let filtered = suggestions();
        if (!dataset()) {
            return filtered;
        }

        const box = boxFilter();
        // A box by role has its own roles, which a role filter left on another
        // one would empty
        const roleOutsideBox =
            box?.mode === "lane" && !box.roles.includes(roleFilter()!);
        if (roleFilter() !== undefined && !roleOutsideBox) {
            filtered = filtered.filter((s) => s.role === roleFilter());
        }

        if (box) {
            filtered = filtered.filter((s) =>
                box.alive.has(
                    box.mode === "hardcore"
                        ? s.championKey
                        : `${s.championKey}:${s.role}`,
                ),
            );
        }

        if (favouriteFilter()) {
            filtered = filtered.filter((s) =>
                isFavourite(s.championKey, s.role),
            );
        }

        if (forMe() && config.showFavouritesAtTop) {
            // Sort is normally in place, but then tanstack table does not see the update.
            filtered = [...filtered].sort((a, b) => {
                const aFav = isFavourite(a.championKey, a.role);
                const bFav = isFavourite(b.championKey, b.role);
                if (aFav && !bFav) {
                    return -1;
                } else if (!aFav && bFav) {
                    return 1;
                } else {
                    return 0;
                }
            });
        }

        // Your pool first, the rest of the table left in reach
        const mine = forMe() && config.adviceMode === "pool"
            ? personal.poolIn(playerRole())?.champions : undefined;
        if (mine?.length) {
            const inPool = (s: Suggestion) =>
                s.role === playerRole() && mine.includes(s.championKey);
            filtered = [...filtered.filter(inPool), ...filtered.filter((s) => !inPool(s))];
        }

        if (config.banPlacement === "hidden") {
            filtered = filtered.filter((s) => !bans.includes(s.championKey));
        } else if (config.banPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aBanned = bans.includes(a.championKey);
                const bBanned = bans.includes(b.championKey);
                if (aBanned && !bBanned) {
                    return 1;
                } else if (!aBanned && bBanned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        if (forMe() && config.unownedPlacement === "hidden") {
            filtered = filtered.filter((s) => ownsChampion(s.championKey));
        } else if (forMe() && config.unownedPlacement === "bottom") {
            filtered = [...filtered].sort((a, b) => {
                const aUnowned = !ownsChampion(a.championKey);
                const bUnowned = !ownsChampion(b.championKey);
                if (aUnowned && !bUnowned) {
                    return 1;
                } else if (!aUnowned && bUnowned) {
                    return -1;
                } else {
                    return 0;
                }
            });
        }

        return filtered;
    });

    // Text search only changes the rows on screen. Never let a query
    // rewrite the recommendation, its alternatives, or the match journal.
    const filteredSuggestions = createMemo(() => {
        let filtered = pool();
        if (search() && dataset()) {
            const str = search()
                .replaceAll(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "")
                .toLowerCase();
            filtered = filtered.filter((s) => {
                const champion = dataset()!.championData[s.championKey];
                return (
                    champion.name
                        .replaceAll(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "")
                        .toLowerCase()
                        .includes(str) ||
                    championName(champion, config)
                        .replaceAll(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "")
                        .toLowerCase()
                        .includes(str)
                );
            });
        }

        return filtered;
    });

    // Table visibility is a preference. Availability is a hard constraint on
    // advice, even when a banned champion is displayed at the bottom.
    const advice = createMemo(() => {
        const rows = pool();
        const rules = {
            bans: new Set(bans),
            favourite: isFavourite,
            objective: config.tieBreak,
        };
        if (!forMe())
            return {
                ...recommend(selection.team ? rows : [], {
                    ...rules, objective: "solid", mastery: () => 0,
                }),
                outside: false, optimal: undefined, fallback: undefined,
            };
        const role = playerRole();
        const mine = rows.filter((s) => s.role === role);
        const shown = new Set(mine.map((s) => s.championKey));
        return adviseMe({
            mode: config.adviceMode,
            rows: mine,
            theory: theorySuggestions().filter(
                (s) => s.role === role && shown.has(s.championKey),
            ),
            pool: personal.poolIn(role),
            stats: personal.stats(),
            known: personal.knows(role),
            rules: { ...rules, owned: ownedChampions(), playerRole: role },
        });
    });
    /** Whether the scores on screen hold something about you. */
    const personalised = () =>
        config.adviceMode !== "optimal" && personal.knows(playerRole());
    const recommendedPick = () => advice().pick;
    const choices = createMemo(() => rankedChoices(advice().legal, recommendedPick()));
    const { compared, setCompared, visibleMode } = createComparison({
        slot: () => [selection.team, selection.index, roleFilter(), playerRole()],
        search,
        expressMode,
    });
    function changeMode(next: DraftMode, other?: string) {
        batch(() => {
            if (next === "compare") {
                if (!compared() || other)
                    setCompared([choices()[0]?.championKey, other ?? choices()[1]?.championKey]);
            } else {
                setCompared(undefined);
                setExpressMode(next === "express");
            }
            setSearch("");
        });
    }
    const { rememberAdvice } = useDraftRecords();
    const { currentDraftView } = useDraftView();
    createEffect(() => {
        if (!forMe() || currentDraftView().type !== "draft") return;
        const pick = recommendedPick();
        if (!pick) return rememberAdvice();
        const role = playerRole();
        rememberAdvice({
            at: Date.now(),
            role,
            objective: config.adviceMode === "optimal" || advice().fallback === "unknown"
                ? "solid" : config.tieBreak,
            advised: pick.suggestion.championKey,
            personal: personalised(),
            mode: config.adviceMode,
            optimal: advice().optimal?.suggestion.championKey,
            minGames: config.minGames,
            minPickrate: config.minPickrate,
            pickrateHalf: config.pickrateHalf,
            candidates: advice().legal.map((s) => s.championKey),
        });
    });
    const tiedWithBest = () => advice().tied;

    const isRecommended = (suggestion: Suggestion) => {
        const recommended = recommendedPick()?.suggestion;
        return (
            recommended?.championKey === suggestion.championKey &&
            recommended?.role === suggestion.role
        );
    };

    /**
     * Resolved here rather than inside the tooltip: the directive evaluates its
     * content lazily, in a mouseenter handler with no owner, where a context
     * lookup throws. Reading signals there is fine; looking up a context is not.
     */
    const reasonLinesFor = (suggestion: Suggestion): SuggestionReasonLine[] => {
        const championData = dataset()?.championData;
        if (!championData) return [];

        const nameOf = (championKey: string) => {
            const champion = championData[championKey];
            return champion ? championName(champion, config) : championKey;
        };

        return explainSuggestion(suggestion, { limit: 4 }).map((reason) => {
            const label =
                reason.kind === "champion"
                    ? "Force propre"
                    : `${
                          reason.kind === "duo"
                              ? "Avec"
                              : reason.rating >= 0
                                ? "Bat"
                                : "Perd contre"
                      } ${nameOf(reason.otherChampionKey)} ${
                          displayNameByRole[reason.otherRole]
                      }`;

            return {
                label,
                points: (ratingToWinrate(reason.rating) - 0.5) * 100,
            };
        });
    };

    // Past a handful, a mark on most rows singles nothing out: the count in
    // the line above says it
    const MAX_MARKED_TIES = 8;
    const isTiedWithBest = (suggestion: Suggestion) =>
        tiedWithBest().size <= MAX_MARKED_TIES &&
        tiedWithBest().has(`${suggestion.championKey}:${suggestion.role}`);

    const [analysisPick, _setAnalysisPick] = createSignal<{
        team: Team;
        championKey: string;
    }>();
    const [showAnalysisPick, setShowAnalysisPick] = createSignal(false);
    const [savedRoleFilter, setSavedRoleFilter] = createSignal<Role>();
    // Where the champion was put for its analysis. The draft can move on to
    // another slot meanwhile, or fill this one.
    let trial: { team: Team; index: number; championKey: string } | undefined;
    const isTrialInPlace = () => {
        if (!trial) return false;
        const picks = trial.team === "ally" ? allyTeam : opponentTeam;
        return picks[trial.index].championKey === trial.championKey;
    };
    /** The player locked the very champion on trial: it stays. */
    const isTrialLocked = () => {
        if (!trial || clientState() !== ClientState.InChampSelect) return false;
        const players =
            trial.team === "ally"
                ? champSelectSession.myTeam
                : champSelectSession.theirTeam;
        return String(players[trial.index]?.championId) === trial.championKey;
    };

    function setAnalysisPick(
        pick:
            | { team: Team; championKey: string; role: Role | undefined }
            | undefined,
    ) {
        batch(() => {
            if (!pick) {
                if (trial && isTrialInPlace() && !isTrialLocked()) {
                    pickChampion(
                        trial.team,
                        trial.index,
                        undefined,
                        undefined,
                        {
                            updateSelection: false,
                            resetFilters: false,
                            reportEvent: false,
                            updateView: false,
                        },
                    );
                }
                trial = undefined;
                setRoleFilter(savedRoleFilter());
                setSavedRoleFilter(undefined);
                setShowAnalysisPick(false);
                return;
            }
            if (pick.role !== undefined) {
                setSavedRoleFilter(roleFilter());
                trial = {
                    team: selection.team!,
                    index: selection.index,
                    championKey: pick.championKey,
                };
                pickChampion(
                    selection.team!,
                    selection.index,
                    pick.championKey,
                    pick.role,
                    {
                        updateSelection: false,
                        resetFilters: false,
                        reportEvent: false,
                        updateView: false,
                    },
                );
            }
            _setAnalysisPick(pick);
            setShowAnalysisPick(true);
        });
    }

    // Someone locked in that slot, or took the champion: the trial is over
    createEffect(() => {
        if (showAnalysisPick() && !isTrialInPlace()) setAnalysisPick(undefined);
    });
    onCleanup(() => {
        if (showAnalysisPick()) setAnalysisPick(undefined);
    });

    /**
     * What the table no longer shows in columns, under the winrate's terms:
     * the champion's tier, how many games back the estimate, its margin.
     */
    // The bans, the pick order and the reason behind the pick stay one click
    // away: the line above the table names the pick and nothing else
    const [showAdvice, setShowAdvice] = createSignal(
        localStorage.getItem("draftgap-advice-open") === "1",
    );
    createEffect(() =>
        localStorage.setItem("draftgap-advice-open", showAdvice() ? "1" : "0"),
    );

    const notesFor = (suggestion: Suggestion) => {
        const notes: string[] = [];
        if (selection.team === "ally" && suggestion.role === playerRole()) {
            notes.push(personalised()
                ? "Estimation pour ton rôle avec ton historique disponible"
                : "Estimation pour ton rôle avant validation du choix");
        } else {
            notes.push("Estimation générale sans ton historique");
        }
        const rating = championTerm(suggestion)?.rating;
        if (rating !== undefined && Number.isFinite(rating))
            notes.push(
                `Tier ${ratingToTier(rating)} : ${formatRating(rating)} % pour le champion seul`,
            );
        const patchGames =
            dataset()!.championData[suggestion.championKey]?.statsByRole[
                suggestion.role
            ]?.games ?? 0;
        const pairing = thinnestPairingSample(suggestion);
        notes.push(
            `${formatGames(patchGames)} parties sur ce patch${
                pairing
                    ? `, ${formatGames(pairing.games)} pour l'appariement le plus mince`
                    : ""
            }`,
        );
        if (patchGames < 500)
            notes.push("Patch récent : l'estimation s'appuie sur 30 jours");
        const stdError = suggestion.draftResult.winrateStdError;
        if (stdError !== undefined)
            notes.push(
                `Erreur-type estimée ± ${(stdError * 100).toFixed(1).replace(".", ",")} pt`,
            );
        return notes;
    };

    const columns: () => ColumnDef<Suggestion>[] = () => [
        {
            id: "favourite",
            header: () => (
                <button
                    class="inline-flex group"
                    onClick={() => setFavouriteFilter(!favouriteFilter())}
                >
                    <Icon
                        path={star}
                        class="w-5 inline group-hover:opacity-80 transition duration-200 ease-out"
                        classList={{
                            "opacity-50": !favouriteFilter(),
                            "opacity-100!": favouriteFilter(),
                        }}
                    />
                </button>
            ),
            accessorFn: (suggestion) => suggestion,
            cell: (info) => (
                <div class="flex items-center justify-center">
                    <Show
                        when={isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        )}
                        fallback={
                            <Icon
                                path={starOutline}
                                class="w-5 opacity-0 group-hover/row:opacity-50 transition duration-200 ease-out group-hover/cell:opacity-80!"
                            />
                        }
                    >
                        <Icon
                            path={star}
                            class="w-5 opacity-50 group-hover/cell:opacity-80 transition duration-200 ease-out"
                        />
                    </Show>
                </div>
            ),

            meta: {
                headerClass: "w-1",
                onClickCell: (
                    e: MouseEvent,
                    info: CellContext<Suggestion, unknown>,
                ) => {
                    e.stopPropagation();
                    setFavourite(
                        info.row.original.championKey,
                        info.row.original.role,
                        !isFavourite(
                            info.row.original.championKey,
                            info.row.original.role,
                        ),
                    );
                },
            },
            enableSorting: false,
        },
        {
            header: "Rôle",
            accessorFn: (suggestion) => suggestion.role,
            cell: (info) => <RoleCell role={info.getValue<Role>()} />,
            meta: {
                headerClass: "w-1",
            },
            sortDescFirst: false,
        },
        {
            header: "Champion",
            accessorFn: (suggestion) => suggestion.championKey,
            cell: (info) => (
                <div class="flex flex-col">
                    <ChampionCell championKey={info.getValue<string>()} />
                    <DuoPairHint
                        championKey={info.getValue<string>()}
                        role={info.row.original.role}
                    />
                </div>
            ),
            sortingFn: (a, b, id) =>
                dataset()!.championData[
                    a.getValue<string>(id)
                ].name.localeCompare(
                    dataset()!.championData[b.getValue<string>(id)].name,
                ),
        },
        {
            header: "Matchup",
            accessorFn: (suggestion) => {
                const match =
                    suggestion.draftResult.matchupRating.matchupResults.find(
                        (m) =>
                            m.roleA === suggestion.role &&
                            m.roleB === suggestion.role,
                    );
                return match?.rating ?? null;
            },
            cell: (info) => (
                <Show
                    when={info.getValue<number | null>() !== null}
                    fallback={
                        <div class="flex justify-end text-neutral-500">–</div>
                    }
                >
                    <div class="flex justify-end">
                        <RatingText rating={info.getValue<number>()} />
                    </div>
                </Show>
            ),
        },
        ...(config.showAdvancedWinrates
            ? ([
                  {
                      header: "Champions",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyChampionRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Matchups",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.matchupRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
                  {
                      header: "Duos",
                      accessorFn: (suggestion) =>
                          suggestion.draftResult.allyDuoRating.totalRating,
                      cell: (info) => (
                          <div class="flex justify-end">
                              <RatingText rating={info.getValue<number>()} />
                          </div>
                      ),
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        ...(config.anticipateEnemyPicks
            ? ([
                  {
                      header: "Après réponse",
                      accessorFn: (suggestion) =>
                          suggestion.anticipatedWinrate ?? null,
                      cell: (info) => (
                          <Show
                              when={info.getValue<number | null>() !== null}
                              fallback={
                                  <div class="flex justify-end text-neutral-500">
                                      –
                                  </div>
                              }
                          >
                              <div class="flex justify-end">
                                  <RatingText
                                      rating={winrateToRating(
                                          info.getValue<number>(),
                                      )}
                                  />
                              </div>
                          </Show>
                      ),
                  },
              ] as ColumnDef<Suggestion>[])
            : []),
        {
            id: "Winrate",
            header: forMe() && personalised() && roleFilter() === playerRole()
                ? "Score perso" : "Winrate",
            accessorFn: (suggestion) => suggestion.draftResult.totalRating,
            cell: (info) => (
                <div
                    class="flex justify-end"
                    // @ts-ignore
                    use:tooltip={{
                        content: suggestionReasons(
                            reasonLinesFor(info.row.original),
                            notesFor(info.row.original),
                        ),
                    }}
                >
                    <RatingText rating={info.getValue<number>()} />
                </div>
            ),
        },
        {
            id: "actions",
            cell: (info) => (
                <button
                    tabIndex={-1}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (!selection.team) {
                            createMustSelectToast();
                            return;
                        }
                        setAnalysisPick({
                            team: selection.team,
                            championKey: info.row.original.championKey,
                            role: info.row.original.role,
                        });
                    }}
                    class="py-0.5"
                >
                    <Icon
                        path={informationCircle}
                        class="w-4 h-4 opacity-0 group-hover/row:opacity-40 hover:opacity-80! transition duration-150 ease-in-out"
                    />
                </button>
            ),
        },
    ];

    const [sorting, setSorting] = createSignal<SortingState>([]);
    const table = createSolidTable({
        get data() {
            return filteredSuggestions();
        },
        get columns() {
            return columns();
        },
        state: {
            get sorting() {
                return sorting();
            },
        },
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
    });

    function pick(s: Suggestion) {
        if (!selection.team) {
            createMustSelectToast();
            return;
        }

        if (!suggestions().includes(s) || !playable(s, {
            bans: new Set(bans),
            owned: forMe() && s.role === playerRole() ? ownedChampions() : undefined,
        })) return;
        pickChampion(selection.team, selection.index, s.championKey, s.role);
        visibleSearch()?.focus();
    }

    // Desktop and mobile can mount two draft views. Scope shortcuts to the
    // visible one and leave native selects and buttons in charge of their keys.
    let toolbar!: HTMLDivElement;
    const visibleSearch = () => toolbar.closest("main")?.querySelector<HTMLInputElement>("#draftTableSearch");
    onMount(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (!toolbar.getClientRects().length || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
            const active = document.activeElement;
            if (active?.closest("select, textarea, [contenteditable=true], [role=dialog]")) return;
            if (active?.tagName === "INPUT" && e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            if (e.key === "ArrowLeft" || e.key === "h") {
                e.preventDefault();
                select("ally");
            } else if (e.key === "ArrowRight" || e.key === "l") {
                e.preventDefault();
                select("opponent");
            } else if (["ArrowUp", "ArrowDown", "k", "j"].includes(e.key)) {
                const rows = toolbar.closest("main")?.querySelectorAll<HTMLElement>(
                    "#draft-table tbody tr[data-index], [data-express-pick]",
                );
                if (!rows?.length) return;
                e.preventDefault();
                const current = Array.from(rows).findIndex((el) => el === active);
                const step = e.key === "ArrowUp" || e.key === "k" ? -1 : 1;
                rows[current < 0 ? 0 : current + step]?.focus();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        onCleanup(() => window.removeEventListener("keydown", onKeyDown));
    });

    return (
        <>
            <Show when={boxFilter()}>
                {(box) => (
                    <div class="px-4 py-1.5 text-[12px] flex items-center gap-x-2 flex-wrap">
                        <span class="font-medium text-yellow-400">
                            Nuzlocke{box().owner ? ` de ${box().owner}` : ""}
                        </span>
                        <span class="text-ink-2">
                            {box().alive.size} champion
                            {box().alive.size > 1 ? "s" : ""} vivant
                            {box().alive.size > 1 ? "s" : ""}
                            {box().mode === "hardcore"
                                ? ", tous rôles"
                                : ` en ${box()
                                      .roles.map((r) => displayNameByRole[r])
                                      .join(", ")}`}
                            , le reste est masqué
                        </span>
                        <button
                            class="text-ink-2 underline hover:text-ink"
                            onClick={() => box().showAll()}
                        >
                            tout afficher
                        </button>
                    </div>
                )}
            </Show>
            <div ref={toolbar} class="flex flex-wrap gap-2 items-center justify-between mb-1 text-[13px]">
                <div role="group" aria-label="Affichage de la draft" class="inline-flex p-0.5 rounded-lg border border-line bg-surface">
                    <For each={modes}>
                        {([id, label]) => (
                            <button type="button" aria-pressed={visibleMode() === id}
                                class="px-3 py-1 rounded-md text-ink-2 hover:text-ink aria-pressed:bg-neutral-700 aria-pressed:text-ink transition-colors"
                                onClick={() => changeMode(id)}>{label}</button>
                        )}
                    </For>
                </div>
                <Show when={favouriteFilter()}>
                    <button class="text-ink-2 hover:text-ink" onClick={() => setFavouriteFilter(false)}>
                        Favoris uniquement ×
                    </button>
                </Show>
            </div>
            <div class="my-2 rounded-md border border-line bg-surface text-[13px] max-h-[35%] overflow-y-auto shrink-0">
                <div class="px-3 py-2 flex flex-wrap items-center gap-2">
                    <Show
                        when={recommendedPick()}
                        fallback={<span class="text-ink-3">Conseils</span>}
                    >
                        {(pick) => (
                            <>
                                <span class="text-ink-3">
                                    {selection.team === "opponent" ? "Côté adverse" : "À prendre"}
                                </span>
                                <span class="font-semibold text-ink">
                                    {championName(
                                        dataset()!.championData[
                                            pick().suggestion.championKey
                                        ],
                                        config,
                                    )}{" "}
                                    {displayNameByRole[pick().suggestion.role]}
                                </span>
                                <Show when={advice().outside}>
                                    <span class="rounded bg-raised px-1.5 text-yellow-400">Hors pool</span>
                                </Show>
                                <Show when={pick().contenderCount > 1}>
                                    <span class="text-ink-3">
                                        · {pick().contenderCount} à égalité
                                    </span>
                                </Show>
                            </>
                        )}
                    </Show>
                    <Show when={forMe() && config.adviceMode !== "optimal"}>
                        <label class="ml-auto flex items-center gap-2 text-ink-2">
                            Départage
                            <select
                                class="rounded border border-line bg-surface px-2 py-1 text-ink"
                                value={config.tieBreak}
                                onChange={(e) => setConfig("tieBreak", e.currentTarget.value as TieBreak)}
                            >
                                <option value="familiar">Victoire · maîtrise</option>
                                <option value="solid">Score prudent</option>
                                <option value="learn">Apprentissage</option>
                            </select>
                        </label>
                    </Show>
                    <button
                        class="text-ink-3 hover:text-ink transition-colors"
                        aria-expanded={showAdvice()}
                        onClick={() => setShowAdvice(!showAdvice())}
                    >
                        {showAdvice() ? "Masquer" : "Détails"}
                    </button>
                </div>
                <Show when={forMe()}>
                    <div class="px-3 pb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <AdviceModePicker />
                        <AdviceNotice role={playerRole()} outside={advice().outside}
                            fallback={advice().fallback} />
                    </div>
                </Show>
                <Show when={showAdvice()}>
                    <div class="px-3 pb-3 pt-1 border-t border-line flex flex-col gap-2">
                        <Show when={recommendedPick()}>
                            {(pick) => (
                                <p class="text-ink-2 pt-1">
                                    <Switch>
                                        <Match
                                            when={pick().reason === "favourite"}
                                        >
                                            le plus solide parmi tes favoris et
                                            champions prioritaires
                                        </Match>
                                        <Match
                                            when={pick().reason === "familiar"}
                                        >
                                            {pick().contenderCount} suggestions
                                            à égalité, c'est celle que tu
                                            connais le mieux
                                        </Match>
                                        <Match when={pick().reason === "learn"}>
                                            {pick().contenderCount} suggestions
                                            à égalité —{" "}
                                            {pick().masteryPoints
                                                ? "c'est la moins jouée de ton pool"
                                                : "tu ne l'as jamais jouée"}
                                            , autant l'apprendre
                                        </Match>
                                        <Match when={pick().contenderCount > 1}>
                                            {pick().contenderCount} suggestions
                                            à égalité, celle-ci tient sur les
                                            données les plus solides
                                        </Match>
                                        <Match when={true}>
                                            meilleur score estimé parmi les choix disponibles
                                        </Match>
                                    </Switch>
                                    <Show
                                        when={
                                            pick().contenderCount > 1 &&
                                            tiedWithBest().size <=
                                                MAX_MARKED_TIES
                                        }
                                    >
                                        <span class="text-ink-3">
                                            {" "}
                                            · les suggestions à égalité sont
                                            marquées d'un trait à gauche
                                        </span>
                                    </Show>
                                </p>
                            )}
                        </Show>
                        <Show when={forMe() && config.adviceMode !== "optimal"}>
                            <AdviceWhy pick={advice().pick} optimal={advice().optimal}
                                rows={allySuggestions()} theory={theorySuggestions()}
                                outside={advice().outside} />
                        </Show>
                        <BanSuggestions />
                        <PickOrderHint />
                    </div>
                </Show>
            </div>
            <Show when={visibleMode() === "table"} fallback={
                <div class="min-h-0 overflow-y-auto text-[13px] text-ink">
                    <Show when={choices().length} fallback={
                        <p class="p-3 text-ink-2">{!selection.team
                            ? "Sélectionne un emplacement libre pour afficher les choix."
                            : "Aucun champion disponible. Choisis un rôle libre ou ajuste tes filtres."}</p>
                    }>
                        <Show when={visibleMode() === "express"} fallback={
                            <ChoiceComparison choices={choices()} pick={pick}
                                keys={compared()} onChange={(a, b) => setCompared([a, b])} />
                        }>
                            <ExpressChoices choices={choices()} outside={advice().outside} reason={recommendedPick()?.reason} pick={pick}
                                compare={(key) => changeMode("compare", key)} />
                        </Show>
                    </Show>
                </div>
            }>
                <Table
                    table={table}
                    onClickRow={(row) => pick(row.original)}
                    rowClassName={(r) =>
                        cn(
                            (bans.includes(r.original.championKey) ||
                                (forMe() && r.original.role === playerRole() &&
                                    !ownsChampion(r.original.championKey))) &&
                                "opacity-30",
                            isTiedWithBest(r.original) &&
                                "shadow-[inset_3px_0_0_var(--color-ink-2)]",
                            isRecommended(r.original) &&
                                "bg-raised shadow-[inset_3px_0_0_var(--color-ink)]",
                        )
                    }
                    id="draft-table"
                />
            </Show>
            <Dialog
                open={showAnalysisPick()}
                onOpenChange={(open) => {
                    if (!open) setAnalysisPick(undefined);
                }}
            >
                <ChampionDraftAnalysisDialog
                    championKey={analysisPick()!.championKey}
                    team={analysisPick()!.team}
                    openChampionDraftAnalysisModal={(team, championKey) =>
                        setAnalysisPick({ team, championKey, role: undefined })
                    }
                />
            </Dialog>
        </>
    );
}
